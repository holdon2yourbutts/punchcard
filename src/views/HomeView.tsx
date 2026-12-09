import { useState } from 'react';
import { billsDue, cashFlowMonth, incomeDue, monthAfter, monthIncome, monthPlan, monthTitle, monthlyAmount, paycheckArrival, setPaid, type BillDue, type CheckAmount, type FlowRow } from '../engine/budget';
import { billKey, categoryList, matchBillsWithLinks, matchDeposits, NOT_SPENDING, projectBalance, spending, type Expected, type Match } from '../engine/bank';
import { budgetStatus, safeToSpend, type Upcoming } from '../engine/spendPlan';
import { addDays, daysInMonth, parseDate, ymd } from '../engine/dates';
import { getPayPeriod, nextPaycheckPeriod, shiftPayPeriod } from '../engine/payPeriod';
import TrendTiles from '../ui/TrendTiles';
import type { Paycheck } from '../engine/period';
import { paycheckTaxes, takeHomeSettings } from '../engine/taxes';
import { usePaychecks } from '../data/usePaychecks';
import { useUserData } from '../data/userData';
import { fmtDate, money } from '../ui/format';
import { href } from '../ui/route';
import { NextPaycheck } from './PayView';
import MonthPicker from '../ui/MonthPicker';
import MonthPlanCard from '../ui/MonthPlanCard';
import SpendingCard from '../ui/SpendingCard';
import SafeToSpendCard from '../ui/SafeToSpendCard';

/** How far back bank transactions are matched to bills and deposits (SimpleFIN sends 60 days). */
const MATCH_DAYS = 45;

/** Paychecks in the trend tiles. */
const TREND_CHECKS = 6;
/** Months Coming up can show: this one and the next 11. */
const MONTHS = 12;

/** A month's two paychecks: the 16th–end of the month before (paid ~the 5th) and the 1st–15th (paid ~the 20th). */
const firstCheckPeriod = ([y, m]: [number, number]) => getPayPeriod(addDays(ymd(y, m, 1), -1)).start;

