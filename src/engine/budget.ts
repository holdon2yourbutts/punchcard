// Bills and other income (VA disability, a side job…): what repeats when, and how it lines up with paydays.
import type { ImportantDate } from './importantDates';
import type { Household } from './household';
import { addDays, dayDiff, daysInMonth, parseDate, ymd } from './dates';
import { isBusinessDay, scheduledPayDate, type PayPeriod } from './payPeriod';

export type Frequency = 'once' | 'weekly' | 'biweekly' | 'monthly' | 'yearly';

export const FREQUENCIES: { value: Frequency; label: string }[] = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'once', label: 'One time' },
];

export interface Recurrence {
  frequency: Frequency;
  /** First date. Monthly repeats on this day of the month (the last day in shorter months). */
  start: string;
  /** Last date it can fall on, inclusive; null = no end. */
  end: string | null;
  /** Monthly only: always the 1st, or always the last day, instead of the first date's day. */
  monthDay?: 'first' | 'last';
}

export interface Bill {
  id: string;
  name: string;
  amount: number;
  recurrence: Recurrence;
  /** Due dates (as scheduled) marked paid. */
  paid: string[];
  /** When it was added: earlier due dates never show as overdue. */
  added?: string;
  /** Paid automatically: counts as paid from its due date on, without ticking it. */
  autopay?: boolean;
  /** Which money pays it: 'check1' (paid ~the 5th), 'check2' (~the 20th), or an Income's id. Unset = not assigned. */
  from?: string;
  /** Which account it comes out of. Unset = the Bills account when there is one, else Everyday. */
  account?: 'bills' | 'everyday' | 'card';
  /** Paid off on this date (the last payment): no more due dates after it, and it's out of the monthly costs. */
  paidOff?: string;
  /** What it's for, in a few words (a scanned bill fills it in: "ER visit Nov 3"). No account numbers. */
  note?: string;
  /** Due dates they marked as not paid (an autopay that didn't go through, a bill that's late): still owed, whatever autopay says. */
  unpaid?: string[];
  /** Where it sits in the list (bills are saved by id, which has no order). Set when it's first saved. */
  order?: number;
  /**
   * Who gets paid: merchant words, like category rules ("bilt", "flex", "geico"). Any charge with all of one's words
   * pays this bill, whatever the amount; several add up (rent paid back in installments).
   */
  payees?: string[];
}

/**
 * The bills to save from a page edited since `base` was loaded, now that `current` is the latest saved copy (another
 * device may have saved since):
 * - bills edited on the page (`same` says they differ from `base`) take the page's version, with the latest paid marks;
 * - bills not touched on the page keep the latest saved version, or stay gone if another device removed them;
 * - bills removed on the page go, and bills another device added stay.
 */
export function rebaseBills(base: Bill[], draft: Bill[], current: Bill[], same: (a: Bill, b: Bill) => boolean): Bill[] {
  const was = new Map(base.map((b) => [b.id, b]));
  const now = new Map(current.map((b) => [b.id, b]));
  const out: Bill[] = [];
  for (const b of draft) {
    const before = was.get(b.id);
    const latest = now.get(b.id);
    if (!before) out.push(b); // added on the page
    else if (same(before, b)) { if (latest) out.push(latest); } // untouched here
    else out.push(latest ? { ...b, paid: latest.paid, unpaid: latest.unpaid } : b); // edited here
  }
  const onPage = new Set(draft.map((b) => b.id));
  for (const b of current) if (!onPage.has(b.id) && !was.has(b.id)) out.push(b); // added elsewhere
  return out;
}

/** Bills still running: not paid off, and not past their end date. Paid-off bills stay saved for history. */
export const activeBills = (bills: Bill[], today: string) =>
  bills.filter((b) => !(b.paidOff && b.paidOff <= today) && !(b.recurrence.end && b.recurrence.end < today));

/** Money put aside every month before it's free to spend or invest: savings, a custodial account, groceries… */
export interface SetAside {
  id: string;
  name: string;
  /** Per month. */
  amount: number;
  /** Where it's kept. Unset = Savings when there's a savings account, else it stays in Everyday. */
  account?: 'savings' | 'everyday';
}

