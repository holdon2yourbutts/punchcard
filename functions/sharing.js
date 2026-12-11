// Sharing with a partner: read-only access to the owner's finances from her own Google account.
//
//   shares/{email}                  { owner, ownerEmail, ownerName, since } — who an email may view; written only here, read by
//                                   that email's account (firestore.rules), which then opens the app read-only
//   users/{uid}/config/sharing      { partnerEmail, accounts: { [id]: true }, hiddenTxns: { [id]: { account, amount,
//                                   posted, pending } }, hiddenVendors: [keyword] } — written only here (shareSet,
//                                   shareUpdate). A vendor keyword hides every transaction with all its words, like a
//                                   category rule (hasKeyword), now and future.
//   users/{uid}/shared/bank         the bank snapshot with only shared accounts and without hidden transactions, plus
//                                   the splits of what's left; the only bank data the partner can read
//
// The copy is rebuilt whenever the bank refreshes (index.js) or the owner changes what's shared.
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { requireUser } from './access.js';
import { hasKeyword } from './lib/shared.js';

const sharingRef = (db, uid) => db.doc(`users/${uid}/config/sharing`);
const sharedRef = (db, uid) => db.doc(`users/${uid}/shared/bank`);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Whether a transaction is hidden: hidden by id, or the posted copy of a hidden pending charge (SimpleFIN gives it a
 * new id): same account and amount, posted from a day before to a week after.
 */
export function isHidden(t, hidden) {
  if (hidden[t.id]) return true;
  return Object.values(hidden).some(
    (h) => h.pending && h.account === t.account && Math.abs(h.amount - t.amount) < 0.005 && t.posted >= h.posted - 86400 && t.posted <= h.posted + 7 * 86400,
  );
}

/** The partner's copy of a bank snapshot: shared accounts only, hidden transactions out, and the splits that remain. */
export function sharedView(raw, sharing, splits = {}) {
  if (!raw) return { none: true };
  const visible = new Set(Object.entries(sharing?.accounts ?? {}).filter(([, on]) => on === true).map(([id]) => id));
  const hidden = sharing?.hiddenTxns ?? {};
  const vendors = Array.isArray(sharing?.hiddenVendors) ? sharing.hiddenVendors.filter((k) => typeof k === 'string' && k) : [];
  const accounts = (raw.accounts ?? []).filter((a) => visible.has(a.id));
  const transactions = (raw.transactions ?? []).filter(
    (t) => visible.has(t.account) && !isHidden(t, hidden) && !vendors.some((k) => hasKeyword(String(t.description ?? ''), k)),
  );
  const ids = new Set(transactions.map((t) => t.id));
  return {
    syncedAt: raw.syncedAt ?? 0,
    revoked: raw.revoked === true,
    errors: raw.errors ?? [],
    accounts,
    transactions,
    splits: Object.fromEntries(Object.entries(splits).filter(([id]) => ids.has(id))),
  };
}

/** Rebuilds the partner's copy (or removes it when nothing is shared). */
export async function refreshShared(db, uid) {
  const sharing = (await sharingRef(db, uid).get()).data();
  if (!sharing?.partnerEmail) {
    await sharedRef(db, uid).delete();
    return;
  }
  const [snap, splits] = await Promise.all([db.doc(`users/${uid}/bank/snapshot`).get(), db.collection(`users/${uid}/splits`).get()]);
  await sharedRef(db, uid).set(sharedView(snap.data(), sharing, Object.fromEntries(splits.docs.map((d) => [d.id, d.data()]))));
}

/** Share with an email (or stop sharing, with email null). Only one partner at a time. */
export const shareSet = onCall(async (req) => {
  const uid = requireUser(req);
  const db = getFirestore();
  const raw = req.data?.email;
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : null;
  if (email !== null && !EMAIL.test(email)) throw new HttpsError('invalid-argument', "That doesn't look like an email address.");
  if (email && email === String(req.auth.token.email ?? '').toLowerCase()) throw new HttpsError('invalid-argument', "That's your own account.");
  if (email) {
    const taken = (await db.doc(`shares/${email}`).get()).data();
    if (taken && taken.owner !== uid) throw new HttpsError('failed-precondition', 'Someone else already shares with that account.');
  }
  const old = await db.collection('shares').where('owner', '==', uid).get();
  await Promise.all(old.docs.filter((d) => d.id !== email).map((d) => d.ref.delete()));
  if (email) {
    await db.doc(`shares/${email}`).set({ owner: uid, ownerEmail: req.auth.token.email ?? '', ownerName: String(req.auth.token.name ?? '').slice(0, 80), since: Date.now() });
    await sharingRef(db, uid).set({ partnerEmail: email }, { merge: true });
  } else {
    await sharingRef(db, uid).set({ partnerEmail: FieldValue.delete() }, { merge: true });
  }
  await refreshShared(db, uid);
  return { ok: true };
});

/** A vendor keyword as category rules store it: lowercase words of letters and digits. */
export const vendorKeyword = (v) =>
  String(v ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join(' ').slice(0, 60);

/**
 * Change what's shared: `accounts` ({ id: true | false }), `hide` and `unhide` (transaction ids), `hideVendors` and
 * `unhideVendors` (keywords). Hidden transactions are looked up in the bank snapshot, so a pending one stays hidden
 * once it posts.
 */
export const shareUpdate = onCall(async (req) => {
  const uid = requireUser(req);
  const db = getFirestore();
  const d = req.data ?? {};
  const accounts = d.accounts && typeof d.accounts === 'object' ? Object.entries(d.accounts).filter(([id, on]) => typeof id === 'string' && typeof on === 'boolean').slice(0, 50) : [];
  const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x).slice(0, 500) : []);
  const hide = ids(d.hide);
  const unhide = new Set(ids(d.unhide));
  const keywords = (v) => (Array.isArray(v) ? v.map(vendorKeyword).filter(Boolean).slice(0, 50) : []);
  const hideVendors = keywords(d.hideVendors);
  const unhideVendors = new Set(keywords(d.unhideVendors));
  const raw = hide.length ? (await db.doc(`users/${uid}/bank/snapshot`).get()).data() : null;
  const byId = new Map((raw?.transactions ?? []).map((t) => [t.id, t]));
  await db.runTransaction(async (tx) => {
    const cur = (await tx.get(sharingRef(db, uid))).data() ?? {};
    const next = { ...(cur.accounts ?? {}) };
    for (const [id, on] of accounts) next[id] = on;
    const hidden = Object.fromEntries(Object.entries(cur.hiddenTxns ?? {}).filter(([id]) => !unhide.has(id)));
    for (const id of hide) {
      const t = byId.get(id);
      if (t) hidden[id] = { account: t.account, amount: t.amount, posted: t.posted, pending: t.pending === true };
    }
    // Whole fields, so switched-off accounts and unhidden transactions really go.
    const vendors = [...new Set([...(Array.isArray(cur.hiddenVendors) ? cur.hiddenVendors : []), ...hideVendors])].filter((k) => !unhideVendors.has(k)).slice(0, 200);
    tx.set(sharingRef(db, uid), { accounts: next, hiddenTxns: hidden, hiddenVendors: vendors }, { mergeFields: ['accounts', 'hiddenTxns', 'hiddenVendors'] });
  });
  // Keep the name her app shows ("Send to …") current.
  const shares = await db.collection('shares').where('owner', '==', uid).get();
  await Promise.all(shares.docs.map((d) => d.ref.set({ ownerName: String(req.auth.token.name ?? '').slice(0, 80) }, { merge: true })));
  await refreshShared(db, uid);
  return { ok: true };
});
