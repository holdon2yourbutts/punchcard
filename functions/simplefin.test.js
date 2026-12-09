import { describe, expect, it } from 'vitest';
import { accountsUrl, claimUrlFromToken, normalize, parseAccessUrl } from './simplefin.js';

const b64 = (s) => Buffer.from(s).toString('base64');

describe('claimUrlFromToken', () => {
  it('decodes the spec example token', () => {
    expect(claimUrlFromToken('aHR0cHM6Ly9icmlkZ2Uuc2ltcGxlZmluLm9yZy9zaW1wbGVmaW4vY2xhaW0vZGVtbw==')).toBe('https://bridge.simplefin.org/simplefin/claim/demo');
  });
  it('ignores whitespace from copy and paste', () => {
    expect(claimUrlFromToken(` ${b64('https://beta-bridge.simplefin.org/simplefin/claim/abc')}\n`)).toBe('https://beta-bridge.simplefin.org/simplefin/claim/abc');
  });
  it('rejects garbage and other hosts', () => {
    expect(() => claimUrlFromToken('not a token')).toThrow(/setup token/);
    expect(() => claimUrlFromToken(b64('https://evil.example.com/claim/x'))).toThrow(/simplefin\.org/);
    expect(() => claimUrlFromToken(b64('https://simplefin.org.evil.com/claim/x'))).toThrow(/simplefin\.org/);
    expect(() => claimUrlFromToken(b64('http://bridge.simplefin.org/claim/x'))).toThrow(/simplefin\.org/);
    expect(() => claimUrlFromToken(b64('http://169.254.169.254/'))).toThrow();
  });
});

describe('parseAccessUrl', () => {
  it('moves the credentials into a Basic auth header', () => {
    const { base, auth } = parseAccessUrl('https://user%40x:p%3Ass@bridge.simplefin.org/simplefin/');
    expect(base).toBe('https://bridge.simplefin.org/simplefin');
    expect(Buffer.from(auth.replace('Basic ', ''), 'base64').toString()).toBe('user@x:p:ss');
  });
  it('requires credentials and a SimpleFIN host', () => {
    expect(() => parseAccessUrl('https://bridge.simplefin.org/simplefin')).toThrow();
    expect(() => parseAccessUrl('https://u:p@example.com/simplefin')).toThrow();
  });
});

it('accountsUrl asks for v2, pending, and a start date', () => {
  expect(accountsUrl('https://bridge.simplefin.org/simplefin', 1_000_000_000_000, 60)).toBe(
    `https://bridge.simplefin.org/simplefin/accounts?version=2&pending=1&start-date=${1_000_000_000 - 60 * 86400}`,
  );
});

describe('normalize', () => {
  it('keeps accounts, transactions newest first, and error messages', () => {
    const out = normalize({
      errlist: [{ code: 'con.auth', msg: 'Reconnect Chase' }],
      errors: ['Reconnect Chase', 'Old style'],
      connections: [{ conn_id: 'c1', name: 'Chase', org_id: 'o', sfin_url: 'x' }],
      accounts: [
        {
          id: 'a1', name: 'Checking', conn_id: 'c1', currency: 'USD', balance: '1234.56', 'available-balance': '1200.00', 'balance-date': 1733000000,
          transactions: [
            { id: 't1', posted: 1732000000, amount: '-45.10', description: 'PG&E' },
            { id: 't2', posted: 0, transacted_at: 1732900000, amount: '-5', description: 'Coffee', pending: true },
            { id: 't3', posted: 1732500000, amount: '2900.00', description: 'PAYROLL' },
          ],
        },
        { id: 'a2', name: 'Card', currency: 'USD', balance: '-300', 'balance-date': 1733000000 },
      ],
    });
    expect(out.accounts).toEqual([
      { id: 'a1', name: 'Checking', institution: 'Chase', currency: 'USD', balance: 1234.56, available: 1200, balanceDate: 1733000000 },
      { id: 'a2', name: 'Card', institution: '', currency: 'USD', balance: -300, available: null, balanceDate: 1733000000 },
    ]);
    expect(out.transactions.map((t) => [t.id, t.posted, t.amount, t.pending])).toEqual([
      ['t2', 1732900000, -5, true],
      ['t3', 1732500000, 2900, false],
      ['t1', 1732000000, -45.1, false],
    ]);
    expect(out.errors).toEqual(['Reconnect Chase', 'Old style']);
  });
  it('survives an empty or odd response', () => {
    expect(normalize(null)).toEqual({ accounts: [], transactions: [], errors: [] });
    expect(normalize({ accounts: [{ id: 'a', balance: 'x' }] }).accounts[0].balance).toBe(0);
  });
});
