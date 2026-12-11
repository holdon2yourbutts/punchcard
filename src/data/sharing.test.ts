import { describe, expect, it } from 'vitest';
import type { BankSnapshot } from '../engine/bank';
import { hiddenFromPartner, mergeBanks, ownTransactions } from './sharing';

const acct = (id: string) => ({ id, name: id, institution: 'CU', currency: 'USD', balance: 100, available: null, balanceDate: 0 });
const txn = (id: string, account: string) => ({ id, account, date: '2026-12-10', amount: -5, description: id, pending: false });
const snap = (accounts: string[], txns: [string, string][], extra: Partial<BankSnapshot> = {}): BankSnapshot => ({
  syncedAt: 1, accounts: accounts.map(acct), transactions: txns.map(([i, a]) => txn(i, a)), errors: [], revoked: false, ...extra,
});

describe('mergeBanks', () => {
  it('adds the other person\'s shared accounts, marked as theirs', () => {
    const b = mergeBanks(snap(['mine'], [['t1', 'mine']]), snap(['hers'], [['t2', 'hers']], { syncedAt: 5 }))!;
    expect(b.accounts.map((a) => [a.id, !!a.partner])).toEqual([['mine', false], ['hers', true]]);
    expect(b.transactions.map((t) => t.id)).toEqual(['t1', 't2']);
    expect(b.syncedAt).toBe(5);
    expect(ownTransactions(b).map((t) => t.id)).toEqual(['t1']);
  });
  it('works with only one of the two connected', () => {
    expect(mergeBanks(null, snap(['hers'], [['t2', 'hers']]))!.accounts[0].partner).toBe(true);
    expect(mergeBanks(snap(['mine'], []), null)!.accounts).toHaveLength(1);
    expect(mergeBanks(null, null)).toBeNull();
  });
  it('leaves out a revoked connection but keeps the other', () => {
    const b = mergeBanks(snap(['mine'], [['t1', 'mine']], { revoked: true }), snap(['hers'], [['t2', 'hers']]))!;
    expect(b.accounts.map((a) => a.id)).toEqual(['hers']);
    expect(b.revoked).toBe(false);
  });
});

describe('hiddenFromPartner', () => {
  it('matches by id', () => {
    expect(hiddenFromPartner(txn('t1', 'a'), { t1: { account: 'a', amount: -5, posted: 0, pending: false } })).toBe(true);
    expect(hiddenFromPartner(txn('t2', 'a'), { t1: { account: 'a', amount: -5, posted: 0, pending: false } })).toBe(false);
  });
});
