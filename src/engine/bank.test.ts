import { describe, expect, it } from 'vitest';
import { assignCategory, billKey, dedupeTxns, categorize, categoryList, categoryOf, hasKeyword, keywordChoices, matchBills, matchBillsWithLinks, matchDeposits, nameMatches, nearestDue, NO_CHOICES, NOT_SPENDING, projectBalance, recentActuals, spending, suggestedWords, suggestKeyword, withKeyword, type BankTxn } from './bank';
import type { FlowRow } from './budget';

let n = 0;
const tx = (date: string, amount: number, description: string, extra: Partial<BankTxn> = {}): BankTxn => ({ id: `t${++n}`, account: 'chk', date, amount, description, pending: false, ...extra });

describe('nameMatches', () => {
  it('matches a meaningful word, ignoring punctuation and filler', () => {
    expect(nameMatches('PG&E', 'PGE WEB ONLINE DES:PAYMENT')).toBe(true);
    expect(nameMatches('Rent', 'ZELLE TO LANDLORD')).toBe(false);
    expect(nameMatches('Car payment', 'TOYOTA FINANCIAL')).toBe(false);
    expect(nameMatches('Toyota car payment', 'TOYOTA FINANCIAL')).toBe(true);
  });
});

describe('matchBills', () => {
  const txns = [
    tx('2026-12-02', -1850, 'ZELLE PAYMENT TO J SMITH'),
    tx('2026-12-14', -132.4, 'PGE WEB ONLINE'),
    tx('2026-12-15', -15.99, 'NETFLIX.COM'),
    tx('2026-12-20', 2950, 'ACME PAYROLL'),
  ];
  it('takes an exact amount without a name, and a varying amount with one', () => {
    const m = matchBills(
      [
        { key: 'rent', name: 'Rent', date: '2026-12-01', amount: 1850 },
        { key: 'pge', name: 'PG&E', date: '2026-12-12', amount: 110 },
        { key: 'netflix', name: 'Netflix', date: '2026-12-15', amount: 15.99 },
      ],
      txns,
    );
    expect(m.get('rent')?.txn.description).toMatch(/ZELLE/);
    expect(m.get('pge')?.diff).toBe(22.4);
    expect(m.get('netflix')?.diff).toBe(0);
  });
  it('leaves a bill alone when nothing is close enough', () => {
    const m = matchBills(
      [
        { key: 'water', name: 'Water', date: '2026-12-12', amount: 130 }, // PG&E's amount is close but the name isn't
        { key: 'late', name: 'Rent', date: '2026-11-15', amount: 1850 }, // too long before
        { key: 'income', name: 'Payroll', date: '2026-12-20', amount: 2950 }, // money in, not out
      ],
      txns,
    );
    expect(m.size).toBe(0);
  });
  it('uses each transaction once, closest due date first', () => {
    const m = matchBills(
      [
        { key: 'nov', name: 'Netflix', date: '2026-11-15', amount: 15.99 },
        { key: 'dec', name: 'Netflix', date: '2026-12-15', amount: 15.99 },
      ],
      [tx('2026-12-15', -15.99, 'NETFLIX.COM'), tx('2026-11-16', -15.99, 'NETFLIX.COM')],
    );
    expect(m.get('nov')?.txn.date).toBe('2026-11-16');
    expect(m.get('dec')?.txn.date).toBe('2026-12-15');
  });
});

describe('matchDeposits', () => {
  it('finds a paycheck by a close amount near the date, even without a name', () => {
    const m = matchDeposits(
      [{ key: 'pay', name: 'Paycheck (take-home)', date: '2026-12-04', amount: 2900 }],
      [tx('2026-12-04', 3010.55, 'DIR DEP 98213'), tx('2026-12-04', 25, 'REFUND')],
    );
    expect(m.get('pay')?.diff).toBe(110.55);
  });
  it('allows more spread when the name matches', () => {
    const items = [{ key: 'va', name: 'VA disability', date: '2026-12-31', amount: 2000 }];
    expect(matchDeposits(items, [tx('2026-12-31', 2400, 'VA BENEFITS')]).get('va')?.diff).toBe(400);
    expect(matchDeposits(items, [tx('2026-12-31', 2400, 'TREAS 310')]).size).toBe(0);
  });
});

