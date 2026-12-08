import { useState } from 'react';
import { paycheckArrival, cashFlowMonth, monthAfter, monthIncome, monthTitle, monthlyAmount, setPaid, type BillDue, type CheckAmount } from '../engine/budget';
import { addDays, parseDate, ymd } from '../engine/dates';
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

/** Paychecks in the trend tiles. */
const TREND_CHECKS = 6;
/** Months Coming up can show: this one and the next 11. */
const MONTHS = 12;

/** A month's two paychecks: the 16th–end of the month before (paid ~the 5th) and the 1st–15th (paid ~the 20th). */
const firstCheckPeriod = ([y, m]: [number, number]) => getPayPeriod(addDays(ymd(y, m, 1), -1)).start;

export default function HomeView() {
  const { env, tax, budget, saveBudget } = useUserData();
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
        {error && <p className="warn">{error}</p>}
        {!group && <p className="muted">Loading…</p>}
        {!empty && group && !group.rows.length && <p className="muted">Nothing due or coming in.</p>}
        {!empty &&
          group && group.rows.length > 0 && [group].map((g) => {
            const coming = g.rows.filter((r) => r.kind !== 'bill').reduce((s, r) => s + r.amount, 0);
            const bills = g.rows.filter((r) => r.kind === 'bill').reduce((s, r) => s + r.amount, 0);
            const unpaid = g.rows.filter((r) => r.bill && !r.bill.paid).reduce((s, r) => s + r.amount, 0);
            return (
              <div className="cashflow" key={g.title}>
                <ul className="flowlist">
                  {g.rows.map((r) => (
                    <li key={r.key} className={`${r.kind}${r.bill?.paid ? ' paid' : ''}${r.bill && !r.bill.paid && r.date < today ? ' overdue' : ''}`}>
                      {r.bill ? (
                        <label className="check flow-check">
                          <input type="checkbox" checked={r.bill.paid} disabled={r.bill.auto} onChange={() => togglePaid(r.bill!)} aria-label={`${r.label} paid${r.bill.auto ? ' by autopay' : ''}`} />
                        </label>
                      ) : (
                        <span className="flow-icon" aria-hidden>＋</span>
                      )}
                      <span className="flow-main">
                        <span className="flow-label">{r.label}</span>
                        <span className="muted small">
                          {fmtDate(r.date)}
                          {r.bill && !r.bill.paid && r.date < today && ' · overdue'}
                          {r.bill?.paid && (r.bill.auto ? ' · autopay' : ' · paid')}
                          {r.bill && !r.bill.paid && r.bill.bill.autopay && ' · autopay'}
                        </span>
                      </span>
                      <span className="flow-amount">{r.kind === 'bill' ? '−' : '+'}{money(r.amount)}</span>
                    </li>
                  ))}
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
