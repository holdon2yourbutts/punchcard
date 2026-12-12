// Firestore reads and writes. Everything a user owns lives under users/{uid}; firestore.rules locks it to them.
//
//   users/{uid}                    profile: rates (base rate history), tax (W-4, DE 4, deductions), payslips (actual amounts by period)
//   users/{uid}/config/schedules   ScheduleSet: firstStart + schedules in date order
//   users/{uid}/config/budget      Budget: bills and other income
//   users/{uid}/days/{YYYY-MM-DD}  DayRecord: punches, entries, optional override
//   users/{uid}/config/bank        BankPrefs: which account is checking
//   users/{uid}/bank/snapshot      BankSnapshot: balances and transactions, written by Cloud Functions (functions/)
//   users/{uid}/config/suggestions The day's suggested questions for Ask Claude: basis, items, made (ms), used (picked)
//   users/{uid}/splits/{txnId}     Split: a charge divided across categories, from a receipt (with its items) or by hand
//   users/{uid}/receipts/{id}     LooseReceipt: a scanned receipt waiting for its charge, or paid with cash or another account
//   users/{uid}/advisorChats/{id}  Ask Claude conversations: title, updated (ms), turns; deleted 30 days after the last message
import { arrayUnion, collection, deleteDoc, doc, documentId, onSnapshot, query, serverTimestamp, setDoc, where, deleteField, writeBatch, type DocumentReference } from 'firebase/firestore';
import type { Payslip, Payslips } from '../engine/payslips';
import { db } from '../firebase';
import { itemsPatch, patchData, withOrder, type Patch } from './patch';
import { chatFrom, chatTitle, isExpired, MAX_TURNS, pruneChats, type SavedChat } from './advisorChats';
import type { BankPrefs, BankSnapshot } from '../engine/bank';
import { sortRates, type RateChange } from '../engine/rates';
import type { ScheduleSet } from '../engine/schedule';
import type { DayRecord } from '../engine/types';
import type { TaxSettings } from '../engine/taxes';
import type { LooseReceipt, Split, Splits } from '../engine/splits';
import type { Budget } from '../engine/budget';
import { arr, bankFromDoc, bankPrefsFromDoc, budgetFromDoc, dayFromDoc, isMap, num, payslipsFromDoc, ratesFromDoc, receiptFrom, scheduleSetFromDoc, splitFrom, str, taxFromDoc } from './parse';

export { DEFAULT_RATES } from './parse';

const userRef = (uid: string) => doc(db, 'users', uid);
const schedulesRef = (uid: string) => doc(db, 'users', uid, 'config', 'schedules');
const budgetRef = (uid: string) => doc(db, 'users', uid, 'config', 'budget');
const bankPrefsRef = (uid: string) => doc(db, 'users', uid, 'config', 'bank');
const bankSnapshotRef = (uid: string) => doc(db, 'users', uid, 'bank', 'snapshot');
const daysCol = (uid: string) => collection(db, 'users', uid, 'days');
const dayRef = (uid: string, date: string) => doc(db, 'users', uid, 'days', date);
const chatsCol = (uid: string) => collection(db, 'users', uid, 'advisorChats');
const chatRef = (uid: string, id: string) => doc(db, 'users', uid, 'advisorChats', id);


// ---- Days ----


/**
 * Every saved day from `start` to `end`, inclusive, keyed by date — live. The first call comes straight from the
 * copy on this device (`fromCache: true`), then again once the server has answered, then on every change.
 * (getDocs would wait for the server every time, which is slow on mobile data.)
 */
export function watchDays(
  uid: string,
  start: string,
  end: string,
  onData: (records: Map<string, DayRecord>, fromCache: boolean) => void,
  onError: (e: Error) => void,
) {
  const q = query(daysCol(uid), where(documentId(), '>=', start), where(documentId(), '<=', end));
  return onSnapshot(q, { includeMetadataChanges: true }, (snap) => onData(new Map(snap.docs.map((d) => [d.id, dayFromDoc(d.data())])), snap.metadata.fromCache), onError);
}

export function saveDay(uid: string, date: string, day: DayRecord): Promise<void> {
  const o = day.override;
  const override = o && (o.dayType !== undefined || o.schedule !== undefined) ? o : undefined;
  return setDoc(dayRef(uid, date), { punches: day.punches, entries: day.entries, override: override ?? null, updatedAt: serverTimestamp() });
}

// ---- Profile (base rate history) ----





export interface Profile {
  rates: RateChange[];
  tax: TaxSettings | null;
  payslips: Payslips;
}


export function watchProfile(uid: string, onData: (p: Profile) => void, onError: (e: Error) => void) {
  return onSnapshot(
    userRef(uid),
    (snap) => onData({ rates: ratesFromDoc(snap.data()), tax: taxFromDoc(snap.data()?.tax), payslips: payslipsFromDoc(snap.data()?.payslips) }),
    onError,
  );
}

