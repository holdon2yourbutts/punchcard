import { describe, expect, it } from 'vitest';
import { billsDue, EMPTY_BUDGET, notSeen, setPaid, setUnpaid, type Bill } from './budget';

const phone: Bill = { id: 'p', name: 'Phone', amount: 80, recurrence: { frequency: 'monthly', start: '2026-10-02', end: null }, paid: [], autopay: true };

describe('bills marked not paid', () => {
  it('overrides autopay: still owed after its due date', () => {
    const b = setUnpaid({ ...EMPTY_BUDGET, bills: [phone] }, 'p', '2026-12-02', true);
    const [due] = billsDue(b.bills, '2026-12-01', '2026-12-31', '2026-12-11');
    expect(due).toMatchObject({ due: '2026-12-02', paid: false, unpaid: true });
    expect(due.auto).toBeUndefined();
  });
  it('overrides a tick, and ticking it paid clears the mark', () => {
    let b = setPaid({ ...EMPTY_BUDGET, bills: [{ ...phone, autopay: false }] }, 'p', '2026-12-02', true);
    b = setUnpaid(b, 'p', '2026-12-02', true);
    expect(b.bills[0].paid).toEqual([]);
    expect(billsDue(b.bills, '2026-12-01', '2026-12-31', '2026-12-11')[0].paid).toBe(false);
    b = setPaid(b, 'p', '2026-12-02', true);
    expect(b.bills[0].unpaid).toEqual([]);
    expect(billsDue(b.bills, '2026-12-01', '2026-12-31', '2026-12-11')[0].paid).toBe(true);
  });
  it('undo puts autopay back', () => {
    const b = setUnpaid(setUnpaid({ ...EMPTY_BUDGET, bills: [phone] }, 'p', '2026-12-02', true), 'p', '2026-12-02', false);
    expect(billsDue(b.bills, '2026-12-01', '2026-12-31', '2026-12-11')[0]).toMatchObject({ paid: true, auto: true });
  });
});

describe('autopay not seen at the bank', () => {
  const due = (today: string) => billsDue([phone], '2026-12-01', '2026-12-31', today)[0];
  it('gets a few days to post before it looks missed', () => {
    expect(notSeen(due('2026-12-04'), false, '2026-12-04')).toBe(false);
    expect(notSeen(due('2026-12-05'), false, '2026-12-05')).toBe(false);
    expect(notSeen(due('2026-12-06'), false, '2026-12-06')).toBe(true);
  });
  it('is fine once a charge matched it', () => {
    expect(notSeen(due('2026-12-11'), true, '2026-12-11')).toBe(false);
  });
  it('only applies to autopay, recent due dates, and dates after the bill was added', () => {
    expect(notSeen(billsDue([{ ...phone, autopay: false }], '2026-12-01', '2026-12-31', '2026-12-11')[0], false, '2026-12-11')).toBe(false);
    expect(notSeen(billsDue([phone], '2026-10-01', '2026-10-31', '2026-12-11')[0], false, '2026-12-11')).toBe(false);
    expect(notSeen(billsDue([{ ...phone, added: '2026-12-05' }], '2026-12-01', '2026-12-31', '2026-12-11')[0], false, '2026-12-11')).toBe(false);
  });
});
