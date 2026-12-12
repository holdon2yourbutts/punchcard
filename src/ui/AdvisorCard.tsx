import { useEffect, useRef, useState } from 'react';
import { replyArrived } from './chatUnread';
import { newChatId, openChatId, setOpenChat, takeLocalChats, type SavedChat } from '../data/advisorChats';
import { advisorContext, suggestionContext } from '../data/advisorContext';
import { askAdvisor, NeedsConfirm, suggestQuestions, type AdvisorAnswer, type ChatTurn } from '../data/aiApi';
import type { useMoney } from '../data/useMoney';
import { usePaychecks } from '../data/usePaychecks';
import { deleteChat, markSuggestionUsed, saveChat, settled, saveSuggestions, watchChats, watchSuggestions, type Suggestions } from '../data/store';
import { useUserData } from '../data/userData';
import { assignCategory, categoryList, hasKeyword } from '../engine/bank';
import { usableKeyword } from '../engine/claudeData';
import { isDate } from '../engine/dates';
import { FREQUENCIES, type Bill } from '../engine/budget';
import { fmtDate, money } from './format';
import CostConfirm from './CostConfirm';
import { sendTo } from '../data/inbox';

interface Turn extends ChatTurn {
  budgets?: AdvisorAnswer['budgets'];
  goal?: AdvisorAnswer['goal'];
  billPlan?: AdvisorAnswer['billPlan'];
  categorize?: AdvisorAnswer['categorize'];
  newBills?: AdvisorAnswer['newBills'];
  billPayees?: AdvisorAnswer['billPayees'];
  /** What was applied from this answer. */
  applied?: Applied[];
}

type Applied = 'budgets' | 'goal' | 'bills' | 'categories' | 'newBills' | 'payees';
const APPLIED: Applied[] = ['budgets', 'goal', 'bills', 'categories', 'newBills', 'payees'];

const STARTERS = ['Draft budgets for my categories', 'Which paycheck should pay which bills?', 'I want to save $1,000 for Christmas', 'Where can I cut back?'];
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

function cleanCategorize(v: unknown): AdvisorAnswer['categorize'] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v
    .filter((c) => c && typeof c.category === 'string' && c.category.trim())
    .map((c) => ({
      category: String(c.category).trim().slice(0, 40),
      keyword: typeof c.keyword === 'string' ? c.keyword.trim().toLowerCase().slice(0, 60) : '',
      transactions: (Array.isArray(c.transactions) ? c.transactions : [])
        .filter((x: { date?: unknown; amount?: unknown }) => isDate(x?.date) && typeof x?.amount === 'number')
        .slice(0, 50)
        .map((x: { date: string; amount: number }) => ({ date: x.date, amount: x.amount })),
      label: typeof c.label === 'string' ? c.label.slice(0, 80) : '',
    }))
    .filter((c) => c.keyword || c.transactions.length);
  return out.length ? out : undefined;
}

const FREQS = ['monthly', 'biweekly', 'weekly', 'yearly', 'once'] as const;
function cleanNewBills(v: unknown): AdvisorAnswer['newBills'] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v
    .filter((b) => b && typeof b.name === 'string' && b.name.trim() && typeof b.amount === 'number' && b.amount > 0 && isDate(b.firstDue) && FREQS.includes(b.frequency))
    .slice(0, 10)
    .map((b) => ({
      name: String(b.name).trim().slice(0, 60),
      amount: Math.round(b.amount * 100) / 100,
      frequency: b.frequency as (typeof FREQS)[number],
      firstDue: String(b.firstDue),
      autopay: b.autopay === true,
      why: typeof b.why === 'string' ? b.why.slice(0, 120) : '',
      payee: typeof b.payee === 'string' ? keywordOf(b.payee) : '',
    }));
  return out.length ? out : undefined;
}

/** Merchant words as bills keep them: lowercase letters, digits and single spaces. */
const keywordOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/s+/g, ' ').trim().slice(0, 60);

