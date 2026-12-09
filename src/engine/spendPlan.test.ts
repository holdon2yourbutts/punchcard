import { describe, expect, it } from 'vitest';
import { budgetStatus, onPaceOver, safeToSpend } from './spendPlan';
import type { Spending } from './bank';

const s: Spending = {
  total: 460,
  byCategory: [
    { category: 'Groceries', amount: 300, count: 6 },
    { category: 'Dining', amount: 160, count: 9 },
  ],
};

describe('budgetStatus', () => {
  it('lines spending up against limits, including budgeted categories with nothing spent', () => {
    const b = budgetStatus(s, { Groceries: 500, Dining: 150, Shopping: 200 }, '2026-12-10', ['Groceries', 'Gas & charging', 'Dining', 'Shopping']);
    expect(b.rows.map((r) => [r.category, r.spent, r.limit, r.left])).toEqual([
      ['Groceries', 300, 500, 200],
      ['Dining', 160, 150, -10],
      ['Shopping', 0, 200, 200],
    ]);
    expect(b.budgeted).toBe(850);
    // Dining's overspend doesn't come out of the others.
    expect(b.left).toBe(400);
    expect(b.spent).toBe(460);
  });

  it('projects the month once a week is in, and flags going over', () => {
    const early = budgetStatus(s, { Groceries: 500 }, '2026-12-03');
    expect(early.rows[0].projected).toBeNull();
    const b = budgetStatus(s, { Groceries: 500, Dining: 500 }, '2026-12-10');
    const groc = b.rows.find((r) => r.category === 'Groceries')!;
    expect(groc.projected).toBe(930); // 300 / 10 days × 31
    expect(onPaceOver(groc)).toBe(true);
    expect(onPaceOver(b.rows.find((r) => r.category === 'Dining')!)).toBe(false); // 496 of 500
  });

  it('ignores zero limits and Not spending', () => {
    const b = budgetStatus(s, { Groceries: 0, 'Not spending': 100 }, '2026-12-10');
    expect(b.budgeted).toBe(0);
    expect(b.rows.every((r) => r.limit === null)).toBe(true);
  });
});

describe('safeToSpend', () => {
  it('holds back bills and the budgets for the days until payday', () => {
    const r = safeToSpend({
      balance: 2400,
      today: '2026-12-10',
      payday: '2026-12-19',
      bills: [{ name: 'Phone', date: '2026-12-15', amount: 85 }, { name: 'Electric', date: '2026-12-08', amount: 120 }],
      income: [{ name: 'Side gig', date: '2026-12-12', amount: 200 }],
      budgetLeft: 440, // 22 days left in December, 9 until payday → 180
      budgeted: 900,
    });
    expect(r.days).toBe(9);
    expect(r.billTotal).toBe(205);
    expect(r.held).toBe(180);
    expect(r.amount).toBe(2400 - 205 + 200 - 180);
    expect(r.perDay).toBe(246.11);
  });

  it('holds back next month’s budgets for days past the month end', () => {
    const r = safeToSpend({ balance: 1000, today: '2026-12-28', payday: '2027-01-05', bills: [], income: [], budgetLeft: 100, budgeted: 930 });
    // Dec 28–31 takes the 100 left; Jan 1–4 is 4 of January's 31 days of 930.
    expect(r.days).toBe(8);
    expect(r.held).toBe(220);
    expect(r.amount).toBe(780);
  });

  it('never shows a negative daily amount', () => {
    const r = safeToSpend({ balance: 50, today: '2026-12-10', payday: '2026-12-10', bills: [{ name: 'Rent', date: '2026-12-01', amount: 900 }], income: [], budgetLeft: 0, budgeted: 0 });
    expect(r.days).toBe(1);
    expect(r.amount).toBe(-850);
    expect(r.perDay).toBe(0);
  });
});
