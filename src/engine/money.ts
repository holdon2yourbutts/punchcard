// This month's money picture, shared by Home, Budget and the notifications (functions/notify.js): paychecks as they
// land, bank matches (cleared bills, landed deposits), spending against budgets, safe to spend, the monthly plan, and
// repeating charges. Pure: the app's useMoney hook and the Cloud Functions both call it.
import { basePayEstimator } from './basePay';
import { activeBills, billsDue, incomeDue, monthAfter, monthPlan, paycheckArrival, type Budget, type CheckAmount } from './budget';
import { accountRoles, billAccount, billsCoverage, cardDues, cardsDueBeforePayday, owedOnCards, ownTransfers, transferPlan, usable, withRole } from './accounts';
import { billKey, categoryList, matchBillPayments, matchDeposits, spending, type BankAccount, type BankPrefs, type BankSnapshot, type Expected, type Match } from './bank';
import { budgetStatus, safeToSpend, type Upcoming } from './spendPlan';
import { findRecurring } from './recurring';
import { offBankEntries, resolveSplits, type LooseReceipt, type Splits } from './splits';
import { addDays, parseDate, ymd } from './dates';
import { getPayPeriod, nextPaycheckPeriod, shiftPayPeriod } from './payPeriod';
import type { DayEnv, Paycheck } from './period';
import { paycheckTaxes, takeHomeSettings, type TaxSettings } from './taxes';

/** How far back bank transactions are matched to bills and deposits (SimpleFIN sends 60 days). */
const MATCH_DAYS = 45;
/** Paychecks in Home's trend tiles (also matched to deposits). */
export const TREND_CHECKS = 6;

/** A month's two paychecks: the 16th–end of the month before (paid ~the 5th) and the 1st–15th (paid ~the 20th). */
export const firstCheckPeriod = ([y, m]: [number, number]) => getPayPeriod(addDays(ymd(y, m, 1), -1)).start;

/** Where the trend paychecks start: the TREND_CHECKS pay periods before the next paycheck's. */
export const trendStart = (today: string) => shiftPayPeriod(nextPaycheckPeriod(today), -TREND_CHECKS).start;

export interface MoneyInput {
  env: DayEnv;
  tax: TaxSettings | null;
  budget: Budget;
  /** The bank without accounts set to Ignore. */
  bank: BankSnapshot | null;
  bankPrefs: BankPrefs;
  savedSplits: Splits;
  receipts: LooseReceipt[];
  /** This month's two paychecks (firstCheckPeriod), or null while loading. */
  monthChecks: Paycheck[] | null;
  /** The TREND_CHECKS paychecks before the next one (trendStart), or null while loading. */
  trendChecks: Paycheck[] | null;
}

export type MoneyPicture = ReturnType<typeof moneyPicture>;

