// What each bank account is for: Everyday (paychecks land, spending and safe to spend), Bills (bills come out of it,
// filled from each paycheck), Savings (set-asides go there), Credit card (spending, paid off from Everyday) or Ignore.
// From the roles come the transfer plan for each paycheck and whether the Bills account will cover what's due.
import type { BankAccount, BankTxn } from './bank';
import { CHECK_SOURCES, monthlyAmount, type Bill, type Budget, type FlowRow, type SetAside } from './budget';
import { addDays, dayDiff, daysInMonth, parseDate, ymd } from './dates';

export type AccountRole = 'everyday' | 'bills' | 'savings' | 'card' | 'ignore';

export const ACCOUNT_ROLES: { value: AccountRole; label: string; hint: string }[] = [
  { value: 'everyday', label: 'Everyday', hint: 'Paychecks land here; day-to-day spending. Free until payday comes from it.' },
  { value: 'bills', label: 'Bills', hint: 'Bills come out of it. Each paycheck moves in what its bills need.' },
  { value: 'savings', label: 'Savings', hint: 'Set-asides go here from each paycheck.' },
  { value: 'card', label: 'Credit card', hint: 'Purchases count as spending; what you owe comes off Free until payday.' },
  { value: 'ignore', label: 'Ignore', hint: "Left out everywhere: someone else's account, an old one." },
];

export const roleLabel = (r: AccountRole) => ACCOUNT_ROLES.find((x) => x.value === r)?.label ?? r;

/** Where a bill is paid from. */
export type BillAccount = 'bills' | 'everyday' | 'card';
/** Where a set-aside is kept. */
export type SetAsideAccount = 'savings' | 'everyday';

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Each account's role. Accounts not given one count as Everyday when they were the old "checking" pick, otherwise
 * they have none: their transactions still count, their balance isn't used.
 */
export function accountRoles(prefs: { accountRoles?: Record<string, AccountRole>; checkingAccount: string | null }, accounts: BankAccount[]): Map<string, AccountRole | null> {
  const set = prefs.accountRoles ?? {};
  const anySet = Object.keys(set).length > 0;
  return new Map(accounts.map((a) => [a.id, set[a.id] ?? (!anySet && a.id === prefs.checkingAccount ? 'everyday' : null)]));
}

export const withRole = (roles: Map<string, AccountRole | null>, accounts: BankAccount[], role: AccountRole) => accounts.filter((a) => roles.get(a.id) === role);

/** What's usable in the accounts: the lower of balance and available, since a pending charge can be in only one. */
export const usable = (accounts: BankAccount[]) => r2(accounts.reduce((s, a) => s + Math.min(a.balance, a.available ?? a.balance), 0));

/** What's owed on credit cards (cards report what you owe as a negative balance; some banks as positive). */
export const owedOnCards = (cards: BankAccount[]) => r2(cards.reduce((s, a) => s + Math.abs(a.balance), 0));

/** How they pay a card: its payment due day, and what they pay each time. Saved in bank prefs by account id. */
export interface CardPlan {
  /** Day of the month the payment is due (1–31; later days fall on the month's last day). */
  dueDay?: number;
  /** statement: the statement balance (the default); full: everything owed; fixed: a set amount. */
  pays?: 'statement' | 'full' | 'fixed';
  /** For 'fixed'. */
  amount?: number;
}

/** A card's next payment. */
export interface CardDue {
  id: string;
  name: string;
  /** Everything owed now. */
  owed: number;
  /** When the next payment is due; null when no due day is set. */
  due: string | null;
  /** Estimated statement balance still to pay, when a due day is set. */
  statement: number | null;
  pays: NonNullable<CardPlan['pays']>;
  /** What the next payment will be. */
  amount: number;
  /** Due before the next paycheck lands (or no due day set): comes off what's free until payday. */
  beforePayday: boolean;
}

/** Days from the statement closing to the payment due date (card issuers give at least 21; most about 25). */
export const STATEMENT_DAYS = 25;

