// Push notifications. Every hour, for each allowed user with a phone signed up, load their data, work out the
// alerts with the app's own code (src/engine/alerts.ts, bundled into lib/shared.js), and push the ones not sent before
// that are turned on, outside quiet hours.
//
//   users/{uid}/devices/{id}         { token, label, added, seen } — written by the app when notifications are turned on
//   users/{uid}/config/notifications { off, quietStart, quietEnd, timeZone } — Settings → Notifications
//   users/{uid}/notify/state         { sent: { [alert key]: ms } } — what was sent, kept 60 days
import { getAuth } from 'firebase-admin/auth';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { logger } from 'firebase-functions';
import { onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { allowedEmails, isAllowed, parseAllowed, requireUser } from './access.js';
import {
  alertsFor, bankFromDoc, bankPrefsFromDoc, budgetFromDoc, dayFromDoc, dayRange, inQuietHours, localNow, notifyPrefsFromDoc, ratesFromDoc, receiptFrom,
  scheduleSetFromDoc, splitFrom, taxFromDoc, toSend,
} from './lib/shared.js';

/** Most pushes one run sends a person; the rest go next hour, so a first run can't buzz the phone 15 times. */
const MAX_PER_RUN = 4;
const KEEP_SENT_MS = 60 * 86_400_000;
const DEAD_TOKEN = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument']);

/** Everything alertsFor needs, read and parsed the way the app does. */
export async function loadSnapshot(db, uid, timeZone, now) {
  const user = `users/${uid}`;
  const { start, end } = dayRange(localNow(now, timeZone).date);
  const [profile, schedules, budget, bank, prefs, splits, receipts, days, inbox] = await Promise.all([
    db.doc(user).get(),
    db.doc(`${user}/config/schedules`).get(),
    db.doc(`${user}/config/budget`).get(),
    db.doc(`${user}/bank/snapshot`).get(),
    db.doc(`${user}/config/bank`).get(),
    db.collection(`${user}/splits`).get(),
    db.collection(`${user}/receipts`).get(),
    db.collection(`${user}/days`).where(FieldPath.documentId(), '>=', start).where(FieldPath.documentId(), '<=', end).get(),
    db.collection(`${user}/inbox`).where('status', '==', 'new').get(),
  ]);
  return {
    rates: ratesFromDoc(profile.data()),
    tax: taxFromDoc(profile.data()?.tax),
    scheduleSet: scheduleSetFromDoc(schedules.data()),
    budget: budgetFromDoc(budget.data()),
    // Transaction dates on their calendar, not the server's (UTC).
    bank: bankFromDoc(bank.data(), (ms) => localNow(ms, timeZone).date),
    bankPrefs: bankPrefsFromDoc(prefs.data()),
    splits: Object.fromEntries(splits.docs.flatMap((d) => { const s = splitFrom(d.id, d.data()); return s ? [[d.id, s]] : []; })),
    receipts: receipts.docs.flatMap((d) => { const r = receiptFrom(d.id, d.data()); return r ? [r] : []; }),
    days: new Map(days.docs.map((d) => [d.id, dayFromDoc(d.data())])),
    inbox: inbox.docs.map((d) => ({ id: d.id, kind: String(d.data().kind ?? ''), fromName: String(d.data().fromName ?? '') })),
  };
}

/**
 * Pushes to every signed-up phone ({ token, ref }), and forgets phones FCM says are gone (removing them from
 * `devices` too, for the rest of the run). Returns how many pushes got through.
 */
async function push(devices, message) {
  if (!devices.length) return 0;
  const res = await getMessaging().sendEach(
    devices.map((d) => ({
      token: d.token,
      // Data only: the app's service worker (public/push-handler.js) shows it, the same way on every browser.
      data: { title: message.title, body: message.body, url: message.url, tag: message.tag },
      webpush: { headers: { Urgency: 'high', TTL: String(24 * 3600) } },
    })),
  );
  const dead = devices.filter((_, i) => !res.responses[i].success && DEAD_TOKEN.has(res.responses[i].error?.code));
  await Promise.all(dead.map((d) => d.ref.delete()));
  for (const d of dead) devices.splice(devices.indexOf(d), 1);
  return res.successCount;
}

/** The phones signed up for notifications. */
const phones = async (db, uid) =>
  (await db.collection(`users/${uid}/devices`).get()).docs.flatMap((d) => (typeof d.data()?.token === 'string' ? [{ token: d.data().token, ref: d.ref }] : []));

/** One person's hourly check. Returns how many alerts were sent. */
export async function notifyUser(db, uid, now = Date.now()) {
  const devices = await phones(db, uid);
  if (!devices.length) return 0;
  const prefs = notifyPrefsFromDoc((await db.doc(`users/${uid}/config/notifications`).get()).data());
  // Nothing goes out in quiet hours: skip the reads too.
  if (inQuietHours(Math.floor(localNow(now, prefs.timeZone).minutes / 60), prefs.quietStart, prefs.quietEnd)) return 0;
  const stateRef = db.doc(`users/${uid}/notify/state`);
  const sent = (await stateRef.get()).data()?.sent ?? {};
  const data = await loadSnapshot(db, uid, prefs.timeZone, now);
  const due = toSend(alertsFor(data, now, prefs.timeZone), prefs, sent, now).slice(0, MAX_PER_RUN);
  const delivered = {};
  for (const a of due) {
    if ((await push(devices, { title: a.title, body: a.body, url: a.url, tag: a.key })) > 0) delivered[a.key] = now;
  }
  const kept = Object.fromEntries(Object.entries(sent).filter(([, t]) => now - t < KEEP_SENT_MS));
  if (Object.keys(delivered).length || Object.keys(kept).length !== Object.keys(sent).length) {
    await stateRef.set({ sent: { ...kept, ...delivered } });
  }
  if (due.length) logger.info('notify', { due: due.length, delivered: Object.keys(delivered).length });
  return Object.keys(delivered).length;
}

/** Every hour: each allowed user with a phone signed up. */
export const notifyHourly = onSchedule({ schedule: '23 * * * *', timeZone: 'America/Los_Angeles', timeoutSeconds: 300, memory: '512MiB' }, async () => {
  const db = getFirestore();
  const uids = [...new Set((await db.collectionGroup('devices').get()).docs.map((d) => d.ref.parent.parent?.id).filter(Boolean))];
  const allowed = parseAllowed(allowedEmails.value());
  for (const uid of uids) {
    const user = await getAuth().getUser(uid).catch(() => null);
    if (!isAllowed(user, allowed)) continue;
    // Alerts are worked out from the owner's household; a partner's phone isn't signed up for them yet.
    if ((await db.doc(`members/${uid}`).get()).exists) continue;
    try {
      await notifyUser(db, uid);
    } catch (e) {
      logger.warn(`notify failed for a user: ${e?.message ?? e}`);
    }
  }
});

/** "Send a test": a push to the caller's phones, to check notifications work. */
export const notifyTest = onCall(async (req) => {
  const uid = requireUser(req);
  const db = getFirestore();
  const devices = await phones(db, uid);
  const sent = await push(devices, { title: 'Notifications are on', body: "This is how Punchcard's alerts will look.", url: '#/settings/notifications', tag: 'test' });
  return { devices: devices.length, sent };
});
