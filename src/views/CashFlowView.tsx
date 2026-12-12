import { useState } from 'react';
import { activeBills, monthIncome, monthTitle, monthlyAmount, setPaid, type BillDue } from '../engine/budget';
import { useMoney } from '../data/useMoney';
import { useMonthFlow } from '../data/useMonthFlow';
import { useUserData } from '../data/userData';
import { fmtDate, money } from '../ui/format';
import BillMarks from '../ui/BillMarks';
import Fold from '../ui/Fold';
import MonthPicker from '../ui/MonthPicker';
import { href } from '../ui/route';

/** Months it can show: this one and the next 11. */
const MONTHS = 12;

/** Each month's paychecks, other income and bills in date order, with the checking balance after each. */
export default function CashFlowView() {
  const { budget, saveBudget } = useUserData();
  const mp = useMoney();
  const { today, y, m, monthName, amountOf, monthChecks, checking, billMatches, billPartial, depositMatches, bankOn } = mp;
  const [error, setError] = useState('');
  /** The month shown, as months after this one. */
  const [offset, setOffset] = useState(0);
  const { group, rows, balance, fromBills, missed } = useMonthFlow(mp, offset);
  const month = monthChecks ? monthIncome(today, monthChecks.map(amountOf), budget) : null;
  const empty = !budget.bills.length && !budget.incomes.length;

  const togglePaid = (b: BillDue, paid: boolean) => {
    setError('');
    saveBudget({ bills: setPaid(budget, b.bill.id, b.due, paid).bills }).catch((e) => {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    });
  };

  const perMonth = (xs: { amount: number; recurrence: { frequency: Parameters<typeof monthlyAmount>[1] } }[]) =>
    xs.reduce((s, x) => s + monthlyAmount(x.amount, x.recurrence.frequency), 0);
  const coming = rows.filter((r) => r.kind === 'paycheck' || r.kind === 'income').reduce((s, r) => s + r.amount, 0);
  const bills = rows.filter((r) => r.kind === 'bill').reduce((s, r) => s + r.amount, 0);
  const unpaid = rows.filter((r) => r.bill && (!r.bill.paid || missed(r)) && !billMatches.has(r.key)).reduce((s, r) => s + r.amount, 0);

  return (
    <>
      <section className="card">
        <MonthPicker label={monthTitle(today, offset)} offset={offset} months={MONTHS} start={[y, m]} onPick={setOffset} />
        {empty && (
          <p className="muted">
            <a href={href({ view: 'bills' })}>Add your bills and other income</a> to see each month's income and bills.
          </p>
        )}
        {balance && checking && (
          <div className="stats">
            <div><span className="muted">{checking.name} now</span><strong>{money(balance.start)}</strong></div>
            <div>
              <span className="muted">Lowest</span>
              <strong className={balance.low.balance < 0 ? 'down' : ''}>{money(balance.low.balance)}</strong>
              {balance.low.key && <span className="muted small">{fmtDate(balance.low.date)}</span>}
            </div>
            <div><span className="muted">Month ends at</span><strong>{money(balance.end)}</strong></div>
          </div>
        )}
        {error && <p className="warn">{error}</p>}
        {!group && <p className="muted">Loading…</p>}
        {!empty && group && !rows.length && <p className="muted">Nothing due or coming in.</p>}
        {!empty && group && rows.length > 0 && (
          <div className="cashflow">
            <ul className="flowlist">
              {rows.map((r) => {
                const clearedTxn = r.bill ? billMatches.get(r.key) : undefined;
                const deposit = r.bill ? undefined : depositMatches.get(r.key);
                const gone = missed(r);
                const paid = (!!r.bill?.paid && !gone) || !!clearedTxn;
                const after = balance?.points.get(r.key);
                return (
                  <li key={r.key} className={`${r.kind}${paid ? ' paid' : ''}${r.bill && !paid && r.date < today ? ' overdue' : ''}`}>
                    {r.bill ? (
                      <label className="check flow-check">
                        <input
                          type="checkbox"
                          checked={paid}
                          disabled={(r.bill.auto && !gone) || (!!clearedTxn && !r.bill.paid)}
                          onChange={() => togglePaid(r.bill!, !paid)}
                          aria-label={`${r.label} paid${clearedTxn ? ' (cleared at the bank)' : r.bill.auto ? ' by autopay' : ''}`}
                        />
                      </label>
                    ) : (
                      <span className="flow-icon" aria-hidden>{r.kind === 'transfer' ? '⇄' : deposit ? '✓' : '＋'}</span>
                    )}
                    <span className="flow-main">
                      <span className="flow-label">{r.label}</span>
                      <span className="muted small">
                        {fmtDate(r.date)}
                        {r.bill && !paid && r.date < today && !gone && !r.bill.unpaid && ' · overdue'}
                        {r.bill?.unpaid && ' · marked not paid'}
                        {!paid && billPartial.get(r.key) && ` · ${money(billPartial.get(r.key)!.paid)} of ${money(r.amount)} paid so far`}
                        {gone && ' · autopay not seen at the bank'}
                        {fromBills(r) && ' · from Bills'}
                        {r.kind === 'transfer' && ' · from Everyday'}
                        {clearedTxn
                          ? ` · ${clearedTxn.manual ? 'linked' : 'cleared'} ${fmtDate(clearedTxn.txn.date)}${clearedTxn.txns.length > 1 ? ` (${clearedTxn.txns.length} charges)` : ''}${Math.abs(clearedTxn.diff) >= 0.01 ? ` · est. ${money(clearedTxn.paid - clearedTxn.diff)}` : ''}`
                          : r.bill?.paid && !gone
                            ? r.bill.auto ? ' · autopay' : ' · paid'
                            : r.bill?.bill.autopay && !gone && !r.bill.unpaid ? ' · autopay' : ''}
                        {deposit && ` · deposited ${money(deposit.txn.amount)}${deposit.txn.date !== r.date ? ` ${fmtDate(deposit.txn.date)}` : ''}`}
                      </span>
                      {r.bill && !clearedTxn && <BillMarks b={r.bill} missed={gone} assumed={!bankOn && !!r.bill.auto} />}
                    </span>
                    <span className="flow-end">
                      <span className="flow-amount">{r.kind === 'bill' || r.kind === 'transfer' ? '−' : '+'}{money(r.amount)}</span>
                      {after && (
                        <span className={`flow-balance small${after.key === balance?.low.key ? ' low' : ''}${after.balance < 0 ? ' down' : ''}`} title="Everyday balance after this">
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
        )}
        {!empty && (
          <p className="muted small">
            <a href={href({ view: 'bills' })}>Edit bills &amp; income</a>
          </p>
        )}
      </section>

      {month && (
        <Fold card title={`${monthName} income`} summary={`${money(month.total)} · ${money(month.total - month.bills)} left after bills`} remember="flow.income">
          <div className="stats">
            <div><span className="muted">Received</span><strong>{money(month.received)}</strong></div>
            <div><span className="muted">Coming</span><strong>{money(month.upcoming)}</strong></div>
            <div><span className="muted">Bills</span><strong>{money(month.bills)}</strong></div>
          </div>
          <p className="muted small">
            {mp.takeHome ? 'Take-home' : 'Gross'} · {month.paycheckCount} paycheck{month.paycheckCount === 1 ? '' : 's'} {money(month.paychecks)}
            {month.other > 0 && ` · other income ${money(month.other)}`} · bills ≈ {money(perMonth(activeBills(budget.bills, today)))}/mo
          </p>
        </Fold>
      )}
    </>
  );
}
