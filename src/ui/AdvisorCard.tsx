import { useEffect, useRef, useState } from 'react';
import { advisorContext } from '../data/advisorContext';
import { askAdvisor, type AdvisorAnswer, type ChatTurn } from '../data/aiApi';
import type { useMoney } from '../data/useMoney';
import { useUserData } from '../data/userData';
import { categoryList } from '../engine/bank';
import { fmtDate, money } from './format';
import Fold from './Fold';

interface Turn extends ChatTurn {
  budgets?: AdvisorAnswer['budgets'];
  goal?: AdvisorAnswer['goal'];
  /** What was applied from this answer. */
  applied?: ('budgets' | 'goal')[];
}

const STARTERS = ['Draft budgets for my categories', 'Give me a monthly checkup', 'I want to save $1,000 for Christmas', 'Where can I cut back?'];
const storeKey = (uid: string) => `punchcard.advisor.${uid}`;
const newId = () => (crypto.randomUUID?.() ?? String(Date.now() + Math.random())).slice(0, 8);

function load(uid: string): Turn[] {
  try {
    const v = JSON.parse(localStorage.getItem(storeKey(uid)) ?? '[]');
    return Array.isArray(v) ? v.filter((t) => (t?.role === 'user' || t?.role === 'assistant') && typeof t.text === 'string') : [];
  } catch {
    return [];
  }
}

/** Chat with Claude about the budget: it sees a summary of balances, bills, pay and spending, and can propose budgets and savings goals to apply. */
export default function AdvisorCard({ mp }: { mp: ReturnType<typeof useMoney> }) {
  const { uid, budget, saveBudget, bank, bankPrefs, saveBankPrefs } = useUserData();
  const [turns, setTurns] = useState<Turn[]>(() => load(uid));
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(storeKey(uid), JSON.stringify(turns.slice(-40)));
    } catch {
      /* not kept on this device */
    }
  }, [turns, uid]);
  useEffect(() => endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), [turns.length, busy]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    const next: Turn[] = [...turns, { role: 'user', text: q }];
    setTurns(next);
    setDraft('');
    setError('');
    setBusy(true);
    try {
      const a = await askAdvisor(
        next.map(({ role, text: t }) => ({ role, text: t })),
        advisorContext(mp, budget, bank, bankPrefs),
      );
      setTurns([...next, { role: 'assistant', text: a.reply, budgets: a.budgets?.length ? a.budgets : undefined, goal: a.goal ?? undefined }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setTurns(turns);
      setDraft(q);
    } finally {
      setBusy(false);
    }
  };

  const markApplied = (i: number, what: 'budgets' | 'goal') =>
    setTurns((ts) => ts.map((t, j) => (j === i ? { ...t, applied: [...(t.applied ?? []), what] } : t)));

  const applyBudgets = async (i: number, proposed: AdvisorAnswer['budgets']) => {
    setError('');
    const known = categoryList(bankPrefs);
    const budgets = Object.fromEntries(proposed.filter((b) => b.amount > 0).map((b) => [b.category, Math.round(b.amount * 100) / 100]));
    const custom = [...bankPrefs.custom, ...proposed.map((b) => b.category).filter((c) => !known.includes(c))];
    try {
      await saveBankPrefs({ ...bankPrefs, budgets, custom: [...new Set(custom)] });
      markApplied(i, 'budgets');
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    }
  };

  const applyGoal = async (i: number, goal: NonNullable<AdvisorAnswer['goal']>) => {
    setError('');
    const list = budget.setAsides ?? [];
    const same = list.find((s) => s.name.trim().toLowerCase() === goal.name.trim().toLowerCase());
    const amount = Math.round(goal.monthly * 100) / 100;
    const setAsides = same ? list.map((s) => (s === same ? { ...s, amount } : s)) : [...list, { id: newId(), name: goal.name, amount }];
    try {
      await saveBudget({ ...budget, setAsides });
      markApplied(i, 'goal');
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    }
  };

  const last = [...turns].reverse().find((t) => t.role === 'assistant');
  return (
    <Fold card title="Ask Claude" summary={last ? last.text.slice(0, 80) + (last.text.length > 80 ? '…' : '') : 'Budgets, goals and what-ifs'} open remember="budget.advisor">
      {turns.length === 0 && (
        <p className="muted small">
          Ask about your budget, a savings goal, or whether you can afford something. Claude sees a summary of your balances, bills, pay and
          spending, and can draft budgets and savings plans for you to apply.
        </p>
      )}
      <div className="chat">
        {turns.map((t, i) => (
          <div key={i} className={`bubble ${t.role}`}>
            <div className="bubble-text">{t.text}</div>
            {t.budgets && (
              <div className="proposal">
                <table className="breakdown">
                  <thead><tr><th>Category</th><th className="num">Now</th><th className="num">Suggested</th></tr></thead>
                  <tbody>
                    {t.budgets.map((b) => (
                      <tr key={b.category}>
                        <td>{b.category}</td>
                        <td className="num muted">{bankPrefs.budgets[b.category] ? money(bankPrefs.budgets[b.category]) : '–'}</td>
                        <td className="num">{money(b.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="total"><td>Total</td><td className="num muted">{money(Object.values(bankPrefs.budgets).reduce((s, v) => s + v, 0))}</td><td className="num">{money(t.budgets.reduce((s, b) => s + b.amount, 0))}</td></tr>
                  </tfoot>
                </table>
                {t.applied?.includes('budgets') ? (
                  <p className="status saved small">✓ Budgets applied</p>
                ) : (
                  <button type="button" onClick={() => applyBudgets(i, t.budgets!)}>Apply these budgets</button>
                )}
              </div>
            )}
            {t.goal && (
              <div className="proposal">
                <p className="small">
                  <strong>{t.goal.name}:</strong> {money(t.goal.target)} by {fmtDate(t.goal.by)} · {money(t.goal.perPaycheck)} a paycheck
                </p>
                {t.applied?.includes('goal') ? (
                  <p className="status saved small">✓ Added to set-asides ({money(t.goal.monthly)} a month)</p>
                ) : (
                  <button type="button" onClick={() => applyGoal(i, t.goal!)}>Add as a set-aside, {money(t.goal.monthly)}/month</button>
                )}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="bubble assistant muted">Thinking…</div>}
        <div ref={endRef} />
      </div>
      {error && <p className="warn">{error}</p>}
      {turns.length === 0 && (
        <div className="chips">
          {STARTERS.map((s) => (
            <button key={s} type="button" className="chip" disabled={busy} onClick={() => send(s)}>{s}</button>
          ))}
        </div>
      )}
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <textarea
          value={draft}
          rows={2}
          placeholder="e.g. Can I afford a $600 trip in February?"
          aria-label="Message to Claude"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send(draft);
            }
          }}
        />
        <button type="submit" disabled={busy || !draft.trim()}>Send</button>
      </form>
      <p className="muted small">
        Sends Claude (Anthropic) a summary of your accounts, bills, pay and spending. Not professional financial advice.
        {turns.length > 0 && (
          <>
            {' · '}
            <button type="button" className="link" disabled={busy} onClick={() => { setTurns([]); setError(''); }}>New conversation</button>
          </>
        )}
      </p>
    </Fold>
  );
}
