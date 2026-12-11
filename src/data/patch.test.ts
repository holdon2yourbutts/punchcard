import { describe, expect, it } from 'vitest';
import { arrayRemove, arrayUnion, deleteField, FieldPath, serverTimestamp } from 'firebase/firestore';
import { changedKeys, patchData } from './patch';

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
    it('adds or removes single categories', () => {
      expect(eq(patchData({ custom: ['Kids', 'Pets'] }, before).data.custom, arrayUnion('Pets'))).toBe(true);
      expect(eq(patchData({ custom: [] }, before).data.custom, arrayRemove('Kids'))).toBe(true);
      expect(patchData({ custom: ['Pets'] }, before).data.custom).toEqual(['Pets']);
    });
  });
});

describe('changedKeys', () => {
  it('compares values, objects included', () => {
    expect(changedKeys({ a: 1, b: { x: 1 }, c: 3 }, { a: 1, b: { x: 2 }, d: 4 })).toEqual(['b', 'c', 'd']);
  });
});