/** The next time a monthly due day comes, today included. */
export function nextDueDate(dueDay: number, today: string): string {
  const [y, m] = parseDate(today);
  const on = (yy: number, mm: number) => ymd(yy, mm, Math.min(dueDay, daysInMonth(yy, mm)));
  const here = on(y, m);
  return here >= today ? here : m === 12 ? on(y + 1, 1) : on(y, m + 1);
}

/**
 * Each card's next payment. The statement balance is estimated as what's owed now less purchases since the
 * statement closed (about 25 days before the due date): those go on the next bill. Without a due day, the whole
 * balance counts as due now, as before.
 */
export function cardDues(cards: BankAccount[], plans: Record<string, CardPlan>, txns: BankTxn[], today: string, payday: string): CardDue[] {
  return cards.map((a) => {
    const plan = plans[a.id] ?? {};
    const owed = r2(Math.abs(a.balance));
    const pays = plan.pays ?? 'statement';
    if (!plan.dueDay) return { id: a.id, name: a.name, owed, due: null, statement: null, pays, amount: pays === 'fixed' && plan.amount ? r2(Math.min(plan.amount, owed)) : owed, beforePayday: true };
    const due = nextDueDate(plan.dueDay, today);
    const closed = addDays(due, -STATEMENT_DAYS);
    const since = txns.filter((t) => t.account === a.id && t.amount < 0 && t.date > closed).reduce((s, t) => s - t.amount, 0);
    const statement = r2(Math.max(0, owed - since));
    const amount = pays === 'full' ? owed : pays === 'fixed' ? r2(Math.min(plan.amount ?? 0, owed)) : statement;
    return { id: a.id, name: a.name, owed, due, statement, pays, amount, beforePayday: due < payday };
  });
}

/** What comes off what's free until payday for cards: payments due before it. */
export const cardsDueBeforePayday = (dues: CardDue[]) => r2(dues.filter((d) => d.beforePayday).reduce((s, d) => s + d.amount, 0));

export const billAccount = (bill: Bill, hasBillsAccount: boolean): BillAccount => bill.account ?? (hasBillsAccount ? 'bills' : 'everyday');
export const setAsideAccount = (x: SetAside, hasSavings: boolean): SetAsideAccount => x.account ?? (hasSavings ? 'savings' : 'everyday');

/** Days apart the two sides of a transfer can post. */
const TRANSFER_DAYS = 3;

/**
 * Money moving between your own accounts: an amount leaving one account and the same amount arriving in another
 * within a few days. Both sides are left out of spending, income and bill matching. Each transaction pairs once.
 */
export function ownTransfers(txns: BankTxn[]): Set<string> {
  const ins = txns.filter((t) => t.amount > 0);
  const used = new Set<string>();
  for (const out of txns) {
    if (out.amount >= 0) continue;
    const match = ins
      .filter((t) => !used.has(t.id) && t.account !== out.account && Math.abs(t.amount + out.amount) < 0.005 && Math.abs(dayDiff(out.date, t.date)) <= TRANSFER_DAYS)
      .sort((a, b) => Math.abs(dayDiff(out.date, a.date)) - Math.abs(dayDiff(out.date, b.date)))[0];
    if (match) {
      used.add(match.id);
      used.add(out.id);
    }
  }
  return used;
}

/**
 * The paycheck a bill's money comes from: the one it's assigned to, or with none, the last check landing before it's
 * due (due the 1st–4th: the previous month's 20th check; the 5th–19th: the 5th check; the 20th on: the 20th check). An
 * income id when another income pays it.
 */
export function fundingSource(bill: Bill, incomeIds: Set<string>): string {
  if (bill.from && (bill.from === 'check1' || bill.from === 'check2' || incomeIds.has(bill.from))) return bill.from;
  const day = bill.recurrence.monthDay === 'first' ? 1 : bill.recurrence.monthDay === 'last' ? 31 : parseDate(bill.recurrence.start)[2];
  return day >= 5 && day < 20 ? 'check1' : 'check2';
}

export interface PlanItem {
  id: string;
  name: string;
  /** Per month (a yearly bill counts 1/12, so the money is there when it comes due). */
  amount: number;
}

