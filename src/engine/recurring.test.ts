import { describe, expect, it } from 'vitest';
import { billFromRecurring, findRecurring } from './recurring';
import type { BankTxn } from './bank';
import type { Bill } from './budget';

let n = 0;
const tx = (date: string, amount: number, description: string, extra: Partial<BankTxn> = {}): BankTxn => ({ id: `t${++n}`, account: 'chk', date, amount, description, pending: false, ...extra });
const today = '2026-12-08';

describe('findRecurring', () => {
  it('finds a monthly charge at a steady amount', () => {
    const txns = [tx('2026-10-14', -15.49, 'NETFLIX.COM 866-579'), tx('2026-11-14', -15.49, 'NETFLIX.COM 866-579'), tx('2026-11-20', -42, 'SAFEWAY #1234')];
    const [r, ...rest] = findRecurring(txns, [], {}, today);
    expect(rest).toEqual([]);
    expect(r.key).toBe('netflix');
    expect(r.name).toBe('Netflix');
    expect(r.amount).toBe(15.49);
    expect(r.last).toBe('2026-11-14');
    expect(r.next).toBe('2026-12-14');
    expect(r.change).toBeUndefined();
  });

  it('reports a price change', () => {
    const txns = [tx('2026-10-03', -11.99, 'SPOTIFY USA'), tx('2026-11-03', -13.99, 'SPOTIFY USA')];
    expect(findRecurring(txns, [], {}, today)[0].change).toEqual({ from: 11.99, to: 13.99 });
  });

  it('picks the steady charge out of other buys at the same merchant', () => {
    const txns = [
      tx('2026-10-21', -14.99, 'AMAZON PRIME*2K4'),
      tx('2026-11-02', -63.18, 'AMAZON MKTPL*ZX1'),
      tx('2026-11-21', -14.99, 'AMAZON PRIME*8Q2'),
      tx('2026-11-30', -22.4, 'AMAZON MKTPL*QQ7'),
    ];
    const [r] = findRecurring(txns, [], {}, today);
    expect(r.amount).toBe(14.99);
    expect(r.charges).toHaveLength(2);
  });

  it('skips groceries, irregular gaps, stopped charges, and dismissed ones', () => {
    const txns = [
      tx('2026-11-02', -88, 'SAFEWAY #1'), tx('2026-11-09', -61, 'SAFEWAY #1'), tx('2026-11-16', -102, 'SAFEWAY #1'), tx('2026-12-01', -75, 'SAFEWAY #1'),
      tx('2026-09-01', -9.99, 'HULU'), tx('2026-10-01', -9.99, 'HULU'), // last one 68 days ago
      tx('2026-10-05', -5, 'ICLOUD'), tx('2026-11-05', -5, 'ICLOUD'),
    ];
    expect(findRecurring(txns, [], {}, today, ['icloud'])).toEqual([]);
  });

  it('leaves out what a bill already covers', () => {
    const bill: Bill = { id: 'b1', name: 'Gym', amount: 40, recurrence: { frequency: 'monthly', start: '2026-01-10', end: null }, paid: [] };
    const txns = [
      tx('2026-10-10', -40, 'PLANET FITNESS'), tx('2026-11-10', -40, 'PLANET FITNESS'), // matched by amount and date
      tx('2026-10-12', -55, 'GYM CLUB DUES'), tx('2026-11-12', -55, 'GYM CLUB DUES'), // a merchant the bill is named after
      tx('2026-10-20', -30, 'CITY WATER'), tx('2026-11-20', -30, 'CITY WATER'),
    ];
    const links = { [txns[4].id]: { bill: 'b9', due: '2026-10-20' } };
    expect(findRecurring(txns, [bill], links, today)).toEqual([]);
  });

  it('turns into an autopay bill due on the day it last came', () => {
    const [r] = findRecurring([tx('2026-10-14', -15.49, 'NETFLIX.COM'), tx('2026-11-14', -15.49, 'NETFLIX.COM')], [], {}, today);
    expect(billFromRecurring(r, 'x', today)).toEqual({ id: 'x', name: 'Netflix', amount: 15.49, recurrence: { frequency: 'monthly', start: '2026-11-14', end: null }, paid: [], added: today, autopay: true, payees: ['netflix'] });
  });
});

describe('dismissed repeating charges stay dismissed', () => {
  const today = '2026-12-11';
  const spotify = (d: string, desc: string) => tx(d, -11.99, desc);

  it('however the bank words the merchant', () => {
    const txns = [spotify('2026-10-05', 'RECURRING PAYMENT SPOTIFY P1A2B3'), spotify('2026-11-05', 'SPOTIFY USA'), spotify('2026-12-05', 'SPOTIFY USA')];
    expect(findRecurring(txns, [], {}, today).map((r) => r.key)).toEqual(['spotify']);
    // Dismissed from the month the bank called it "RECURRING PAYMENT SPOTIFY":
    expect(findRecurring(txns, [], {}, today, ['payment spotify'])).toEqual([]);
  });
  it('a bare payment word only matches itself', () => {
    const zelle = [tx('2026-10-01', -500, 'ZELLE'), tx('2026-11-01', -500, 'ZELLE'), tx('2026-12-01', -500, 'ZELLE')];
    const gym = [tx('2026-10-03', -25, 'PLANET FITNESS'), tx('2026-11-03', -25, 'PLANET FITNESS'), tx('2026-12-03', -25, 'PLANET FITNESS')];
    expect(findRecurring([...zelle, ...gym], [], {}, today, ['zelle']).map((r) => r.key)).toEqual(['planet']);
  });
});
