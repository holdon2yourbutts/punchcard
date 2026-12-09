import { useState } from 'react';
import { cashFlowMonth, monthAfter, monthIncome, monthTitle, monthlyAmount, setPaid, type BillDue, type FlowRow } from '../engine/budget';
import { projectBalance } from '../engine/bank';
import { addDays } from '../engine/dates';
import TrendTiles from '../ui/TrendTiles';
import { firstCheckPeriod, TREND_CHECKS, useMoney } from '../data/useMoney';
import { usePaychecks } from '../data/usePaychecks';
import { useUserData } from '../data/userData';
import { fmtDate, money } from '../ui/format';
import { href } from '../ui/route';
import { NextPaycheck } from './PayView';
import MonthPicker from '../ui/MonthPicker';
import BudgetTile from '../ui/BudgetTile';

/** Months Coming up can show: this one and the next 11. */
const MONTHS = 12;

export default function HomeView() {
  const { budget, saveBudget } = useUserData();
  const mp = useMoney();
  const { today, y, m, monthName, amountOf, monthChecks, trendChecks, bankOn, checking, billMatches, depositMatches } = mp;
  const [error, setError] = useState('');
  /** Coming up's month, as months after this one. */
  const [offset, setOffset] = useState(0);
  const { paychecks: shownChecks } = usePaychecks(firstCheckPeriod(monthAfter(today, offset)), 2);
  const month = monthChecks ? monthIncome(today, monthChecks.map(amountOf), budget) : null;
  const empty = !budget.bills.length && !budget.incomes.length;
  const t = mp.takeHome;

  const togglePaid = (b: BillDue) => {
    setError('');
    saveBudget(setPaid(budget, b.bill.id, b.due, !b.paid)).catch((e) => {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    });
  };

  const group = shownChecks ? cashFlowMonth(today, shownChecks.map(amountOf), budget, offset) : null;

  /** A bill is out of the balance once it cleared, or was ticked. Autopay from the last few days may not have posted yet. */
  const cleared = (r: FlowRow) => !!r.bill && (billMatches.has(r.key) || (r.bill.paid && !(bankOn && r.bill.auto && r.date >= addDays(today, -3))));
  // Cleared bills show what actually went out, not the estimate.
  const rows = (group?.rows ?? [])
    .filter((r) => !(r.bill && r.date < today && billMatches.has(r.key)))
    .map((r) => {
      const mt = r.bill ? billMatches.get(r.key) : undefined;
      return mt ? { ...r, amount: mt.paid, estimate: r.amount } : r;
    });
  const balance = offset === 0 && checking ? projectBalance(checking.balance, rows, today, (r) => depositMatches.has(r.key), cleared) : null;

  const perMonth = (xs: { amount: number; recurrence: { frequency: Parameters<typeof monthlyAmount>[1] } }[]) =>
    xs.reduce((s, x) => s + monthlyAmount(x.amount, x.recurrence.frequency), 0);

  return (
    <>
      <NextPaycheck />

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

      <BudgetTile m={mp} />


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
