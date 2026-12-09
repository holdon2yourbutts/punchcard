import { beforeEach, describe, expect, it } from 'vitest';
import { chatFrom, chatTitle, isExpired, openChatId, pruneChats, setOpenChat, takeLocalChats, type SavedChat } from './advisorChats';

type T = { role: string; text: string };
const clean = (t: unknown): T | null => {
  const o = t as T;
  return o && typeof o.text === 'string' && (o.role === 'user' || o.role === 'assistant') ? { role: o.role, text: o.text } : null;
};
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 9);
const chat = (id: string, daysAgo: number, turns: T[] = [{ role: 'user', text: id }]): SavedChat<T> => ({ id, title: id, updated: NOW - daysAgo * DAY, turns });

/** A Map-backed Storage, since tests run without a browser. */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

describe('chatTitle', () => {
  it('uses the first question, shortened', () => {
    expect(chatTitle([{ role: 'user', text: '  Can I   afford\na trip? ' }])).toBe('Can I afford a trip?');
    expect(chatTitle([{ role: 'user', text: 'x'.repeat(80) }])).toHaveLength(60);
    expect(chatTitle([])).toBe('Conversation');
  });
});

describe('pruneChats', () => {
  it('keeps 30 days, drops empty chats, newest first', () => {
    const out = pruneChats([chat('old', 31), chat('a', 2), chat('b', 0), chat('edge', 30), { ...chat('empty', 0), turns: [] }], NOW);
    expect(out.map((c) => c.id)).toEqual(['b', 'a', 'edge']);
    expect(isExpired(NOW - 31 * DAY, NOW)).toBe(true);
  });
});

describe('chatFrom', () => {
  it('reads a saved chat, dropping bad turns and filling gaps', () => {
    expect(chatFrom('c1', { updated: 5, title: 'Hi', turns: [{ role: 'user', text: 'Q' }, { role: 'bogus' }, null] }, clean, NOW)).toEqual({
      id: 'c1',
      title: 'Hi',
      updated: 5,
      turns: [{ role: 'user', text: 'Q' }],
    });
    expect(chatFrom('c2', { turns: [{ role: 'user', text: 'Q2' }] }, clean, NOW)).toMatchObject({ title: 'Q2', updated: NOW });
    expect(chatFrom('c3', {}, clean, NOW).turns).toEqual([]);
  });
});

describe('device storage', () => {
  beforeEach(() => {
    globalThis.localStorage = memoryStorage();
    globalThis.sessionStorage = memoryStorage();
  });

  it('hands over the single conversation an older version kept, once', () => {
    localStorage.setItem('punchcard.advisor.u', JSON.stringify([{ role: 'user', text: 'Old question' }, { role: 'assistant', text: 'Answer' }]));
    const chats = takeLocalChats('u', clean, NOW);
    expect(chats).toHaveLength(1);
    expect(chats[0]).toMatchObject({ title: 'Old question', updated: NOW });
    expect(localStorage.getItem('punchcard.advisor.u')).toBeNull();
    expect(takeLocalChats('u', clean, NOW)).toEqual([]);
  });

  it('hands over a device chat list, minus expired chats', () => {
    localStorage.setItem('punchcard.advisor.chats.u', JSON.stringify([chat('old', 40), chat('new', 1)]));
    expect(takeLocalChats('u', clean, NOW).map((c) => c.id)).toEqual(['new']);
  });

  it('remembers the open chat for this visit only', () => {
    expect(openChatId('u')).toBeNull();
    setOpenChat('u', 'c1');
    expect(openChatId('u')).toBe('c1');
    setOpenChat('u', null);
    expect(openChatId('u')).toBeNull();
  });
});
