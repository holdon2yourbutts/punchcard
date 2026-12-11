// Messages a partner sends the owner (users/{owner}/inbox/{id}): something Ask Claude told her, or a budget plan to
// review. firestore.rules lets her create them (checked for shape and size) and read only her own; the owner reads,
// applies, rejects and deletes them.
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, updateDoc, where, type Timestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { isMap, str } from './parse';

export type InboxStatus = 'new' | 'read' | 'applied' | 'partial' | 'rejected';

export interface InboxItem {
  id: string;
  from: string;
  fromName: string;
  kind: 'note' | 'budget';
  /** What Claude said (or her note with a budget plan). */
  text: string;
  /** The question she asked Claude, for context. */
  question: string;
  /** A budget plan: monthly limit by category. */
  budgets: Record<string, number> | null;
  /** Epoch ms (0 until the server stamps it). */
  created: number;
  status: InboxStatus;
  /** Categories of a budget plan already applied. */
  applied: string[];
}

/** Limits firestore.rules checks too. */
export const TEXT_MAX = 8000;
export const QUESTION_MAX = 2000;
export const BUDGET_MAX = 60;

const STATUSES: InboxStatus[] = ['new', 'read', 'applied', 'partial', 'rejected'];
const inbox = (owner: string) => collection(db, 'users', owner, 'inbox');

function itemFrom(id: string, d: Record<string, unknown>): InboxItem | null {
  if (d.kind !== 'note' && d.kind !== 'budget') return null;
  const budgets = isMap(d.budgets)
    ? Object.fromEntries(Object.entries(d.budgets as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] > 0))
    : null;
  const created = d.created as Timestamp | null | undefined;
  return {
    id,
    from: str(d.from),
    fromName: str(d.fromName) || 'Your partner',
    kind: d.kind,
    text: str(d.text),
    question: str(d.question),
    budgets: budgets && Object.keys(budgets).length ? budgets : null,
    created: created?.toMillis?.() ?? 0,
    status: STATUSES.includes(d.status as InboxStatus) ? (d.status as InboxStatus) : 'new',
    applied: Array.isArray(d.applied) ? d.applied.filter((x): x is string => typeof x === 'string') : [],
  };
}

const newestFirst = (a: InboxItem, b: InboxItem) => (b.created || Infinity) - (a.created || Infinity);

/** The owner's inbox, newest first. */
export function watchInbox(owner: string, onData: (items: InboxItem[]) => void, onError: (e: Error) => void) {
  return onSnapshot(
    inbox(owner),
    (snap) => onData(snap.docs.flatMap((d) => { const x = itemFrom(d.id, d.data()); return x ? [x] : []; }).sort(newestFirst)),
    onError,
  );
}

/** What a partner has sent (to see whether it was applied), newest first. */
export function watchSent(owner: string, self: string, onData: (items: InboxItem[]) => void, onError: (e: Error) => void) {
  return onSnapshot(
    query(inbox(owner), where('from', '==', self)),
    (snap) => onData(snap.docs.flatMap((d) => { const x = itemFrom(d.id, d.data()); return x ? [x] : []; }).sort(newestFirst)),
    onError,
  );
}

/** A partner sends something to the owner. */
export function sendToOwner(owner: string, self: string, fromName: string, item: { kind: 'note' | 'budget'; text: string; question?: string; budgets?: Record<string, number> }) {
  const budgets = item.budgets
    ? Object.fromEntries(Object.entries(item.budgets).filter(([c, v]) => c && v > 0).slice(0, BUDGET_MAX).map(([c, v]) => [c.slice(0, 40), Math.round(v * 100) / 100]))
    : null;
  return addDoc(inbox(owner), {
    from: self,
    fromName: fromName.slice(0, 80),
    kind: item.kind,
    text: item.text.slice(0, TEXT_MAX),
    question: (item.question ?? '').slice(0, QUESTION_MAX),
    ...(budgets ? { budgets } : {}),
    created: serverTimestamp(),
    status: 'new',
  });
}

/** The owner marks an item read, applied (all or some categories) or rejected. */
export function updateInboxItem(owner: string, id: string, patch: { status: InboxStatus; applied?: string[] }) {
  return updateDoc(doc(db, 'users', owner, 'inbox', id), patch);
}

export function deleteInboxItem(owner: string, id: string) {
  return deleteDoc(doc(db, 'users', owner, 'inbox', id));
}
