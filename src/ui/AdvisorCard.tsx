import { useEffect, useRef, useState } from 'react';
import { advisorContext } from '../data/advisorContext';
import { askAdvisor, type AdvisorAnswer, type ChatTurn } from '../data/aiApi';
import type { useMoney } from '../data/useMoney';
import { usePaychecks } from '../data/usePaychecks';
import { useUserData } from '../data/userData';
import { categoryList } from '../engine/bank';
import { isDate } from '../engine/dates';
import { fmtDate, money } from './format';
import Fold from './Fold';

interface Turn extends ChatTurn {
  budgets?: AdvisorAnswer['budgets'];
  goal?: AdvisorAnswer['goal'];
  billPlan?: AdvisorAnswer['billPlan'];
  /** What was applied from this answer. */
  applied?: Applied[];
}

type Applied = 'budgets' | 'goal' | 'bills';
const APPLIED: Applied[] = ['budgets', 'goal', 'bills'];

const STARTERS = ['Draft budgets for my categories', 'Which paycheck should pay which bills?', 'I want to save $1,000 for Christmas', 'Where can I cut back?'];
const storeKey = (uid: string) => `punchcard.advisor.${uid}`;
const newId = () => (crypto.randomUUID?.() ?? String(Date.now() + Math.random())).slice(0, 8);

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v));

/** Keeps only well-formed proposals from an answer (or a saved chat), so a malformed one can't break the page. */
function cleanBudgets(v: unknown): AdvisorAnswer['budgets'] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v
    .filter((b) => b && typeof b.category === 'string' && b.category.trim() && Number.isFinite(num(b.amount)))
    .map((b) => ({ category: String(b.category).trim(), amount: num(b.amount) }));
  return out.length ? out : undefined;
}

function cleanGoal(g: unknown): AdvisorAnswer['goal'] | undefined {
  if (!g || typeof g !== 'object') return undefined;
  const o = g as Record<string, unknown>;
  const [target, perPaycheck, monthly] = [num(o.target), num(o.perPaycheck), num(o.monthly)];
  if (typeof o.name !== 'string' || !o.name.trim() || !isDate(o.by) || ![target, perPaycheck, monthly].every(Number.isFinite)) return undefined;
  const shifts = num(o.extraShiftsPerMonth);
  return { name: o.name.trim(), target, by: o.by, perPaycheck, monthly, ...(Number.isFinite(shifts) && shifts > 0 ? { extraShiftsPerMonth: shifts } : {}) };
}

function cleanBillPlan(v: unknown): AdvisorAnswer['billPlan'] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v
    .filter((b) => b && typeof b.billId === 'string' && typeof b.from === 'string' && b.billId && b.from)
    .map((b) => ({ billId: String(b.billId), from: String(b.from) }));
  return out.length ? out : undefined;
}

function cleanTurn(t: unknown): Turn | null {
  if (!t || typeof t !== 'object') return null;
  const o = t as Record<string, unknown>;
  if ((o.role !== 'user' && o.role !== 'assistant') || typeof o.text !== 'string') return null;
  const applied = Array.isArray(o.applied) ? o.applied.filter((a): a is Applied => APPLIED.includes(a)) : undefined;
  return { role: o.role, text: o.text, budgets: cleanBudgets(o.budgets), goal: cleanGoal(o.goal), billPlan: cleanBillPlan(o.billPlan), applied };
}

function load(uid: string): Turn[] {
  try {
    const v = JSON.parse(localStorage.getItem(storeKey(uid)) ?? '[]');
    return Array.isArray(v) ? v.map(cleanTurn).filter((t): t is Turn => t !== null) : [];
  } catch {
    return [];
  }
}

function store(uid: string, turns: Turn[]) {
  try {
    localStorage.setItem(storeKey(uid), JSON.stringify(turns.slice(-40)));
  } catch {
    /* not kept on this device */
  }
}

interface Outcome {
  turns: Turn[];
  error?: string;
  /** The question to put back in the box when it failed. */
  draft?: string;
}

/**
 * Requests still waiting on Claude, by user. Kept outside the card so an answer isn't lost when the card unmounts
 * mid-request (leaving the page, the phone sleeping): it's saved when it arrives and a remounted card picks it up.
 */
const pending = new Map<string, Promise<Outcome>>();