function cleanBillPayees(v: unknown): AdvisorAnswer['billPayees'] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v
    .filter((p) => p && typeof p.billId === 'string' && typeof p.payee === 'string' && keywordOf(p.payee))
    .slice(0, 10)
    .map((p) => ({ billId: String(p.billId), payee: keywordOf(p.payee), why: typeof p.why === 'string' ? p.why.slice(0, 120) : '' }));
  return out.length ? out : undefined;
}

function cleanTurn(t: unknown): Turn | null {
  if (!t || typeof t !== 'object') return null;
  const o = t as Record<string, unknown>;
  if ((o.role !== 'user' && o.role !== 'assistant') || typeof o.text !== 'string') return null;
  const applied = Array.isArray(o.applied) ? o.applied.filter((a): a is Applied => APPLIED.includes(a)) : undefined;
  return { role: o.role, text: o.text, budgets: cleanBudgets(o.budgets), goal: cleanGoal(o.goal), billPlan: cleanBillPlan(o.billPlan), categorize: cleanCategorize(o.categorize), newBills: cleanNewBills(o.newBills), billPayees: cleanBillPayees(o.billPayees), applied };
}

/** The latest saved chats by user, so a remounted card shows them at once. */
const chatCache = new Map<string, SavedChat<Turn>[]>();

/** The chat open in this visit (a new empty one after the app was closed), with what's known of it so far. */
function openChat(uid: string): { id: string; turns: Turn[] } {
  const open = openChatId(uid);
  const chat = open ? chatCache.get(uid)?.find((c) => c.id === open) : undefined;
  return { id: open ?? newChatId(), turns: chat?.turns ?? [] };
}

/** Saves without waiting: offline, Firestore keeps it on the device and sends it later. */
function keep(uid: string, id: string, turns: Turn[], updated?: number) {
  if (turns.length) saveChat(uid, id, turns, updated).catch((e) => console.error('chat not saved', e));
}

/** "Today", "Yesterday", or "Dec 3". */
function when(ms: number): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const ago = Math.round((day(new Date()) - day(new Date(ms))) / 86_400_000);
  return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

interface Outcome {
  /** The chat it was asked in. */
  chatId: string;
  turns: Turn[];
  error?: string;
  /** Near the daily limit: ask before sending again. */
  confirm?: NeedsConfirm;
  /** The question to put back in the box when it failed. */
  draft?: string;
}

/**
 * Requests still waiting on Claude, by user. Kept outside the card so an answer isn't lost when the card unmounts
 * mid-request (leaving the page, the phone sleeping): it's saved when it arrives and a remounted card picks it up.
 */
const pending = new Map<string, Promise<Outcome>>();

/** Suggestion requests already made this session (by user and basis), so a failure isn't retried on every render. */
const suggestAsked = new Set<string>();

/** What was being typed, by user, so closing the panel doesn't lose it. */
const drafts = new Map<string, string>();

/**
 * Chat with Claude about money and pay: it sees a summary of balances, bills, pay, hours and spending, and can propose
 * budgets, savings goals and which paycheck pays which bills. Shown in the Ask Claude panel (ClaudeSheet).
 */
