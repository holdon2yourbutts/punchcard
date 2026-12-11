import { addDays, parseDate } from '../engine/dates';
import { matchDeposits } from '../engine/bank';
import { paycheckArrival } from '../engine/budget';
import { payPeriodsPaidIn, type PayPeriod } from '../engine/payPeriod';
import { withholdingDrag, type TaxSettings } from '../engine/taxes';
import { usePaychecks } from '../data/usePaychecks';
import { useUserData } from '../data/userData';
import { fmtDate, money } from './format';

/**
 * How this check's income tax withholding compares with the year's projected rate. Payroll withholds as if every
 * check were this big, so an overtime check is over-withheld (and a light one under-withheld); it evens out at tax time.
 */
export function WithholdingDragNote({ gross, payDate, tax }: { gross: number; payDate: string; tax: TaxSettings }) {
  const year = parseDate(payDate)[0];
  const periods = payPeriodsPaidIn(year);
  const { paychecks } = usePaychecks(periods[0].start, periods.length);
  if (!paychecks) return null;
  const drag = withholdingDrag(gross, paychecks.map((c) => c.summary.gross), tax, year, periods.length, payDate);
  if (!drag || Math.abs(drag.extra) < 5) return null;
  const rate = `${(drag.yearRate * 100).toFixed(1)}%`;
  return (
    <p className="small drag-note">
      {drag.extra > 0 ? (
        <>
          <strong>About {money(drag.extra)} over-withheld</strong> for this check's size. Payroll withheld {money(drag.withheld)} federal and California income tax,
          as if every check were this big; at your projected {year} rate ({rate}) it would be {money(drag.atYearRate)}. It isn't lost: it comes back
          when you file (or lowers what you owe).
        </>
      ) : (
        <>
          <strong>About {money(-drag.extra)} under-withheld</strong> compared with your projected {year} rate ({rate}): a lighter check is withheld at a
          lower bracket. Bigger checks make up for it.
        </>
      )}
    </p>
  );
}

/** Whether this paycheck's deposit showed up at the bank, and how it compares with what the app expected. */
export function DepositCheck({ period, expected, label }: { period: PayPeriod; expected: number; label: string }) {
  const { bank, budget, env } = useUserData();
  if (!bank || bank.revoked) return null;
  const arrival = paycheckArrival(period, budget.paycheckDayEarly);
  // Only where bank data covers it: SimpleFIN sends the last 60 days.
  if (arrival > env.today || arrival < addDays(env.today, -55)) return null;
  const match = matchDeposits([{ key: 'pay', name: 'Paycheck', date: arrival, amount: expected }], bank.transactions.filter((t) => !t.pending)).get('pay');
  return (
    <p className="small">
      {match ? (
        <>
          <span className="up">✓</span> Deposited <strong>{money(match.txn.amount)}</strong> on {fmtDate(match.txn.date)}
          <span className="muted">
            {' '}· {Math.abs(match.diff) < 0.01 ? `matches the ${label}` : `${match.diff > 0 ? '+' : '−'}${money(Math.abs(match.diff))} vs the ${label} ${money(expected)}`}
          </span>
        </>
      ) : (
        <span className="muted">No deposit near {money(expected)} found around {fmtDate(arrival)} yet.</span>
      )}
    </p>
  );
}
