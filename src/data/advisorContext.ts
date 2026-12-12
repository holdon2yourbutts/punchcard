// The snapshot of someone's money that the budgeting advisor reads: built from what the app already works out,
// rounded and labelled so Claude doesn't have to reconstruct anything, plus recent transactions. No account numbers
// (scrubbed from descriptions and account names) or transaction ids.
import { activeBills, billsDue, CHECK_SOURCES, monthlyAmount, notSeen, type BillDue, type Budget } from '../engine/budget';
import { billAccount, setAsideAccount } from '../engine/accounts';
import { billKey, NOT_SPENDING, type BankPrefs, type BankSnapshot } from '../engine/bank';
import { scrubNumbers, transactionLines, TXN_DAYS } from '../engine/claudeData';
import { addDays, dayDiff, parseDate } from '../engine/dates';
import type { DayEnv, Paycheck } from '../engine/period';
import { payTypes } from '../engine/payTypes';
import { rateOn, sortRates } from '../engine/rates';
import { upcomingDates } from '../engine/importantDates';
import { householdContext } from '../engine/household';
import { receiptLines } from '../engine/splits';
import { extraWork, forecastMonths, type MonthForecast } from '../engine/workPlan';
import type { useMoney } from './useMoney';

const r = (n: number) => Math.round(n * 100) / 100;
/** How far ahead bills are listed. */
const BILL_DAYS = 60;
const ROLE_TEXT = {
  everyday: 'Everyday (paychecks land here; spending; safe to spend comes from it)',
  bills: 'Bills (bills come out of it)',
  savings: 'Savings',
  card: 'Credit card (balance is what they owe)',
  ignore: 'Ignored',
  other: 'Other (not assigned a role)',
} as const;

/** Months of base pay and bills forecast ahead (enough for "by next November" and then some). */
const FORECAST_MONTHS = 24;
/** Days of upcoming shifts listed. */
const SHIFT_DAYS = 14;

const DAY_TYPE: Record<string, string> = { workday: 'workday', dayOff1: '1st day off', dayOff2: '2nd day off' };
const weekday = (date: string) => {
  const [y, m, d] = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short' });
};

/** Hours and pay by type for a paycheck, like the stub's totals. */
function hoursOf(c: Paycheck) {
  const t = payTypes(c.summary);
  return {
    paidHours: c.summary.paidHours,
    overtimeHours: c.summary.otHours,
    grossByType: { straight: r(t.straight), overtime: r(t.ot), doubleTime: r(t.dt), otherPaidTimeAndPremiums: r(t.other) },
    ...(c.summary.unloggedDates.length ? { workdaysNotLoggedYet: c.summary.unloggedDates.length } : {}),
  };
}

/** "2026-12-12 Sat 1st day off + VOT 08:00-16:30 → 8h (8h OT) planned" */
function dayLine(d: Paycheck['days'][number]): string {
  const shift = d.input.schedule ? ` ${d.input.schedule.start}-${d.input.schedule.end}` : '';
  const logged = d.input.entries.map((e) => (e.start ? `${e.code} ${e.start}-${e.end}` : `${e.code} ${e.hours ?? ''}h`.trim()));
  const ot = d.result.otMinutes ? ` (${r(d.result.otMinutes / 60)}h OT)` : '';
  const hours = d.result.paidHours ? ` → ${r(d.result.paidHours)}h${ot}` : '';
  return `${d.date} ${weekday(d.date)} ${DAY_TYPE[d.input.dayType] ?? d.input.dayType}${shift}${logged.length ? ` + ${logged.join(', ')}` : ''}${hours}${d.projected ? ' planned' : ''}`;
}