describe('spending', () => {
  it('leaves out bills, transfers and money in, and groups the rest', () => {
    const bill = tx('2026-12-14', -132.4, 'PGE WEB ONLINE');
    const s = spending(
      [
        bill,
        tx('2026-12-03', -82.15, 'SAFEWAY #1234'),
        tx('2026-12-05', -41.2, 'SAFEWAY #1234'),
        tx('2026-12-06', -18.5, 'TESLA SUPERCHARGER'),
        tx('2026-12-06', -500, 'ONLINE TRANSFER TO SAVINGS'),
        tx('2026-12-07', -900, 'CHASE CARD PAYMENT'),
        tx('2026-12-08', -12, 'STARBUCKS'),
        tx('2026-12-09', -60, 'MYSTERY LLC'),
        tx('2026-12-09', 40, 'REFUND'),
        tx('2026-11-30', -99, 'SAFEWAY #1234'),
      ],
      '2026-12-01',
      '2026-12-31',
      new Set([bill.id]),
    );
    expect(s.total).toBe(213.85);
    expect(s.byCategory).toEqual([
      { category: 'Groceries', amount: 123.35, count: 2 },
      { category: 'Gas & charging', amount: 18.5, count: 1 },
      { category: 'Dining', amount: 12, count: 1 },
      { category: 'Other', amount: 60, count: 1 },
    ]);
  });
  it('categorizes common merchants', () => {
    expect(categorize('AMZN Mktp US')).toBe('Shopping');
    expect(categorize('ELECTRIFY AMERICA')).toBe('Gas & charging');
    expect(categorize('DOORDASH*TACOS')).toBe('Dining');
  });
});

describe('projectBalance', () => {
  const row = (key: string, date: string, amount: number, kind: FlowRow['kind']): FlowRow => ({ key, date, label: key, amount, kind });
  it('walks the balance forward and finds the low point', () => {
    const rows = [
      row('overdue', '2026-12-01', 50, 'bill'),
      row('paid', '2026-12-02', 900, 'bill'),
      row('va', '2026-12-01', 2000, 'income'), // arrived already
      row('rent', '2026-12-10', 1850, 'bill'),
      row('pay', '2026-12-19', 2900, 'paycheck'),
      row('car', '2026-12-19', 400, 'bill'),
    ];
    const p = projectBalance(2500, rows, '2026-12-08', () => false, (r) => r.key === 'paid');
    expect(p.points.get('overdue')?.balance).toBe(2450);
    expect(p.points.get('rent')?.balance).toBe(600);
    expect(p.low).toEqual({ balance: 600, key: 'rent', date: '2026-12-10' });
    // Money in comes before bills on the same day.
    expect(p.points.get('pay')?.balance).toBe(3500);
    expect(p.end).toBe(3100);
    expect(p.points.has('paid')).toBe(false);
    expect(p.points.has('va')).toBe(false);
  });
  it('skips income that already landed today', () => {
    const p = projectBalance(100, [row('pay', '2026-12-08', 2900, 'paycheck')], '2026-12-08', () => true, () => false);
    expect(p.end).toBe(100);
    expect(p.low.key).toBeNull();
  });
});

describe('charges linked to bills', () => {
  const rent = { id: 'rent', name: 'Rent', amount: 1850, recurrence: { frequency: 'monthly' as const, start: '2026-01-01', end: null }, paid: [] };
  const power = { id: 'power', name: 'Electric', amount: 120, recurrence: { frequency: 'monthly' as const, start: '2026-01-15', end: null }, paid: [] };
  it('finds the nearest due date', () => {
    expect(nearestDue(rent, '2026-11-29')).toBe('2026-12-01');
    expect(nearestDue(rent, '2026-12-05')).toBe('2026-12-01');
    expect(nearestDue(rent, '2026-12-20')).toBe('2027-01-01');
  });
  it('a link wins over automatic matching, sums split payments, and keeps linked charges out of other matches', () => {
    const half1 = tx('2026-11-30', -925, 'ZELLE TO J SMITH');
    const half2 = tx('2026-12-01', -925, 'ZELLE TO J SMITH');
    const power1 = tx('2026-12-13', -142.7, 'SMUD BILL PAY'); // no name match: wouldn't match on its own
    const other = tx('2026-12-14', -120, 'SOMETHING ELSE'); // exact amount: would match Electric automatically
    const links = { [half1.id]: { bill: 'rent', due: '2026-12-01' }, [half2.id]: { bill: 'rent', due: '2026-12-01' }, [power1.id]: { bill: 'power', due: '2026-12-15' } };
    const items = [
      { key: billKey('rent', '2026-12-01'), name: 'Rent', date: '2026-12-01', amount: 1850 },
      { key: billKey('power', '2026-12-15'), name: 'Electric', date: '2026-12-15', amount: 120 },
    ];
    const m = matchBillsWithLinks(items, [half1, half2, power1, other], links);
    expect(m.get(billKey('rent', '2026-12-01'))).toMatchObject({ paid: 1850, diff: 0, manual: true });
    expect(m.get(billKey('rent', '2026-12-01'))?.txns).toHaveLength(2);
    expect(m.get(billKey('power', '2026-12-15'))).toMatchObject({ paid: 142.7, diff: 22.7, manual: true, txn: power1 });
  });
  it('lists recent actual amounts', () => {
    const links = { a: { bill: 'power', due: '2026-11-15' }, b: { bill: 'power', due: '2026-10-15' } };
    const txns = [{ ...tx('2026-11-14', -131.2, 'SMUD'), id: 'a' }, { ...tx('2026-10-15', -98.4, 'SMUD'), id: 'b' }];
    expect(recentActuals(power, txns, links, '2026-12-08')).toEqual([{ due: '2026-11-15', paid: 131.2 }, { due: '2026-10-15', paid: 98.4 }]);
  });
});

