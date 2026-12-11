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
import { arrayUnion, collection, deleteDoc, deleteField, doc, documentId, onSnapshot, query, serverTimestamp, setDoc, where, type DocumentData } from 'firebase/firestore';
import type { Payslip, Payslips } from '../engine/payslips';
import { DATE_KINDS, HOLIDAYS, type ImportantDate } from '../engine/importantDates';
import { db } from '../firebase';
import { itemsPatch, patchData, withOrder } from './patch';
import { chatFrom, chatTitle, isExpired, MAX_TURNS, pruneChats, type SavedChat } from './advisorChats';
import { isDate, localToday } from '../engine/dates';
import type { BankAccount, BankPrefs, BankSnapshot, BankTxn, BillLink } from '../engine/bank';
import { dedupeTxns } from '../engine/bank';
import { ACCOUNT_ROLES, type AccountRole } from '../engine/accounts';
import { sortRates, type RateChange } from '../engine/rates';
import { CYCLE_LENGTHS, DEFAULT_CYCLE_LENGTH, resizePattern, type Schedule, type ScheduleDay, type ScheduleSet } from '../engine/schedule';
import type { DayOverride, DayRecord, DayType, LogEntry, Punch } from '../engine/types';
import type { PaycheckDeduction, TaxSettings } from '../engine/taxes';
import { RELATIONSHIPS, NOTES_MAX, type Household, type Kid } from '../engine/household';
import type { LooseReceipt, ReceiptItem, Split, SplitPart, Splits } from '../engine/splits';
import { FREQUENCIES, type Bill, type Budget, type Frequency, type Income, type Recurrence, type SetAside } from '../engine/budget';

const userRef = (uid: string) => doc(db, 'users', uid);
const schedulesRef = (uid: string) => doc(db, 'users', uid, 'config', 'schedules');
const budgetRef = (uid: string) => doc(db, 'users', uid, 'config', 'budget');
const bankPrefsRef = (uid: string) => doc(db, 'users', uid, 'config', 'bank');
const bankSnapshotRef = (uid: string) => doc(db, 'users', uid, 'bank', 'snapshot');
const daysCol = (uid: string) => collection(db, 'users', uid, 'days');
const dayRef = (uid: string, date: string) => doc(db, 'users', uid, 'days', date);
const chatsCol = (uid: string) => collection(db, 'users', uid, 'advisorChats');
const chatRef = (uid: string, id: string) => doc(db, 'users', uid, 'advisorChats', id);

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const DAY_TYPES: DayType[] = ['workday', 'dayOff1', 'dayOff2'];

// ---- Days ----

function dayFromDoc(d: DocumentData): DayRecord {
  let override: DayOverride | undefined;
  if (d.override) {
    override = {
      dayType: DAY_TYPES.includes(d.override.dayType) ? d.override.dayType : undefined,
      schedule: d.override.schedule === null ? null : d.override.schedule?.start !== undefined ? { start: d.override.schedule.start, end: d.override.schedule.end } : undefined,
    };
  } else if (d.dayType || d.schedule) {
    // Saved before schedules existed: day type and shift were typed in for that day, so keep them as an override.
    override = {
      dayType: DAY_TYPES.includes(d.dayType) ? d.dayType : undefined,
      schedule: d.schedule?.start && d.schedule?.end ? { start: d.schedule.start, end: d.schedule.end } : undefined,
    };
  }
  return { punches: arr<Punch>(d.punches), entries: arr<LogEntry>(d.entries), override };
}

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

export const DEFAULT_RATES: RateChange[] = [{ from: '2000-01-01', rate: 30 }];

function ratesFromDoc(d: DocumentData | undefined): RateChange[] {
  const rates = arr<RateChange>(d?.rates).filter((r) => isDate(r.from) && typeof r.rate === 'number');
  if (rates.length) return sortRates(rates);
  if (typeof d?.baseRate === 'number') return [{ from: '2000-01-01', rate: d.baseRate }]; // saved before rate history
  return DEFAULT_RATES;
}

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

