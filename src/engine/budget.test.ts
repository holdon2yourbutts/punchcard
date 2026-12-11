import { describe, expect, it } from 'vitest';
import { arrivalDate, billsDue, paycheckArrival, cashFlow, cashFlowMonth, EMPTY_BUDGET, monthAfter, monthIncome, monthPlan, incomeDue, monthlyAmount, nextOccurrence, occurrences, rebaseBills, setPaid, type Bill, type Income, type Recurrence } from './budget';

const rec = (frequency: Recurrence['frequency'], start: string, end: string | null = null): Recurrence => ({ frequency, start, end });
const dates = (r: Recurrence, from: string, to: string, early = false) => occurrences(r, from, to, early).map((o) => o.date);

describe('recurring dates', () => {
  it('monthly keeps its day, using the last day in shorter months', () => {
    expect(dates(rec('monthly', '2026-01-31'), '2026-01-01', '2026-04-30')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });
  it('starts no earlier than the first date and stops at the end date', () => {
    expect(dates(rec('monthly', '2026-03-15', '2026-05-15'), '2026-01-01', '2026-12-31')).toEqual(['2026-03-15', '2026-04-15', '2026-05-15']);
  });
  it('weekly and every 2 weeks count from the first date', () => {
    expect(dates(rec('biweekly', '2026-12-04'), '2026-12-10', '2027-01-10')).toEqual(['2026-12-18', '2027-01-01']);
    expect(dates(rec('weekly', '2026-12-04'), '2026-12-05', '2026-12-20')).toEqual(['2026-12-11', '2026-12-18']);
  });
  it('yearly lands once a year; one time once', () => {
    expect(dates(rec('yearly', '2025-02-10'), '2026-01-01', '2027-12-31')).toEqual(['2026-02-10', '2027-02-10']);
    expect(dates(rec('once', '2026-12-20'), '2026-12-01', '2026-12-31')).toEqual(['2026-12-20']);
    expect(dates(rec('once', '2026-12-20'), '2027-01-01', '2027-01-31')).toEqual([]);
  });
});

describe('monthly on the 1st or the last day', () => {
  const on = (monthDay: 'first' | 'last', start: string): Recurrence => ({ ...rec('monthly', start), monthDay });
  it('lands on the last day of every month, from the start date on', () => {
    expect(dates(on('last', '2026-12-10'), '2026-12-01', '2027-03-31')).toEqual(['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
  });
  it('lands on the 1st, starting the month after a mid-month start', () => {
    expect(dates(on('first', '2026-12-10'), '2026-12-01', '2027-02-28')).toEqual(['2027-01-01', '2027-02-01']);
  });
  it('moves to the business day before with the holiday option', () => {
    // Sun 1/31/2027 → Fri 1/29. New Year's Day 2027 (Fri) → Thu 12/31.
    expect(occurrences(on('last', '2027-01-01'), '2027-01-01', '2027-01-31', true)).toEqual([{ due: '2027-01-31', date: '2027-01-29' }]);
    expect(occurrences(on('first', '2026-12-10'), '2026-12-25', '2027-01-05', true)).toEqual([{ due: '2027-01-01', date: '2026-12-31' }]);
  });
});

describe('income paid early on weekends and holidays (VA disability)', () => {
  const va = rec('monthly', '2026-01-01');
  it('moves to the business day before', () => {
    // 2027-01-01 is a holiday (Fri) → Thu 12/31/2026. 2026-11-01 is a Sunday → Fri 10/30.
    expect(occurrences(va, '2026-12-20', '2027-01-05', true)).toEqual([{ due: '2027-01-01', date: '2026-12-31' }]);
    expect(occurrences(va, '2026-10-25', '2026-11-05', true)).toEqual([{ due: '2026-11-01', date: '2026-10-30' }]);
  });
  it('finds the next payment', () => {
    expect(nextOccurrence(va, '2026-12-08', true)).toEqual({ due: '2027-01-01', date: '2026-12-31' });
  });
});

describe('bills and income in a date range', () => {
  const rent: Bill = { id: 'r', name: 'Rent', amount: 1500, recurrence: rec('monthly', '2026-01-01'), paid: ['2026-12-01'] };
  const phone: Bill = { id: 'p', name: 'Phone', amount: 80, recurrence: rec('monthly', '2026-01-15'), paid: [] };
  it('lists due dates in order, with paid ones marked', () => {
    expect(billsDue([phone, rent], '2026-12-01', '2027-01-01').map((b) => `${b.due} ${b.bill.name} ${b.paid}`)).toEqual([
      '2026-12-01 Rent true',
      '2026-12-15 Phone false',
      '2027-01-01 Rent false',
    ]);
  });
  it('marks and unmarks a due date paid', () => {
    const b = setPaid({ ...EMPTY_BUDGET, bills: [phone] }, 'p', '2026-12-15', true);
    expect(b.bills[0].paid).toEqual(['2026-12-15']);
    expect(setPaid(b, 'p', '2026-12-15', false).bills[0].paid).toEqual([]);
  });
  it('dates income by when it arrives', () => {
    const va: Income = { id: 'v', name: 'VA', amount: 1000, recurrence: rec('monthly', '2026-01-01'), earlyOnHolidays: true };
    expect(incomeDue([va], '2026-12-01', '2026-12-31').map((i) => i.date)).toEqual(['2026-12-01', '2026-12-31']);
  });
  it('estimates monthly amounts', () => {
    expect(monthlyAmount(100, 'biweekly')).toBeCloseTo(216.67, 2);
    expect(monthlyAmount(1200, 'yearly')).toBe(100);
    expect(monthlyAmount(50, 'once')).toBe(0);
  });
});

describe('cash flow by month', () => {
  const rent: Bill = { id: 'r', name: 'Rent', amount: 1500, recurrence: rec('monthly', '2026-01-03'), paid: [], added: '2026-11-20' };
  const phone: Bill = { id: 'p', name: 'Phone', amount: 80, recurrence: rec('monthly', '2026-01-10'), paid: [], added: '2026-11-20' };
  const va: Income = { id: 'v', name: 'VA', amount: 1000, recurrence: rec('monthly', '2026-01-01'), earlyOnHolidays: true, dayEarly: true };
  const checks = [
    { payDate: '2026-12-18', amount: 2800, label: 'Paycheck' },
    { payDate: '2027-01-05', amount: 2900, label: 'Paycheck' },
    { payDate: '2027-01-20', amount: 2900, label: 'Paycheck' },
  ];
  const view = (today: string, bills: Bill[], months = 2) =>
    cashFlow(today, checks, { bills, incomes: [va] }, months).map((g) => `${g.title}: ${g.rows.map((r) => `${r.date} ${r.label}`).join(', ')}`);

  it("counts January's rent in January, even though it's due before January's first paycheck", () => {
    expect(view('2026-12-08', [rent, phone])).toEqual([
      'Rest of December: 2026-12-03 Rent, 2026-12-10 Phone, 2026-12-18 Paycheck, 2026-12-31 VA',
      'January 2027: 2027-01-03 Rent, 2027-01-05 Paycheck, 2027-01-10 Phone, 2027-01-20 Paycheck, 2027-01-29 VA',
    ]);
  });

  it('shows unpaid bills from the last month as overdue, and leaves paid ones out', () => {
    expect(view('2026-12-08', [rent])[0]).toContain('2026-12-03 Rent');
    expect(view('2026-12-08', [{ ...rent, paid: ['2026-12-03'] }])[0]).not.toContain('Rent');
    expect(view('2026-12-08', [{ ...phone, added: '2026-12-05' }])[0]).toContain('2026-12-10 Phone'); // 11/10 came before it was added
    expect(view('2026-12-08', [{ ...phone, added: '2026-12-05' }])[0]).not.toContain('2026-11-10');
  });
});

describe("this month's income", () => {
  const va: Income = { id: 'v', name: 'VA', amount: 1000, recurrence: rec('monthly', '2026-01-01'), earlyOnHolidays: true };
  const rent: Bill = { id: 'r', name: 'Rent', amount: 1500, recurrence: rec('monthly', '2026-01-01'), paid: [] };
  const checks = [
    { payDate: '2026-12-04', amount: 2830.71, label: 'Paycheck' },
    { payDate: '2026-12-18', amount: 2900, label: 'Paycheck' },
    { payDate: '2027-01-05', amount: 2950, label: 'Paycheck' }, // next month: left out
  ];
  it('adds paychecks and other income paid this month, split into received and still to come', () => {
    // VA: Dec 1, and the Jan 1 payment arrives early on Thu Dec 31.
    expect(monthIncome('2026-12-08', checks, { bills: [rent], incomes: [va] })).toEqual({
      total: 7730.71,
      received: 3830.71,
      upcoming: 3900,
      paychecks: 5730.71,
      paycheckCount: 2,
      other: 2000,
      bills: 1500,
    });
  });
});

describe('deposited a day early by the bank', () => {
  it('moves to the business day before, skipping weekends and holidays', () => {
    expect(arrivalDate('2026-12-18', { dayEarly: true })).toBe('2026-12-17'); // Fri → Thu
    expect(arrivalDate('2026-12-21', { dayEarly: true })).toBe('2026-12-18'); // Mon → Fri
    expect(arrivalDate('2026-12-28', { dayEarly: true })).toBe('2026-12-24'); // Mon → Thu (Christmas is Fri)
  });
  it("doesn't add a day when a holiday or weekend already made it early", () => {
    // Fri 1/1/2027 is New Year's Day: paid Thu 12/31, and that's when it arrives.
    expect(arrivalDate('2027-01-01', { earlyOnHolidays: true, dayEarly: true })).toBe('2026-12-31');
    const va: Income = { id: 'v', name: 'VA', amount: 1000, recurrence: rec('monthly', '2026-01-01'), earlyOnHolidays: true, dayEarly: true };
    expect(incomeDue([va], '2026-12-20', '2027-01-05').map((i) => [i.due, i.date])).toEqual([['2027-01-01', '2026-12-31']]);
  });

  it('paychecks: the 5th on the 4th, or earlier when the 4th is a weekend or holiday; never on top of a holiday move', () => {
    expect(paycheckArrival({ start: '2026-11-16', end: '2026-11-30' }, true)).toBe('2026-12-04'); // Sat 12/5 → paid Fri 12/4 → no extra day
    expect(paycheckArrival({ start: '2026-12-16', end: '2026-12-31' }, true)).toBe('2027-01-04'); // Tue 1/5 → Mon 1/4
    expect(paycheckArrival({ start: '2027-01-16', end: '2027-01-31' }, true)).toBe('2027-02-04'); // Fri 2/5 → Thu 2/4
    expect(paycheckArrival({ start: '2027-03-16', end: '2027-03-31' }, true)).toBe('2027-04-02'); // Mon 4/5 → Sun 4/4, Sat 4/3 → Fri 4/2
    expect(paycheckArrival({ start: '2026-12-01', end: '2026-12-15' }, true)).toBe('2026-12-18'); // Sun 12/20 → paid Fri 12/18
    expect(paycheckArrival({ start: '2026-12-01', end: '2026-12-15' }, false)).toBe('2026-12-18');
  });
});

describe('autopay', () => {
  const car: Bill = { id: 'c', name: 'Car', amount: 300, recurrence: rec('monthly', '2026-01-05'), paid: [], autopay: true, added: '2026-11-01' };
  it('counts as paid from the due date on, and never shows overdue', () => {
    expect(billsDue([car], '2026-12-01', '2027-01-31', '2026-12-08').map((b) => `${b.due} ${b.paid} ${!!b.auto}`)).toEqual([
      '2026-12-05 true true',
      '2027-01-05 false false',
    ]);
    const g = cashFlowMonth('2026-12-08', [], { bills: [car], incomes: [] });
    expect(g.rows.map((r) => r.date)).toEqual([]); // 12/5 is paid, so it isn't carried as overdue
  });
  it('a bill ticked paid by hand stays a hand tick', () => {
    expect(billsDue([{ ...car, paid: ['2026-12-05'] }], '2026-12-01', '2026-12-31', '2026-12-08')[0]).toMatchObject({ paid: true });
    expect(billsDue([{ ...car, paid: ['2026-12-05'] }], '2026-12-01', '2026-12-31', '2026-12-08')[0].auto).toBeUndefined();
  });
});

describe('monthPlan', () => {
  const rec = (frequency: Recurrence['frequency'] = 'monthly'): Recurrence => ({ frequency, start: '2026-01-01', end: null });
  const bill = (id: string, amount: number, from?: string, frequency?: Recurrence['frequency']) => ({ id, name: id, amount, recurrence: rec(frequency), paid: [], from });
  it('lines bills up against the money assigned to pay them', () => {
    const p = monthPlan(
      {
        bills: [bill('rent', 1850, 'check1'), bill('car', 400, 'check2'), bill('insurance', 1200, 'va', 'yearly'), bill('phone', 80), bill('gym', 30, 'gone')],
        incomes: [{ id: 'va', name: 'VA', amount: 2000, recurrence: rec(), earlyOnHolidays: true }],
        setAsides: [{ id: 's', name: 'Custodial', amount: 200 }, { id: 'z', name: 'Empty', amount: 0 }],
      },
      { check1: 2400, check2: 2500 },
    );
    expect(p.buckets.map((b) => [b.source, b.income, b.billTotal, b.left])).toEqual([
      ['check1', 2400, 1850, 550],
      ['check2', 2500, 400, 2100],
      ['va', 2000, 100, 1900],
    ]);
    expect(p.unassigned.map((l) => l.name)).toEqual(['phone', 'gym']);
    expect(p.baseIncome).toBe(6900);
    expect(p.bills).toBe(2460);
    expect(p.setAsideTotal).toBe(200);
    expect(p.free).toBe(4240);
  });
});

describe('monthAfter', () => {
  it('steps back across a year end', () => {
    expect(monthAfter('2027-01-15', -1)).toEqual([2026, 12]);
    expect(monthAfter('2026-12-15', 1)).toEqual([2027, 1]);
    expect(monthAfter('2026-03-15', -14)).toEqual([2025, 1]);
  });
});

describe('saving the Bills page on top of newer changes', () => {
  const bill = (id: string, amount: number, paid: string[] = []): Bill => ({ id, name: id, amount, recurrence: { frequency: 'monthly', start: '2026-01-01', end: null }, paid });
  const same = (a: Bill, b: Bill) => a.name === b.name && a.amount === b.amount;
  const base = [bill('rent', 1500), bill('phone', 80), bill('gym', 30)];

  it('saves the bills edited on the page and keeps newer versions of the rest', () => {
    const draft = [bill('rent', 1550), bill('phone', 80), bill('gym', 30)];
    const current = [bill('rent', 1500, ['2026-12-01']), bill('phone', 95), bill('gym', 30)];
    const out = rebaseBills(base, draft, current, same);
    expect(out.map((b) => [b.id, b.amount])).toEqual([['rent', 1550], ['phone', 95], ['gym', 30]]);
    expect(out[0].paid).toEqual(['2026-12-01']); // the paid mark made on Home meanwhile
  });
  it('removes what the page removed, and keeps bills added or removed elsewhere', () => {
    const draft = [bill('rent', 1500), bill('phone', 80), bill('water', 40)]; // gym removed, water added here
    const current = [bill('rent', 1500), bill('gym', 30), bill('netflix', 15)]; // phone removed, netflix added elsewhere
    expect(rebaseBills(base, draft, current, same).map((b) => b.id)).toEqual(['rent', 'water', 'netflix']);
  });
});