/** Chat with Claude about the budget: it sees a summary of balances, bills, pay and spending, and can propose budgets and savings goals to apply. */
export default function AdvisorCard({ mp }: { mp: ReturnType<typeof useMoney> }) {
  const { uid, env, budget, saveBudget, bank, bankPrefs, saveBankPrefs } = useUserData();
  // This pay period and the next, with what's logged, for the shifts coming up.
  const { paychecks: upcoming } = usePaychecks(mp.today, 2);
  const [turns, setTurns] = useState<Turn[]>(() => load(uid));
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(() => pending.has(uid));
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);

  // Braces matter: an effect may only return a cleanup function, and scrollIntoView returns a Promise in newer browsers.
  useEffect(() => {
    store(uid, turns);
  }, [turns, uid]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [turns.length, busy]);

  const settle = (o: Outcome) => {
    if (!mounted.current) return;
    setTurns(o.turns);
    if (o.error) {
      setError(o.error);
      setDraft(o.draft ?? '');
    }
    setBusy(false);
  };

  // Mounted again while a request is out: wait for it here.
  useEffect(() => {
    mounted.current = true;
    const p = pending.get(uid);
    p?.then(settle); // busy already starts true when one is pending
    return () => {
      mounted.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  /** Asks `text` after the conversation `base`. */
  const send = (text: string, base: Turn[] = turns) => {
    const q = text.trim();
    if (!q || busy || pending.has(uid)) return;
    const next: Turn[] = [...base, { role: 'user', text: q }];
    setTurns(next);
    setDraft('');
    setError('');
    setBusy(true);
    const p: Promise<Outcome> = askAdvisor(
      next.map(({ role, text: t }) => ({ role, text: t })),
      advisorContext(mp, budget, bank, bankPrefs, { env, upcoming }),
    )
      .then((a): Outcome => {
        const reply = cleanTurn({ ...a, role: 'assistant', text: a?.reply });
        if (!reply) throw new Error('Claude’s answer came back empty. Try again.');
        return { turns: [...next, reply] };
      })
      .catch((e): Outcome => ({ turns: base, error: e instanceof Error ? e.message : String(e), draft: q }))
      .then((o) => {
        store(uid, o.turns);
        pending.delete(uid);
        return o;
      });
    pending.set(uid, p);
    p.then(settle);
  };

  // A question with no answer and nothing waiting: the page was closed or reloaded before Claude answered.
  const unanswered = !busy && turns.length > 0 && turns[turns.length - 1].role === 'user';

  /** Short names for where a bill is paid from. */
  const sourceName = (id: string | undefined) =>
    id === 'check1' ? 'The 5th check' : id === 'check2' ? 'The 20th check' : budget.incomes.find((x) => x.id === id)?.name || (id ? null : 'Not set');
  /** The proposed changes that still make sense: the bill exists and the source is real. */
  const billChanges = (plan: AdvisorAnswer['billPlan']) =>
    plan.flatMap((p) => {
      const bill = budget.bills.find((b) => b.id === p.billId);
      return bill && sourceName(p.from) ? [{ bill, from: p.from }] : [];
    });

  const applyBills = async (i: number, plan: AdvisorAnswer['billPlan']) => {
    setError('');
    const to = new Map(billChanges(plan).map((c) => [c.bill.id, c.from]));
    try {
      await saveBudget({ ...budget, bills: budget.bills.map((b) => (to.has(b.id) ? { ...b, from: to.get(b.id) } : b)) });
      markApplied(i, 'bills');
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    }
  };

  const markApplied = (i: number, what: Applied) =>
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
                  <strong>{t.goal.name}:</strong> {money(t.goal.target)} by {fmtDate(t.goal.by, true)} · {money(t.goal.perPaycheck)} a paycheck
                  {t.goal.extraShiftsPerMonth ? ` · with ${t.goal.extraShiftsPerMonth} extra shift${t.goal.extraShiftsPerMonth === 1 ? '' : 's'} a month` : ''}
                </p>
                {t.applied?.includes('goal') ? (
                  <p className="status saved small">✓ Added to set-asides ({money(t.goal.monthly)} a month)</p>
                ) : (
                  <button type="button" onClick={() => applyGoal(i, t.goal!)}>Add as a set-aside, {money(t.goal.monthly)}/month</button>
                )}
              </div>
            )}
            {t.billPlan && billChanges(t.billPlan).length > 0 && (
              <div className="proposal">
                <table className="breakdown">
                  <thead><tr><th>Bill</th><th>Now</th><th>Pay from</th></tr></thead>
                  <tbody>
                    {billChanges(t.billPlan).map(({ bill, from }) => (
                      <tr key={bill.id}>
                        <td>{bill.name} <span className="muted small">{money(bill.amount)}</span></td>
                        <td className="muted">{sourceName(bill.from) ?? 'Not set'}</td>
                        <td>{sourceName(from)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {t.applied?.includes('bills') ? (
                  <p className="status saved small">✓ Applied. See the monthly plan, or change it in Bills &amp; Income.</p>
                ) : (
                  <button type="button" onClick={() => applyBills(i, t.billPlan!)}>Pay bills from these paychecks</button>
                )}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="bubble assistant muted">Thinking…</div>}
        {unanswered && (
          <p className="muted small">
            No answer came back (the page was closed or reloaded while Claude was thinking).{' '}
            <button type="button" className="link" onClick={() => send(turns[turns.length - 1].text, turns.slice(0, -1))}>Ask again</button>
          </p>
        )}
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