/** Tax settings, or null if the user hasn't set them up (take-home pay is hidden until then). */
function taxFromDoc(d: DocumentData | undefined): TaxSettings | null {
  if (!d || typeof d !== 'object') return null;
  const f = d.federal ?? {};
  const c = d.california ?? {};
  return {
    federal: {
      filingStatus: oneOf(f.filingStatus, ['single', 'mfj', 'hoh'] as const, 'single'),
      multipleJobs: f.multipleJobs === true,
      credits: num(f.credits),
      otherIncome: num(f.otherIncome),
      deductions: num(f.deductions),
      extra: num(f.extra),
    },
    california: {
      filingStatus: oneOf(c.filingStatus, ['single', 'married', 'hoh'] as const, 'single'),
      allowances: num(c.allowances),
      estimatedDeductionAllowances: num(c.estimatedDeductionAllowances),
      extra: num(c.extra),
    },
    imputedIncome: num(d.imputedIncome),
    deductions: arr<DocumentData>(d.deductions).map((x, i): PaycheckDeduction => ({
      id: typeof x.id === 'string' ? x.id : `d${i}`,
      name: typeof x.name === 'string' ? x.name : '',
      amount: num(x.amount),
      type: oneOf(x.type, ['pretax', 'retirement', 'aftertax'] as const, 'pretax'),
      from: isDate(x.from) ? x.from : undefined,
      until: isDate(x.until) ? x.until : undefined,
      reviewBy: isDate(x.reviewBy) ? x.reviewBy : undefined,
    })),
    showTakeHome: d.showTakeHome !== false,
  };
}

export interface Profile {
  rates: RateChange[];
  tax: TaxSettings | null;
  payslips: Payslips;
}

