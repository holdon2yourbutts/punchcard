// Cloud Functions for the bank connection (SimpleFIN Bridge).
//
//   bankSecrets/{uid}           { accessUrl, connectedAt, lastFetch } — server only: firestore.rules lets no app read it.
//   users/{uid}/bank/snapshot   { syncedAt, accounts, transactions, errors } — what the app shows.
//
// The app calls bankConnect (with a setup token), bankSync (refresh) and bankDisconnect. bankDailySync refreshes
// everyone once a morning, then has Claude sort any new merchants (ai.js). SimpleFIN expects about 24 requests a day at most, so refreshes are at least an hour apart.
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { accountsUrl, claimUrlFromToken, normalize, parseAccessUrl, SimplefinError } from './simplefin.js';
import { anthropicKey, autoSort } from './ai.js';
import { allowedEmails, isAllowed, parseAllowed, requireMember } from './access.js';
import { refreshShared } from './sharing.js';

initializeApp();
const db = getFirestore();

const COOLDOWN_MS = 60 * 60 * 1000;
/** How long one refresh holds off another, so two quick taps don't both reach SimpleFIN. */
const LEASE_MS = 60 * 1000;
const HISTORY_DAYS = 60;

const secretRef = (uid) => db.doc(`bankSecrets/${uid}`);
const snapshotRef = (uid) => db.doc(`users/${uid}/bank/snapshot`);

const asHttps = (e) => {
  if (e instanceof HttpsError) return e;
  if (e instanceof SimplefinError) return new HttpsError('invalid-argument', e.message);
  logger.error(e);
  return new HttpsError('unavailable', "Couldn't reach SimpleFIN. Try again in a few minutes.");
};

/** Fetches balances and recent transactions and saves them for the app. */
async function fetchAndStore(uid, accessUrl) {
  const { base, auth } = parseAccessUrl(accessUrl);
  const res = await fetch(accountsUrl(base, Date.now(), HISTORY_DAYS), { headers: { Authorization: auth } });
  const now = Date.now();
  if (res.status === 403) {
    await secretRef(uid).set({ revoked: true, lastFetch: now }, { merge: true });
    await snapshotRef(uid).set({ syncedAt: now, revoked: true, errors: ['SimpleFIN turned down the connection: it was removed or its access was revoked. Disconnect and connect again with a new setup token.'] }, { merge: true });
    throw new HttpsError('permission-denied', 'SimpleFIN turned down the connection. Disconnect and connect again with a new setup token.');
  }
  if (res.status === 402) {
    await secretRef(uid).set({ lastFetch: now }, { merge: true });
    throw new HttpsError('failed-precondition', 'SimpleFIN says your subscription needs payment. Check your account at bridge.simplefin.org.');
  }
  if (!res.ok) throw new Error(`SimpleFIN /accounts returned ${res.status}`);
  const data = normalize(await res.json());
  await snapshotRef(uid).set({ syncedAt: now, revoked: false, ...data });
  await secretRef(uid).set({ lastFetch: now, revoked: false }, { merge: true });
  // The partner's copy (shared accounts only) follows every refresh.
  await refreshShared(db, uid).catch((e) => logger.warn(`shared copy not rebuilt: ${e?.message ?? e}`));
  return { syncedAt: now, accounts: data.accounts.length, transactions: data.transactions.length };
}

/** Claims a setup token, keeps the Access URL server-side, and does the first refresh. */
export const bankConnect = onCall(async (req) => {
  const uid = await requireMember(req);
  try {
    const claimUrl = claimUrlFromToken(req.data?.setupToken);
    const res = await fetch(claimUrl, { method: 'POST', body: '' });
    if (res.status === 403) {
      throw new HttpsError(
        'failed-precondition',
        "That setup token was already used or doesn't exist. Make a new one in SimpleFIN Bridge. If you didn't use it yourself, someone else may have: check the connected apps there.",
      );
    }
    if (!res.ok) throw new Error(`SimpleFIN claim returned ${res.status}`);
    const accessUrl = (await res.text()).trim();
    parseAccessUrl(accessUrl); // check it before saving
    await secretRef(uid).set({ accessUrl, connectedAt: Date.now(), lastFetch: 0, revoked: false });
    return await fetchAndStore(uid, accessUrl);
  } catch (e) {
    throw asHttps(e);
  }
});

/** Refreshes now, unless the last refresh was under an hour ago. */
export const bankSync = onCall(async (req) => {
  const uid = await requireMember(req);
  // Check the cooldown and take a short lease in one transaction, so a second tap while this one runs is skipped.
  const claim = await db.runTransaction(async (tx) => {
    const secret = (await tx.get(secretRef(uid))).data();
    if (!secret?.accessUrl) throw new HttpsError('failed-precondition', 'No bank is connected.');
    const now = Date.now();
    const nextAt = Math.max((secret.lastFetch ?? 0) + COOLDOWN_MS, secret.syncingUntil ?? 0);
    if (nextAt > now) return { skipped: true, nextAt };
    tx.update(secretRef(uid), { syncingUntil: now + LEASE_MS });
    return { accessUrl: secret.accessUrl };
  });
  if (claim.skipped) return claim;
  try {
    return await fetchAndStore(uid, claim.accessUrl);
  } catch (e) {
    throw asHttps(e);
  } finally {
    // A failed refresh shouldn't hold off a retry for the rest of the lease.
    await secretRef(uid).update({ syncingUntil: 0 }).catch(() => {});
  }
});

/** Forgets the Access URL and the saved bank data. (The app is also revoked in SimpleFIN Bridge by the user.) */
export const bankDisconnect = onCall(async (req) => {
  const uid = await requireMember(req);
  await Promise.all([secretRef(uid).delete(), snapshotRef(uid).delete()]);
  await refreshShared(db, uid);
  return { ok: true };
});

/** Every morning (Pacific): refresh each connected user. */
export const bankDailySync = onSchedule(
  { schedule: '17 5 * * *', timeZone: 'America/Los_Angeles', secrets: [anthropicKey], timeoutSeconds: 540, memory: '512MiB' },
  async () => {
    const secrets = await db.collection('bankSecrets').get();
    const allowed = parseAllowed(allowedEmails.value());
    for (const doc of secrets.docs) {
      const s = doc.data();
      if (!s.accessUrl || s.revoked) continue;
      // Only accounts still on the allowed list, or a partner someone on it shares with.
      const user = await getAuth().getUser(doc.id).catch(() => null);
      const partner = user?.email && (await db.doc(`shares/${user.email.toLowerCase()}`).get()).exists;
      if (!isAllowed(user, allowed) && !partner) continue;
      try {
        await fetchAndStore(doc.id, s.accessUrl);
      } catch (e) {
        logger.warn(`daily sync failed for a user: ${e?.message ?? e}`);
        continue;
      }
      // Then Claude sorts merchants it hasn't seen (most mornings there are none, and nothing is spent).
      try {
        await autoSort(doc.id);
      } catch (e) {
        logger.warn(`auto-sort failed for a user: ${e?.message ?? e}`);
      }
    }
  },
);

// Claude: categorizing transactions and the budgeting advisor.
export { aiAdvisor, aiBill, aiCategorize, aiReceipt, aiSuggest } from './ai.js';
// Push notifications: the hourly alerts and the test button.
export { notifyHourly, notifyTest } from './notify.js';
// Sharing with a partner (read-only).
export { shareJoin, shareSet, shareUpdate } from './sharing.js';