export interface Income {
  id: string;
  name: string;
  /** What actually arrives (after any withholding). */
  amount: number;
  recurrence: Recurrence;
  /** Paid the business day before when the date is a weekend or bank holiday (how VA and Social Security pay). */
  earlyOnHolidays: boolean;
  /** The bank posts the deposit a business day early (earlier still across a weekend or holiday). */
  dayEarly?: boolean;
  /** Whose income it is (their uid); unset = the household owner's. */
  person?: string;
}

export interface Budget {
  bills: Bill[];
  incomes: Income[];
  /** The bank posts paychecks a business day before payday. */
  paycheckDayEarly?: boolean;
  setAsides?: SetAside[];
  /** Birthdays, anniversaries and holidays they plan spending around. */
  dates?: ImportantDate[];
  /** Personal info: who's in the household (src/engine/household.ts). */
  household?: Household;
}

export const EMPTY_BUDGET: Budget = { bills: [], incomes: [] };

/** How an arrival date moves: to the business day before a weekend/holiday, and/or a day early at the bank. */
export interface DateShift {
  earlyOnHolidays?: boolean;
  dayEarly?: boolean;
}

/** One time something falls due or arrives. `due` is the scheduled date; `date` can be earlier for income paid early. */
export interface Occurrence {
  due: string;
  date: string;
}

const STEP: Partial<Record<Frequency, number>> = { weekly: 7, biweekly: 14 };

/** The scheduled dates from `from` to `to`, inclusive (before any holiday shift). */
function scheduledDates(r: Recurrence, from: string, to: string): string[] {
  const last = r.end && r.end < to ? r.end : to;
  const first = r.start > from ? r.start : from;
  if (first > last) return [];
  const out: string[] = [];
  const step = STEP[r.frequency];
  if (r.frequency === 'once') {
    out.push(r.start);
  } else if (step) {
    const skip = Math.max(0, Math.ceil(dayDiff(r.start, first) / step));
    for (let d = addDays(r.start, skip * step); d <= last; d = addDays(d, step)) out.push(d);
  } else {
    const [, sm, sd] = parseDate(r.start);
    let [y, m] = parseDate(first);
    if (r.frequency === 'yearly') m = sm;
    for (;;) {
      const dim = daysInMonth(y, m);
      const day = r.frequency === 'monthly' && r.monthDay === 'first' ? 1 : r.frequency === 'monthly' && r.monthDay === 'last' ? dim : Math.min(sd, dim);
      const d = ymd(y, m, day);
      if (d > last) break;
      if (d >= first && d >= r.start) out.push(d);
      if (r.frequency === 'yearly') y++;
      else [y, m] = m === 12 ? [y + 1, 1] : [y, m + 1];
    }
  }
  return out.filter((d) => d >= first && d <= last);
}

const businessDayOnOrBefore = (date: string) => {
  let d = date;
  while (!isBusinessDay(d)) d = addDays(d, -1);
  return d;
};

/** The business day before `date`: when a bank posts a deposit "a day early" (Monday's comes Friday). */
export const businessDayBefore = (date: string) => businessDayOnOrBefore(addDays(date, -1));

/**
 * When money actually arrives. With earlyOnHolidays, a date on a weekend or holiday comes the business day before.
 * With dayEarly, the bank posts it a business day early (the 5th on the 4th, or the 3rd or 2nd if the 4th is a
 * weekend or holiday), but not on top of a holiday move: a payment already early because of a holiday (Jan 1 → Dec 31)
 * arrives then.
 */
export function arrivalDate(due: string, shift: DateShift = {}): string {
  if (shift.earlyOnHolidays && !isBusinessDay(due)) return businessDayOnOrBefore(due);
  return shift.dayEarly ? businessDayBefore(due) : due;
}

/** When a paycheck reaches the bank: payroll's pay date, or a business day early if the bank does that. */
export const paycheckArrival = (period: PayPeriod, dayEarly = false): string =>
  arrivalDate(scheduledPayDate(period), { earlyOnHolidays: true, dayEarly });

const asShift = (s: boolean | DateShift): DateShift => (typeof s === 'boolean' ? { earlyOnHolidays: s } : s);