describe('keyword categories', () => {
  const safeway1 = tx('2026-12-03', -82.15, 'SAFEWAY #1234');
  const safeway2 = tx('2026-12-10', -20, 'SAFEWAY FUEL #0921');
  const costco = tx('2026-12-04', -300, 'COSTCO WHSE #0123');
  const xfer = tx('2026-12-05', -250, 'ONLINE TRANSFER TO SAVINGS');
  it('guesses, treating transfers as not spending', () => {
    expect(categoryOf(safeway1)).toEqual({ category: 'Groceries', source: 'guess' });
    expect(categorize(xfer.description)).toBe(NOT_SPENDING);
  });
  it('a pick for one transaction beats a keyword rule, which beats the guess', () => {
    let c = assignCategory(NO_CHOICES, [costco], 'Household', 'costco', [costco]);
    expect(categoryOf(costco, c)).toEqual({ category: 'Household', source: 'transaction' });
    expect(categoryOf(tx('2026-12-20', -50, 'COSTCO GAS #99'), c)).toEqual({ category: 'Household', source: 'keyword', keyword: 'costco' });
    expect(c.custom).toEqual(['Household']);
    expect(categoryList(c)).toEqual(['Groceries', 'Gas & charging', 'Dining', 'Shopping', 'Other', 'Household', NOT_SPENDING]);
    c = assignCategory(c, [costco], 'Groceries', null);
    expect(categoryOf(costco, c).category).toBe('Groceries');
    expect(categoryOf(tx('2026-12-21', -5, 'COSTCO WHSE'), c).category).toBe('Household');
  });
  it('the most specific rule wins', () => {
    const c = { ...NO_CHOICES, rules: { zelle: 'Gifts', 'zelle smith': 'Rent help' } };
    expect(categoryOf(tx('2026-12-01', -925, 'ZELLE TO J SMITH'), c).category).toBe('Rent help');
    expect(categoryOf(tx('2026-12-01', -40, 'ZELLE TO MOM'), c).category).toBe('Gifts');
  });
  it('clearing with a keyword removes the rule', () => {
    let c = assignCategory(NO_CHOICES, [safeway1], 'Household', 'safeway', [safeway1, safeway2]);
    expect(categoryOf(safeway2, c).category).toBe('Household');
    c = assignCategory(c, [safeway1], null, 'safeway', [safeway1, safeway2]);
    expect(categoryOf(safeway2, c).source).toBe('guess');
    expect(categoryOf(safeway1, c).source).toBe('guess');
  });
  it('spending follows your picks, including counting a "transfer" you say was spending', () => {
    const c = assignCategory(assignCategory(NO_CHOICES, [xfer], 'Gifts', null), [safeway1, safeway2], NOT_SPENDING, null);
    const s = spending([safeway1, safeway2, costco, xfer], '2026-12-01', '2026-12-31', new Set(), c);
    expect(s.total).toBe(550);
    expect(s.byCategory.map((x) => x.category)).toEqual(['Groceries', 'Gifts']);
  });
});