/** Save (or with null, remove) the payslip for the pay period starting `periodStart`. */
export function savePayslip(uid: string, periodStart: string, slip: Payslip | null): Promise<void> {
  return setDoc(userRef(uid), { payslips: { [periodStart]: slip ?? deleteField() }, updatedAt: serverTimestamp() }, { merge: true });
}

export function saveTax(uid: string, tax: TaxSettings): Promise<void> {
  return setDoc(userRef(uid), { tax, updatedAt: serverTimestamp() }, { merge: true });
}

export function saveRates(uid: string, rates: RateChange[]): Promise<void> {
  return setDoc(userRef(uid), { rates: sortRates(rates), updatedAt: serverTimestamp() }, { merge: true });
}

// ---- Schedules ----


export function watchSchedules(uid: string, onData: (set: ScheduleSet) => void, onError: (e: Error) => void) {
  return onSnapshot(schedulesRef(uid), (snap) => onData(scheduleSetFromDoc(snap.data())), onError);
}

export function saveSchedules(uid: string, set: ScheduleSet): Promise<void> {
  return setDoc(schedulesRef(uid), { ...set, updatedAt: serverTimestamp() });
}

// ---- Bills and other income ----


/** Whether each user's budget already saves bills by id (from the last snapshot). */
const billsMapped = new Map<string, boolean>();


export function watchBudget(uid: string, onData: (b: Budget) => void, onError: (e: Error) => void) {
  return onSnapshot(
    budgetRef(uid),
    (snap) => {
      billsMapped.set(uid, isMap(snap.data()?.billsById));
      onData(budgetFromDoc(snap.data()));
    },
    onError,
  );
}

/**
 * Saves only the fields given, so another device's edits to the rest aren't overwritten. Bills save one at a time
 * against `before` (the copy they were changed from): only bills added, removed or changed are written, only the
 * properties that changed, and paid / not-paid marks date by date.
 */
export function saveBudget(uid: string, patch: Partial<Budget>, before?: Budget): Promise<void> {
  const { bills, ...rest } = patch;
  const p = patchData(rest);
  if (bills) {
    const b = itemsPatch('billsById', withOrder(bills), billsMapped.get(uid) && before ? before.bills : null, ['paid', 'unpaid']);
    Object.assign(p.data, b.data);
    p.fields.push(...b.fields);
    Object.assign(p.appends, b.appends);
  }
  return writePatch(budgetRef(uid), p);
}

/**
 * Writes a partial save (patch.ts) as one batch: the plain fields replaced exactly (mergeFields), then the list items
 * added or removed (arrayUnion / arrayRemove) with merge, which leaves the rest of each list alone. Under mergeFields
 * those would clear the list first. A batch also saves offline and syncs later, like a single write.
 */
export function writePatch(ref: DocumentReference, { data, fields, appends }: Patch): Promise<void> {
  const batch = writeBatch(db);
  batch.set(ref, data, { mergeFields: fields });
  if (Object.keys(appends).length) batch.set(ref, appends, { merge: true });
  return batch.commit();
}

// ---- Bank (SimpleFIN) ----


export function watchBank(uid: string, onData: (b: BankSnapshot | null) => void, onError: (e: Error) => void) {
  return onSnapshot(bankSnapshotRef(uid), (snap) => onData(bankFromDoc(snap.data())), onError);
}

export function watchBankPrefs(uid: string, onData: (p: BankPrefs) => void, onError: (e: Error) => void) {
  return onSnapshot(bankPrefsRef(uid), (snap) => onData(bankPrefsFromDoc(snap.data())), onError);
}

/**
 * Saves only what changed from `before` (the copy the patch was made from): single rules, budgets and links, and
 * single categories added or removed. The morning auto-sort writes to this document too, so saving whole maps from
 * a copy loaded before it ran would undo it.
 */
export function saveBankPrefs(uid: string, patch: Partial<BankPrefs>, before?: BankPrefs): Promise<void> {
  return writePatch(bankPrefsRef(uid), patchData(patch, before as unknown as Record<string, unknown> | undefined));
}

// ---- Split charges ----

const splitsCol = (uid: string) => collection(db, 'users', uid, 'splits');


export function watchSplits(uid: string, onData: (s: Splits) => void, onError: (e: Error) => void) {
  return onSnapshot(
    splitsCol(uid),
    (snap) => onData(Object.fromEntries(snap.docs.flatMap((x) => { const s = splitFrom(x.id, x.data()); return s ? [[x.id, s]] : []; }))),
    onError,
  );
}

export function saveSplit(uid: string, split: Omit<Split, 'saved'>): Promise<void> {
  return setDoc(doc(db, 'users', uid, 'splits', split.txnId), JSON.parse(JSON.stringify({ ...split, saved: Date.now() })));
}

