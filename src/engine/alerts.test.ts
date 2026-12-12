import { describe, expect, it } from 'vitest';
import { bankPrefsFromDoc } from '../data/parse';
import { alertsFor, DEFAULT_NOTIFY_PREFS, inQuietHours, localNow, toSend, type UserSnapshot } from './alerts';
import type { BankSnapshot, BankTxn } from './bank';
import type { Bill } from './budget';
import type { ScheduleDay } from './schedule';
import type { DayRecord } from './types';

const TZ = 'America/Los_Angeles';
/** A Pacific wall-clock time as epoch ms (PST is UTC−8 in December). */
const at = (date: string, hh: number, mm = 0) => {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d, hh + 8, mm);
};

const W: ScheduleDay = { off: false, start: '07:00', end: '15:30' };
const O: ScheduleDay = { off: true };
const worked: DayRecord = { punches: [{ in: '07:00', out: '15:30' }], entries: [] };
const bill = (id: string, name: string, amount: number, start: string, extra: Partial<Bill> = {}): Bill => ({
  id, name, amount, recurrence: { frequency: 'monthly', start, end: null }, paid: [], added: '2026-01-01', ...extra,
});
const txn = (id: string, date: string, amount: number, description: string, account = 'c1'): BankTxn => ({ id, account, date, amount, description, pending: false });
const account = (id: string, name: string, balance: number) => ({ id, name, institution: 'Credit Union', currency: 'USD', balance, available: null, balanceDate: 0 });

/** Fri Dec 11, 2026: a weekday 7–3:30 schedule ending Dec 20, rent due the 13th, autopay phone due the 5th, $200 in checking. */
function snapshot(over: Partial<UserSnapshot> = {}, bank: Partial<BankSnapshot> = {}): UserSnapshot {
  return {
    rates: [{ from: '2000-01-01', rate: 30 }],
    tax: null,
    scheduleSet: { firstStart: '2026-11-30', schedules: [{ id: 'A', name: 'A', endDate: '2026-12-20', cycleLength: 7, pattern: [W, W, W, W, W, O, O] }] },
    budget: {
      bills: [bill('rent', 'Rent', 1500, '2026-01-13'), bill('phone', 'Phone', 80, '2026-01-05', { autopay: true })],
      incomes: [],
      dates: [{ id: 'anniv', name: 'Anniversary', kind: 'anniversary', date: '2025-01-15', yearly: true, amount: 300 }],
    },
    bank: {
      syncedAt: at('2026-12-11', 5),
      accounts: [account('c1', 'Checking', 200), account('k1', 'Visa', -900)],
      transactions: [txn('t1', '2026-12-09', -45, 'BEST BUY 00123'), txn('t2', '2026-12-09', -45, 'BEST BUY 00123'), txn('t3', '2026-12-02', -12, 'COFFEE')],
      errors: [],
      revoked: false,
      ...bank,
    },
    bankPrefs: { ...bankPrefsFromDoc({}), accountRoles: { c1: 'everyday', k1: 'card' }, cardPlans: { k1: { dueDay: 13, pays: 'full' } } },
    splits: {},
    receipts: [],
    days: new Map([['2026-12-08', worked], ['2026-12-10', worked]]),
    ...over,
  };
}

const keys = (s: UserSnapshot, ms: number) => alertsFor(s, ms, TZ).map((a) => a.key);

