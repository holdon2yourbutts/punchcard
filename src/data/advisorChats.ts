/**
 * Ask Claude conversations: saved in Firestore (users/{uid}/advisorChats, see store.ts) so they open on any device,
 * and forgotten 30 days after their last message.
 *
 * Which chat is open lives in sessionStorage, so reloading keeps the chat but closing the app starts the next visit
 * with an empty one.
 */

export interface SavedChat<T> {
  id: string;
  /** First question, shortened, for the list. */
  title: string;
  /** Last change, ms since epoch. */
  updated: number;
  turns: T[];
}

export const KEEP_DAYS = 30;
export const MAX_TURNS = 40;
const MAX_CHATS = 100;
const DAY = 86_400_000;

const openKey = (uid: string) => `punchcard.advisor.open.${uid}`;
/** Where conversations were kept on the device before they were saved to the account. */
const localKeys = (uid: string) => [`punchcard.advisor.${uid}`, `punchcard.advisor.chats.${uid}`];

export const newChatId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function chatTitle(turns: { role: string; text: string }[]): string {
  const q = turns.find((t) => t.role === 'user')?.text.replace(/\s+/g, ' ').trim() ?? '';
  return q.length > 60 ? `${q.slice(0, 59)}…` : q || 'Conversation';
}

/** Past keeping: last message more than 30 days ago. */
export const isExpired = (updated: number, now: number) => updated < now - KEEP_DAYS * DAY;

/** Drops expired and empty chats, newest first. */
export function pruneChats<T>(chats: SavedChat<T>[], now: number): SavedChat<T>[] {
  return chats
    .filter((c) => c.turns.length > 0 && !isExpired(c.updated, now))
    .sort((a, b) => b.updated - a.updated)
    .slice(0, MAX_CHATS);
}

/** Reads a saved chat, each turn passed through `clean` (a bad one is dropped rather than breaking the page). */
export function chatFrom<T>(id: string, d: Record<string, unknown>, clean: (t: unknown) => T | null, now: number): SavedChat<T> {
  const turns = (Array.isArray(d.turns) ? d.turns : []).map(clean).filter((t): t is T => t !== null);
  const updated = typeof d.updated === 'number' && Number.isFinite(d.updated) ? d.updated : now;
  return { id, title: typeof d.title === 'string' && d.title ? d.title : chatTitle(turns as never), updated, turns };
}

/**
 * Conversations still kept only on this device (from before they were saved to the account), removed from the
 * device as they're handed over. The caller saves them to the account.
 */
export function takeLocalChats<T>(uid: string, clean: (t: unknown) => T | null, now = Date.now()): SavedChat<T>[] {
  const found: SavedChat<T>[] = [];
  for (const key of localKeys(uid)) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      localStorage.removeItem(key);
      const v: unknown = JSON.parse(raw);
      if (!Array.isArray(v)) continue;
      // The oldest format was one conversation: a list of turns.
      if (v.every((t) => t && typeof t === 'object' && 'role' in t)) found.push(chatFrom(newChatId(), { turns: v }, clean, now));
      else for (const c of v) if (c && typeof c.id === 'string') found.push(chatFrom(c.id, c, clean, now));
    } catch {
      /* unreadable: nothing to bring over */
    }
  }
  return pruneChats(found, now);
}

/** The chat open in this visit, if any. */
export function openChatId(uid: string): string | null {
  try {
    return sessionStorage.getItem(openKey(uid));
  } catch {
    return null;
  }
}

export function setOpenChat(uid: string, id: string | null) {
  try {
    if (id) sessionStorage.setItem(openKey(uid), id);
    else sessionStorage.removeItem(openKey(uid));
  } catch {
    /* fine: the next visit just starts empty */
  }
}
