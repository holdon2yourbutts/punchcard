import { beforeEach, describe, expect, it, vi } from 'vitest';

// An in-memory stand-in for the one Firestore doc spend() reads and writes.
const store = new Map();
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    doc: (path) => path,
    runTransaction: async (fn) => fn({ get: async (path) => ({ data: () => store.get(path) }), set: (path, v) => store.set(path, v) }),
  }),
}));

const { spend, WARN_AT, DAILY_LIMIT, HARD_STOP } = await import('./ai.js');
const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const at = (count, ack = null) => store.set('aiUsage/u', { day, count, ack });
const used = () => store.get('aiUsage/u');

describe('spend', () => {
  beforeEach(() => store.clear());

  it('counts requests, starting fresh each day', async () => {
    store.set('aiUsage/u', { day: '2000-01-01', count: 99, ack: 'over' });
    await expect(spend('u')).resolves.toBe(true);
    expect(used()).toEqual({ day, count: 1, ack: null });
  });

  it('asks once near the limit, then goes on', async () => {
    at(WARN_AT);
    await expect(spend('u')).rejects.toMatchObject({ code: 'resource-exhausted', details: { confirm: 'near', count: WARN_AT, limit: DAILY_LIMIT } });
    expect(used().count).toBe(WARN_AT);
    await expect(spend('u', { confirmed: true })).resolves.toBe(true);
    await expect(spend('u')).resolves.toBe(true);
    expect(used()).toMatchObject({ count: WARN_AT + 2, ack: 'near' });
  });

  it('asks again past the limit, but does not stop', async () => {
    at(DAILY_LIMIT, 'near');
    await expect(spend('u')).rejects.toMatchObject({ details: { confirm: 'over' } });
    await expect(spend('u', { confirmed: true })).resolves.toBe(true);
    await expect(spend('u')).resolves.toBe(true);
  });

  it('skips automatic requests instead of asking', async () => {
    at(WARN_AT);
    await expect(spend('u', { auto: true })).resolves.toBe(false);
    expect(used().count).toBe(WARN_AT);
    at(3);
    await expect(spend('u', { auto: true })).resolves.toBe(true);
  });

  it('stops at the backstop even when confirmed', async () => {
    at(HARD_STOP, 'over');
    await expect(spend('u', { confirmed: true })).rejects.toMatchObject({ code: 'resource-exhausted', details: undefined });
  });
});

describe('pickRules', () => {
  const txn = (id, description) => ({ id, account: 'a', date: '', amount: -10, description, pending: false });
  const txns = [txn('1', 'NETFLIX.COM 866-579'), txn('2', 'NETFLIX.COM 866-579'), txn('3', 'JOES CORNER CAFE')];
  const none = { byTxn: {}, rules: {}, custom: [] };
  const suggest = [
    { keyword: 'netflix', category: 'Subscriptions', merchant: 'Netflix' },
    { keyword: 'joes corner', category: 'Dining', merchant: "Joe's Corner Cafe" },
  ];

  it('saves rules for merchants still on a guess', async () => {
    const { pickRules } = await import('./ai.js');
    const { next, items } = pickRules(suggest, txns, none);
    expect(next.rules).toMatchObject({ netflix: 'Subscriptions' });
    expect(items.map((x) => x.keyword)).toContain('netflix');
  });

  it('keeps a rule they set while Claude was thinking, and drops that suggestion', async () => {
    const { pickRules } = await import('./ai.js');
    const theirs = { byTxn: {}, rules: { netflix: 'Entertainment' }, custom: [] };
    const { next, items } = pickRules(suggest, txns, theirs);
    expect(next.rules.netflix).toBe('Entertainment');
    expect(items.map((x) => x.keyword)).not.toContain('netflix');
  });

  it('leaves a transaction they categorized by hand alone', async () => {
    const { pickRules } = await import('./ai.js');
    const { items } = pickRules(suggest, txns, { byTxn: { 1: 'Kids' }, rules: {}, custom: [] });
    expect(items.map((x) => x.keyword)).not.toContain('netflix');
  });
});
