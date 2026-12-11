import { describe, expect, it } from 'vitest';
import { activeBills, type Bill } from './budget';
import { DEFAULT_TAX_SETTINGS, deductionsOn, deductionsToReview, paycheckTaxes, type PaycheckDeduction } from './taxes';

const medical2026: PaycheckDeduction = { id: 'a', name: 'Medical', amount: 100, type: 'pretax', until: '2026-12-31', reviewBy: '2026-12-31' };
const medical2027: PaycheckDeduction = { id: 'b', name: 'Medical', amount: 130, type: 'pretax', from: '2027-01-01', reviewBy: '2027-12-31' };
const dental: PaycheckDeduction = { id: 'c', name: 'Dental', amount: 10, type: 'pretax', reviewBy: '2026-11-30' };

describe('deductions by date', () => {
  it('uses the amount in effect on the pay date', () => {
    const ds = [medical2026, medical2027, dental];
    expect(deductionsOn(ds, '2026-12-20').map((d) => d.amount)).toEqual([100, 10]);
    expect(deductionsOn(ds, '2027-01-05').map((d) => d.amount)).toEqual([130, 10]);
  });

  it('works out an old paycheck with the old amount and a new one with the new amount', () => {
    const s = { ...DEFAULT_TAX_SETTINGS, deductions: [medical2026, medical2027] };
    expect(paycheckTaxes(3000, s, { year: 2026, date: '2026-12-20' }).pretax).toBe(100);
    expect(paycheckTaxes(3000, s, { year: 2027, date: '2027-01-05' }).pretax).toBe(130);
  });

  it('flags amounts in use past their good-through date', () => {
    expect(deductionsToReview([medical2026, medical2027, dental], '2026-12-11').map((d) => d.name)).toEqual(['Dental']);
    expect(deductionsToReview([medical2026, medical2027, dental], '2027-01-05').map((d) => d.name)).toEqual(['Dental']);
  });
});

describe('paid-off bills', () => {
  const bill = (id: string, over: Partial<Bill> = {}): Bill => ({ id, name: id, amount: 100, recurrence: { frequency: 'monthly', start: '2026-01-01', end: null }, paid: [], ...over });
  it('leave the running bills once paid off, and ended ones too', () => {
    const bills = [
      bill('car', { paidOff: '2026-12-01', recurrence: { frequency: 'monthly', start: '2026-01-01', end: '2026-12-01' } }),
      bill('rent'),
      bill('phone', { recurrence: { frequency: 'monthly', start: '2026-01-01', end: '2026-10-01' } }),
      bill('loan', { paidOff: '2027-02-01', recurrence: { frequency: 'monthly', start: '2026-01-01', end: '2027-02-01' } }),
    ];
    expect(activeBills(bills, '2026-12-11').map((b) => b.id)).toEqual(['rent', 'loan']);
  });
});
