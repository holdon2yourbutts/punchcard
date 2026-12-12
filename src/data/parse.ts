// Reading saved documents into the app's types, checking every field. No Firebase imports: the app (store.ts) and
// the Cloud Functions (bundled through src/engine/serverShared.ts) parse the same way.
import type { Payslips } from '../engine/payslips';
import { DATE_KINDS, HOLIDAYS, type ImportantDate } from '../engine/importantDates';
import { isDate, localToday } from '../engine/dates';
import type { BankAccount, BankPrefs, BankSnapshot, BankTxn, BillLink } from '../engine/bank';
import { dedupeTxns } from '../engine/bank';
import { ACCOUNT_ROLES, type AccountRole } from '../engine/accounts';
import { sortRates, type RateChange } from '../engine/rates';
import { CYCLE_LENGTHS, DEFAULT_CYCLE_LENGTH, resizePattern, type Schedule, type ScheduleDay, type ScheduleSet } from '../engine/schedule';
import type { DayOverride, DayRecord, DayType, LogEntry, Punch } from '../engine/types';
import type { PaycheckDeduction, TaxSettings } from '../engine/taxes';
import { RELATIONSHIPS, NOTES_MAX, type Household, type Kid } from '../engine/household';
import type { LooseReceipt, ReceiptItem, Split, SplitPart } from '../engine/splits';
import { FREQUENCIES, type Bill, type Budget, type Frequency, type Income, type Recurrence, type SetAside } from '../engine/budget';
import { ALERT_TYPES, DEFAULT_NOTIFY_PREFS, type AlertType, type NotifyPrefs } from '../engine/alerts';

/** A saved document's fields, as Firestore hands them over (the same shape as its DocumentData). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DocumentData = { [field: string]: any };

export const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const DAY_TYPES: DayType[] = ['workday', 'dayOff1', 'dayOff2'];

export function dayFromDoc(d: DocumentData): DayRecord {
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

export const DEFAULT_RATES: RateChange[] = [{ from: '2000-01-01', rate: 30 }];

export function ratesFromDoc(d: DocumentData | undefined): RateChange[] {
  const rates = arr<RateChange>(d?.rates).filter((r) => isDate(r.from) && typeof r.rate === 'number');
  if (rates.length) return sortRates(rates);
  if (typeof d?.baseRate === 'number') return [{ from: '2000-01-01', rate: d.baseRate }]; // saved before rate history
  return DEFAULT_RATES;
}

export const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
export const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

/** Tax settings, or null if the user hasn't set them up (take-home pay is hidden until then). */
export function taxFromDoc(d: DocumentData | undefined): TaxSettings | null {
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

export function payslipsFromDoc(d: DocumentData | undefined): Payslips {
  const out: Payslips = {};
  for (const [k, v] of Object.entries(d ?? {})) {
    if (isDate(k) && v && typeof v.gross === 'number') out[k] = { gross: v.gross, net: typeof v.net === 'number' ? v.net : null };
  }
  return out;
}

export function scheduleDayFromDoc(d: DocumentData | undefined): ScheduleDay {
  return d && d.off === false && typeof d.start === 'string' && typeof d.end === 'string' ? { off: false, start: d.start, end: d.end } : { off: true };
}

export function scheduleSetFromDoc(d: DocumentData | undefined): ScheduleSet {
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

const FREQS = FREQUENCIES.map((f) => f.value) as Frequency[];

export function recurrenceFromDoc(d: DocumentData | undefined): Recurrence | null {
  if (!d || !isDate(d.start)) return null;
  const monthDay = d.monthDay === 'first' || d.monthDay === 'last' ? d.monthDay : undefined;
  return { frequency: oneOf(d.frequency, FREQS, 'monthly'), start: d.start, end: isDate(d.end) ? d.end : null, monthDay };
}

/**
 * Bills are saved in `billsById` (keyed by id) so each one, and each paid mark, saves on its own. Budgets saved
 * before then have a `bills` list: it's read until the first bills save writes `billsById`, and left in place after
 * that, so a device still on an older version of the app keeps its bills.
 */
export const isMap = (v: unknown): v is Record<string, DocumentData> => !!v && typeof v === 'object' && !Array.isArray(v);
export const savedBills = (d: DocumentData | undefined): DocumentData[] =>
  isMap(d?.billsById)
    ? Object.entries(d.billsById)
        .filter(([, b]) => isMap(b))
        .map(([id, b]): DocumentData => ({ ...b, id }))
        .sort((a, b) => (num(a.order, Infinity) - num(b.order, Infinity)) || String(a.id).localeCompare(String(b.id)))
    : arr<DocumentData>(d?.bills);

export function budgetFromDoc(d: DocumentData | undefined): Budget {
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
      payees: (() => { const ps = arr<unknown>(b.payees).filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim().toLowerCase()).slice(0, 10); return ps.length ? ps : undefined; })(),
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
      person: typeof x.person === 'string' && x.person ? x.person : undefined,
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

export const str = (v: unknown) => (typeof v === 'string' ? v : '');

export function bankFromDoc(d: DocumentData | undefined, dayOf: (ms: number) => string = (ms) => localToday(new Date(ms))): BankSnapshot | null {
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
    date: dayOf(num(t.posted) > 0 ? num(t.posted) * 1000 : Date.now()),
    amount: num(t.amount),
    description: str(t.description),
    pending: t.pending === true,
  }));
  return { syncedAt: num(d.syncedAt), accounts, transactions: dedupeTxns(transactions, accounts), errors: arr<unknown>(d.errors).filter((e): e is string => typeof e === 'string'), revoked: d.revoked === true };
}

export function splitFrom(id: string, d: DocumentData): Split | null {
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

export function receiptFrom(id: string, d: DocumentData): LooseReceipt | null {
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

/** Bank settings: account roles, category choices, bill links, budgets and card plans. */
export function bankPrefsFromDoc(d: DocumentData | undefined): BankPrefs {
  const strMap = (v: unknown): Record<string, string> =>
    v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1])) : {};
  return {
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
  };
}

/** Notification settings (Settings → Notifications): kinds turned off, quiet hours and the phone's time zone. */
export function notifyPrefsFromDoc(d: DocumentData | undefined): NotifyPrefs {
  const hour = (v: unknown, fallback: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 23 ? (v as number) : fallback);
  const zone = (v: unknown) => {
    if (typeof v !== 'string' || !v) return DEFAULT_NOTIFY_PREFS.timeZone;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: v });
      return v;
    } catch {
      return DEFAULT_NOTIFY_PREFS.timeZone;
    }
  };
  return {
    off: arr<unknown>(d?.off).filter((t): t is AlertType => ALERT_TYPES.some((x) => x.type === t)),
    quietStart: hour(d?.quietStart, DEFAULT_NOTIFY_PREFS.quietStart),
    quietEnd: hour(d?.quietEnd, DEFAULT_NOTIFY_PREFS.quietEnd),
    timeZone: zone(d?.timeZone),
  };
}
