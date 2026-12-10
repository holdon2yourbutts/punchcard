import type { SafeToSpend } from '../engine/spendPlan';
import { fmtDate, money } from './format';
import Fold from './Fold';

const names = (xs: { name: string }[]) => xs.map((x) => x.name || 'Unnamed').join(', ');

/** What's free to spend before the next paycheck, and how it's figured. */
export default function SafeToSpendCard({ s, accountName, hasBudgets, hasBillsAccount = false }: { s: SafeToSpend; accountName: string; hasBudgets: boolean; hasBillsAccount?: boolean }) {
  return (
    <section className="card">
      <h2>Safe to spend</h2>
      <p className={`gross${s.amount < 0 ? ' down' : ''}`}>{money(s.amount)}</p>
      <p className="muted small">
        {s.amount < 0
          ? `${s.owed > 0 ? 'Cards and bills' : 'Bills'} before payday are more than ${accountName} has. Payday is ${fmtDate(s.payday)}.`
          : <>Until payday, {fmtDate(s.payday)}. About <strong>{money(s.perDay)}</strong> a day for {s.days} day{s.days === 1 ? '' : 's'}.</>}
      </p>
      <Fold title="How it's figured" remember="budget.safe.how">
      <table className="breakdown">
        <caption className="sr-only">How safe to spend is figured</caption>
        <tbody>
          <tr><td>{accountName} now</td><td className="num">{money(s.balance)}</td></tr>
          {s.owed > 0 && <tr><td>Owed on credit cards<div className="muted small">Paid from {accountName}</div></td><td className="num">−{money(s.owed)}</td></tr>}
          <tr>
            <td>{hasBillsAccount ? `Bills ${accountName} pays before payday` : 'Bills before payday'}{s.bills.length > 0 && <div className="muted small">{names(s.bills)}</div>}</td>
            <td className="num">{s.billTotal ? `−${money(s.billTotal)}` : '–'}</td>
          </tr>
          {s.incomeTotal > 0 && (
            <tr><td>Other income before payday<div className="muted small">{names(s.income)}</div></td><td className="num">+{money(s.incomeTotal)}</td></tr>
          )}
          <tr>
            <td>
              Budgets until payday
              <div className="muted small">{hasBudgets ? 'What your category budgets still need for these days' : 'Set budgets on the spending card to hold back groceries, gas and the like'}</div>
            </td>
            <td className="num">{s.held ? `−${money(s.held)}` : '–'}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr className="total"><td>Safe to spend</td><td className={`num${s.amount < 0 ? ' down' : ''}`}>{money(s.amount)}</td></tr>
        </tfoot>
      </table>
      </Fold>
    </section>
  );
}
