// Budgeting on top of the bank data: monthly limits per spending category, and how much is safe to spend before
// the next paycheck once bills and the rest of those budgets are held back.
import { NOT_SPENDING, type Spending } from './bank';
import { addDays, dayDiff, daysInMonth, parseDate, ymd } from './dates';

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Monthly limits by category. */
export type Budgets = Record<string, number>;

/** Pacing is too noisy in the first days of a month (one grocery run looks like a trend). */
export const PACE_FROM_DAY = 7;

export interface CategoryBudget {
  category: string;
  spent: number;
  count: number;
  /** The monthly limit, or null when the category has none. */
  limit: number | null;
  /** limit − spent (negative when over), or null. */
  left: number | null;
  /** Where the month ends at this rate, once there's enough of the month to say. Null before PACE_FROM_DAY. */
  projected: number | null;
}

export interface BudgetStatus {
  rows: CategoryBudget[];
  /** All spending this month. */
  spent: number;
  /** Sum of the limits. */
  budgeted: number;
  /** What's still unspent across the budgeted categories (overspending in one doesn't eat another's). */
  left: number;
}

/**
 * This month's spending against the budgets: every category with spending or a limit, in `order` (categories not
 * in it go last). `today` is the last day counted.
 */
export function budgetStatus(s: Spending, budgets: Budgets, today: string, order: string[] = []): BudgetStatus {
  const [y, m, d] = parseDate(today);
  const days = daysInMonth(y, m);
  const limits = Object.entries(budgets).filter(([c, v]) => v > 0 && c !== NOT_SPENDING);
  const cats = [...new Set([...s.byCategory.map((c) => c.category), ...limits.map(([c]) => c)])];
  const rank = (c: string) => order.indexOf(c) + 1 || 999;
  const rows = cats
    .map((category): CategoryBudget => {
      const got = s.byCategory.find((c) => c.category === category);
      const spent = got?.amount ?? 0;
      const limit = budgets[category] > 0 ? budgets[category] : null;
      return {
        category,
        spent,
        count: got?.count ?? 0,
        limit,
        left: limit === null ? null : r2(limit - spent),
        projected: d >= PACE_FROM_DAY ? r2((spent / d) * days) : null,
      };
    })
    .sort((a, b) => rank(a.category) - rank(b.category));
  return {
    rows,
    spent: s.total,
    budgeted: r2(limits.reduce((t, [, v]) => t + v, 0)),
    left: r2(rows.reduce((t, r) => t + Math.max(0, r.left ?? 0), 0)),
  };
}

/** True when a budgeted category is on pace to go over (but isn't over yet). */
export const onPaceOver = (r: CategoryBudget) => r.limit !== null && r.left !== null && r.left >= 0 && r.projected !== null && r.projected > r.limit * 1.05;

export interface Upcoming {
  name: string;
  date: string;
  amount: number;
}

export interface SafeToSpend {
  /** What's free to spend until payday. Can be negative. */
  amount: number;
  /** The checking balance it starts from. */
  balance: number;
  /** Owed on credit cards, paid from checking. */
  owed: number;
  /** When the next paycheck lands; the window runs today through the day before. */
  payday: string;
  /** Days in the window (at least 1). */
  days: number;
  /** amount / days, never below 0. */
  perDay: number;
  /** Bills still to pay before payday, including overdue ones. */
  bills: Upcoming[];
  billTotal: number;
  /** Other income landing before payday. */
  income: Upcoming[];
  incomeTotal: number;
  /** The share of budgets held back for the days until payday. */
  held: number;
}

/**
 * Checking balance, less what's owed on cards, less unpaid bills due before payday, plus other income landing before then, less what the
 * budgets still need for those days. Budget left this month is spread evenly over the rest of the month; when the
 * window runs into next month, that part holds back the full budgets for those days.
 */
export function safeToSpend(input: {
  balance: number;
  /** Owed on credit cards. */
  owed?: number;
  today: string;
  payday: string;
  bills: Upcoming[];
  income: Upcoming[];
  /** BudgetStatus.left: what the budgets still have this month. */
  budgetLeft: number;
  /** BudgetStatus.budgeted: the monthly total, for days of next month. */
  budgeted: number;
}): SafeToSpend {
  const { balance, today, payday } = input;
  const days = Math.max(1, dayDiff(today, payday));
  const [y, m] = parseDate(today);
  const monthEnd = ymd(y, m, daysInMonth(y, m));
  const restOfMonth = dayDiff(today, monthEnd) + 1;
  const last = addDays(today, days - 1);
  let held: number;
  if (last <= monthEnd) {
    held = input.budgetLeft * (days / restOfMonth);
  } else {
    const [ny, nm] = parseDate(addDays(monthEnd, 1));
    held = input.budgetLeft + input.budgeted * ((days - restOfMonth) / daysInMonth(ny, nm));
  }
  held = r2(held);
  const billTotal = r2(input.bills.reduce((s, b) => s + b.amount, 0));
  const incomeTotal = r2(input.income.reduce((s, b) => s + b.amount, 0));
  const owed = r2(input.owed ?? 0);
  const amount = r2(balance - owed - billTotal + incomeTotal - held);
  return { amount, balance, owed, payday, days, perDay: r2(Math.max(0, amount) / days), bills: input.bills, billTotal, income: input.income, incomeTotal, held };
}