export default function HomeView() {
  const { env, tax, budget, saveBudget, bank, bankPrefs, saveBankPrefs } = useUserData();
  const [error, setError] = useState('');
  const today = env.today;
  const [y, m] = parseDate(today);
  const { paychecks: monthChecks } = usePaychecks(firstCheckPeriod([y, m]), 2);
  // The last paychecks already paid, for the trend tiles.
  const { paychecks: trendChecks } = usePaychecks(shiftPayPeriod(nextPaycheckPeriod(today), -TREND_CHECKS).start, TREND_CHECKS);
  /** Coming up's month, as months after this one. */
  const [offset, setOffset] = useState(0);
  const { paychecks: shownChecks } = usePaychecks(firstCheckPeriod(monthAfter(today, offset)), 2);
  const t = takeHomeSettings(tax);
  const amountOf = (c: Paycheck): CheckAmount => ({
    payDate: paycheckArrival(c.period, budget.paycheckDayEarly),
    amount: t ? paycheckTaxes(c.summary.gross, t, { year: parseDate(c.payDate)[0] }).net : c.summary.gross,
    label: t ? 'Paycheck (take-home)' : 'Paycheck (gross)',
  });
  const month = monthChecks ? monthIncome(today, monthChecks.map(amountOf), budget) : null;
  const monthName = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' });
  const empty = !budget.bills.length && !budget.incomes.length;

  const togglePaid = (b: BillDue) => {
    setError('');
    saveBudget(setPaid(budget, b.bill.id, b.due, !b.paid)).catch((e) => {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    });
  };

  const group = shownChecks ? cashFlowMonth(today, shownChecks.map(amountOf), budget, offset) : null;

  // ---- Bank: cleared bills, landed deposits, spending, and the checking balance ahead ----
  const bankOn = !!bank && !bank.revoked;
  const txns = bankOn ? bank.transactions.filter((x) => !x.pending || x.amount < 0) : [];
  const checking = bankOn ? bank.accounts.find((a) => a.id === bankPrefs.checkingAccount) : undefined;
  const recent = addDays(today, -MATCH_DAYS);
  const billMatches: Map<string, Match> = bankOn
    ? matchBillsWithLinks(
        billsDue(budget.bills, recent, addDays(today, 7)).map((b): Expected => ({ key: billKey(b.bill.id, b.due), name: b.bill.name, date: b.due, amount: b.bill.amount })),
        txns,
        bankPrefs.billLinks,
      )
    : new Map();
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
  /** A bill is out of the balance once it cleared, or was ticked. Autopay from the last few days may not have posted yet. */
  const cleared = (r: FlowRow) => !!r.bill && (billMatches.has(r.key) || (r.bill.paid && !(bankOn && r.bill.auto && r.date >= addDays(today, -3))));
  // Cleared bills show what actually went out, not the estimate.
  const rows = (group?.rows ?? [])
    .filter((r) => !(r.bill && r.date < today && billMatches.has(r.key)))
    .map((r) => {
      const m = r.bill ? billMatches.get(r.key) : undefined;
      return m ? { ...r, amount: m.paid, estimate: r.amount } : r;
    });
  const balance = offset === 0 && checking ? projectBalance(checking.balance, rows, today, (r) => depositMatches.has(r.key), cleared) : null;
  const notSpending = new Set([...[...billMatches.values()].flatMap((x) => x.txns.map((t) => t.id)), ...Object.keys(bankPrefs.billLinks)]);
  const spent = bankOn ? spending(bank.transactions, ymd(y, m, 1), today, notSpending, bankPrefs) : null;
  const categories = categoryList(bankPrefs);
  const status = spent ? budgetStatus(spent, bankPrefs.budgets, today, categories) : null;
  const lastMonthStart = ymd(...monthAfter(today, -1), 1);
  const lastMonth = bankOn
    ? Object.fromEntries(spending(bank.transactions, lastMonthStart, addDays(ymd(y, m, 1), -1), notSpending, bankPrefs).byCategory.map((c) => [c.category, c.amount]))
    : {};

  // ---- Safe to spend: checking, less what's spoken for before the next paycheck lands ----
  let payPeriod = nextPaycheckPeriod(today);
  let payday = paycheckArrival(payPeriod, budget.paycheckDayEarly);
  if (payday < today || (payday === today && depositMatches.has(`pay${payday}`))) {
    payPeriod = shiftPayPeriod(payPeriod, 1);
    payday = paycheckArrival(payPeriod, budget.paycheckDayEarly);
  }
  const safe = checking && status
    ? safeToSpend({
        // A pending charge can be in the available balance before it's in the current one.
        balance: Math.min(checking.balance, checking.available ?? checking.balance),
        today,
        payday,
        bills: billsDue(budget.bills, ymd(y, m, 1), addDays(payday, -1), today)
          .filter((b) => !(billMatches.has(billKey(b.bill.id, b.due)) || (b.paid && !(b.auto && b.due >= addDays(today, -3)))))
          .map((b): Upcoming => ({ name: b.bill.name, date: b.due, amount: b.bill.amount })),
        income: incomeDue(budget.incomes, today, addDays(payday, -1))
          .filter((x) => !depositMatches.has(`i${x.income.id}${x.due}`))
          .map((x): Upcoming => ({ name: x.income.name, date: x.date, amount: x.income.amount })),
        budgetLeft: status.left,
        budgeted: status.budgeted,
      })
    : null;

  // ---- Monthly plan: this month's two paychecks at scheduled (base) pay ----
  const valueOf = (gross: number, payDate: string) => (t ? paycheckTaxes(gross, t, { year: parseDate(payDate)[0] }).net : gross);
  const [check1, check2] = monthChecks ?? [];
  const plan = check1 && check2 && (budget.bills.length || budget.incomes.length || budget.setAsides?.length)
    ? monthPlan(budget, { check1: valueOf(check1.summary.scheduledGross, check1.payDate), check2: valueOf(check2.summary.scheduledGross, check2.payDate) })
    : null;
  const extraPay = (monthChecks ?? []).reduce((s, c) => s + valueOf(c.summary.gross, c.payDate) - valueOf(c.summary.scheduledGross, c.payDate), 0);

  const perMonth = (xs: { amount: number; recurrence: { frequency: Parameters<typeof monthlyAmount>[1] } }[]) =>
    xs.reduce((s, x) => s + monthlyAmount(x.amount, x.recurrence.frequency), 0);

  return (
    <>
      <NextPaycheck />

      {safe && checking && <SafeToSpendCard s={safe} accountName={checking.name} hasBudgets={!!status?.budgeted} />}

      <section className="card">
        <h2>{monthName} income</h2>
        {!month ? (
          <p className="muted">Loading…</p>
        ) : (
          <>
            <p className="gross">{money(month.total)}</p>
            <p className="muted small">
              {t ? 'Take-home' : 'Gross'} paychecks and other income paid in {monthName}, projected for what hasn't arrived yet.
            </p>
            <div className="stats">
              <div><span className="muted">Received</span><strong>{money(month.received)}</strong><span className="muted">so far</span></div>
              <div><span className="muted">Coming</span><strong>{money(month.upcoming)}</strong><span className="muted">projected</span></div>
              <div>
                <span className="muted">Bills</span>
                <strong>{money(month.bills)}</strong>
                <span className={`small ${month.total - month.bills < 0 ? 'down' : 'up'}`}>{money(month.total - month.bills)} left</span>
              </div>
            </div>
            <p className="muted small">
              {month.paycheckCount} paycheck{month.paycheckCount === 1 ? '' : 's'} {money(month.paychecks)}
              {month.other > 0 && ` · other income ${money(month.other)}`}
            </p>
          </>
        )}
      </section>

      {plan && <MonthPlanCard plan={plan} extra={extraPay} takeHome={!!t} />}

      {status && (
        <SpendingCard
          status={status}
          monthName={monthName}
          monthDone={parseDate(today)[2] / daysInMonth(y, m)}
          categories={categories.filter((c) => c !== NOT_SPENDING)}
          budgets={bankPrefs.budgets}
          lastMonth={lastMonth}
          onSave={(budgets) => saveBankPrefs({ ...bankPrefs, budgets })}
        />
      )}

      <section className="card">
        <h2>Last {TREND_CHECKS} paychecks</h2>
        {trendChecks ? <TrendTiles paychecks={trendChecks.filter((c) => c.payDate < today && c.summary.projectedGross === 0)} /> : <p className="muted">Loading…</p>}
      </section>

      <section className="card">
        <h2>Coming up</h2>
        <MonthPicker label={monthTitle(today, offset)} offset={offset} months={MONTHS} start={[y, m]} onPick={setOffset} />
        {empty && (
          <p className="muted">
            <a href={href({ view: 'bills' })}>Add your bills and other income</a> to see each month's income and bills.
          </p>
        )}
        {balance && checking && (
          <p className="small balance-line">
            <span className="muted">{checking.name} </span><strong>{money(balance.start)}</strong><span className="muted"> now</span>
            {balance.low.key && (
              <>
                <span className="muted"> · lowest </span>
                <strong className={balance.low.balance < 0 ? 'down' : ''}>{money(balance.low.balance)}</strong>
                <span className="muted"> on {fmtDate(balance.low.date)}</span>
              </>
            )}
            <span className="muted"> · ends the month at </span><strong>{money(balance.end)}</strong>
          </p>
        )}
        {error && <p className="warn">{error}</p>}
        {!group && <p className="muted">Loading…</p>}
        {!empty && group && !rows.length && <p className="muted">Nothing due or coming in.</p>}
        {!empty &&
          group && rows.length > 0 && [{ ...group, rows }].map((g) => {
            const coming = g.rows.filter((r) => r.kind !== 'bill').reduce((s, r) => s + r.amount, 0);
            const bills = g.rows.filter((r) => r.kind === 'bill').reduce((s, r) => s + r.amount, 0);
            const unpaid = g.rows.filter((r) => r.bill && !r.bill.paid && !billMatches.has(r.key)).reduce((s, r) => s + r.amount, 0);
            return (
              <div className="cashflow" key={g.title}>
                <ul className="flowlist">
                  {g.rows.map((r) => {
                    const clearedTxn = r.bill ? billMatches.get(r.key) : undefined;
                    const deposit = r.bill ? undefined : depositMatches.get(r.key);
                    const paid = !!r.bill?.paid || !!clearedTxn;
                    const after = balance?.points.get(r.key);
                    return (
                      <li key={r.key} className={`${r.kind}${paid ? ' paid' : ''}${r.bill && !paid && r.date < today ? ' overdue' : ''}`}>
                        {r.bill ? (
                          <label className="check flow-check">
                            <input
                              type="checkbox"
                              checked={paid}
                              disabled={r.bill.auto || (!!clearedTxn && !r.bill.paid)}
                              onChange={() => togglePaid(r.bill!)}
                              aria-label={`${r.label} paid${clearedTxn ? ' (cleared at the bank)' : r.bill.auto ? ' by autopay' : ''}`}
                            />
                          </label>
                        ) : (
                          <span className="flow-icon" aria-hidden>{deposit ? '✓' : '＋'}</span>
                        )}
                        <span className="flow-main">
                          <span className="flow-label">{r.label}</span>
                          <span className="muted small">
                            {fmtDate(r.date)}
                            {r.bill && !paid && r.date < today && ' · overdue'}
                            {clearedTxn
                              ? ` · ${clearedTxn.manual ? 'linked' : 'cleared'} ${fmtDate(clearedTxn.txn.date)}${clearedTxn.txns.length > 1 ? ` (${clearedTxn.txns.length} charges)` : ''}${Math.abs(clearedTxn.diff) >= 0.01 ? ` · est. ${money(clearedTxn.paid - clearedTxn.diff)}` : ''}`
                              : r.bill?.paid
                                ? r.bill.auto ? ' · autopay' : ' · paid'
                                : r.bill?.bill.autopay ? ' · autopay' : ''}
                            {deposit && ` · deposited ${money(deposit.txn.amount)}${deposit.txn.date !== r.date ? ` ${fmtDate(deposit.txn.date)}` : ''}`}
                          </span>
                        </span>
                        <span className="flow-end">
                          <span className="flow-amount">{r.kind === 'bill' ? '−' : '+'}{money(r.amount)}</span>
                          {after && (
                            <span className={`flow-balance small${after.key === balance?.low.key ? ' low' : ''}${after.balance < 0 ? ' down' : ''}`} title="Checking balance after this">
                              {money(after.balance)}
                            </span>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <p className="small flow-total">
                  {coming > 0 ? (
                    <>
                      <span className="muted">In {money(coming)} · bills {money(bills)} · </span>
                      <strong className={coming - bills < 0 ? 'down' : 'up'}>{money(coming - bills)} left</strong>
                    </>
                  ) : (
                    <span className="muted">Bills {money(bills)}</span>
                  )}
                  {unpaid > 0 && unpaid !== bills && <span className="muted"> · {money(unpaid)} still to pay</span>}
                </p>
              </div>
            );
          })}
        {!empty && (
          <p className="muted small">
            Bills ≈ {money(perMonth(budget.bills))}/mo · other income ≈ {money(perMonth(budget.incomes))}/mo · <a href={href({ view: 'bills' })}>Edit bills &amp; income</a>
          </p>
        )}
      </section>
    </>
  );
}