describe('alertsFor', () => {
  const evening = at('2026-12-11', 20);

  it('finds every kind that applies on a busy Friday evening', () => {
    const k = keys(snapshot(), evening);
    expect(k).toEqual(expect.arrayContaining([
      'autopay:phone:2026-12-05', // autopay, no charge at the bank
      'due:rent:2026-12-13', // two days out
      'card:k1:2026-12-13',
      'negative:2026-12-18', // $200 against a $900 card payment before Fri Dec 18's paycheck
      'punch:2026-12-09', // nothing logged Wednesday
      'punch:2026-12-11', // nor today, and the shift ended at 3:30
      'schedule:2026-12-20',
      'date:anniv:2027-01-15', // 2 paychecks (Dec 18, Jan 5) before it
      'double:t1:t2',
    ]));
    expect(k).not.toContain('punch:2026-12-10'); // logged
  });

  it("waits an hour after a shift ends before calling it missed", () => {
    expect(keys(snapshot(), at('2026-12-11', 16, 0))).not.toContain('punch:2026-12-11');
    expect(keys(snapshot(), at('2026-12-11', 16, 30))).toContain('punch:2026-12-11');
  });

  it('reminds to add punches for logged trades and overtime, not for hours-only or time off', () => {
    const log = (...entries: DayRecord['entries']): DayRecord => ({ punches: [], entries });
    const days = new Map(snapshot().days);
    days.set('2026-12-12', log({ code: 'STW', start: '07:00', end: '15:30' })); // Sat, a day off: a trade worked
    days.set('2026-12-11', log({ code: 'TRO', hours: 2, start: '', end: '' }, { code: 'PTO', hours: 8, start: '', end: '' })); // Fri: a day of PTO
    days.set('2026-12-10', worked);
    const s = snapshot({ days });
    const alerts = alertsFor(s, at('2026-12-12', 17), TZ);
    const punches = alerts.find((a) => a.key === 'punches:2026-12-12');
    expect(punches?.title).toBe('Add punches for today');
    expect(punches?.body).toBe("You logged STW (7:00 am–3:30 pm), but no punches yet, so it isn't paid. Tap to add them.");
    expect(alerts.some((a) => a.key.endsWith(':2026-12-11'))).toBe(false); // PTO day: nothing to punch
    expect(alertsFor(s, at('2026-12-12', 16, 0), TZ).some((a) => a.key === 'punches:2026-12-12')).toBe(false); // not an hour yet
  });

  it('counts an overnight shift as ending the next morning', () => {
    const night: ScheduleDay = { off: false, start: '22:00', end: '06:30' };
    const s = snapshot({ scheduleSet: { firstStart: '2026-11-30', schedules: [{ id: 'N', name: 'N', endDate: null, cycleLength: 7, pattern: [night, night, night, night, night, O, O] }] } });
    expect(keys(s, at('2026-12-10', 7, 0))).not.toContain('punch:2026-12-09');
    expect(keys(s, at('2026-12-10', 7, 31))).toContain('punch:2026-12-09');
  });

  it('skips paid bills and autopay that cleared', () => {
    const s = snapshot();
    s.budget.bills = [bill('rent', 'Rent', 1500, '2026-01-13', { paid: ['2026-12-13'] }), bill('phone', 'Phone', 80, '2026-01-05', { autopay: true })];
    s.bank!.transactions.push(txn('t9', '2026-12-05', -80, 'PHONE CO AUTOPAY'));
    const k = keys(s, evening);
    expect(k).not.toContain('due:rent:2026-12-13');
    expect(k).not.toContain('autopay:phone:2026-12-05');
  });

  it('flags a broken or stale bank connection, and not bank-based alerts', () => {
    expect(keys(snapshot({}, { revoked: true }), evening)).toEqual(expect.arrayContaining(['bank:revoked']));
    expect(keys(snapshot({}, { revoked: true }), evening)).not.toContain('autopay:phone:2026-12-05');
    expect(keys(snapshot({}, { syncedAt: at('2026-12-09', 5) }), evening).some((k) => k.startsWith('bank:stale:'))).toBe(true);
    expect(keys(snapshot({}, { errors: ['Chase needs you to sign in again.'] }), evening).some((k) => k.startsWith('bank:errors:'))).toBe(true);
  });

  it('says when a paycheck lands', () => {
    const s = snapshot({}, { transactions: [txn('pay', '2026-12-18', 2100, 'PAYROLL DEPOSIT')], syncedAt: at('2026-12-21', 5) });
    const landed = alertsFor(s, at('2026-12-21', 10), TZ).find((a) => a.key === 'landed:2026-12-18');
    expect(landed?.title).toBe('Paycheck landed: $2,100.00');
  });

  it('writes plain messages', () => {
    const due = alertsFor(snapshot(), evening, TZ).find((a) => a.key === 'due:rent:2026-12-13')!;
    expect(due.title).toBe('Rent is due Sun, Dec 13');
    expect(due.body).toBe("$1,500.00 due Sun, Dec 13. Tick it on Home once it's paid.");
    const punch = alertsFor(snapshot(), evening, TZ).find((a) => a.key === 'punch:2026-12-11')!;
    expect(punch.body).toBe('You were scheduled 7:00 am–3:30 pm. Tap to log your hours.');
    expect(punch.url).toBe('#/day/2026-12-11');
  });
});

describe('toSend', () => {
  const alerts = alertsFor(snapshot(), at('2026-12-11', 20), TZ);

  it('leaves out what was sent and kinds turned off', () => {
    const out = toSend(alerts, { ...DEFAULT_NOTIFY_PREFS, quietStart: 0, quietEnd: 0, off: ['doubleCharge'] }, { 'due:rent:2026-12-13': 1 }, at('2026-12-11', 20));
    expect(out.map((a) => a.key)).not.toContain('due:rent:2026-12-13');
    expect(out.some((a) => a.type === 'doubleCharge')).toBe(false);
    expect(out.length).toBe(alerts.length - 2);
  });

  it('holds everything in quiet hours', () => {
    expect(toSend(alerts, DEFAULT_NOTIFY_PREFS, {}, at('2026-12-11', 23))).toEqual([]);
    expect(toSend(alerts, DEFAULT_NOTIFY_PREFS, {}, at('2026-12-12', 6, 59))).toEqual([]);
    expect(toSend(alerts, DEFAULT_NOTIFY_PREFS, {}, at('2026-12-12', 7)).length).toBeGreaterThan(0);
  });
});

describe('time helpers', () => {
  it('quiet hours can wrap past midnight', () => {
    expect(inQuietHours(23, 22, 7)).toBe(true);
    expect(inQuietHours(3, 22, 7)).toBe(true);
    expect(inQuietHours(12, 22, 7)).toBe(false);
    expect(inQuietHours(14, 13, 15)).toBe(true);
    expect(inQuietHours(14, 0, 0)).toBe(false);
  });
  it('reads the wall clock in a time zone', () => {
    expect(localNow(at('2026-12-11', 20, 15), TZ)).toEqual({ date: '2026-12-11', minutes: 20 * 60 + 15 });
  });
});