/** Occurrences whose actual date falls from `from` to `to`, inclusive, in date order. */
export function occurrences(r: Recurrence, from: string, to: string, shift: boolean | DateShift = {}): Occurrence[] {
  const s = asShift(shift);
  // An early payment can land a few days before its scheduled date, so look a little past `to`.
  const dues = scheduledDates(r, from, s.earlyOnHolidays || s.dayEarly ? addDays(to, 10) : to);
  return dues.map((due) => ({ due, date: arrivalDate(due, s) })).filter((o) => o.date >= from && o.date <= to);
}

/** The next occurrence on or after `from`, if any (looks ahead up to two years). */
export function nextOccurrence(r: Recurrence, from: string, shift: boolean | DateShift = {}): Occurrence | null {
  return occurrences(r, from, addDays(from, 731), shift)[0] ?? null;
}

/** About how much per month, for totals. */
export function monthlyAmount(amount: number, f: Frequency): number {
  switch (f) {
    case 'weekly': return (amount * 52) / 12;
    case 'biweekly': return (amount * 26) / 12;
    case 'yearly': return amount / 12;
    case 'once': return 0;
    default: return amount;
  }
}

export interface BillDue {
  bill: Bill;
  due: string;
  paid: boolean;
  /** Paid by autopay (its due date has come), not ticked by hand. */
  auto?: boolean;
  /** They marked this due date as not paid. */
  unpaid?: boolean;
}

export interface IncomeDue {
  income: Income;
  date: string;
  due: string;
}

/** Due dates from `from` to `to`. With `today`, autopay bills count as paid once their due date has come. */
export const billsDue = (bills: Bill[], from: string, to: string, today?: string): BillDue[] =>
  bills
    .flatMap((bill) =>
      occurrences(bill.recurrence, from, to).map((o): BillDue => {
        const marked = !!bill.unpaid?.includes(o.due);
        const ticked = !marked && bill.paid.includes(o.due);
        const auto = !ticked && !marked && !!bill.autopay && !!today && o.due <= today;
        return { bill, due: o.due, paid: ticked || auto, ...(auto ? { auto } : {}), ...(marked ? { unpaid: true } : {}) };
      }),
    )
    .sort((a, b) => a.due.localeCompare(b.due) || a.bill.name.localeCompare(b.bill.name));