describe('keyword suggestions', () => {
  it.each([
    ['SAFEWAY #1234', 'safeway'],
    ['DOORDASH*THAI', 'doordash'],
    ['POS PURCHASE 12/04 STARBUCKS STORE 0921', 'starbucks'],
    ['SQ *BLUE BOTTLE COFFEE', 'blue'],
    ['ZELLE TO J SMITH', 'zelle smith'],
    ['ONLINE TRANSFER TO SAVINGS', 'online transfer savings'],
  ])('%s → %s', (d, k) => expect(suggestKeyword(d)).toBe(k));
  it('offers the words every chosen transaction shares, and suggests only shared ones', () => {
    const a = tx('2026-12-01', -10, 'DOORDASH*THAI');
    const b = tx('2026-12-02', -12, 'DOORDASH*TACOS');
    expect(keywordChoices([a])).toEqual(['doordash', 'thai']);
    expect(keywordChoices([a, b])).toEqual(['doordash']);
    expect(suggestedWords([a, b])).toEqual(['doordash']);
    expect(suggestedWords([a, tx('2026-12-02', -5, 'STARBUCKS')])).toEqual([]);
  });
  it('matches whole words, all of them', () => {
    expect(hasKeyword('DOORDASH*THAI', 'doordash')).toBe(true);
    expect(hasKeyword('DOORDASH*THAI', 'door')).toBe(false);
    expect(hasKeyword('ZELLE TO J SMITH', 'zelle smith')).toBe(true);
    expect(hasKeyword('ZELLE TO MOM', 'zelle smith')).toBe(false);
  });
});

describe('applying to transactions with a keyword', () => {
  it('reaches back over earlier one-by-one picks', () => {
    const a = tx('2026-11-02', -30, 'DOORDASH*THAI');
    const b = tx('2026-11-20', -25, 'DOORDASH*PIZZA');
    const c = tx('2026-12-05', -40, 'DOORDASH*TACOS');
    const other = tx('2026-12-05', -9, 'STARBUCKS');
    let ch = assignCategory(NO_CHOICES, [a], 'Shopping', null);
    expect(withKeyword('doordash', [a, b, c, other], [c]).map((t) => t.id)).toEqual([a.id, b.id]);
    ch = assignCategory(ch, [c], 'Takeout', 'doordash', [a, b, c, other]);
    expect([a, b, c].map((t) => categoryOf(t, ch).category)).toEqual(['Takeout', 'Takeout', 'Takeout']);
    expect(categoryOf(tx('2027-01-03', -20, 'DOORDASH*SUSHI'), ch).category).toBe('Takeout');
    expect(categoryOf(other, ch).source).toBe('guess');
  });
});

