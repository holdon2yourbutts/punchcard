// The snapshot of someone's money that the budgeting advisor reads: built from what the app already works out,
// rounded and labelled so Claude doesn't have to reconstruct anything. No account numbers or transaction ids.
import { billsDue, monthlyAmount, type Budget } from '../engine/budget';
import { billKey, NOT_SPENDING, type BankPrefs, type BankSnapshot } from '../engine/bank';
import { addDays } from '../engine/dates';
import type { useMoney } from './useMoney';

const r = (n: number) => Math.round(n * 100) / 100;
/** How far ahead bills are listed. */
const BILL_DAYS = 60;

export function advisorContext(mp: ReturnType<typeof useMoney>, budget: Budget, bank: BankSnapshot | null, prefs: BankPrefs) {
  const { today, checking, safe, status, plan, repeating, monthChecks, trendChecks, amountOf, valueOf } = mp;
  const bankOn = !!bank && !bank.revoked;
  const freq = (f: string) => (f === 'biweekly' ? 'every 2 weeks' : f);
  return {
    payIs: mp.takeHome ? 'take-home (after taxes and deductions)' : 'gross (taxes not set up in the app)',
    accounts: bankOn
      ? bank.accounts.map((a) => ({
          name: a.name,
          ...(a.id === checking?.id ? { role: 'checking (bills and spending)' } : {}),
          balance: r(a.balance),
          ...(a.available !== null && a.available !== a.balance ? { available: r(a.available) } : {}),
        }))
      : 'Bank not connected',
    safeToSpend: safe
      ? {
          amount: safe.amount,
          untilPayday: safe.payday,
          perDay: safe.perDay,
          billsBeforePayday: safe.bills.map((b) => `${b.name} ${b.date} $${r(b.amount)}`),
          otherIncomeBeforePayday: safe.income.map((b) => `${b.name} ${b.date} $${r(b.amount)}`),
          heldBackForBudgets: safe.held,
        }
      : null,
    paychecks: {
      schedule: 'Twice a month: the 16th–end of the month is paid around the 5th, the 1st–15th around the 20th.',
      thisMonth: (monthChecks ?? []).map((c) => ({
        payDate: amountOf(c).payDate,
        amount: r(amountOf(c).amount),
        atBasePay: r(valueOf(c.summary.scheduledGross, c.payDate)),
        status: c.payDate < today ? 'paid' : 'projected from the schedule',
      })),
      recent: (trendChecks ?? [])
        .filter((c) => c.payDate < today && c.summary.projectedGross === 0)
        .map((c) => ({ payDate: c.payDate, amount: r(amountOf(c).amount), atBasePay: r(valueOf(c.summary.scheduledGross, c.payDate)) })),
    },
    monthlyPlan: plan
      ? {
          baseIncomePerMonth: plan.baseIncome,
          byPaycheck: plan.buckets.filter((b) => b.income > 0 || b.bills.length).map((b) => ({ source: b.label, income: b.income, billsPaidFromIt: b.billTotal, left: b.left })),
          billsPerMonth: plan.bills,
          setAsidesPerMonth: plan.setAsideTotal,
          freePerMonth: plan.free,
          overtimeExtraThisMonth: r(mp.extraPay),
        }
      : null,
    bills: budget.bills.map((b) => ({ name: b.name, amount: r(b.amount), often: freq(b.recurrence.frequency), perMonth: r(monthlyAmount(b.amount, b.recurrence.frequency)), ...(b.autopay ? { autopay: true } : {}) })),
    billsDue: billsDue(budget.bills, addDays(today, -7), addDays(today, BILL_DAYS), today).map((b) => ({
      name: b.bill.name,
      due: b.due,
      amount: r(b.bill.amount),
      status: mp.billMatches.has(billKey(b.bill.id, b.due)) ? 'cleared at the bank' : b.paid ? 'paid' : b.due < today ? 'overdue' : 'upcoming',
    })),
    otherIncome: budget.incomes.map((i) => ({ name: i.name, amount: r(i.amount), often: freq(i.recurrence.frequency) })),
    setAsides: (budget.setAsides ?? []).filter((s) => s.amount > 0).map((s) => ({ name: s.name, perMonth: r(s.amount) })),
    spending: status
      ? {
          note: 'Card and debit spending outside bills; transfers and card payments left out.',
          thisMonthSoFar: status.rows.map((x) => ({ category: x.category, spent: x.spent, ...(x.limit !== null ? { budget: x.limit, left: x.left } : {}), ...(x.projected !== null ? { onPaceFor: x.projected } : {}) })),
          thisMonthTotal: status.spent,
          lastMonth: Object.entries(mp.lastMonth).map(([category, spent]) => ({ category, spent })),
          lastMonthTotal: r(Object.values(mp.lastMonth).reduce((s, v) => s + v, 0)),
        }
      : null,
    categories: mp.categories.filter((c) => c !== NOT_SPENDING),
    budgets: prefs.budgets,
    repeatingChargesNotYetBills: repeating.map((x) => ({ name: x.name, perMonth: x.amount })),
  };
}