export const incomeDue = (incomes: Income[], from: string, to: string): IncomeDue[] =>
  incomes
    .flatMap((income) => occurrences(income.recurrence, from, to, income).map((o) => ({ income, ...o })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.income.name.localeCompare(b.income.name));

/** Mark or unmark one due date of a bill as paid. Marking it paid clears a "not paid" mark. */
export function setPaid(budget: Budget, billId: string, due: string, paid: boolean): Budget {
  return {
    ...budget,
    bills: budget.bills.map((b) =>
      b.id !== billId
        ? b
        : { ...b, paid: paid ? [...new Set([...b.paid, due])].sort() : b.paid.filter((d) => d !== due), ...(paid && b.unpaid ? { unpaid: b.unpaid.filter((d) => d !== due) } : {}) },
    ),
  };
}

/** Mark one due date of a bill as not paid (it stays owed, even on autopay), or clear that mark. */
export function setUnpaid(budget: Budget, billId: string, due: string, unpaid: boolean): Budget {
  return {
    ...budget,
    bills: budget.bills.map((b) =>
      b.id !== billId
        ? b
        : unpaid
          ? { ...b, paid: b.paid.filter((d) => d !== due), unpaid: [...new Set([...(b.unpaid ?? []), due])].sort() }
          : { ...b, unpaid: (b.unpaid ?? []).filter((d) => d !== due) },
    ),
  };
}

/** Days an autopay bill gets to show up at the bank before it looks missed. */
export const AUTOPAY_GRACE = 3;

/**
 * An autopay bill that should have come out by now but no charge for it showed up at the bank: it may not have gone
 * through. Only with a bank connection (`cleared` says which due dates matched a charge), and only for the last 40
 * days, which the bank history covers.
 */
export const notSeen = (b: BillDue, cleared: boolean, today: string) =>
  !!b.auto && !cleared && b.due < addDays(today, -AUTOPAY_GRACE) && b.due >= addDays(today, -40) && !(b.bill.added && b.due < b.bill.added);

// ---- Cash flow by month ----

/** How far back unpaid bills still show as overdue. */
export const OVERDUE_DAYS = 31;

export interface FlowRow {
  key: string;
  date: string;
  label: string;
  amount: number;
  /** transfer: money to move to the Bills and Savings accounts when a paycheck lands (added by the app, not stored). */
  kind: 'paycheck' | 'income' | 'bill' | 'transfer';
  bill?: BillDue;
}

export interface FlowGroup {
  /** First day of the month, YYYY-MM-01. */
  month: string;
  title: string;
  rows: FlowRow[];
}

export interface CheckAmount {
  payDate: string;
  amount: number;
  label: string;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The month `offset` months after today's (0 = this month), as [year, month]. */
export function monthAfter(today: string, offset: number): [number, number] {
  const [ty, tm] = parseDate(today);
  return [ty + Math.floor((tm - 1 + offset) / 12), ((((tm - 1 + offset) % 12) + 12) % 12) + 1];
}

/** "Rest of December" for this month, "January 2027" for a later one (the year only when it differs). */
export function monthTitle(today: string, offset: number): string {
  const [y, m] = monthAfter(today, offset);
  const name = MONTH_NAMES[m - 1] + (y !== parseDate(today)[0] ? ` ${y}` : '');
  return offset === 0 ? `Rest of ${name}` : name;
}

/**
 * One calendar month of paychecks, other income and bills, `offset` months after today's: the rest of this month
 * (with unpaid bills from the last month as overdue), or a later month whole. A bill counts against the income of the
 * month it's due in, so January's rent comes out of January's money even when it's due before January's first paycheck.
 */
export function cashFlowMonth(today: string, checks: CheckAmount[], budget: Budget, offset = 0): FlowGroup {
  const [y, m] = monthAfter(today, offset);
  const from = offset === 0 ? today : ymd(y, m, 1);
  const to = ymd(y, m, daysInMonth(y, m));
  const billsFrom = offset === 0 ? addDays(today, -OVERDUE_DAYS) : from;
  const rows: FlowRow[] = [
    ...checks.filter((c) => c.payDate >= from && c.payDate <= to).map((c): FlowRow => ({ key: `pay${c.payDate}`, date: c.payDate, label: c.label, amount: c.amount, kind: 'paycheck' })),
    ...incomeDue(budget.incomes, from, to).map((x): FlowRow => ({ key: `i${x.income.id}${x.due}`, date: x.date, label: x.income.name, amount: x.income.amount, kind: 'income' })),
    ...billsDue(budget.bills, billsFrom, to, today)
      .filter((b) => b.due >= from || (!b.paid && (!b.bill.added || b.due >= b.bill.added))) // before `from`: only overdue ones
      .map((b): FlowRow => ({ key: `b${b.bill.id}${b.due}`, date: b.due, label: b.bill.name, amount: b.bill.amount, kind: 'bill', bill: b })),
  ].sort((a, b) => a.date.localeCompare(b.date) || Number(a.kind === 'bill') - Number(b.kind === 'bill'));
  return { month: ymd(y, m, 1), title: monthTitle(today, offset), rows };
}

/** Several months of cashFlowMonth, starting with this one; months with nothing in them are left out. */
export function cashFlow(today: string, checks: CheckAmount[], budget: Budget, months = 3): FlowGroup[] {
  return Array.from({ length: months }, (_, k) => cashFlowMonth(today, checks, budget, k)).filter((g) => g.rows.length);
}

// ---- This month's income ----

export interface MonthIncome {
  /** Paychecks and other income arriving this month. */
  total: number;
  /** Arrived before today. */
  received: number;
  /** Today or later. */
  upcoming: number;
  paychecks: number;
  paycheckCount: number;
  other: number;
  /** Bills due this month, paid or not. */
  bills: number;
}

/** Everything paid to you in the calendar month of `today` (paychecks by pay date), against the month's bills. */
export function monthIncome(today: string, checks: CheckAmount[], budget: Budget): MonthIncome {
  const [y, m] = parseDate(today);
  const first = ymd(y, m, 1);
  const last = ymd(y, m, daysInMonth(y, m));
  const items = [
    ...checks.filter((c) => c.payDate >= first && c.payDate <= last).map((c) => ({ date: c.payDate, amount: c.amount, paycheck: true })),
    ...incomeDue(budget.incomes, first, last).map((x) => ({ date: x.date, amount: x.income.amount, paycheck: false })),
  ];
  const sum = (xs: { amount: number }[]) => Math.round(xs.reduce((s, x) => s + x.amount, 0) * 100) / 100;
  const paychecks = items.filter((i) => i.paycheck);
  return {
    total: sum(items),
    received: sum(items.filter((i) => i.date < today)),
    upcoming: sum(items.filter((i) => i.date >= today)),
    paychecks: sum(paychecks),
    paycheckCount: paychecks.length,
    other: sum(items.filter((i) => !i.paycheck)),
    bills: sum(billsDue(budget.bills, first, last).map((b) => ({ amount: b.bill.amount }))),
  };
}

// ---- Funding plan: which money pays which bills ----

/** The two paychecks a month, as funding sources: the 16th–end period paid ~the 5th, and the 1st–15th paid ~the 20th. */
export const CHECK_SOURCES = [
  { value: 'check1', label: 'Paycheck around the 5th' },
  { value: 'check2', label: 'Paycheck around the 20th' },
] as const;

export interface PlanLine {
  id: string;
  name: string;
  /** Per month. */
  amount: number;
}

export interface Bucket {
  /** 'check1', 'check2', or an Income's id. */
  source: string;
  label: string;
  /** What it brings in a month, at base pay (no overtime). */
  income: number;
  bills: PlanLine[];
  billTotal: number;
  /** income − billTotal; negative means its bills need other money. */
  left: number;
}

export interface MonthPlan {
  buckets: Bucket[];
  /** Bills not assigned to any source (or to an income that was removed). */
  unassigned: PlanLine[];
  /** Both paychecks at base pay, plus other income. */
  baseIncome: number;
  bills: number;
  setAsides: PlanLine[];
  setAsideTotal: number;
  /** baseIncome − bills − set-asides: free to spend or invest every month, without counting on overtime. */
  free: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const total = (xs: { amount: number }[]) => r2(xs.reduce((s, x) => s + x.amount, 0));

/**
 * A steady month: each paycheck at base pay (`base.check1`, `base.check2`: take-home, or gross with take-home off) and
 * each other income, against the bills assigned to it, all as monthly amounts (a yearly bill counts 1/12 a month).
 */
export function monthPlan(budget: Budget, base: { check1: number; check2: number }): MonthPlan {
  const line = (b: Bill): PlanLine => ({ id: b.id, name: b.name, amount: r2(monthlyAmount(b.amount, b.recurrence.frequency)) });
  const sources = [
    ...CHECK_SOURCES.map((c) => ({ source: c.value as string, label: c.label, income: r2(base[c.value]) })),
    ...budget.incomes.map((i) => ({ source: i.id, label: i.name || 'Income', income: r2(monthlyAmount(i.amount, i.recurrence.frequency)) })),
  ];
  const ids = new Set(sources.map((s) => s.source));
  const buckets = sources.map((s): Bucket => {
    const bills = budget.bills.filter((b) => b.from === s.source).map(line).filter((l) => l.amount > 0);
    const billTotal = total(bills);
    return { ...s, bills, billTotal, left: r2(s.income - billTotal) };
  });
  const unassigned = budget.bills.filter((b) => !b.from || !ids.has(b.from)).map(line).filter((l) => l.amount > 0);
  const setAsides = (budget.setAsides ?? []).filter((x) => x.amount > 0).map((x) => ({ id: x.id, name: x.name, amount: r2(x.amount) }));
  const baseIncome = total(sources.map((s) => ({ amount: s.income })));
  const bills = r2(total(buckets.map((b) => ({ amount: b.billTotal }))) + total(unassigned));
  const setAsideTotal = total(setAsides);
  return { buckets, unassigned, baseIncome, bills, setAsides, setAsideTotal, free: r2(baseIncome - bills - setAsideTotal) };
}
