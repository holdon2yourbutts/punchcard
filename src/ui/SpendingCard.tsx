import type { Spending } from '../engine/bank';
import { money } from './format';
import { href } from './route';

/** Money out this month that isn't a bill or a transfer, by category, with a way to the transactions behind it. */
export default function SpendingCard({ s, monthName }: { s: Spending; monthName: string }) {
  return (
    <section className="card">
      <h2>{monthName} spending</h2>
      <p className="gross">{money(s.total)}</p>
      <p className="muted small">So far this month, outside bills, from your connected accounts. Transfers and card payments are left out.</p>
      {s.byCategory.length > 0 && (
        <table className="breakdown">
          <caption className="sr-only">Spending by category</caption>
          <tbody>
            {s.byCategory.map((c) => (
              <tr key={c.category}>
                <td><a className="code-link" href={href({ view: 'transactions', category: c.category })}>{c.category}</a><span className="muted small"> · {c.count}</span></td>
                <td className="num">{money(c.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="small">
        <a className="code-link" href={href({ view: 'transactions' })}>View transactions</a>
      </p>
    </section>
  );
}