export function deleteSplit(uid: string, txnId: string): Promise<void> {
  return deleteDoc(doc(db, 'users', uid, 'splits', txnId));
}

// ---- Receipts without a bank charge ----

const receiptsCol = (uid: string) => collection(db, 'users', uid, 'receipts');


export function watchReceipts(uid: string, onData: (r: LooseReceipt[]) => void, onError: (e: Error) => void) {
  return onSnapshot(
    receiptsCol(uid),
    (snap) => onData(snap.docs.flatMap((x) => { const r = receiptFrom(x.id, x.data()); return r ? [r] : []; }).sort((a, b) => b.date.localeCompare(a.date))),
    onError,
  );
}

export function saveReceipt(uid: string, r: Omit<LooseReceipt, 'saved'>): Promise<void> {
  return setDoc(doc(db, 'users', uid, 'receipts', r.id), JSON.parse(JSON.stringify({ ...r, saved: Date.now() })));
}

export function deleteReceipt(uid: string, id: string): Promise<void> {
  return deleteDoc(doc(db, 'users', uid, 'receipts', id));
}

// ---- Ask Claude conversations ----

/**
 * The saved conversations, newest first — live, so a chat from another device shows up. Chats past 30 days are
 * deleted as they're found.
 */
export function watchChats<T>(uid: string, clean: (t: unknown) => T | null, onData: (chats: SavedChat<T>[]) => void, onError: (e: Error) => void) {
  return onSnapshot(
    chatsCol(uid),
    (snap) => {
      const now = Date.now();
      const chats = snap.docs.map((d) => chatFrom(d.id, d.data(), clean, now));
      for (const c of chats) if (isExpired(c.updated, now)) deleteDoc(chatRef(uid, c.id)).catch((e) => console.error('chat cleanup failed', e));
      onData(pruneChats(chats, now));
    },
    onError,
  );
}

/** Saves a conversation (its last 40 messages); `updated` defaults to now. */
export function saveChat<T extends { role: string; text: string }>(uid: string, id: string, turns: T[], updated = Date.now()): Promise<void> {
  const kept = turns.slice(-MAX_TURNS);
  // JSON round trip drops undefined fields, which Firestore won't store.
  return setDoc(chatRef(uid, id), { title: chatTitle(kept), updated, turns: JSON.parse(JSON.stringify(kept)) });
}

export function deleteChat(uid: string, id: string): Promise<void> {
  return deleteDoc(chatRef(uid, id));
}

// ---- Suggested questions ----

export interface Suggestions {
  /** What they were made from (the day and the important dates); new ones are made when it changes. */
  basis: string;
  items: string[];
  made: number;
  /** Suggestions already picked: they're not offered again until new ones are made. */
  used?: string[];
}

export function watchSuggestions(uid: string, onData: (s: Suggestions | null) => void, onError: (e: Error) => void) {
  return onSnapshot(
    doc(db, 'users', uid, 'config', 'suggestions'),
    (snap) => {
      const d = snap.data();
      const strings = (v: unknown) => arr<unknown>(v).filter((x): x is string => typeof x === 'string' && !!x.trim());
      onData(d ? { basis: str(d.basis), items: strings(d.items), made: num(d.made), used: strings(d.used) } : null);
    },
    onError,
  );
}

export function saveSuggestions(uid: string, s: Suggestions): Promise<void> {
  return setDoc(doc(db, 'users', uid, 'config', 'suggestions'), s);
}

/** Mark a suggestion as picked, on every device. */
export function markSuggestionUsed(uid: string, text: string): Promise<void> {
  return setDoc(doc(db, 'users', uid, 'config', 'suggestions'), { used: arrayUnion(text) }, { merge: true });
}

// ---- Offline-aware writes ----

/**
 * Firestore applies a write to the device cache at once but only resolves when the server confirms it, which
 * never happens offline. Report 'queued' after a short wait so the UI can say "saved on this device".
 */
export async function trackWrite(write: Promise<void>, onLater: (ok: boolean) => void, waitMs = 2500): Promise<'saved' | 'queued'> {
  const outcome = await Promise.race([write.then(() => 'saved' as const), new Promise<'queued'>((r) => setTimeout(() => r('queued'), waitMs))]);
  if (outcome === 'queued') write.then(() => onLater(true), (e) => { console.error('write failed', e); onLater(false); });
  return outcome;
}

/**
 * Waits for a write until the server confirms it or it's queued on this device, so a Save button doesn't spin
 * forever offline. A failure later on (once back online) calls `onFail`.
 */
export async function settled(write: Promise<void>, onFail: () => void): Promise<void> {
  await trackWrite(write, (ok) => {
    if (!ok) onFail();
  });
}