/** The pay side: hours, upcoming shifts, what extra work is worth, rates and pay rules. */
function workContext(mp: ReturnType<typeof useMoney>, env: DayEnv, upcoming: Paycheck[] | null) {
  const { today, monthChecks, trendChecks, valueOf } = mp;
  const x = extraWork(env, today);
  // Take-home on top of a base check: what the extra pay adds after taxes at their bracket.
  const base = monthChecks?.[1] ?? monthChecks?.[0];
  const net = (gross: number | null) =>
    gross === null || !base ? null : r(valueOf(base.summary.scheduledGross + gross, base.payDate) - valueOf(base.summary.scheduledGross, base.payDate));
  const checks = [...(trendChecks ?? []), ...(monthChecks ?? [])]
    .filter((c, i, all) => all.findIndex((y) => y.period.start === c.period.start) === i)
    .sort((a, b) => a.period.start.localeCompare(b.period.start));
  return {
    note: 'Overtime is voluntary pickups (VOT) or mandatory (MOT). Plans should be built on base pay; overtime is how they can close a gap.',
    baseRateNow: rateOn(env.rates, today),
    rateChangesAhead: sortRates(env.rates).filter((c) => c.from > today).map((c) => ({ from: c.from, rate: c.rate })),
    payRules: env.ctx.rules.filter((p) => p.enabled).map((p) => p.name),
    pickingUpWork: x
      ? {
          usualShift: `${x.shift.start}-${x.shift.end} (${x.shift.hours}h with lunch unpaid)`,
          oneOvertimeHour: { gross: x.otHourGross, takeHome: net(x.otHourGross) },
          shiftOn1stDayOff: { paidHours: x.firstDayOffPaidHours, gross: x.firstDayOffShiftGross, takeHome: net(x.firstDayOffShiftGross) },
          shiftsOnBothDaysOff: x.bothDaysOffGross === null ? null : { gross: x.bothDaysOffGross, takeHome: net(x.bothDaysOffGross), why: 'the 2nd day off pays double time after 4+ OT hours on the 1st' },
          example: x.example,
          takeHomeNote: mp.takeHome ? 'Take-home figures are on top of a base paycheck, after the extra taxes.' : 'Taxes not set up in the app: "takeHome" figures are gross.',
        }
      : 'No schedule set up in the app',
    paychecksHours: checks.map((c) => ({ payDate: c.payDate, period: `${c.period.start} to ${c.period.end}`, status: c.payDate < today ? 'paid' : 'in progress or upcoming', ...hoursOf(c) })),
    nextDays: (upcoming ?? [])
      .flatMap((c) => c.days)
      .filter((d) => d.date >= today && d.date < addDays(today, SHIFT_DAYS))
      .map(dayLine),
  };
}

/**
 * Birthdays, anniversaries and holidays coming in the next year, with how many paychecks land before each: the
 * number of checks there are to save from.
 */
function importantDatesContext(mp: ReturnType<typeof useMoney>, budget: Budget, months: MonthForecast[]) {
  const { today, monthChecks } = mp;
  const landings = [...(monthChecks ?? []).filter((c) => c.payDate > today).map((c) => c.payDate), ...months.flatMap((m) => m.paychecks.map((p) => p.lands))];
  const list = upcomingDates(budget.dates ?? [], today).map((u) => ({
    name: u.date.name,
    kind: u.date.kind,
    on: u.on,
    daysAway: u.daysAway,
    usuallySpend: u.date.amount ?? null,
    paychecksBefore: landings.filter((l) => l < u.on).length,
  }));
  return list.length
    ? { note: 'Dates they plan spending around, next year of them. "paychecksBefore" counts paychecks landing before the date: what there is to save from.', list }
    : 'None entered (they can add birthdays, anniversaries and holidays in Settings → Important dates).';
}

/**
 * A smaller snapshot for choosing the day's suggested questions: balances, the next paychecks and bills, budgets,
 * important dates and a few months of forecast (no transactions or hours).
 */
