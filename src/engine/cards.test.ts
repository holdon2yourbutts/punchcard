import { describe, expect, it } from 'vitest';
import { cardDues, cardsDueBeforePayday, nextDueDate } from './accounts';
import type { BankAccount, BankTxn } from './bank';

const card = (id: string, balance: number): BankAccount => ({ id, name: `Card ${id}`, institution: 'CU', currency: 'USD', balance, available: null, balanceDate: 0 });
let n = 0;
const tx = (account: string, date: string, amount: number): BankTxn => ({ id: `t${++n}`, account, date, amount, description: 'X', pending: false });

describe('nextDueDate', () => {
  it('is this month while the day is still ahead, else next month', () => {
    expect(nextDueDate(14, '2026-12-11')).toBe('2026-12-14');
    expect(nextDueDate(11, '2026-12-11')).toBe('2026-12-11');
    expect(nextDueDate(5, '2026-12-11')).toBe('2027-01-05');
  });
  it('falls on the last day in shorter months', () => {
    expect(nextDueDate(31, '2027-02-10')).toBe('2027-02-28');
  });
});

describe('cardDues', () => {
  const today = '2026-12-11';
  const payday = '2026-12-19';
  it('without a due day, the whole balance counts now (as before)', () => {
    const [d] = cardDues([card('a', -800)], {}, [], today, payday);
    expect(d).toMatchObject({ due: null, amount: 800, beforePayday: true });
  });
  it('a payment due after payday does not count against it', () => {
    const dues = cardDues([card('a', -800)], { a: { dueDay: 28 } }, [], today, payday);
    expect(dues[0]).toMatchObject({ due: '2026-12-28', beforePayday: false });
    expect(cardsDueBeforePayday(dues)).toBe(0);
  });
  it('the statement balance leaves out purchases since the statement closed', () => {
    // Due Dec 14: closed Nov 19. $300 of the $800 was bought after that.
    const txns = [tx('a', '2026-11-25', -200), tx('a', '2026-12-05', -100), tx('a', '2026-11-10', -400), tx('b', '2026-12-01', -50)];
    const [d] = cardDues([card('a', -800)], { a: { dueDay: 14 } }, txns, today, payday);
    expect(d).toMatchObject({ due: '2026-12-14', statement: 500, amount: 500, beforePayday: true });
  });
  it('pays the full balance or a set amount when chosen', () => {
    const txns = [tx('a', '2026-12-05', -100)];
    expect(cardDues([card('a', -800)], { a: { dueDay: 14, pays: 'full' } }, txns, today, payday)[0].amount).toBe(800);
    expect(cardDues([card('a', -800)], { a: { dueDay: 14, pays: 'fixed', amount: 150 } }, txns, today, payday)[0].amount).toBe(150);
    expect(cardDues([card('a', -100)], { a: { dueDay: 14, pays: 'fixed', amount: 150 } }, txns, today, payday)[0].amount).toBe(100);
  });
});
