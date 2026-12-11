import { describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => ({}), FieldValue: { delete: () => null } }));
const { isHidden, sharedView } = await import('./sharing.js');

const DAY = 86400;
const t = (id, account, amount, posted, pending = false) => ({ id, account, amount, posted, pending, description: id });
const raw = {
  syncedAt: 5,
  revoked: false,
  errors: [],
  accounts: [{ id: 'joint' }, { id: 'mine' }],
  transactions: [t('a', 'joint', -20, 100 * DAY), t('b', 'joint', -35, 101 * DAY), t('c', 'mine', -50, 100 * DAY), t('d', 'joint', -9.99, 102 * DAY)],
};

describe('sharedView', () => {
  it('keeps only shared accounts and drops hidden transactions and their splits', () => {
    const v = sharedView(raw, { accounts: { joint: true, mine: false }, hiddenTxns: { b: { account: 'joint', amount: -35, posted: 101 * DAY, pending: false } } }, { a: { parts: [] }, b: { parts: [] }, c: { parts: [] } });
    expect(v.accounts.map((a) => a.id)).toEqual(['joint']);
    expect(v.transactions.map((x) => x.id)).toEqual(['a', 'd']);
    expect(Object.keys(v.splits)).toEqual(['a']);
  });
  it('shares nothing until accounts are switched on', () => {
    const v = sharedView(raw, { partnerEmail: 'p@x.com' });
    expect(v.accounts).toEqual([]);
    expect(v.transactions).toEqual([]);
  });
  it('marks a missing snapshot', () => {
    expect(sharedView(undefined, {})).toEqual({ none: true });
  });
});

describe('isHidden', () => {
  const pendingHold = { p1: { account: 'joint', amount: -42.5, posted: 100 * DAY, pending: true } };
  it("keeps a hidden pending charge hidden once it posts under a new id", () => {
    expect(isHidden(t('posted', 'joint', -42.5, 102 * DAY), pendingHold)).toBe(true);
  });
  it('leaves other charges alone', () => {
    expect(isHidden(t('x', 'joint', -42.5, 110 * DAY), pendingHold)).toBe(false); // too late
    expect(isHidden(t('y', 'mine', -42.5, 101 * DAY), pendingHold)).toBe(false); // other account
    expect(isHidden(t('z', 'joint', -42, 101 * DAY), pendingHold)).toBe(false); // other amount
    expect(isHidden(t('w', 'joint', -42.5, 101 * DAY), { w2: { ...pendingHold.p1, pending: false } })).toBe(false); // posted ones match by id only
  });
});

describe('hidden vendors', () => {
  const store = { ...raw, transactions: [...raw.transactions, { ...t('e', 'joint', -60, 103 * DAY), description: 'TARGET T-1234 SACRAMENTO' }, { ...t('f', 'joint', -15, 104 * DAY), description: 'TARGET.COM' }] };
  it('hides every transaction with the vendor words, like a category rule', () => {
    const v = sharedView(store, { accounts: { joint: true }, hiddenVendors: ['target'] });
    expect(v.transactions.map((x) => x.id)).toEqual(['a', 'b', 'd']);
  });
  it('cleans keywords the way rules store them', async () => {
    const { vendorKeyword } = await import('./sharing.js');
    expect(vendorKeyword('  Target  T-1234 ')).toBe('target t 1234');
  });
});
