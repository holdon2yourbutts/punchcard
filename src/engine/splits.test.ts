import { describe, expect, it } from 'vitest';
import { spending, type BankTxn } from './bank';
import { applyItemRules, itemKey, partsFromItems, partsValid, receiptCandidates, receiptLines, resolveSplits, sameTotal, chargeFor, offBankEntries, isOffBank, type Split } from './splits';

const txn = (id: string, date: string, amount: number, description = 'TARGET 00012345'): BankTxn => ({ id, account: 'a', date, amount, description, pending: false });
const split = (txnId: string, over: Partial<Split> = {}): Split => ({
  txnId, date: '2026-12-03', total: 142.67, description: 'TARGET 00012345', source: 'receipt', saved: 1,
  parts: [{ category: 'Baby & kids', amount: 48.1 }, { category: 'Groceries', amount: 94.57 }], ...over,
});

describe('partsFromItems', () => {
  it('groups by category and spreads tax so the parts add up to the charge', () => {
    const parts = partsFromItems([
      { name: 'Diapers', amount: 40, category: 'Baby & kids' },
      { name: 'Wipes', amount: 5, category: 'Baby & kids' },
      { name: 'Milk', amount: 50, category: 'Groceries' },
    ], 96.3);
    expect(parts).toEqual([{ category: 'Groceries', amount: 50.68 }, { category: 'Baby & kids', amount: 45.62 }]);
    expect(partsValid(parts, 96.3)).toBe(true);
  });

  it('settles rounding on the largest part', () => {
    const parts = partsFromItems([{ name: 'a', amount: 1, category: 'A' }, { name: 'b', amount: 1, category: 'B' }, { name: 'c', amount: 1, category: 'C' }], 10);
    expect(parts.reduce((s, p) => s + Math.round(p.amount * 100), 0)).toBe(1000);
  });

  it('gives nothing without positive items', () => {
    expect(partsFromItems([], 10)).toEqual([]);
  });
});

describe('partsValid', () => {
  it('needs every part positive and the sum to the cent', () => {
    expect(partsValid([{ category: 'A', amount: 5 }, { category: 'B', amount: 5 }], 10)).toBe(true);
    expect(partsValid([{ category: 'A', amount: 5 }, { category: 'B', amount: 4.99 }], 10)).toBe(false);
    expect(partsValid([{ category: '', amount: 10 }], 10)).toBe(false);
    expect(partsValid([{ category: 'A', amount: 11 }, { category: 'B', amount: -1 }], 10)).toBe(false);
  });
});

describe('resolveSplits', () => {
  it('matches by id', () => {
    const m = resolveSplits([txn('t1', '2026-12-03', -142.67)], { t1: split('t1') });
    expect(m.get('t1')?.parts.length).toBe(2);
  });

  it('follows a charge the bank re-issued under a new id (pending → posted)', () => {
    const m = resolveSplits([txn('posted', '2026-12-05', -142.67, 'TARGET T-1234 SAN JOSE')], { pend: split('pend') });
    expect(m.has('posted')).toBe(true);
  });

  it("drops a split when the charge's amount changed", () => {
    expect(resolveSplits([txn('t1', '2026-12-03', -150)], { t1: split('t1') }).size).toBe(0);
  });

  it("doesn't move a split onto an unrelated charge", () => {
    expect(resolveSplits([txn('x', '2026-12-04', -142.67, 'SAFEWAY')], { gone: split('gone') }).size).toBe(0);
  });
});

describe('spending with splits', () => {
  it('counts a split charge as its parts', () => {
    const txns = [txn('t1', '2026-12-03', -142.67), txn('t2', '2026-12-04', -20, 'SAFEWAY')];
    const s = spending(txns, '2026-12-01', '2026-12-31', new Set(), undefined, new Map([['t1', split('t1')]]));
    expect(s.total).toBe(162.67);
    expect(Object.fromEntries(s.byCategory.map((c) => [c.category, c.amount]))).toEqual({ Groceries: 114.57, 'Baby & kids': 48.1 });
  });

  it('leaves out a Not spending part', () => {
    const s = spending([txn('t1', '2026-12-03', -100)], '2026-12-01', '2026-12-31', new Set(), undefined,
      new Map([['t1', split('t1', { total: 100, parts: [{ category: 'Groceries', amount: 60 }, { category: 'Not spending', amount: 40 }] })]]));
    expect(s.total).toBe(60);
  });
});

