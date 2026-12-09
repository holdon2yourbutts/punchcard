import type { MonthPlan } from '../engine/budget';
import { money } from './format';
import { href } from './route';
import Fold from './Fold';

const names = (xs: { name: string }[]) => xs.map((x) => x.name || 'Unnamed').join(', ');

/**
 * Which money pays which bills, at base pay: each paycheck and other income against the bills assigned to it, then
 * set-asides, leaving what's free every month without counting on overtime (shown separately as extra).
 */
export default function MonthPlanCard({ plan, extra, takeHome }: { plan: MonthPlan; extra: number; takeHome: boolean }) {
  const short = plan.buckets.filter((b) => b.left < 0);
  const shown = plan.buckets.filter((b) => b.income > 0 || b.bills.length);
  const assigned = plan.buckets.some((b) => b.bills.length);
  return (
    <Fold card title="Monthly plan" summary={`${money(plan.free)} free each month`} open remember="budget.plan">
      <p className={`gross${plan.free < 0 ? ' down' : ''}`}>{money(plan.free)}</p>
      <p className="muted small">
        Free each month to spend or invest, at base pay ({takeHome ? 'take-home' : 'gross'}, no overtime), after bills
        {plan.setAsides.length ? ' and set-asides' : ''}.
        {extra >= 1 && <> Overtime and extra pay add about <strong>{money(extra)}</strong> on top this month.</>}
      </p>
      <table className="breakdown plan">
        <thead>
          <tr><th>Paid from</th><th className="num">In</th><th className="num">Out</th><th className="num">Left</th></tr>
        </thead>
        <tbody>
          {shown.map((b) => (
            <tr key={b.source}>
              <td>
                {b.label}
                {b.bills.length > 0 && <div className="muted small">{names(b.bills)}</div>}
              </td>
              <td className="num">{money(b.income)}</td>
              <td className="num">{b.billTotal ? money(b.billTotal) : '–'}</td>
              <td className={`num${b.left < 0 ? ' down' : ''}`}>{money(b.left)}</td>
            </tr>
          ))}
          {plan.unassigned.length > 0 && (
            <tr>
              <td>Not assigned<div className="muted small">{names(plan.unassigned)}</div></td>
              <td className="num">–</td>
              <td className="num">{money(plan.unassigned.reduce((s, l) => s + l.amount, 0))}</td>
              <td className="num">−{money(plan.unassigned.reduce((s, l) => s + l.amount, 0))}</td>
            </tr>
          )}
          {plan.setAsides.length > 0 && (
            <tr>
              <td>Set-asides<div className="muted small">{names(plan.setAsides)}</div></td>
              <td className="num">–</td>
              <td className="num">{money(plan.setAsideTotal)}</td>
              <td className="num">−{money(plan.setAsideTotal)}</td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr className="total">
            <td>Free</td>
            <td className="num">{money(plan.baseIncome)}</td>
            <td className="num">{money(plan.bills + plan.setAsideTotal)}</td>
            <td className={`num${plan.free < 0 ? ' down' : ''}`}>{money(plan.free)}</td>
          </tr>
        </tfoot>
      </table>
      {short.map((b) => (
        <p className="warn" key={b.source}>{b.label}: its bills are {money(-b.left)} more than it brings in. Move some to other money.</p>
      ))}
      <p className="muted small">
        Monthly amounts: a yearly bill counts as 1/12 a month.{' '}
        {!assigned ? <>Pick what pays each bill in <a href={href({ view: 'bills' })}>Bills &amp; Income</a> to split this up.</> : <a href={href({ view: 'bills' })}>Edit</a>}
      </p>
    </Fold>
  );
}
