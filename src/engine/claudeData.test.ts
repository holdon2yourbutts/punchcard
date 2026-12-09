import { describe, expect, it } from 'vitest';
import { merchantGroups, usableKeyword } from './claudeData';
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
