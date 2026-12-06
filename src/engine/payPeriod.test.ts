import { describe, expect, it } from 'vitest';
import { addDays, bankHolidays, getPayDate, getPayPeriod, periodDates, shiftPayPeriod } from './payPeriod';

describe('getPayPeriod', () => {
  it.each([
    ['2026-12-01', '2026-12-01', '2026-12-15'],
    ['2026-12-15', '2026-12-01', '2026-12-15'],
    ['2026-12-16', '2026-12-16', '2026-12-31'],
    ['2026-04-30', '2026-04-16', '2026-04-30'],
    ['2026-02-20', '2026-02-16', '2026-02-28'],
    ['2028-02-29', '2028-02-16', '2028-02-29'], // leap year
    ['2100-02-16', '2100-02-16', '2100-02-28'], // century, not a leap year
  ])('%s is in %s – %s', (date, start, end) => {
    expect(getPayPeriod(date)).toEqual({ start, end });
  });
});

describe('shiftPayPeriod', () => {
  const jan1 = { start: '2027-01-01', end: '2027-01-15' };
  it('goes back across the year', () => expect(shiftPayPeriod(jan1, -1)).toEqual({ start: '2026-12-16', end: '2026-12-31' }));
  it('goes forward within the month', () => expect(shiftPayPeriod(jan1, 1)).toEqual({ start: '2027-01-16', end: '2027-01-31' }));
  it('goes forward several periods', () => expect(shiftPayPeriod(jan1, 3)).toEqual({ start: '2027-02-16', end: '2027-02-28' }));
  it('returns the same period for 0', () => expect(shiftPayPeriod(jan1, 0)).toEqual(jan1));
});

describe('periodDates', () => {
  it('lists every day', () => {
    const dates = periodDates({ start: '2028-02-16', end: '2028-02-29' });
    expect(dates).toHaveLength(14);
    expect(dates.at(0)).toBe('2028-02-16');
    expect(dates.at(-1)).toBe('2028-02-29');
  });
});

describe('addDays', () => {
  it('crosses month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });
});

describe('bankHolidays', () => {
  it('moves a Sunday holiday to Monday', () => expect(bankHolidays(2021).has('2021-07-05')).toBe(true));
  it("doesn't move a Saturday holiday to Friday", () => {
    // Christmas 2021 was a Saturday; the Fed didn't observe it on Friday the 24th.
    expect(bankHolidays(2021).has('2021-12-24')).toBe(false);
    expect(bankHolidays(2021).has('2021-12-25')).toBe(false);
  });
  it('finds floating holidays', () => {
    const h = bankHolidays(2026);
    expect(h.has('2026-01-19')).toBe(true); // MLK
    expect(h.has('2026-05-25')).toBe(true); // Memorial Day
    expect(h.has('2026-09-07')).toBe(true); // Labor Day
    expect(h.has('2026-11-26')).toBe(true); // Thanksgiving
  });
});

describe('getPayDate', () => {
  const pay = (date: string) => getPayDate(getPayPeriod(date));

  it('pays 1st–15th on the 20th', () => expect(pay('2026-11-10')).toBe('2026-11-20')); // Friday
  it('pays 16th–end on the 5th of next month, across the year', () => expect(pay('2026-12-20')).toBe('2027-01-05')); // Tuesday
  it('keeps a pay date that is already a business day', () => expect(pay('2027-02-20')).toBe('2027-03-05')); // Friday
  it('moves a Saturday to Friday', () => expect(pay('2027-03-01')).toBe('2027-03-19')); // 20th is Saturday
  it('moves a Sunday to Friday', () => expect(pay('2026-09-01')).toBe('2026-09-18')); // 20th is Sunday
  it('moves past Labor Day', () => expect(pay('2022-08-20')).toBe('2022-09-02')); // Sep 5 2022 was Labor Day
  it('moves past MLK Day', () => expect(pay('2025-01-01')).toBe('2025-01-17')); // Jan 20 2025
  it("moves past Presidents' Day", () => expect(pay('2023-02-01')).toBe('2023-02-17')); // Feb 20 2023
  it('moves past a Sunday Juneteenth observed Monday', () => expect(pay('2022-06-01')).toBe('2022-06-17')); // Jun 20 2022
  it('moves past a Sunday July 4th observed Monday', () => expect(pay('2021-06-20')).toBe('2021-07-02')); // Jul 5 2021
  it('moves over a weekend and then a Friday holiday', () => expect(pay('2026-06-01')).toBe('2026-06-18')); // Sat 20th, Fri 19th Juneteenth
});
