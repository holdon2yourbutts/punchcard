import { describe, expect, it } from 'vitest';
import { billKey, matchBillPayments, type BankTxn, type Expected } from './bank';
import type { Bill } from './budget';

let n = 0;
const tx = (date: string, amount: number, description: string): BankTxn => ({ id: `t${++n}`, account: 'chk', date, amount, description, pending: false });
const bill = (id: string, name: string, amount: number, start: string, payees?: string[]): Bill => ({ id, name, amount, recurrence: { frequency: 'monthly', start, end: null }, paid: [], payees });
const due = (b: Bill, date: string): Expected => ({ key: billKey(b.id, date), name: b.name, date, amount: b.amount });

describe('bills paid by their payees', () => {
  const rent = bill('rent', 'Rent', 1600, '2026-01-01', ['bilt', 'flex']);
  const items = [due(rent, '2026-11-01'), due(rent, '2026-12-01')];

  it('adds up rent paid back to a service in two installments', () => {
    const half = [tx('2026-12-01', -800, 'FLEX FINANCE PMT')];
    let r = matchBillPayments(items, half, {}, [rent]);
    expect(r.matches.has(billKey('rent', '2026-12-01'))).toBe(false);
    expect(r.partial.get(billKey('rent', '2026-12-01'))?.paid).toBe(800); // half paid so far
    r = matchBillPayments(items, [...half, tx('2026-12-15', -800, 'FLEX FINANCE PMT')], {}, [rent]);
    expect(r.matches.get(billKey('rent', '2026-12-01'))?.paid).toBe(1600);
    expect(r.partial.size).toBe(0);
  });

  it('takes any of the payees, month to month', () => {
    const txns = [tx('2026-11-01', -1600, 'BILT RENT PAYMENT'), tx('2026-11-30', -800, 'FLEX FINANCE'), tx('2026-12-14', -800, 'FLEX FINANCE')];
    const r = matchBillPayments(items, txns, {}, [rent]);
    expect([...r.matches.keys()].sort()).toEqual([billKey('rent', '2026-11-01'), billKey('rent', '2026-12-01')]);
  });

  it('splits a late double payment across both months', () => {
    const car = bill('car', 'BZ4X', 696.5, '2026-01-15', ['bridgecrest']);
    const r = matchBillPayments([due(car, '2026-10-15'), due(car, '2026-11-15')], [tx('2026-11-20', -1393, 'BRIDGECREST ACCEPTANCE')], {}, [car]);
    expect(r.matches.get(billKey('car', '2026-10-15'))?.paid).toBe(696.5);
    expect(r.matches.get(billKey('car', '2026-11-15'))?.paid).toBe(696.5);
  });

  it('pays a variable bill in full whatever it came to', () => {
    const phone = bill('ph', 'Verizon', 450, '2026-01-17', ['verizon']);
    const r = matchBillPayments([due(phone, '2026-11-17'), due(phone, '2026-12-17')], [tx('2026-12-17', -578.1, 'VERIZON WIRELESS')], {}, [phone]);
    expect(r.matches.get(billKey('ph', '2026-12-17'))?.diff).toBeCloseTo(128.1);
    expect(r.matches.has(billKey('ph', '2026-11-17'))).toBe(false);
  });

  it("puts an on-time payment on its own month, even when last month's is out of the bank's history", () => {
    const r = matchBillPayments(items, [tx('2026-12-01', -1600, 'BILT RENT')], {}, [rent]);
    expect([...r.matches.keys()]).toEqual([billKey('rent', '2026-12-01')]);
  });

  it('leaves your own links alone, and guesses as before for bills without payees', () => {
    const gym = bill('gym', 'Planet Fitness', 25, '2026-01-03');
    const linked = tx('2026-12-01', -1600, 'BILT RENT');
    const r = matchBillPayments([...items, due(gym, '2026-12-03')], [linked, tx('2026-12-03', -25, 'PLANET FITNESS')], { [linked.id]: { bill: 'rent', due: '2026-11-01' } }, [rent, gym]);
    expect(r.matches.get(billKey('rent', '2026-11-01'))?.manual).toBe(true);
    expect(r.matches.has(billKey('rent', '2026-12-01'))).toBe(false); // that charge was linked to November
    expect(r.matches.has(billKey('gym', '2026-12-03'))).toBe(true);
  });
});