function payslipsFromDoc(d: DocumentData | undefined): Payslips {
  const out: Payslips = {};
  for (const [k, v] of Object.entries(d ?? {})) {
    if (isDate(k) && v && typeof v.gross === 'number') out[k] = { gross: v.gross, net: typeof v.net === 'number' ? v.net : null };
  }
  return out;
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

function scheduleDayFromDoc(d: DocumentData | undefined): ScheduleDay {
  return d && d.off === false && typeof d.start === 'string' && typeof d.end === 'string' ? { off: false, start: d.start, end: d.end } : { off: true };
}

function scheduleSetFromDoc(d: DocumentData | undefined): ScheduleSet {
  const schedules = arr<DocumentData>(d?.schedules).map((s, i): Schedule => {
    const cycleLength = CYCLE_LENGTHS.includes(s.cycleLength) ? s.cycleLength : DEFAULT_CYCLE_LENGTH;
    return {
      id: typeof s.id === 'string' ? s.id : `s${i}`,
      name: typeof s.name === 'string' ? s.name : `Schedule ${i + 1}`,
      endDate: isDate(s.endDate) ? s.endDate : null,
      cycleLength,
      pattern: resizePattern(arr<DocumentData>(s.pattern).map(scheduleDayFromDoc), cycleLength),
    };
  });
  return { firstStart: isDate(d?.firstStart) ? d.firstStart : null, schedules };
}

export function watchSchedules(uid: string, onData: (set: ScheduleSet) => void, onError: (e: Error) => void) {
  return onSnapshot(schedulesRef(uid), (snap) => onData(scheduleSetFromDoc(snap.data())), onError);
}

export function saveSchedules(uid: string, set: ScheduleSet): Promise<void> {
  return setDoc(schedulesRef(uid), { ...set, updatedAt: serverTimestamp() });
}

// ---- Bills and other income ----

const FREQS = FREQUENCIES.map((f) => f.value) as Frequency[];

function recurrenceFromDoc(d: DocumentData | undefined): Recurrence | null {
  if (!d || !isDate(d.start)) return null;
  const monthDay = d.monthDay === 'first' || d.monthDay === 'last' ? d.monthDay : undefined;
  return { frequency: oneOf(d.frequency, FREQS, 'monthly'), start: d.start, end: isDate(d.end) ? d.end : null, monthDay };
}

/**
 * Bills are saved in `billsById` (keyed by id) so each one, and each paid mark, saves on its own. Budgets saved
 * before then have a `bills` list: it's read until the first bills save writes `billsById`, and left in place after
 * that, so a device still on an older version of the app keeps its bills.
 */
const isMap = (v: unknown): v is Record<string, DocumentData> => !!v && typeof v === 'object' && !Array.isArray(v);
const savedBills = (d: DocumentData | undefined): DocumentData[] =>
  isMap(d?.billsById)
    ? Object.entries(d.billsById)
        .filter(([, b]) => isMap(b))
        .map(([id, b]): DocumentData => ({ ...b, id }))
        .sort((a, b) => (num(a.order, Infinity) - num(b.order, Infinity)) || String(a.id).localeCompare(String(b.id)))
    : arr<DocumentData>(d?.bills);

/** Whether each user's budget already saves bills by id (from the last snapshot). */
const billsMapped = new Map<string, boolean>();

function budgetFromDoc(d: DocumentData | undefined): Budget {
  const bills = savedBills(d).flatMap((b, i): Bill[] => {
    const recurrence = recurrenceFromDoc(b.recurrence);
    if (!recurrence) return [];
    return [{
      id: typeof b.id === 'string' ? b.id : `b${i}`,
      name: typeof b.name === 'string' ? b.name : '',
      amount: num(b.amount),
      recurrence,
      paid: arr<unknown>(b.paid).filter(isDate),
      added: isDate(b.added) ? b.added : undefined,
      autopay: b.autopay === true,
      from: typeof b.from === 'string' && b.from ? b.from : undefined,
      account: b.account === 'bills' || b.account === 'everyday' || b.account === 'card' ? b.account : undefined,
      paidOff: isDate(b.paidOff) ? b.paidOff : undefined,
      unpaid: arr<unknown>(b.unpaid).filter(isDate),
      note: typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 200) : undefined,
      order: typeof b.order === 'number' && Number.isFinite(b.order) ? b.order : undefined,
    }];
  });
  const incomes = arr<DocumentData>(d?.incomes).flatMap((x, i): Income[] => {
    const recurrence = recurrenceFromDoc(x.recurrence);
    if (!recurrence) return [];
    return [{
      id: typeof x.id === 'string' ? x.id : `i${i}`,
      name: typeof x.name === 'string' ? x.name : '',
      amount: num(x.amount),
      recurrence,
      earlyOnHolidays: x.earlyOnHolidays === true,
      dayEarly: x.dayEarly === true,
    }];
  });
  const setAsides = arr<DocumentData>(d?.setAsides).map((x, i): SetAside => ({ id: typeof x.id === 'string' ? x.id : `s${i}`, name: typeof x.name === 'string' ? x.name : '', amount: num(x.amount), account: x.account === 'savings' || x.account === 'everyday' ? x.account : undefined }));
  const dates = arr<DocumentData>(d?.dates).flatMap((x, i): ImportantDate[] => {
    const holiday = HOLIDAYS.find((h) => h.id === x.holiday)?.id;
    if (!holiday && !isDate(x.date)) return [];
    return [{
      id: typeof x.id === 'string' ? x.id : `d${i}`,
      name: typeof x.name === 'string' ? x.name : '',
      kind: oneOf(x.kind, DATE_KINDS.map((k) => k.value), 'other'),
      date: isDate(x.date) ? x.date : undefined,
      yearly: x.yearly !== false,
      holiday,
      amount: typeof x.amount === 'number' && x.amount > 0 ? x.amount : undefined,
    }];
  });
  const h = d?.household as DocumentData | undefined;
  const household: Household | undefined = h
    ? {
        birthYear: typeof h.birthYear === 'number' && h.birthYear > 1900 ? h.birthYear : undefined,
        relationship: RELATIONSHIPS.find((r) => r.value === h.relationship)?.value,
        partnerIncome: h.partnerIncome === true,
        partnerMonthly: typeof h.partnerMonthly === 'number' && h.partnerMonthly > 0 ? Math.round(h.partnerMonthly * 100) / 100 : undefined,
        kids: arr<DocumentData>(h.kids).flatMap((k, i): Kid[] => (isDate(k.birthday) ? [{ id: typeof k.id === 'string' ? k.id : `k${i}`, name: typeof k.name === 'string' ? k.name : '', birthday: k.birthday }] : [])),
        otherDependents: typeof h.otherDependents === 'number' && h.otherDependents > 0 ? Math.round(h.otherDependents) : undefined,
        notes: typeof h.notes === 'string' && h.notes.trim() ? h.notes.slice(0, NOTES_MAX) : undefined,
      }
    : undefined;
  return { bills, incomes, paycheckDayEarly: d?.paycheckDayEarly === true, setAsides, dates, household };
}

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
  const { data, fields } = patchData(rest);
  if (bills) {
    const b = itemsPatch('billsById', withOrder(bills), billsMapped.get(uid) && before ? before.bills : null, ['paid', 'unpaid']);
    Object.assign(data, b.data);
    fields.push(...b.fields);
  }
  return setDoc(budgetRef(uid), data, { mergeFields: fields });
}