describe('dedupeTxns', () => {
  const acct = (id: string, name = 'Checking', institution = 'Bank') => ({ id, name, institution, currency: 'USD', balance: 0, available: null, balanceDate: 0 });

  it('drops a pending charge once it posts under a new id', () => {
    const txns = [
      tx('2026-12-07', -12.5, 'STARBUCKS STORE 0921'),
      tx('2026-12-05', -12.5, 'PENDING STARBUCKS', { pending: true }),
      tx('2026-12-06', -30, 'SHELL OIL', { pending: true }),
    ];
    expect(dedupeTxns(txns, [acct('chk')]).map((t) => t.description)).toEqual(['STARBUCKS STORE 0921', 'SHELL OIL']);
  });

  it('keeps two real identical charges, and a pending one with no posted match', () => {
    const txns = [tx('2026-12-07', -5, 'COFFEE CART'), tx('2026-12-07', -5, 'COFFEE CART'), tx('2026-12-07', -5, 'COFFEE CART', { pending: true })];
    // One posted copy covers the pending one; both posted stay.
    expect(dedupeTxns(txns, [acct('chk')])).toHaveLength(2);
  });

  it('drops a pending charge whose posted copy is dated a day earlier', () => {
    const txns = [tx('2026-12-06', -42.1, 'TRADER JOES 123'), tx('2026-12-07', -42.1, 'POS DEBIT PURCHASE', { pending: true })];
    expect(dedupeTxns(txns, [acct('chk')]).map((t) => t.description)).toEqual(['TRADER JOES 123']);
  });

  it('drops a pending restaurant charge once it posts with the tip', () => {
    const txns = [tx('2026-12-08', -48, 'OLIVE GARDEN 1452'), tx('2026-12-06', -40, 'OLIVE GARDEN', { pending: true })];
    expect(dedupeTxns(txns, [acct('chk')]).map((t) => t.amount)).toEqual([-48]);
  });

  it('drops a gas-pump hold once the real amount posts', () => {
    const txns = [tx('2026-12-08', -61.37, 'CHEVRON 0091'), tx('2026-12-07', -1, 'CHEVRON 0091', { pending: true }), tx('2026-12-07', -150, 'SHELL OIL', { pending: true }), tx('2026-12-08', -58.2, 'SHELL OIL 5521')];
    expect(dedupeTxns(txns, [acct('chk')]).map((t) => t.amount)).toEqual([-61.37, -58.2]);
  });

  it('keeps a pending charge at the same store for a different amount that is no tip or hold', () => {
    const txns = [tx('2026-12-08', -25, 'AMAZON MKTPL'), tx('2026-12-07', -80, 'AMAZON MKTPL', { pending: true })];
    expect(dedupeTxns(txns, [acct('chk')])).toHaveLength(2);
  });

  it('does not pair on generic words alone', () => {
    const txns = [tx('2026-12-08', -48, 'POS PURCHASE TARGET'), tx('2026-12-06', -40, 'POS PURCHASE WALGREENS', { pending: true })];
    expect(dedupeTxns(txns, [acct('chk')])).toHaveLength(2);
  });

  it('drops one charge sent twice under new ids when it carries a reference number', () => {
    const d1 = 'POS Debit - Visa Check Card 8752 - AUDIBLE A17KR2QJ3 AMZN COM BI POS TRANSACTION';
    const d2 = 'POS Debit - Visa Check Card 8752 - AUDIBLE 1471R5V43 AMZN COM BI POS TRANSACTION';
    const txns = [tx('2026-12-01', -14.95, d1), tx('2026-12-01', -14.95, d2), tx('2026-12-01', -14.95, d1), tx('2026-12-01', -14.95, d2)];
    expect(dedupeTxns(txns, [acct('chk')]).map((t) => t.description)).toEqual([d1, d2]);
  });

  it('drops an account linked twice under different bank names when the balance matches', () => {
    const a1 = { ...acct('a1', 'Active Duty Checking - 7351', 'Navy Federal'), balance: 512.4 };
    const a2 = { ...acct('a2', 'Active Duty Checking - 7351', 'Navy Federal Credit Union'), balance: 512.4 };
    const other = { ...acct('a3', 'Active Duty Checking - 7351', 'Other Bank'), balance: 90 };
    const txns = [tx('2026-12-01', -9, 'COFFEE', { account: 'a1' }), tx('2026-12-01', -9, 'COFFEE', { account: 'a2' }), tx('2026-12-01', -9, 'COFFEE', { account: 'a3' })];
    expect(dedupeTxns(txns, [a1, a2, other]).map((t) => t.account)).toEqual(['a1', 'a3']);
  });

  it('drops the same id repeated in an account', () => {
    const a = tx('2026-12-07', -20, 'TARGET');
    expect(dedupeTxns([a, { ...a }], [acct('chk')])).toHaveLength(1);
  });

  it('drops transactions from the same account linked twice', () => {
    const txns = [
      tx('2026-12-07', -20, 'TARGET', { account: 'a1' }),
      tx('2026-12-07', -20, 'TARGET', { account: 'a2' }),
      tx('2026-12-08', -9, 'ONLY IN THE SECOND LINK', { account: 'a2' }),
      tx('2026-12-07', -20, 'TARGET', { account: 'sav' }),
    ];
    const out = dedupeTxns(txns, [acct('a1'), acct('a2'), acct('sav', 'Savings')]);
    expect(out.map((t) => `${t.account} ${t.description}`)).toEqual(['a1 TARGET', 'a2 ONLY IN THE SECOND LINK', 'sav TARGET']);
  });
});

describe('categoryList keeps categories in use', () => {
  it("lists a category a rule or a charge uses even when it's missing from the custom list", () => {
    const list = categoryList({ custom: ['Kids'], rules: { netflix: 'Subscriptions' }, byTxn: { t1: 'Pets', t2: NOT_SPENDING } });
    expect(list).toEqual(expect.arrayContaining(['Kids', 'Subscriptions', 'Pets']));
    expect(list[list.length - 1]).toBe(NOT_SPENDING);
    expect(list.filter((c) => c === NOT_SPENDING)).toHaveLength(1);
  });
});
