import { describe, expect, it } from 'vitest';
import { deleteField, serverTimestamp } from 'firebase/firestore';
import { patchData } from './patch';

describe('patchData', () => {
  it('names only the fields given, plus updatedAt', () => {
    const { data, fields } = patchData({ budgets: { Food: 300 } });
    expect(fields).toEqual(['budgets', 'updatedAt']);
    expect(data.budgets).toEqual({ Food: 300 });
    expect((data.updatedAt as ReturnType<typeof serverTimestamp>).isEqual(serverTimestamp())).toBe(true);
  });
  it('deletes a field set to undefined and drops undefined inside values', () => {
    const { data, fields } = patchData({ household: undefined, bills: [{ id: 'b', note: undefined }] });
    expect(fields).toEqual(['household', 'bills', 'updatedAt']);
    expect((data.household as ReturnType<typeof deleteField>).isEqual(deleteField())).toBe(true);
    expect(data.bills).toEqual([{ id: 'b' }]);
  });
  it('keeps null, which clears a value without deleting the field', () => {
    expect(patchData({ autoSorted: null }).data.autoSorted).toBeNull();
  });
});
