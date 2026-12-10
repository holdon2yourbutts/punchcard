import { describe, expect, it } from 'vitest';
import { accountRoles, billAccount, billsCoverage, fundingSource, owedOnCards, ownTransfers, transferPlan, transferRows, usable } from './accounts';
import { projectBalance, type BankAccount, type BankTxn } from './bank';
import type { Bill, Budget, FlowRow } from './budget';

const acct = (id: string, balance: number, available: number | null = null): BankAccount => ({ id, name: id, institution: 'CU', currency: 'USD', balance, available, balanceDate: 0 });
const txn = (id: string, account: string, date: string, amount: number, description = 'x'): BankTxn => ({ id, account, date, amount, description, pending: false });
const bill = (id: string, amount: number, start: string, extra: Partial<Bill> = {}): Bill => ({
  id, name: id, amount, recurrence: { frequency: 'monthly', start, end: null }, paid: [], ...extra,
});

describe('accountRoles', () => {
  const accounts = [acct('chk', 100), acct('sav', 500)];
  it('treats the old checking pick as Everyday until roles are set', () => {
    expect(accountRoles({ checkingAccount: 'chk' }, accounts).get('chk')).toBe('everyday');
    expect(accountRoles({ checkingAccount: 'chk' }, accounts).get('sav')).toBeNull();
  });
  it('uses the roles once any are set', () => {
    const r = accountRoles({ checkingAccount: 'chk', accountRoles: { sav: 'savings' } }, accounts);
    expect(r.get('chk')).toBeNull();
    expect(r.get('sav')).toBe('savings');
  });
});

describe('balances', () => {
  it('uses the lower of balance and available', () => {
    expect(usable([acct('a', 100, 80), acct('b', 50)])).toBe(130);
  });
  it('counts card balances as owed either sign', () => {
    expect(owedOnCards([acct('c1', -250.5), acct('c2', 100)])).toBe(350.5);
  });
});

describe('ownTransfers', () => {
  it('pairs money leaving one account with the same amount arriving in another', () => {
    const ids = ownTransfers([
      txn('out', 'chk', '2026-12-05', -1240),
      txn('in', 'bills', '2026-12-06', 1240),
      txn('coffee', 'chk', '2026-12-05', -5),
      txn('pay', 'chk', '2026-12-05', 2400),
    ]);
    expect([...ids].sort()).toEqual(['in', 'out']);
  });
  it('needs different accounts, a close date, and pairs each once', () => {
    const ids = ownTransfers([
      txn('a', 'chk', '2026-12-01', -100),
      txn('b', 'chk', '2026-12-01', 100), // same account: a refund, not a transfer
      txn('c', 'sav', '2026-12-10', 100), // too late
      txn('d', 'chk', '2026-12-02', -50),
      txn('e', 'sav', '2026-12-02', 50),
      txn('f', 'chk', '2026-12-02', -50),
    ]);
    expect([...ids].sort()).toEqual(['d', 'e']);
  });
});

describe('fundingSource', () => {
  const none = new Set<string>();
  it('keeps an assigned paycheck or income', () => {
    expect(fundingSource(bill('x', 1, '2026-01-25', { from: 'check1' }), none)).toBe('check1');
    expect(fundingSource(bill('x', 1, '2026-01-25', { from: 'va' }), new Set(['va']))).toBe('va');
  });
  it('picks the last check before it is due', () => {
    expect(fundingSource(bill('rent', 1, '2026-01-01'), none)).toBe('check2');
    expect(fundingSource(bill('phone', 1, '2026-01-12'), none)).toBe('check1');
    expect(fundingSource(bill('car', 1, '2026-01-22'), none)).toBe('check2');
    expect(fundingSource(bill('x', 1, '2026-01-12', { recurrence: { frequency: 'monthly', start: '2026-01-12', end: null, monthDay: 'first' } }), none)).toBe('check2');
  });
});