describe('receiptCandidates', () => {
  const txns = [
    txn('exact', '2026-12-03', -142.67),
    txn('named', '2026-12-04', -150.0, 'TARGET 1234'),
    txn('other', '2026-12-03', -142.5, 'SHELL OIL'),
    txn('far', '2026-11-01', -142.67),
    txn('in', '2026-12-03', 142.67),
  ];
  it('puts the exact amount first and allows a named store some difference', () => {
    const ids = receiptCandidates(txns, { store: 'Target', date: '2026-12-03', total: 142.67 }).map((t) => t.id);
    expect(ids[0]).toBe('exact');
    expect(ids).toContain('named');
    expect(ids).toContain('other');
    expect(ids).not.toContain('far');
    expect(ids).not.toContain('in');
  });
  it('skips charges already split', () => {
    expect(receiptCandidates(txns, { store: 'Target', date: '2026-12-03', total: 142.67 }, new Set(['exact'])).map((t) => t.id)).not.toContain('exact');
  });
});

describe('item rules', () => {
  it('remembers by a normalized name', () => {
    expect(itemKey('PAMPERS SWDLR, SZ3 (84ct)')).toBe('pampers swdlr sz3 84ct');
    const out = applyItemRules([{ name: 'Pampers Swdlr SZ3 84CT', amount: 40, category: 'Shopping' }], { 'pampers swdlr sz3 84ct': 'Baby & kids' });
    expect(out[0].category).toBe('Baby & kids');
  });
});

describe('receiptLines', () => {
  it('lists items and scrubs names', () => {
    const lines = receiptLines(new Map([['t1', split('t1', { store: 'Target', items: [{ name: 'Diapers 12345678', amount: 40, category: 'Baby & kids' }] })]]), [txn('t1', '2026-12-03', -142.67)], '2026-11-01', (s) => s.replace(/\d{4,}/g, '••••'));
    expect(lines).toEqual(['2026-12-03 Target $142.67: Diapers •••• $40.00 Baby & kids']);
  });
});

describe('receipts ignore negative lines', () => {
  it('leaves discounts and credits out of the split, still adding up to the charge', () => {
    const parts = partsFromItems([
      { name: 'Diapers', amount: 40, category: 'Baby & kids' },
      { name: 'Milk', amount: 10, category: 'Groceries' },
      { name: 'Reusable bag credit', amount: -0.05, category: 'Groceries' },
    ], 54.12);
    expect(parts).toEqual([{ category: 'Baby & kids', amount: 43.3 }, { category: 'Groceries', amount: 10.82 }]);
  });
  it('knows an exact total', () => {
    expect(sameTotal({ id: 'a', account: 'x', date: '2026-12-03', amount: -54.12, description: '', pending: false }, 54.12)).toBe(true);
    expect(sameTotal({ id: 'a', account: 'x', date: '2026-12-03', amount: -54.13, description: '', pending: false }, 54.12)).toBe(false);
  });
});

describe('receipts without a bank charge', () => {
  const waiting = { date: '2026-12-08', total: 54.12 };
  const t = (id: string, date: string, amount: number): BankTxn => ({ id, account: 'a', date, amount, description: 'WALMART', pending: false });
  it('finds the charge with the same total that posts within the wait', () => {
    expect(chargeFor(waiting, [t('a', '2026-12-10', -54.12)], new Set())?.id).toBe('a');
    expect(chargeFor(waiting, [t('a', '2026-12-10', -54.13)], new Set())).toBeUndefined();
    expect(chargeFor(waiting, [t('a', '2026-12-25', -54.12)], new Set())).toBeUndefined();
    expect(chargeFor(waiting, [t('a', '2026-12-10', -54.12)], new Set(['a']))).toBeUndefined();
  });
  it('counts cash and other-account receipts in spending only, as their parts', () => {
    const { txns, splits } = offBankEntries([
      { id: 'c1', status: 'cash', store: 'Farmers market', date: '2026-12-05', total: 20, items: [{ name: 'Apples', amount: 20, category: 'Groceries' }], saved: 1 },
      { id: 'o1', status: 'other', paidWith: "Partner's Visa", store: 'Target', date: '2026-12-06', total: 30, items: [{ name: 'Diapers', amount: 30, category: 'Baby & kids' }], saved: 1 },
      { id: 'w1', status: 'waiting', store: 'Costco', date: '2026-12-07', total: 99, items: [{ name: 'Wipes', amount: 99, category: 'Baby & kids' }], saved: 1 },
    ]);
    expect(txns.map((x) => x.description)).toEqual(['Farmers market · paid with cash', "Target · paid with Partner's Visa"]);
    expect(isOffBank(txns[0])).toBe(true);
    const s = spending(txns, '2026-12-01', '2026-12-31', new Set(), undefined, splits);
    expect(Object.fromEntries(s.byCategory.map((c) => [c.category, c.amount]))).toEqual({ Groceries: 20, 'Baby & kids': 30 });
  });
});