export function moneyPicture({ env, tax, budget, bank, bankPrefs, savedSplits, receipts, monthChecks, trendChecks }: MoneyInput) {
  const today = env.today;
  const [y, m] = parseDate(today);
  const t = takeHomeSettings(tax);
  const estimator = basePayEstimator(env);
  /** Base (scheduled) gross; past the last schedule, estimated from its last months. */
  const baseOf = (c: Paycheck) => estimator(c).gross;
  const amountOf = (c: Paycheck): CheckAmount => {
    const base = estimator(c);
    // Days past the schedule add nothing to projected pay: the estimate stands in for them.
    const gross = c.summary.gross + base.gross - c.summary.scheduledGross;
    return {
      payDate: paycheckArrival(c.period, budget.paycheckDayEarly),
      amount: t ? paycheckTaxes(gross, t, { year: parseDate(c.payDate)[0], date: c.payDate }).net : gross,
      label: `${t ? 'Paycheck (take-home' : 'Paycheck (gross'}${base.estimated ? ', estimated' : ''})`,
    };
  };
  const monthName = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' });

  // ---- Bank: cleared bills and landed deposits ----
  const bankOn = !!bank && !bank.revoked;
  // ---- Accounts by role ----
  const roles = accountRoles(bankPrefs, bankOn ? bank.accounts : []);
  const accounts = bankOn ? bank.accounts : [];
  const everyday = withRole(roles, accounts, 'everyday');
  const billsAccounts = withRole(roles, accounts, 'bills');
  const savingsAccounts = withRole(roles, accounts, 'savings');
  const cards = withRole(roles, accounts, 'card');
  const hasBills = billsAccounts.length > 0;
  /** The Everyday account(s) as one: the balance safe to spend and the running balance start from. */
  const checking: BankAccount | undefined = everyday.length
    ? everyday.length === 1
      ? everyday[0]
      : { ...everyday[0], name: 'Everyday accounts', balance: everyday.reduce((s, a) => s + a.balance, 0), available: usable(everyday) }
    : undefined;
  // Money moving between their own accounts is neither spending nor income, and never pays a bill.
  const transferIds = bankOn ? ownTransfers(bank.transactions) : new Set<string>();
  const ownTxns = bankOn ? bank.transactions.filter((x) => !transferIds.has(x.id)) : [];
  const txns = ownTxns.filter((x) => !x.pending || x.amount < 0);
  /** Receipts paid with cash or another account: counted in spending only, never in a balance. */
  const offBank = offBankEntries(receipts);
  /** Charges split across categories (receipts and by hand), by current transaction id, plus the paid-another-way receipts. */
  const splits = new Map([...resolveSplits(bankOn ? bank.transactions : [], savedSplits), ...offBank.splits]);
  const spendTxns = [...ownTxns, ...offBank.txns];
  const recent = addDays(today, -MATCH_DAYS);
  // Bills paid in full (links, payees, or a guess by name and amount), and ones a payee has paid part of so far.
  const { matches: billMatches, partial: billPartial } = bankOn
    ? matchBillPayments(
        billsDue(budget.bills, recent, addDays(today, 7)).map((b): Expected => ({ key: billKey(b.bill.id, b.due), name: b.bill.name, date: b.due, amount: b.bill.amount })),
        txns,
        bankPrefs.billLinks,
        budget.bills,
      )
    : { matches: new Map<string, Match>(), partial: new Map<string, Match>() };
  /** What's still owed on a due date: the bill, less what payees have paid toward it so far. */
  const stillOwed = (b: { bill: { id: string; amount: number }; due: string }) => Math.max(0, b.bill.amount - (billPartial.get(billKey(b.bill.id, b.due))?.paid ?? 0));
  const knownChecks = [...(trendChecks ?? []), ...(monthChecks ?? [])].filter((c, i, all) => all.findIndex((x) => x.period.start === c.period.start) === i);
  const depositMatches: Map<string, Match> = bankOn
    ? matchDeposits(
        [
          ...knownChecks.map(amountOf).filter((c) => c.payDate >= recent && c.payDate <= addDays(today, 4)).map((c): Expected => ({ key: `pay${c.payDate}`, name: 'Paycheck', date: c.payDate, amount: c.amount })),
          ...incomeDue(budget.incomes, recent, addDays(today, 4)).map((x): Expected => ({ key: `i${x.income.id}${x.due}`, name: x.income.name, date: x.date, amount: x.income.amount })),
        ],
        txns,
      )
    : new Map();

  // ---- Spending against budgets ----
  // Payments toward bills (in full or part) aren't spending.
  const notSpending = new Set([...[...billMatches.values(), ...billPartial.values()].flatMap((x) => x.txns.map((tx) => tx.id)), ...Object.keys(bankPrefs.billLinks)]);
  const spent = bankOn ? spending(spendTxns, ymd(y, m, 1), today, notSpending, bankPrefs, splits) : null;
  const categories = categoryList(bankPrefs);
  const status = spent ? budgetStatus(spent, bankPrefs.budgets, today, categories) : null;
  const lastMonth: Record<string, number> = bankOn
    ? Object.fromEntries(spending(spendTxns, ymd(...monthAfter(today, -1), 1), addDays(ymd(y, m, 1), -1), notSpending, bankPrefs, splits).byCategory.map((c) => [c.category, c.amount]))
    : {};
  const repeating = bankOn ? findRecurring(ownTxns, budget.bills, bankPrefs.billLinks, today, bankPrefs.ignoredRecurring) : [];

  // ---- Safe to spend: checking, less what's spoken for before the next paycheck lands ----
  let payPeriod = nextPaycheckPeriod(today);
  let payday = paycheckArrival(payPeriod, budget.paycheckDayEarly);
  if (payday < today || (payday === today && depositMatches.has(`pay${payday}`))) {
    payPeriod = shiftPayPeriod(payPeriod, 1);
    payday = paycheckArrival(payPeriod, budget.paycheckDayEarly);
  }
  const owed = owedOnCards(cards);
  /** Each card's next payment; only those due before payday come off what's free. */
  const cardDue = cardDues(cards, bankPrefs.cardPlans ?? {}, bankOn ? bank.transactions : [], today, payday);
  const unpaidBefore = (to: string) =>
    billsDue(budget.bills, ymd(y, m, 1), to, today).filter((b) => !(billMatches.has(billKey(b.bill.id, b.due)) || (b.paid && !(bankOn && b.auto))));
  const safe = checking && status
    ? safeToSpend({
        // A pending charge can be in the available balance before it's in the current one.
        balance: usable([checking]),
        owed: cardsDueBeforePayday(cardDue),
        today,
        payday,
        // Bills paid from the Bills account don't come out of Everyday.
        bills: unpaidBefore(addDays(payday, -1))
          .filter((b) => billAccount(b.bill, hasBills) !== 'bills')
          .map((b): Upcoming => ({ name: b.bill.name, date: b.due, amount: stillOwed(b) })),
        income: incomeDue(budget.incomes, today, addDays(payday, -1))
          .filter((x) => !depositMatches.has(`i${x.income.id}${x.due}`))
          .map((x): Upcoming => ({ name: x.income.name, date: x.date, amount: x.income.amount })),
        budgetLeft: status.left,
        budgeted: status.budgeted,
      })
    : null;

  // ---- Monthly plan: this month's two paychecks at scheduled (base) pay ----
  const valueOf = (gross: number, payDate: string) => (t ? paycheckTaxes(gross, t, { year: parseDate(payDate)[0], date: payDate }).net : gross);
  const [check1, check2] = monthChecks ?? [];
  // Monthly costs leave out paid-off and ended bills.
  const running = { ...budget, bills: activeBills(budget.bills, today) };
  const plan = check1 && check2 && (running.bills.length || budget.incomes.length || budget.setAsides?.length)
    ? monthPlan(running, { check1: valueOf(baseOf(check1), check1.payDate), check2: valueOf(baseOf(check2), check2.payDate) })
    : null;
  const extraPay = (monthChecks ?? []).reduce((s, c) => s + valueOf(c.summary.gross, c.payDate) - valueOf(c.summary.scheduledGross, c.payDate), 0);

  // ---- Bills account and the transfer plan ----
  const coverage = hasBills
    ? billsCoverage(
        usable(billsAccounts),
        unpaidBefore(addDays(payday, -1)).filter((b) => billAccount(b.bill, true) === 'bills').map((b) => ({ name: b.bill.name, date: b.due, amount: stillOwed(b) })),
        payday,
      )
    : null;
  const transfers = transferPlan(running, hasBills, savingsAccounts.length > 0);

  return {
    today, y, m, monthName, takeHome: !!t, amountOf, monthChecks, trendChecks,
    bankOn, checking, billMatches, billPartial, depositMatches,
    spent, categories, status, lastMonth, repeating, safe,
    plan, extraPay, valueOf, baseOf,
    splits, offBankTxns: offBank.txns, roles, everyday, billsAccounts, savingsAccounts, cards, owed, cardDue, transferIds, coverage, transfers, payday,
  };
}
