import { describe, expect, it } from 'vitest';
import { merchantGroups, scrubNumbers, transactionLines, usableKeyword } from './claudeData';
import { NO_CHOICES, type BankTxn } from './bank';

let n = 0;
const tx = (amount: number, description: string, extra: Partial<BankTxn> = {}): BankTxn => ({ id: `t${++n}`, account: 'a', date: '2026-12-01', amount, description, pending: false, ...extra });

describe('merchantGroups', () => {
  it('groups by merchant with samples, totals and the current category, guesses first', () => {
    const txns = [
      tx(-12, 'DOORDASH*THAI'), tx(-20, 'DOORDASH*TACOS'), tx(-9, 'DOORDASH*PIZZA'), tx(-4, 'DOORDASH*SUSHI'),
      tx(-50, 'ACME HARDWARE #3'), tx(-30, 'ACME HARDWARE #3'), tx(-30, 'ACME HARDWARE #3'), tx(-30, 'ACME HARDWARE #3'), tx(-30, 'ACME HARDWARE #3'),
      tx(-5, 'PENDING THING', { pending: true }),
    ];
    const groups = merchantGroups(txns, { ...NO_CHOICES, rules: { acme: 'Shopping' } });
    expect(groups.map((g) => g.keyword)).toEqual(['doordash', 'acme']);
    expect(groups[0]).toEqual({ keyword: 'doordash', samples: ['DOORDASH*THAI', 'DOORDASH*TACOS', 'DOORDASH*PIZZA'], count: 4, total: -45, current: 'Dining', source: 'guess' });
    expect(groups[1].source).toBe('keyword');
  });
});

describe('usableKeyword', () => {
  const txns = [tx(-15.49, 'NETFLIX.COM 866'), tx(-14.99, 'AMAZON PRIME*2K4')];
  it('cleans the keyword and checks it matches something', () => {
    expect(usableKeyword('Amazon  Prime', txns)).toBe('amazon prime');
    expect(usableKeyword('netflix.com', txns)).toBe('netflix com');
    expect(usableKeyword('hulu', txns)).toBeNull();
    expect(usableKeyword('***', txns)).toBeNull();
  });
});

describe('scrubNumbers', () => {
  it('blanks account, card and reference numbers', () => {
    expect(scrubNumbers('ONLINE TRANSFER TO CHK XXXXXX4821')).toBe('ONLINE TRANSFER TO CHK ••••');
    expect(scrubNumbers('PAYMENT TO CARD *9912')).toBe('PAYMENT TO CARD ••••');
    expect(scrubNumbers('ZELLE FROM J DOE CONF# 9F2K 88213447')).toBe('ZELLE FROM J DOE CONF# 9F2K ••••');
    expect(scrubNumbers('CARD 4111 1111 1111 1111 PURCHASE')).toBe('CARD •••• PURCHASE');
    expect(scrubNumbers('ACH DEBIT ACCT 123-456-7890')).toBe('ACH DEBIT ACCT ••••');
    expect(scrubNumbers('Checking x1234')).toBe('Checking ••••');
  });
  it('keeps short numbers like dates and store numbers', () => {
    expect(scrubNumbers('SAFEWAY #123 12/03')).toBe('SAFEWAY #123 12/03');
    expect(scrubNumbers('7-ELEVEN 22')).toBe('7-ELEVEN 22');
  });
});

describe('transactionLines', () => {
  it('lists recent transactions newest first, scrubbed, with category and account', () => {
    const txns = [
      tx(-45.2, 'SAFEWAY 0412 CARD 5521', { date: '2026-12-03', account: 'chk' }),
      tx(1500, 'PAYROLL DEPOSIT 99887766', { date: '2026-12-05', account: 'chk' }),
      tx(-9.99, 'NETFLIX.COM', { date: '2026-12-04', account: 'chk', pending: true }),
      tx(-3, 'OLD THING', { date: '2026-08-01', account: 'chk' }),
    ];
    const lines = transactionLines(txns, [{ id: 'chk', name: 'Everyday Checking ...6789' }], NO_CHOICES, '2026-09-10');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^2026-12-05 \+1500\.00 .+ \| PAYROLL DEPOSIT •••• \| Everyday Checking \.\.\.••••$/);
    expect(lines[1]).toMatch(/^2026-12-04 pending -9\.99 /);
    expect(lines[2]).toMatch(/^2026-12-03 -45\.20 .+ \| SAFEWAY •••• CARD •••• \| /);
  });
});