export default function AdvisorCard({ mp, onClose }: { mp: ReturnType<typeof useMoney>; onClose: () => void }) {
  // Chats and suggestions belong to whoever is signed in (a partner has her own, private ones).
  const { selfUid: uid, uid: ownerUid, selfName, peerUid, peerName, env, budget, saveBudget, bank, bankPrefs, saveBankPrefs } = useUserData();
  /** Who's asking, so Claude knows whose income and accounts are whose. */
  const asking = { self: uid, owner: ownerUid, peerName, hasPeer: !!peerUid };

  // This pay period and the next, with what's logged, for the shifts coming up.
  const { paychecks: upcoming } = usePaychecks(mp.today, 2);
  const [start] = useState(() => openChat(uid));
  const [chatId, setChatId] = useState(start.id);
  const [turns, setTurns] = useState<Turn[]>(start.turns);
  /** Saved chats from the account, newest first (null until they've loaded). */
  const [chats, setChats] = useState<SavedChat<Turn>[] | null>(() => chatCache.get(uid) ?? null);
  const [chatsError, setChatsError] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [draft, setDraft] = useState(() => drafts.get(uid) ?? '');
  const [busy, setBusy] = useState(() => pending.has(uid));
  const [error, setError] = useState('');
  /** Replies and budget plans a partner sent the owner this session (by chat, turn and kind). */
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  /** Picking messages to share with the other person: the turn indexes ticked (null when not sharing). */
  const [sharing, setSharing] = useState<Set<number> | null>(null);
  /** A save that was queued offline and then turned down once back online. */
  const failLater = () => setError("That didn’t save once you were back online. Check it and try again.");
  /** A question held back by the cost warning, with the chat it goes after. */
  const [confirm, setConfirm] = useState<{ need: NeedsConfirm; question: string; base: Turn[] } | null>(null);
  /** The day's suggested questions (undefined while loading, null when there are none yet). */
  const [suggested, setSuggested] = useState<Suggestions | null | undefined>(undefined);
  const endRef = useRef<HTMLDivElement>(null);
  /** The newest message, so a reply opens at its top rather than its bottom. */
  const lastRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const chatRef = useRef(chatId);
  useEffect(() => {
    chatRef.current = chatId;
  }, [chatId]);

  useEffect(() => {
    drafts.set(uid, draft);
  }, [uid, draft]);

  // Braces matter: an effect may only return a cleanup function, and scrollIntoView returns a Promise in newer browsers.
  // The saved chats, live from the account. Chats kept only on this device by an older version are moved there first.
  useEffect(() => {
    for (const c of takeLocalChats(uid, cleanTurn)) keep(uid, c.id, c.turns, c.updated);
    return watchChats(
      uid,
      cleanTurn,
      (list) => {
        chatCache.set(uid, list);
        setChats(list);
        setChatsError(false);
        // Reloaded mid-chat: show it once it has loaded (unless something's already been typed into it).
        const open = list.find((c) => c.id === chatRef.current);
        if (open) setTurns((ts) => (ts.length ? ts : open.turns));
      },
      (e) => {
        console.error('chats not loaded', e);
        setChatsError(true);
      },
    );
  }, [uid]);

  // Save the open chat when it changes; just opening or loading one isn't a change.
  useEffect(() => {
    setOpenChat(uid, chatId);
    const saved = chatCache.get(uid)?.find((c) => c.id === chatId);
    if (saved && JSON.stringify(saved.turns) === JSON.stringify(turns.slice(-saved.turns.length || undefined))) return;
    keep(uid, chatId, turns);
  }, [turns, uid, chatId]);
  // A new reply (or the chat opening on one): show the top of Claude's message, so it reads from the start. While
  // waiting: show the question just sent and "Thinking…".
  const lastRole = turns.at(-1)?.role;
  useEffect(() => {
    if (lastRole === 'assistant' && !busy) lastRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    else endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [turns.length, busy, lastRole]);

  const settle = (o: Outcome) => {
    if (!mounted.current) return;
    if (o.chatId === chatRef.current) setTurns(o.turns);
    if (o.confirm) setConfirm({ need: o.confirm, question: o.draft ?? '', base: o.turns });
    else if (o.error) {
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

  // Suggested questions: made by Claude once a day (and when important dates change), shared by every device.
  useEffect(() => watchSuggestions(uid, setSuggested, (e) => console.error('suggestions not loaded', e)), [uid]);
  const basis = `${mp.today}|${JSON.stringify((budget.dates ?? []).map((d) => [d.name, d.date, d.holiday, d.yearly, d.amount]))}`;
  const ready = suggested !== undefined && !!mp.monthChecks && !!upcoming;
  useEffect(() => {
    const key = `${uid}|${basis}`;
    if (!ready || suggested?.basis === basis || suggestAsked.has(key)) return;
    suggestAsked.add(key);
    suggestQuestions(suggestionContext(mp, budget, bank, bankPrefs, { env, upcoming }, asking), suggested?.items ?? [])
      .then((r) => (r.suggestions.length ? saveSuggestions(uid, { basis, items: r.suggestions, made: Date.now() }) : undefined))
      .catch((e) => console.error('suggestions not made', e));
    // Made from whatever the numbers are once loaded; later changes wait for tomorrow (or a dates change).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, basis, uid]);
  // A picked suggestion isn't offered again until the next set is made.
  const chips = (suggested?.items.length ? suggested.items : STARTERS).filter((s) => !suggested?.used?.includes(s));

  /** Asks `text` after the conversation `base` (`confirmed`: they've agreed to go past the cost warning). */
  const send = (text: string, base: Turn[] = turns, confirmed = false) => {
    const q = text.trim();
    if (!q || busy || pending.has(uid)) return;
    const next: Turn[] = [...base, { role: 'user', text: q }];
    setTurns(next);
    setDraft('');
    setError('');
    setConfirm(null);
    setBusy(true);
    const id = chatId;
    const p: Promise<Outcome> = askAdvisor(
      next.map(({ role, text: t }) => ({ role, text: t })),
      advisorContext(mp, budget, bank, bankPrefs, { env, upcoming }, asking),
      confirmed,
    )
      .then((a): Outcome => {
        const reply = cleanTurn({ ...a, role: 'assistant', text: a?.reply });
        if (!reply) throw new Error('Claude’s answer came back empty. Try again.');
        return { chatId: id, turns: [...next, reply] };
      })
      .catch((e): Outcome => e instanceof NeedsConfirm ? { chatId: id, turns: base, confirm: e, draft: q } : ({ chatId: id, turns: base, error: e instanceof Error ? e.message : String(e), draft: q }))
      .then((o) => {
        keep(uid, o.chatId, o.turns);
        pending.delete(uid);
        replyArrived();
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

  /** Whether a proposed bill is already one (by name). */
  const isBill = (name: string) => budget.bills.some((b) => b.name.trim().toLowerCase() === name.trim().toLowerCase());
  const often = (f: string) => FREQUENCIES.find((x) => x.value === f)?.label.toLowerCase() ?? f;

  /** Add Claude's proposed bills (skipping any already there by name), as if added in Bills & income. */
  const applyNewBills = async (i: number, proposed: NonNullable<AdvisorAnswer['newBills']>) => {
    setError('');
    const adding = proposed.filter((b) => !isBill(b.name)).map((b): Bill => ({
      id: newId(),
      name: b.name,
      amount: b.amount,
      recurrence: { frequency: b.frequency, start: b.firstDue, end: null },
      paid: [],
      added: env.today,
      ...(b.autopay ? { autopay: true } : {}),
      ...(b.payee ? { payees: [b.payee] } : {}),
    }));
    try {
      if (adding.length) await settled(saveBudget({ bills: [...budget.bills, ...adding] }), failLater);
      markApplied(i, 'newBills');
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    }
  };

  /** Add Claude's payee words to existing bills, so their payments are matched (and never counted as spending). */
  const applyPayees = async (i: number, adds: NonNullable<AdvisorAnswer['billPayees']>) => {
    setError('');
    const bills = budget.bills.map((b) => {
      const more = adds.filter((a) => a.billId === b.id).map((a) => a.payee).filter((p) => !(b.payees ?? []).includes(p));
      return more.length ? { ...b, payees: [...(b.payees ?? []), ...more] } : b;
    });
    try {
      await settled(saveBudget({ bills }), failLater);
      markApplied(i, 'payees');
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    }
  };

  /** The transactions a proposed category change touches: every one with its keyword, or the listed ones. */
  const touched = (c: NonNullable<AdvisorAnswer['categorize']>[number]) => {
    const txns = bank?.transactions ?? [];
    const keyword = c.keyword ? usableKeyword(c.keyword, txns) : null;
    const listed = c.transactions.flatMap((x) => txns.filter((t) => t.date === x.date && Math.abs(t.amount - x.amount) < 0.005));
    return { keyword, listed, count: keyword ? txns.filter((t) => hasKeyword(t.description, keyword)).length : listed.length };
  };

  /** Apply Claude's category changes: keyword rules (now and future) and single transactions, saved like a change in Transactions. */
  const applyCategories = async (i: number, changes: NonNullable<AdvisorAnswer['categorize']>) => {
    setError('');
    const txns = bank?.transactions ?? [];
    let next = { byTxn: bankPrefs.byTxn, rules: bankPrefs.rules, custom: bankPrefs.custom };
    for (const c of changes) {
      const { keyword, listed } = touched(c);
      if (!keyword && !listed.length) continue;
      next = assignCategory(next, listed, c.category, keyword, txns);
    }
    try {
      await settled(saveBankPrefs(next), failLater);
      markApplied(i, 'categories');
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    }
  };

  const applyBills = async (i: number, plan: AdvisorAnswer['billPlan']) => {
    setError('');
    const to = new Map(billChanges(plan).map((c) => [c.bill.id, c.from]));
    try {
      await settled(saveBudget({ bills: budget.bills.map((b) => (to.has(b.id) ? { ...b, from: to.get(b.id) } : b)) }), failLater);
      markApplied(i, 'bills');
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    }
  };

  /**
   * Send the other person (src/data/inbox.ts) a reply with the question before it, Claude's budget plan, or the
   * conversation's picked messages (`picked`, turn indexes).
   */
  const sendToThem = async (i: number, kind: 'note' | 'budget' | 'chat', picked?: number[]) => {
    if (!peerUid) return;
    const t = turns[i];
    const question = turns.slice(0, i).reverse().find((x) => x.role === 'user')?.text ?? '';
    setSending(true);
    setError('');
    try {
      const write = sendTo(peerUid, uid, selfName, kind === 'chat'
        ? { kind, text: '', turns: (picked ?? []).sort((a, b) => a - b).map((j) => ({ role: turns[j].role, text: turns[j].text })) }
        : {
            kind,
            text: t.text,
            question,
            ...(kind === 'budget' && t.budgets ? { budgets: Object.fromEntries(t.budgets.map((b) => [b.category, b.amount])) } : {}),
          }).then(() => undefined);
      await settled(write, () => setError(`That didn't reach ${peerName}. Check your connection and send it again.`));
      setSent((x) => new Set(x).add(`${chatId}:${i}:${kind}`));
      if (kind === 'chat') setSharing(null);
    } catch (e) {
      console.error(e);
      setError(`Couldn't send that to ${peerName}. Check your connection and try again.`);
    } finally {
      setSending(false);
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
      await settled(saveBankPrefs({ budgets, custom: [...new Set(custom)] }), failLater);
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
      await settled(saveBudget({ setAsides }), failLater);
      markApplied(i, 'goal');
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    }
  };

  const startNew = () => {
    setChatId(newChatId());
    setTurns([]);
    setDraft('');
    setError('');
    setShowHistory(false);
  };

  const openSaved = (c: SavedChat<Turn>) => {
    setChatId(c.id);
    setTurns(c.turns);
    setDraft('');
    setError('');
    setShowHistory(false);
  };

  const removeSaved = (id: string) => {
    deleteChat(uid, id).catch((e) => {
      console.error(e);
      setError("Couldn't delete that chat. Check your connection and try again.");
    });
    if (id === chatId) {
      setChatId(newChatId());
      setTurns([]);
    }
  };

  return (
    <div className="advisor">
      <div className="sheet-head">
        <h2>Ask Claude</h2>
        <div className="sheet-actions">
          {turns.length > 0 && !showHistory && peerUid && (
            <button type="button" className="link" disabled={busy} aria-pressed={!!sharing} onClick={() => setSharing(sharing ? null : new Set(turns.map((_, j) => j)))}>
              {sharing ? 'Cancel' : 'Share'}
            </button>
          )}
          {turns.length > 0 && !showHistory && !sharing && (
            <button type="button" className="link" disabled={busy} onClick={startNew}>New chat</button>
          )}
          <button type="button" className="link" disabled={busy} aria-pressed={showHistory} onClick={() => setShowHistory((v) => !v)}>
            {showHistory ? 'Back to chat' : 'History'}
          </button>
          <button type="button" className="ghost sheet-close" aria-label="Close" onClick={onClose}>✕</button>
        </div>
      </div>
      <div className="sheet-body">
      {showHistory && (
        <div className="chat-history">
          <div className="chat-history-head">
            <strong>Previous chats</strong>
          </div>
          {chatsError && !chats ? (
            <p className="warn small">Couldn't load your chats. Check your connection.</p>
          ) : !chats ? (
            <p className="muted small">Loading…</p>
          ) : chats.length === 0 ? (
            <p className="muted small">No saved chats yet. Chats are kept for 30 days after the last message.</p>
          ) : (
            <ul>
              {chats.map((c) => (
                <li key={c.id} className={c.id === chatId ? 'on' : undefined}>
                  <button type="button" className="chat-history-open" onClick={() => openSaved(c)}>
                    <span>{c.title}</span>
                    <span className="muted small">{when(c.updated)} · {c.turns.length} message{c.turns.length === 1 ? '' : 's'}</span>
                  </button>
                  <button type="button" className="link small" aria-label={`Delete "${c.title}"`} onClick={() => removeSaved(c.id)}>Delete</button>
                </li>
              ))}
            </ul>
          )}
          {!!chats?.length && <p className="muted small">Saved to your account for 30 days after the last message.</p>}
        </div>
      )}
      {turns.length === 0 && !showHistory && (
        <p className="muted small">Ask about your budget, a goal, your hours, or whether you can afford something.</p>
      )}
      {sharing && !showHistory && (
        <div className="share-bar">
          <span className="muted small">
            {sharing.size} of {turns.length} message{turns.length === 1 ? '' : 's'} picked. Only these go to {peerName}; the rest of your chat stays private.
          </span>
          <button type="button" disabled={sending || !sharing.size} onClick={() => sendToThem(-1, 'chat', [...sharing])}>
            {sending ? 'Sending…' : `Send to ${peerName}`}
          </button>
        </div>
      )}
      {!sharing && sent.has(`${chatId}:-1:chat`) && <p className="status saved small">✓ Conversation sent to {peerName}</p>}
      <div className="chat" hidden={showHistory}>
        {turns.map((t, i) => (
          <div key={i} ref={i === turns.length - 1 ? lastRef : undefined} className={`bubble ${t.role}${sharing && !sharing.has(i) ? ' unpicked' : ''}`}>
            {sharing && (
              <label className="check share-pick">
                <input
                  type="checkbox"
                  checked={sharing.has(i)}
                  onChange={(e) => {
                    const next = new Set(sharing);
                    if (e.target.checked) next.add(i);
                    else next.delete(i);
                    setSharing(next);
                  }}
                />
                Include
              </label>
            )}
            <div className="bubble-text">{t.text}</div>
            {peerUid && !sharing && t.role === 'assistant' && (
              <p className="small bubble-send">
                {sent.has(`${chatId}:${i}:note`) ? (
                  <span className="status saved">✓ Sent to {peerName}</span>
                ) : (
                  <button type="button" className="code-link" disabled={sending} onClick={() => sendToThem(i, 'note')}>Send to {peerName}</button>
                )}
              </p>
            )}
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
                  <div className="row-buttons">
                    <button type="button" onClick={() => applyBudgets(i, t.budgets!)}>Apply these budgets</button>
                    {/* Or ask the other person first. */}
                    {peerUid && (sent.has(`${chatId}:${i}:budget`) ? (
                      <span className="status saved small">✓ Sent to {peerName}</span>
                    ) : (
                      <button type="button" className="ghost" disabled={sending} onClick={() => sendToThem(i, 'budget')}>Send to {peerName} for review</button>
                    ))}
                  </div>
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
            {t.billPayees && t.billPayees.some((p) => budget.bills.some((b) => b.id === p.billId)) && (
              <div className="proposal">
                <table className="breakdown">
                  <thead><tr><th>Bill</th><th>Paid to</th></tr></thead>
                  <tbody>
                    {t.billPayees.map((p, k) => {
                      const b = budget.bills.find((x) => x.id === p.billId);
                      if (!b) return null;
                      return (
                        <tr key={k}>
                          <td>{b.name}{p.why && <span className="muted small" style={{ display: 'block' }}>{p.why}</span>}</td>
                          <td>"{p.payee}"{(b.payees ?? []).includes(p.payee) && <span className="muted small"> · already</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {t.applied?.includes('payees') ? (
                  <p className="status saved small">✓ Those payments now count toward their bills (not as spending). Change payees in Bills &amp; Income.</p>
                ) : (
                  <button type="button" onClick={() => applyPayees(i, t.billPayees!)}>Track these payments under their bills</button>
                )}
              </div>
            )}
            {t.newBills && (
              <div className="proposal">
                <table className="breakdown">
                  <thead><tr><th>New bill</th><th className="num">Amount</th></tr></thead>
                  <tbody>
                    {t.newBills.map((b, k) => (
                      <tr key={k}>
                        <td>
                          {b.name}
                          <span className="muted small">
                            {' '}· {often(b.frequency)}, from {fmtDate(b.firstDue)}{b.autopay ? ' · autopay' : ''}
                            {isBill(b.name) && !t.applied?.includes('newBills') ? ' · already a bill' : ''}
                          </span>
                          {b.why && <span className="muted small" style={{ display: 'block' }}>{b.why}</span>}
                        </td>
                        <td className="num">{money(b.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {t.applied?.includes('newBills') ? (
                  <p className="status saved small">✓ Added. Change them in Bills &amp; Income.</p>
                ) : (
                  <button type="button" disabled={t.newBills.every((b) => isBill(b.name))} onClick={() => applyNewBills(i, t.newBills!)}>
                    Add {t.newBills.filter((b) => !isBill(b.name)).length === 1 ? 'this bill' : 'these bills'}
                  </button>
                )}
              </div>
            )}
            {t.categorize && (
              <div className="proposal">
                <table className="breakdown">
                  <thead><tr><th>Change</th><th className="num">Transactions</th></tr></thead>
                  <tbody>
                    {t.categorize.map((c, k) => {
                      const { keyword, count } = touched(c);
                      return (
                        <tr key={k}>
                          <td>
                            {c.label || `→ ${c.category}`}
                            <span className="muted small"> · {keyword ? `every "${keyword}", now and future` : 'just these'}</span>
                          </td>
                          <td className="num">{count || <span className="muted small">none found</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {t.applied?.includes('categories') ? (
                  <p className="status saved small">✓ Categories changed. Undo or adjust them in Transactions.</p>
                ) : (
                  <button type="button" disabled={!t.categorize.some((c) => touched(c).count > 0)} onClick={() => applyCategories(i, t.categorize!)}>
                    Apply these categories
                  </button>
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
      {confirm && (
        <CostConfirm
          need={confirm.need}
          onContinue={() => send(confirm.question, confirm.base, true)}
          onCancel={() => {
            setConfirm(null);
            setDraft(confirm.question);
          }}
        />
      )}
      {turns.length === 0 && !confirm && !showHistory && (
        <div className="chips">
          {chips.map((s) => (
            <button key={s} type="button" className="chip" disabled={busy} onClick={() => {
              markSuggestionUsed(uid, s).catch((e) => console.error('suggestion not marked', e));
              send(s);
            }}>{s}</button>
          ))}
        </div>
      )}
      </div>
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
      <p className="muted tiny">Claude (Anthropic) sees a summary of your accounts, bills, pay and spending. Not professional financial advice.</p>
    </div>
  );
}
