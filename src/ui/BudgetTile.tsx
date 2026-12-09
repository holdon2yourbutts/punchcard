import type { useMoney } from '../data/useMoney';
import { money } from './format';
import { href } from './route';

/** Home's glance at the budget: safe to spend, budgets left, anything over, repeating charges to look at. */
export default function BudgetTile({ m }: { m: ReturnType<typeof useMoney> }) {
  const { safe, status, plan, repeating } = m;
  if (!safe && !status && !plan) return null;
  const over = status?.rows.filter((r) => r.left !== null && r.left < 0) ?? [];
  const priceUp = repeating.some((r) => r.change && r.change.to > r.change.from);
  return (
    <section className="card">
      <h2><a className="tile-link" href={href({ view: 'budget' })}>Budget ›</a></h2>
      <div className="stats">
        {safe && (
          <div>
            <span className="muted">Safe to spend</span>
            <strong className={safe.amount < 0 ? 'down' : ''}>{money(safe.amount)}</strong>
            <span className="muted small">≈ {money(safe.perDay)}/day to payday</span>
          </div>
        )}
        {status && status.budgeted > 0 ? (
          <div>
            <span className="muted">Budgets</span>
            <strong>{money(status.left)}</strong>
            <span className="muted small">left of {money(status.budgeted)}</span>
          </div>
        ) : status ? (
          <div>
            <span className="muted">{m.monthName} spending</span>
            <strong>{money(status.spent)}</strong>
            <span className="muted small">no budgets yet</span>
          </div>
        ) : null}
        {plan && (
          <div>
            <span className="muted">Free each month</span>
            <strong className={plan.free < 0 ? 'down' : ''}>{money(plan.free)}</strong>
            <span className="muted small">at base pay</span>
          </div>
        )}
      </div>
      {(over.length > 0 || repeating.length > 0) && (
        <p className="small">
          {over.length > 0 && <span className="down">Over: {over.map((r) => r.category).join(', ')}</span>}
          {over.length > 0 && repeating.length > 0 && <span className="muted"> · </span>}
          {repeating.length > 0 && (
            <a className="code-link" href={href({ view: 'budget' })}>
              {repeating.length} repeating charge{repeating.length === 1 ? '' : 's'} to review{priceUp ? ' (a price went up)' : ''}
            </a>
          )}
        </p>
      )}
    </section>
  );
}