export function suggestionContext(...args: Parameters<typeof advisorContext>) {
  const c = advisorContext(...args);
  return {
    ...('household' in c ? { household: c.household } : {}),
    payIs: c.payIs,
    accounts: c.accounts,
    safeToSpend: c.safeToSpend,
    paychecks: c.paychecks.thisMonth,
    monthlyPlan: c.monthlyPlan,
    billsDue: c.billsDue,
    ...('billsNotPaid' in c ? { billsNotPaid: c.billsNotPaid } : {}),
    ...('creditCards' in c ? { creditCards: c.creditCards } : {}),
    setAsides: c.setAsides,
    accountPlan: c.accountPlan,
    spendingThisMonth: c.spending ? { total: c.spending.thisMonthTotal, byCategory: c.spending.thisMonthSoFar, lastMonthTotal: c.spending.lastMonthTotal } : null,
    importantDates: c.importantDates,
    household: c.household,
    forecast: { note: c.forecast.note, months: c.forecast.months.slice(0, 6) },
    goalsAndShifts: c.work.pickingUpWork,
  };
}

/** Who's asking, in a household of two: whose income and accounts are whose. */
export interface AskingPerson {
  /** The asker's uid, and the household owner's (whose pay and schedule the app tracks). */
  self: string;
  owner: string;
  /** The other person's first name, when someone else shares the budget. */
  peerName: string;
  hasPeer: boolean;
}