// ---- Bank (SimpleFIN) ----

const str = (v: unknown) => (typeof v === 'string' ? v : '');

function bankFromDoc(d: DocumentData | undefined): BankSnapshot | null {
  if (!d) return null;
  const accounts = arr<DocumentData>(d.accounts).map((a): BankAccount => ({
    id: str(a.id),
    name: str(a.name),
    institution: str(a.institution),
    currency: str(a.currency) || 'USD',
    balance: num(a.balance),
    available: typeof a.available === 'number' ? a.available : null,
    balanceDate: num(a.balanceDate),
  }));
  const transactions = arr<DocumentData>(d.transactions).map((t): BankTxn => ({
    id: str(t.id),
    account: str(t.account),
    // Epoch seconds → the date on this device's calendar. A pending charge the bank sent with no date at all is
    // shown as today rather than as 1969-12-31.
    date: num(t.posted) > 0 ? localToday(new Date(num(t.posted) * 1000)) : localToday(),
    amount: num(t.amount),
    description: str(t.description),
    pending: t.pending === true,
  }));
  return { syncedAt: num(d.syncedAt), accounts, transactions: dedupeTxns(transactions, accounts), errors: arr<unknown>(d.errors).filter((e): e is string => typeof e === 'string'), revoked: d.revoked === true };
}

export function watchBank(uid: string, onData: (b: BankSnapshot | null) => void, onError: (e: Error) => void) {
  return onSnapshot(bankSnapshotRef(uid), (snap) => onData(bankFromDoc(snap.data())), onError);
}

