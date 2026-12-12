import { useEffect, useState } from 'react';
import { deleteInboxItem, updateInboxItem, type InboxItem } from '../data/inbox';
import { useInbox } from '../data/useInbox';
import { settled } from '../data/store';
import { useUserData } from '../data/userData';
import { categoryList } from '../engine/bank';
import { money } from '../ui/format';

const when = (ms: number) =>
  ms ? new Date(ms).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Just now';

/** A budget plan she sent: each category against the current limit, applied one by one or all at once. */
function BudgetPlan({ item, onError }: { item: InboxItem; onError: (m: string) => void }) {
  const { uid, bankPrefs, saveBankPrefs } = useUserData();
  const [busy, setBusy] = useState(false);
  const plan = item.budgets ?? {};
  const rows = Object.entries(plan).sort((a, b) => b[1] - a[1]);
  const remaining = rows.filter(([c]) => !item.applied.includes(c));
  const decided = item.status === 'applied' || item.status === 'rejected';

  const apply = async (cats: string[]) => {
    setBusy(true);
    try {
      const known = categoryList(bankPrefs);
      const added = cats.filter((c) => !known.includes(c));
      const fail = () => onError("That didn't save once you were back online. Check your budgets and try again.");
      await settled(
        saveBankPrefs({ budgets: { ...bankPrefs.budgets, ...Object.fromEntries(cats.map((c) => [c, plan[c]])) }, ...(added.length ? { custom: [...bankPrefs.custom, ...added] } : {}) }),
        fail,
      );
      const applied = [...new Set([...item.applied, ...cats])];
      await settled(updateInboxItem(uid, item.id, { status: applied.length >= rows.length ? 'applied' : 'partial', applied }), fail);
    } catch (e) {
      console.error(e);
      onError("Couldn't apply that. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  const reject = () => settled(updateInboxItem(uid, item.id, { status: 'rejected', applied: item.applied }), () => onError("Couldn't save. Try again.")).catch(() => onError("Couldn't save. Try again."));

  return (
    <div className="proposal">
      <table className="breakdown">
        <thead><tr><th>Category</th><th className="num">Now</th><th className="num">{item.fromName}'s</th><th /></tr></thead>
        <tbody>
          {rows.map(([c, v]) => {
            const now = bankPrefs.budgets[c];
            const done = item.applied.includes(c);
            return (
              <tr key={c}>
                <td>{c}</td>
                <td className="num muted">{now ? money(now) : '—'}</td>
                <td className="num">{money(v)}</td>
                <td className="num">
                  {done ? <span className="status saved small">✓</span> : !decided && now !== v ? (
                    <button type="button" className="code-link" disabled={busy} onClick={() => apply([c])}>Apply</button>
                  ) : now === v ? <span className="muted small">same</span> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="total">
            <td>Total</td>
            <td className="num muted">{money(Object.values(bankPrefs.budgets).reduce((s, v) => s + v, 0))}</td>
            <td className="num">{money(rows.reduce((s, [, v]) => s + v, 0))}</td>
            <td />
          </tr>
        </tfoot>
      </table>
      {item.status === 'rejected' ? (
        <p className="muted small">You passed on this plan.</p>
      ) : item.status === 'applied' ? (
        <p className="status saved small">✓ Applied</p>
      ) : (
        <div className="row-buttons">
          <button type="button" disabled={busy || !remaining.length} onClick={() => apply(remaining.map(([c]) => c))}>
            {item.applied.length ? `Apply the other ${remaining.length}` : 'Apply all'}
          </button>
          <button type="button" className="ghost" disabled={busy} onClick={reject}>{item.applied.length ? 'Done' : 'Reject'}</button>
        </div>
      )}
      <p className="muted small">Categories not in {item.fromName}'s plan keep their current limits.</p>
    </div>
  );
}

/** What the other person sent: Ask Claude replies and conversations, and budget plans to review. */
export default function InboxView() {
  const { uid } = useUserData();
  const items = useInbox();
  const [error, setError] = useState('');

  // Seen: new messages become read (budget plans stay open until applied or rejected).
  useEffect(() => {
    for (const x of items ?? []) if (x.status === 'new') updateInboxItem(uid, x.id, { status: 'read', applied: x.applied }).catch((e) => console.error(e));
  }, [items, uid]);

  if (!items) return <p className="muted">Loading…</p>;
  if (!items.length) {
    return (
      <section className="card">
        <p className="muted">Nothing yet. When your partner sends you something from Ask Claude (a reply or a whole conversation), or a budget plan to review, it shows up here.</p>
      </section>
    );
  }
  const remove = (x: InboxItem) => {
    if (!confirm('Delete this from your inbox?')) return;
    deleteInboxItem(uid, x.id).catch(() => setError("Couldn't delete it. Try again."));
  };
  return (
    <>
      {error && <p className="warn">{error}</p>}
      {items.map((x) => (
        <section className="card inbox-item" key={x.id}>
          <p className="muted small">
            <strong>{x.fromName}</strong> · {when(x.created)} · {x.kind === 'budget' ? 'Budget plan' : x.kind === 'chat' ? 'Ask Claude conversation' : 'From Ask Claude'}
          </p>
          {x.question && <p className="muted small">{x.fromName} asked: “{x.question}”</p>}
          {x.kind === 'chat' && (
            <div className="chat shared-chat">
              {x.turns.map((t, i) => (
                <div key={i} className={`bubble ${t.role}`}>
                  <p className="muted small bubble-who">{t.role === 'user' ? x.fromName : 'Claude'}</p>
                  <div className="bubble-text">{t.text}</div>
                </div>
              ))}
            </div>
          )}
          {x.text && <div className="bubble-text">{x.text}</div>}
          {x.kind === 'budget' && x.budgets && <BudgetPlan item={x} onError={setError} />}
          <p className="small">
            <button type="button" className="link" onClick={() => remove(x)}>Delete</button>
          </p>
        </section>
      ))}
    </>
  );
}