export function advisorContext(
  mp: ReturnType<typeof useMoney>,
  budget: Budget,
  bank: BankSnapshot | null,
  prefs: BankPrefs,
  work: { env: DayEnv; upcoming: Paycheck[] | null },
  asking?: AskingPerson,
) {
  const { today, safe, status, plan, repeating, monthChecks, trendChecks, amountOf, valueOf } = mp;
  const two = !!asking?.hasPeer;
  const other = asking?.peerName || 'their partner';
  const whoseIncome = (person: string | undefined) => ((person ?? asking?.owner) === asking?.self ? 'you' : other);
  const bankOn = !!bank && !bank.revoked;
  const cleared = (b: BillDue) => mp.billMatches.has(billKey(b.bill.id, b.due));
  const missed = (b: BillDue) => bankOn && notSeen(b, cleared(b), today);
  const billStatus = (b: BillDue) =>
    cleared(b)
      ? 'cleared at the bank'
      : b.unpaid
        ? 'not paid (they marked it)'
        : missed(b)
          ? 'autopay, but no charge showed up at the bank: may not have gone through'
          : b.paid
            ? b.auto ? 'paid by autopay' : 'paid'
            : b.due < today
              ? 'overdue'
              : 'upcoming';
  const notPaid = billsDue(budget.bills, addDays(today, -40), addDays(today, -1), today).filter(
    (b) => !cleared(b) && !(b.bill.added && b.due < b.bill.added) && (b.unpaid || missed(b) || !b.paid),
  );
  const freq = (f: string) => (f === 'biweekly' ? 'every 2 weeks' : f);
  const months = forecastMonths(work.env, budget, valueOf, today, FORECAST_MONTHS);
  const sources = [...CHECK_SOURCES.map((c) => ({ id: c.value as string, name: c.label as string })), ...budget.incomes.map((i) => ({ id: i.id, name: i.name || 'Income' }))];
  return {
    work: workContext(mp, work.env, work.upcoming),
    forecast: {
      note: `Each month ahead at base pay (the schedule and raises already entered, no overtime; where the schedule isn't entered yet, "estimated" is true and base pay is assumed to continue as in recent months, so plan on it like any other month): its two paychecks${mp.takeHome ? ' after taxes' : ' (gross)'}, other income, the bills due that month, set-asides, and what's free. Spending on budgets comes out of "free".`,
      months,
    },
    importantDates: importantDatesContext(mp, budget, months),
    household: householdContext(budget.household, today),
    ...(mp.cardDue.length
      ? {
          creditCards: mp.cardDue.map((c) => ({
            name: scrubNumbers(c.name),
            owedNow: c.owed,
            ...(c.due ? { nextPaymentDue: c.due, estimatedStatementBalance: c.statement } : { nextPaymentDue: 'due day not set: whole balance counted as due now' }),
            theyPay: c.pays === 'statement' ? 'the statement balance' : c.pays === 'full' ? 'the full balance' : 'a set amount',
            nextPayment: c.amount,
            comesOffFreeUntilPayday: c.beforePayday,
          })),
        }
      : {}),
    payIs: mp.takeHome ? 'take-home (after taxes and deductions)' : 'gross (taxes not set up in the app)',
    accounts: bankOn
      ? bank.accounts.map((a) => ({
          name: scrubNumbers(a.name),
          ...(two ? { whose: a.partner ? other : 'you' } : {}),
          role: ROLE_TEXT[mp.roles.get(a.id) ?? 'other'],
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
          ...(safe.owed > 0 ? { cardPaymentsBeforePayday: safe.owed } : {}),
        }
      : null,
    accountPlan: mp.transfers
      ? {
          note: 'Paychecks land in Everyday. Bills set to come out of the Bills account are funded by moving money there when each paycheck lands (monthly amounts, so yearly bills build up); set-asides kept in Savings get half a month from each paycheck. These moves are suggestions the person makes at their bank; the app can\'t move money.',
          perPaycheck: mp.transfers.transfers.filter((t) => t.total > 0).map((t) => ({
            source: `${t.source} (${t.label})`,
            moveToBills: t.toBills,
            bills: t.bills.map((b) => `${b.name} ${r(b.amount)}/mo`),
            moveToSavings: t.toSavings,
            savings: t.savings.map((x) => `${x.name} ${r(x.amount)}`),
          })),
          billsAccountNow: mp.coverage
            ? {
                balance: mp.coverage.balance,
                dueBeforeNextPaycheck: mp.coverage.dueTotal,
                nextPaycheck: mp.coverage.until,
                shortBy: mp.coverage.short,
                bills: mp.coverage.due.map((b) => `${b.name} ${b.date} ${r(b.amount)}`),
              }
            : 'No Bills account',
        }
      : 'No Bills or Savings account set yet: everything is paid from Everyday. They can set what each account is for in Settings → Bank connection.',
    paychecks: {
      schedule: 'Twice a month: the 16th–end of the month is paid around the 5th, the 1st–15th around the 20th.',
      thisMonth: (monthChecks ?? []).map((c) => ({
        payDate: amountOf(c).payDate,
        amount: r(amountOf(c).amount),
        atBasePay: r(valueOf(mp.baseOf(c), c.payDate)),
        status: c.payDate < today ? 'paid' : 'projected from the schedule',
      })),
      recent: (trendChecks ?? [])
        .filter((c) => c.payDate < today && c.summary.projectedGross === 0)
        .map((c) => ({ payDate: c.payDate, amount: r(amountOf(c).amount), atBasePay: r(valueOf(c.summary.scheduledGross, c.payDate)) })),
    },
    monthlyPlan: plan
      ? {
          baseIncomePerMonth: plan.baseIncome,
          byPaycheck: plan.buckets.filter((b) => b.income > 0 || b.bills.length).map((b) => ({ source: `${b.source} (${b.label})`, income: b.income, billsPaidFromIt: b.billTotal, left: b.left })),
          billsNotAssigned: plan.unassigned.map((l) => l.name),
          billsPerMonth: plan.bills,
          setAsidesPerMonth: plan.setAsideTotal,
          freePerMonth: plan.free,
          overtimeExtraThisMonth: r(mp.extraPay),
        }
      : null,
    moneySources: {
      note: 'Where a bill can be paid from (the "id" goes in billPlan.from).',
      list: sources,
    },
    bills: activeBills(budget.bills, today).map((b) => {
      const from = sources.find((s) => s.id === b.from);
      return {
        id: b.id,
        name: b.name,
        amount: r(b.amount),
        often: freq(b.recurrence.frequency),
        perMonth: r(monthlyAmount(b.amount, b.recurrence.frequency)),
        nextDue: billsDue([b], today, addDays(today, 400))[0]?.due ?? null,
        paidFrom: from ? `${from.id} (${from.name})` : 'not assigned',
        comesOutOf: billAccount(b, mp.billsAccounts.length > 0),
        ...(b.autopay ? { autopay: true } : {}),
        ...(b.note ? { note: scrubNumbers(b.note) } : {}),
        // Merchant words whose charges pay it (none: matched by name and amount).
        ...(b.payees?.length ? { payees: b.payees } : {}),
      };
    }),
    paidOffBills: budget.bills.filter((b) => b.paidOff && b.paidOff <= today).map((b) => `${b.name} (${r(monthlyAmount(b.amount, b.recurrence.frequency))}/mo, paid off ${b.paidOff})`),
    billsDue: billsDue(budget.bills, addDays(today, -7), addDays(today, BILL_DAYS), today).map((b) => ({
      name: b.bill.name,
      due: b.due,
      amount: r(b.bill.amount),
      status: billStatus(b),
    })),
    ...(notPaid.length
      ? {
          billsNotPaid: {
            note: 'Past-due bills still owed, from the last 40 days. Those due this month are counted in safeToSpend and the balances as still to come out.',
            bills: notPaid.map((b) => ({ name: b.bill.name, due: b.due, amount: r(b.bill.amount), daysLate: dayDiff(b.due, today), status: billStatus(b) })),
          },
        }
      : {}),
    ...(two
      ? {
          household: {
            note: `A two-person household: "you" is the person asking, and ${other} shares the budget. Bills, budgets and plans are shared. Accounts and income say whose they are; only accounts each chose to share are listed. The paychecks and work hours are ${asking!.owner === asking!.self ? 'yours' : `${other}'s`}.`,
          },
        }
      : {}),
    otherIncome: budget.incomes.map((i) => ({
      name: i.name,
      amount: r(i.amount),
      often: freq(i.recurrence.frequency),
      ...(two ? { whose: whoseIncome(i.person) } : {}),
      ...(i.recurrence.end ? { until: i.recurrence.end } : {}),
      ...(i.recurrence.start > today ? { starts: i.recurrence.start } : {}),
    })),
    setAsides: (budget.setAsides ?? []).filter((s) => s.amount > 0).map((s) => ({ name: s.name, perMonth: r(s.amount), keptIn: setAsideAccount(s, mp.savingsAccounts.length > 0) })),
    spending: status
      ? {
          note: 'Card and debit spending outside bills; transfers between their accounts and card payments left out.',
          thisMonthSoFar: status.rows.map((x) => ({ category: x.category, spent: x.spent, ...(x.limit !== null ? { budget: x.limit, left: x.left } : {}), ...(x.projected !== null ? { onPaceFor: x.projected } : {}) })),
          thisMonthTotal: status.spent,
          lastMonth: Object.entries(mp.lastMonth).map(([category, spent]) => ({ category, spent })),
          lastMonthTotal: r(Object.values(mp.lastMonth).reduce((s, v) => s + v, 0)),
        }
      : null,
    categories: mp.categories.filter((c) => c !== NOT_SPENDING),
    budgets: prefs.budgets,
    repeatingChargesNotYetBills: repeating.map((x) => ({ name: x.name, perMonth: x.amount, lastCharged: x.last, nextExpected: x.next, times: x.charges.length })),
    ...(prefs.ignoredRecurring.length ? { dismissedAsNotBills: prefs.ignoredRecurring } : {}),
    transactions: bankOn
      ? {
          format: 'date [pending] amount (negative = money out) category | description | account. Account and card numbers are blanked out as ••••.',
          since: addDays(today, -TXN_DAYS),
          lines: transactionLines([...bank.transactions, ...mp.offBankTxns], bank.accounts, prefs, addDays(today, -TXN_DAYS), mp.splits),
        }
      : null,
    receipts: bankOn && mp.splits.size
      ? {
          format: 'date store total: item amount category; … (items from receipts they scanned; the charge is split into these categories in spending). A store ending "· paid with …" was paid with cash or an account the app doesn\'t track: it counts in spending categories but not in any balance.',
          lines: receiptLines(mp.splits, [...bank.transactions, ...mp.offBankTxns], addDays(today, -TXN_DAYS), scrubNumbers),
        }
      : null,
  };
}
