import { useState } from 'react';
import { onPaceOver, type BudgetStatus, type Budgets } from '../engine/spendPlan';
import { money } from './format';
import { href } from './route';
import Fold from './Fold';

/**
 * Money out this month that isn't a bill or a transfer, by category, against monthly budgets: a bar per budgeted
 * category with a mark for how far into the month it is, and an editor for the limits.
 */
export default function SpendingCard({
  status,
  monthName,
  monthDone,
  categories,
  budgets,
  lastMonth,
  onSave,
  proposeTo,
}: {
  status: BudgetStatus;
  monthName: string;
  /** How far through the month today is, 0–1. */
  monthDone: number;
  /** Categories that can have a budget, in order. */
  categories: string[];
  budgets: Budgets;
  /** Last month's spending by category, as a guide when setting limits. */
  lastMonth: Record<string, number>;
  /** Saves edited budgets; none for a partner's read-only view. */
  onSave?: (b: Budgets) => Promise<void>;
  /** A partner's view: the edit form drafts a plan and onSave sends it to this person to review, instead of saving. */
  proposeTo?: string;
}) {
  const [editing, setEditing] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const startEdit = () => {
    setError('');
    setEditing(Object.fromEntries(categories.map((c) => [c, budgets[c] ? String(budgets[c]) : ''])));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const next: Budgets = {};
    for (const [c, v] of Object.entries(editing)) {
      const n = Math.round(Number(v.replace(/[$,\s]/g, '')) * 100) / 100;
      if (v.trim() && (!Number.isFinite(n) || n < 0)) return setError(`${c}: enter an amount, or leave it blank for no limit.`);
      if (n > 0) next[c] = n;
    }
    // Keep limits for categories not shown (e.g. a custom category that has since been removed).
    for (const [c, v] of Object.entries(budgets)) if (!(c in editing)) next[c] = v;
    setSaving(true);
    try {
      await onSave?.(next);
      setEditing(null);
    } catch (err) {
      console.error(err);
      setError(proposeTo ? `Couldn't send that to ${proposeTo}. Check your connection and try again.` : "Couldn't save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const budgeted = status.budgeted > 0;
  return (
    <Fold
      card
      title={`${monthName} spending`}
      summary={`${money(status.spent)} spent${budgeted ? ` · ${money(status.left)} left of ${money(status.budgeted)}` : ''}`}
      open
      remember="budget.spending"
    >
      <p className="gross">{money(status.spent)}</p>
      <p className="muted small">
        So far this month, outside bills, from your connected accounts. Transfers and card payments are left out.
        {budgeted && <> <strong>{money(status.left)}</strong> left of {money(status.budgeted)} budgeted.</>}
      </p>

      {editing ? (
        <form onSubmit={save} className="budget-edit">
          <table className="breakdown">
            <thead><tr><th>Category</th><th className="num">Last month</th><th className="num">Monthly limit</th></tr></thead>
            <tbody>
              {categories.map((c) => (
                <tr key={c}>
                  <td><label htmlFor={`budget-${c}`}>{c}</label></td>
                  <td className="num muted">{lastMonth[c] ? money(lastMonth[c]) : '–'}</td>
                  <td className="num">
                    <input
                      id={`budget-${c}`}
                      className="budget-input"
                      inputMode="decimal"
                      placeholder="No limit"
                      value={editing[c] ?? ''}
                      onChange={(e) => setEditing({ ...editing, [c]: e.target.value })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {error && <p className="warn">{error}</p>}
          <div className="row">
            <button type="submit" disabled={saving}>{saving ? (proposeTo ? 'Sending…' : 'Saving…') : proposeTo ? `Send to ${proposeTo} for review` : 'Save budgets'}</button>
            <button type="button" className="ghost" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <>
          {status.rows.length > 0 && (
            <ul className="budgetlist">
              {status.rows.map((r) => {
                const over = r.left !== null && r.left < 0;
                const pace = onPaceOver(r);
                return (
                  <li key={r.category}>
                    <div className="budget-head">
                      <span>
                        <a className="code-link" href={href({ view: 'transactions', category: r.category })}>{r.category}</a>
                        {r.count > 0 && <span className="muted small"> · {r.count}</span>}
                      </span>
                      <span className="num">
                        {money(r.spent)}
                        {r.limit !== null && <span className="muted small"> of {money(r.limit)}</span>}
                      </span>
                    </div>
                    {r.limit !== null && (
                      <>
                        <div className="pacing-track budget-track" aria-hidden>
                          <div className={`pacing-fill ${over ? 'over' : 'earned'}`} style={{ left: 0, width: `${Math.min(100, (r.spent / r.limit) * 100)}%` }} />
                          <div className="pacing-mark" style={{ left: `${monthDone * 100}%` }} title="How far into the month it is" />
                        </div>
                        <p className="small budget-note">
                          {over ? <span className="down">{money(-r.left!)} over</span> : <span className="muted">{money(r.left!)} left</span>}
                          {pace && <span className="down"> · on pace for {money(r.projected!)}</span>}
                        </p>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="small">
            <a className="code-link" href={href({ view: 'transactions' })}>View transactions</a>
            {onSave && (
              <>
                <span className="muted"> · </span>
                <button type="button" className="code-link" onClick={startEdit}>{proposeTo ? 'Plan budgets' : budgeted ? 'Edit budgets' : 'Set budgets'}</button>
              </>
            )}
          </p>
        </>
      )}
    </Fold>
  );
}