describe('transferPlan', () => {
  const budget: Budget = {
    bills: [
      bill('rent', 1500, '2026-01-01', { from: 'check2' }),
      bill('phone', 80, '2026-01-12'),
      bill('insurance', 1200, '2026-03-10', { recurrence: { frequency: 'yearly', start: '2026-03-10', end: null } }),
      bill('streaming', 15, '2026-01-08', { account: 'card' }),
      bill('lights', 120, '2026-01-15', { from: 'va' }),
    ],
    incomes: [{ id: 'va', name: 'VA', amount: 900, recurrence: { frequency: 'monthly', start: '2026-01-01', end: null }, earlyOnHolidays: true }],
    setAsides: [{ id: 'trip', name: 'Trip', amount: 200 }, { id: 'groceries', name: 'Groceries', amount: 400, account: 'everyday' }],
  };

  it('is nothing to plan without Bills or Savings accounts', () => {
    expect(transferPlan(budget, false, false)).toBeNull();
  });

  it('moves each check its Bills-account bills monthly, and half of each savings set-aside', () => {
    const plan = transferPlan(budget, true, true)!;
    const by = Object.fromEntries(plan.transfers.map((t) => [t.source, t]));
    // check1: phone 80 + yearly insurance 100/mo; savings: half of Trip.
    expect(by.check1.toBills).toBe(180);
    expect(by.check1.toSavings).toBe(100);
    expect(by.check1.total).toBe(280);
    // check2: rent; the card bill isn't moved.
    expect(by.check2.bills.map((b) => b.name)).toEqual(['rent']);
    expect(by.check2.total).toBe(1600);
    // VA pays the lights.
    expect(by.va.toBills).toBe(120);
    expect(by.va.toSavings).toBe(0);
  });

  it('moves only to the accounts that exist', () => {
    const plan = transferPlan(budget, false, true)!;
    expect(plan.transfers.every((t) => t.toBills === 0)).toBe(true);
    expect(plan.transfers.find((t) => t.source === 'check2')!.toSavings).toBe(100);
  });

  it('pays from Bills by default only when there is a Bills account', () => {
    expect(billAccount(budget.bills[0], true)).toBe('bills');
    expect(billAccount(budget.bills[0], false)).toBe('everyday');
    expect(billAccount(budget.bills[3], true)).toBe('card');
  });
});

describe('billsCoverage', () => {
  it('says how much to move in when short', () => {
    const c = billsCoverage(300, [{ name: 'rent', date: '2026-12-01', amount: 1500 }, { name: 'phone', date: '2026-12-12', amount: 80 }], '2026-12-19');
    expect(c.dueTotal).toBe(1580);
    expect(c.short).toBe(1280);
    expect(c.spare).toBe(0);
  });
  it('reports what is spare when covered', () => {
    expect(billsCoverage(2000, [{ name: 'rent', date: '2026-12-01', amount: 1500 }], '2026-12-04')).toMatchObject({ short: 0, spare: 500 });
  });
});

describe('transferRows and the Everyday balance', () => {
  const plan = { hasBills: true, hasSavings: false, transfers: [
    { source: 'check1', label: '5th', toBills: 180, bills: [], toSavings: 0, savings: [], total: 180 },
    { source: 'check2', label: '20th', toBills: 0, bills: [], toSavings: 0, savings: [], total: 0 },
  ] };
  const rows: FlowRow[] = [
    { key: 'pay2026-12-04', date: '2026-12-04', label: 'Paycheck', amount: 2000, kind: 'paycheck' },
    { key: 'pay2026-12-18', date: '2026-12-18', label: 'Paycheck', amount: 2000, kind: 'paycheck' },
  ];
  it('adds a move after a paycheck with money to move', () => {
    const out = transferRows(rows, plan);
    expect(out.map((r) => r.kind)).toEqual(['paycheck', 'transfer', 'paycheck']);
    expect(out[1]).toMatchObject({ label: 'Move to Bills', amount: 180, date: '2026-12-04' });
  });
  it('takes the move out of the running balance', () => {
    const p = projectBalance(100, transferRows(rows, plan), '2026-12-01', () => false, () => false);
    expect(p.end).toBe(100 + 2000 - 180 + 2000);
    expect(p.points.get('movepay2026-12-04')?.balance).toBe(1920);
  });
});
