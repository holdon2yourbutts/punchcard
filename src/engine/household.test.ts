import { describe, expect, it } from 'vitest';
import { ageText, hasHousehold, householdContext, monthsOld } from './household';

describe('ages', () => {
  it('counts whole months', () => {
    expect(monthsOld('2026-04-15', '2026-12-09')).toBe(7);
    expect(monthsOld('2026-04-09', '2026-12-09')).toBe(8);
  });
  it('reads naturally', () => {
    expect(ageText('2026-12-01', '2026-12-09')).toBe('newborn');
    expect(ageText('2026-04-09', '2026-12-09')).toBe('8 months');
    expect(ageText('2023-06-01', '2026-12-09')).toBe('3 years');
    expect(ageText('2027-03-20', '2026-12-09')).toBe('due in 3 months');
    expect(ageText('2026-12-20', '2026-12-09')).toBe('due within a month');
  });
});

describe('householdContext', () => {
  it('is null when nothing is filled in', () => {
    expect(hasHousehold({ kids: [] })).toBe(false);
    expect(householdContext({ kids: [] }, '2026-12-09')).toBeNull();
  });
  it('gives ages, not birthdays', () => {
    const c = householdContext({ birthYear: 1992, relationship: 'married', partnerIncome: true, kids: [{ id: 'a', name: ' Mia ', birthday: '2026-04-09' }], notes: 'Daycare in August' }, '2026-12-09');
    expect(c).toEqual({ theirAge: 34, relationship: 'Married', partnerHasOwnIncome: true, children: [{ name: 'Mia', age: '8 months' }], notes: 'Daycare in August' });
  });
});

describe('partner income', () => {
  it('passes the monthly amount when they have their own income', () => {
    const c = householdContext({ relationship: 'married', partnerIncome: true, partnerMonthly: 2400, kids: [] }, '2026-12-10');
    expect(c).toMatchObject({ partnerHasOwnIncome: true, partnerTakeHomePerMonth: 2400 });
    expect(householdContext({ relationship: 'married', partnerIncome: false, partnerMonthly: 2400, kids: [] }, '2026-12-10')).not.toHaveProperty('partnerTakeHomePerMonth');
  });
});