export interface Transfer {
  /** 'check1', 'check2' or an Income's id. */
  source: string;
  label: string;
  toBills: number;
  bills: PlanItem[];
  toSavings: number;
  savings: PlanItem[];
  total: number;
}

export interface TransferPlan {
  transfers: Transfer[];
  hasBills: boolean;
  hasSavings: boolean;
}

/**
 * What to move out of each paycheck (and each other income that pays bills): its bills that come out of the Bills
 * account, as monthly amounts, and half of each set-aside kept in Savings. Null when there's no Bills or Savings
 * account to move money to.
 */
export function transferPlan(budget: Budget, hasBills: boolean, hasSavings: boolean): TransferPlan | null {
  if (!hasBills && !hasSavings) return null;
  const incomeIds = new Set(budget.incomes.map((i) => i.id));
  const sources = [...CHECK_SOURCES.map((c) => ({ source: c.value as string, label: c.label as string })), ...budget.incomes.map((i) => ({ source: i.id, label: i.name || 'Income' }))];
  const billItems = hasBills
    ? budget.bills
        .filter((b) => billAccount(b, true) === 'bills')
        .map((b) => ({ source: fundingSource(b, incomeIds), item: { id: b.id, name: b.name, amount: r2(monthlyAmount(b.amount, b.recurrence.frequency)) } }))
        .filter((x) => x.item.amount > 0)
    : [];
  const kept = hasSavings ? (budget.setAsides ?? []).filter((x) => x.amount > 0 && setAsideAccount(x, true) === 'savings') : [];
  const transfers = sources
    .map((s): Transfer => {
      const bills = billItems.filter((x) => x.source === s.source).map((x) => x.item);
      const savings = s.source === 'check1' || s.source === 'check2' ? kept.map((x) => ({ id: x.id, name: x.name, amount: r2(x.amount / 2) })) : [];
      const toBills = r2(bills.reduce((t, x) => t + x.amount, 0));
      const toSavings = r2(savings.reduce((t, x) => t + x.amount, 0));
      return { ...s, bills, toBills, savings, toSavings, total: r2(toBills + toSavings) };
    })
    .filter((t) => t.total > 0 || t.source === 'check1' || t.source === 'check2');
  return { transfers, hasBills, hasSavings };
}

export interface DueBill {
  name: string;
  date: string;
  amount: number;
}

export interface BillsCoverage {
  balance: number;
  /** When the next paycheck lands. */
  until: string;
  /** Unpaid bills from the Bills account due before then (overdue ones included). */
  due: DueBill[];
  dueTotal: number;
  /** What to move in now to cover them; 0 when covered. */
  short: number;
  /** What's left after them. */
  spare: number;
}

/** Whether the Bills account holds enough for its bills due before the next paycheck. */
export function billsCoverage(balance: number, due: DueBill[], until: string): BillsCoverage {
  const dueTotal = r2(due.reduce((s, b) => s + b.amount, 0));
  return { balance, until, due, dueTotal, short: r2(Math.max(0, dueTotal - balance)), spare: r2(Math.max(0, balance - dueTotal)) };
}

/** Where the money in a row comes from, as the transfer plan names it: 'check1' (~the 5th), 'check2' (~the 20th) or an income id. */
const sourceOf = (r: FlowRow) => (r.kind === 'paycheck' ? (parseDate(r.date)[2] < 12 ? 'check1' : 'check2') : r.kind === 'income' ? r.key.slice(1, -10) : null);

/** "Move to Bills & Savings": a row after each paycheck or income with money to move. */
export function transferRows(rows: FlowRow[], plan: TransferPlan | null): FlowRow[] {
  if (!plan) return rows;
  return rows.flatMap((r) => {
    const t = plan.transfers.find((x) => x.source === sourceOf(r));
    if (!t || t.total <= 0) return [r];
    const to = [t.toBills > 0 && 'Bills', t.toSavings > 0 && 'Savings'].filter(Boolean).join(' & ');
    return [r, { key: `move${r.key}`, date: r.date, label: `Move to ${to}`, amount: t.total, kind: 'transfer' as const }];
  });
}