export function watchBankPrefs(uid: string, onData: (p: BankPrefs) => void, onError: (e: Error) => void) {
  const strMap = (v: unknown): Record<string, string> =>
    v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1])) : {};
  return onSnapshot(
    bankPrefsRef(uid),
    (snap) => {
      const d = snap.data();
      onData({
        checkingAccount: str(d?.checkingAccount) || null,
        accountRoles: Object.fromEntries(
          Object.entries((d?.accountRoles ?? {}) as Record<string, unknown>).filter((e): e is [string, AccountRole] => ACCOUNT_ROLES.some((r) => r.value === e[1])),
        ),
        byTxn: strMap(d?.byTxn),
        rules: strMap(d?.rules),
        custom: arr<unknown>(d?.custom).filter((c): c is string => typeof c === 'string' && !!c),
        billLinks: Object.fromEntries(
          Object.entries((d?.billLinks ?? {}) as Record<string, DocumentData>).filter(
            (e): e is [string, BillLink] => typeof e[1]?.bill === 'string' && isDate(e[1]?.due),
          ).map(([id, l]) => [id, { bill: l.bill, due: l.due }]),
        ),
        ignoredRecurring: arr<unknown>(d?.ignoredRecurring).filter((c): c is string => typeof c === 'string' && !!c),
        autoSort: d?.autoSort !== false,
        claudeChecked: arr<unknown>(d?.claudeChecked).filter((c): c is string => typeof c === 'string' && !!c),
        autoSorted:
          d?.autoSorted && isDate(d.autoSorted.day)
            ? {
                day: d.autoSorted.day,
                items: arr<DocumentData>(d.autoSorted.items)
                  .filter((x) => typeof x?.keyword === 'string' && typeof x?.category === 'string')
                  .map((x) => ({ keyword: x.keyword, category: x.category, merchant: str(x.merchant), count: num(x.count) })),
              }
            : null,
        itemRules: strMap(d?.itemRules),
        cardPlans: Object.fromEntries(
          Object.entries((d?.cardPlans ?? {}) as Record<string, DocumentData>)
            .filter((e) => e[1] && typeof e[1] === 'object')
            .map(([id, p]) => [
              id,
              {
                ...(Number.isInteger(p.dueDay) && p.dueDay >= 1 && p.dueDay <= 31 ? { dueDay: p.dueDay as number } : {}),
                ...(p.pays === 'statement' || p.pays === 'full' || p.pays === 'fixed' ? { pays: p.pays as 'statement' | 'full' | 'fixed' } : {}),
                ...(typeof p.amount === 'number' && Number.isFinite(p.amount) && p.amount > 0 ? { amount: p.amount as number } : {}),
              },
            ]),
        ),
        budgets: Object.fromEntries(
          Object.entries((d?.budgets ?? {}) as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] > 0),
        ),
      });
    },
    onError,
  );
}

/**
 * Saves only what changed from `before` (the copy the patch was made from): single rules, budgets and links, and
 * single categories added or removed. The morning auto-sort writes to this document too, so saving whole maps from
 * a copy loaded before it ran would undo it.
 */
export function saveBankPrefs(uid: string, patch: Partial<BankPrefs>, before?: BankPrefs): Promise<void> {
  const { data, fields } = patchData(patch, before as unknown as Record<string, unknown> | undefined);
  return setDoc(bankPrefsRef(uid), data, { mergeFields: fields });
}

// ---- Split charges ----

const splitsCol = (uid: string) => collection(db, 'users', uid, 'splits');

function splitFrom(id: string, d: DocumentData): Split | null {
  const parts = arr<DocumentData>(d.parts)
    .filter((p) => typeof p?.category === 'string' && p.category && typeof p.amount === 'number' && p.amount > 0)
    .map((p): SplitPart => ({ category: p.category, amount: p.amount }));
  if (!parts.length || !isDate(d.date)) return null;
  const items = arr<DocumentData>(d.items)
    .filter((x) => typeof x?.name === 'string' && typeof x.amount === 'number' && typeof x.category === 'string')
    .map((x): ReceiptItem => ({ name: x.name, amount: x.amount, category: x.category }));
  return {
    txnId: id,
    date: d.date,
    total: num(d.total),
    description: str(d.description),
    parts,
    source: d.source === 'receipt' ? 'receipt' : 'manual',
    store: str(d.store) || undefined,
    items: items.length ? items : undefined,
    saved: num(d.saved),
  };
}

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

function receiptFrom(id: string, d: DocumentData): LooseReceipt | null {
  if (!isDate(d.date) || !(typeof d.total === 'number' && d.total > 0)) return null;
  return {
    id,
    status: d.status === 'cash' || d.status === 'other' ? d.status : 'waiting',
    store: str(d.store),
    date: d.date,
    total: d.total,
    items: arr<DocumentData>(d.items)
      .filter((x) => typeof x?.name === 'string' && typeof x.amount === 'number' && x.amount > 0 && typeof x.category === 'string')
      .map((x): ReceiptItem => ({ name: x.name, amount: x.amount, category: x.category })),
    paidWith: str(d.paidWith) || undefined,
    saved: num(d.saved),
  };
}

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
