import { describe, expect, it } from 'vitest';
import { arrayRemove, arrayUnion, deleteField, FieldPath, serverTimestamp } from 'firebase/firestore';
import { changedKeys, itemsPatch, patchData, withOrder } from './patch';

const eq = (a: unknown, b: { isEqual: (x: never) => boolean }) => b.isEqual(a as never);

describe('patchData', () => {
  it('names only the fields given, plus updatedAt', () => {
    const { data, fields } = patchData({ autoSort: false });
    expect(fields).toEqual(['autoSort', 'updatedAt']);
    expect(data.autoSort).toBe(false);
    expect(eq(data.updatedAt, serverTimestamp())).toBe(true);
  });
  it('deletes a field set to undefined and drops undefined inside values', () => {
    const { data, fields } = patchData({ household: undefined, bills: [{ id: 'b', note: undefined }] });
    expect(fields).toEqual(['household', 'bills', 'updatedAt']);
    expect(eq(data.household, deleteField())).toBe(true);
    expect(data.bills).toEqual([{ id: 'b' }]);
  });
  it('keeps null, which clears a value without deleting the field', () => {
    expect(patchData({ autoSorted: null }).data.autoSorted).toBeNull();
  });

  describe('with the copy it was made from', () => {
    const before = { rules: { amazon: 'Shopping', 'shell oil': 'Gas' }, byTxn: { t1: 'Food' }, custom: ['Kids'] };

    it('writes only the rules that changed, so ones added elsewhere since are kept', () => {
      const { data, fields } = patchData({ rules: { amazon: 'Shopping', 'shell oil': 'Car', netflix: 'Subscriptions' } }, before);
      expect(fields.filter((f) => f instanceof FieldPath).map((f) => (f as FieldPath).isEqual(new FieldPath('rules', 'shell oil')) || (f as FieldPath).isEqual(new FieldPath('rules', 'netflix')))).toEqual([true, true]);
      expect(data.rules).toEqual({ 'shell oil': 'Car', netflix: 'Subscriptions' });
    });
    it('deletes a removed key at its own path', () => {
      const { data, fields } = patchData({ byTxn: {} }, before);
      expect((fields[0] as FieldPath).isEqual(new FieldPath('byTxn', 't1'))).toBe(true);
      expect(eq((data.byTxn as Record<string, unknown>).t1, deleteField())).toBe(true);
    });
    it('skips a map with no changes', () => {
      expect(patchData({ rules: { ...before.rules } }, before).fields).toEqual(['updatedAt']);
    });
    it('adds or removes single categories, apart from the masked write', () => {
      const add = patchData({ custom: ['Kids', 'Pets'] }, before);
      expect(eq(add.appends.custom, arrayUnion('Pets'))).toBe(true);
      // Never in the mergeFields mask or data: a masked list holding only an append is cleared first, leaving one item.
      expect(add.fields).toEqual(['updatedAt']);
      expect('custom' in add.data).toBe(false);
      expect(eq(patchData({ custom: [] }, before).appends.custom, arrayRemove('Kids'))).toBe(true);
      expect(patchData({ custom: ['Pets'] }, before).data.custom).toEqual(['Pets']);
    });
  });
});

describe('changedKeys', () => {
  it('compares values, objects included', () => {
    expect(changedKeys({ a: 1, b: { x: 1 }, c: 3 }, { a: 1, b: { x: 2 }, d: 4 })).toEqual(['b', 'c', 'd']);
  });
});

describe('withOrder', () => {
  it('numbers new items after the highest so far, keeping the rest', () => {
    expect(withOrder([{ id: 'a', order: 4 }, { id: 'b' }, { id: 'c', order: 1 }, { id: 'd' }]).map((x) => x.order)).toEqual([4, 5, 1, 6]);
    expect(withOrder<{ id: string; order?: number }>([{ id: 'a' }, { id: 'b' }]).map((x) => x.order)).toEqual([0, 1]);
  });
});

describe('itemsPatch', () => {
  const rent = { id: 'r', name: 'Rent', amount: 1500, paid: ['2026-11-01'], order: 0 };
  const phone = { id: 'p', name: 'Phone', amount: 80, paid: [] as string[], order: 1 };
  const path = (...p: string[]) => new FieldPath(...p);
  const has = (fields: unknown[], p: FieldPath) => fields.some((f) => f instanceof FieldPath && f.isEqual(p));

  it('writes the whole map once when bills are still a list', () => {
    const { data, fields } = itemsPatch('billsById', [rent, phone], null);
    expect(fields).toEqual(['billsById']);
    expect(Object.keys(data.billsById as object)).toEqual(['r', 'p']);
  });
  it('writes only the property that changed', () => {
    const { data, fields } = itemsPatch('billsById', [{ ...rent, amount: 1550 }, phone], [rent, phone], ['paid']);
    expect(fields).toHaveLength(1);
    expect(has(fields, path('billsById', 'r', 'amount'))).toBe(true);
    expect(data.billsById).toEqual({ r: { amount: 1550 } });
  });
  it('adds a paid date on its own, keeping the earlier ones (not in the masked write)', () => {
    const { data, fields, appends } = itemsPatch('billsById', [{ ...rent, paid: ['2026-11-01', '2026-12-01'] }, phone], [rent, phone], ['paid']);
    expect(eq((appends.billsById as Record<string, Record<string, unknown>>).r.paid, arrayUnion('2026-12-01'))).toBe(true);
    expect(fields).toEqual([]);
    expect(data).toEqual({});
  });
  it('adds and removes bills at their own keys', () => {
    const water = { id: 'w', name: 'Water', amount: 40, paid: [], order: 2 };
    const { data, fields } = itemsPatch('billsById', [rent, water], [rent, phone]);
    expect(has(fields, path('billsById', 'p'))).toBe(true);
    expect(has(fields, path('billsById', 'w'))).toBe(true);
    const map = data.billsById as Record<string, unknown>;
    expect(eq(map.p, deleteField())).toBe(true);
    expect(map.w).toEqual(water);
  });
  it('writes nothing when nothing changed, even dates in another order', () => {
    const two = { ...rent, paid: ['2026-11-01', '2026-12-01'] };
    expect(itemsPatch('billsById', [{ ...two, paid: ['2026-12-01', '2026-11-01'] }], [two], ['paid']).fields).toEqual([]);
  });
});
