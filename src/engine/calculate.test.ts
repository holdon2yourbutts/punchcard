import { describe, expect, it } from 'vitest';
import { calculateDay, calculatePeriod, lunchCount } from './calculate';
import { parseLog } from './parseLog';
import { PAY_CODES } from './payCodes';
import { DEFAULT_LUNCH, DEFAULT_RULES } from './defaults';
import type { CalcContext, DayInput, DayResult } from './types';

const ctx: CalcContext = { baseRate: 30, codes: PAY_CODES, rules: DEFAULT_RULES, lunch: DEFAULT_LUNCH };
const seg = (r: DayResult) => r.segments.map((s) => `${s.start}-${s.end} ${s.multiplier}x ${s.source}`);
const hours = (r: DayResult) => Object.fromEntries(r.totals.map((t) => [t.code, t.hours]));
const log = (s: string) => parseLog(s, PAY_CODES).entries;

describe('lunch count per block', () => {
  it.each([
    [3.9, 0], [4, 0], [4.1, 1], [8, 1], [8.5, 1], [11.9, 1], [12, 2], [16, 2], [16.5, 2], [19.9, 2], [20, 3],
  ])('%s hrs → %s lunches', (h, n) => expect(lunchCount(h, 4, 8)).toBe(n));
});

// Real days checked against the payroll "Totals details" screen.
describe('matches payroll — week of 12/1/26', () => {
  it('Tue 12/01: TRD on 2nd day off, lunch out of TRD, uncoded punch minutes unpaid', () => {
    const r = calculateDay(
      { date: '2026-12-01', dayType: 'dayOff2', punches: [{ in: '07:24', out: '14:26' }], entries: log('TRD 07:30-14:25') },
      ctx,
    );
    expect(hours(r)).toEqual({ TRD: 6.4 });
    expect(r.warnings.some((w) => w.includes('no code or schedule'))).toBe(true);
  });

  it('Wed 12/02: REG fills first, TRO past 12 paid hrs becomes TRD', () => {
    const r = calculateDay(
      { date: '2026-12-02', dayType: 'workday', schedule: { start: '14:00', end: '22:30' }, punches: [{ in: '08:03', out: '21:54' }], entries: log('TRO 08:02-14 / LWOP 21:55-22B') },
      ctx,
    );
    expect(hours(r)).toEqual({ LWOP: 0.6, REG: 7.4, TRD: 0.9, TRO: 4.6 });
    expect(r.paidHours).toBe(12.9);
    expect(r.lunches).toEqual([{ code: 'TRO', count: 1 }, { code: 'REG', count: 1 }]);
  });

  it('Thu 12/03', () => {
    const r = calculateDay(
      { date: '2026-12-03', dayType: 'workday', schedule: { start: '14:00', end: '22:30' }, punches: [{ in: '07:30', out: '21:58' }], entries: log('TRO 07B-14 /  LWOP 22-22B') },
      ctx,
    );
    expect(hours(r)).toEqual({ LWOP: 0.5, REG: 7.5, TRD: 1.5, TRO: 4.5 });
    expect(r.paidHours).toBe(13.5);
  });

  it('Fri 12/04: STO recorded as hours minus lunch, not paid', () => {
    const r = calculateDay(
      { date: '2026-12-04', dayType: 'workday', schedule: { start: '15:15', end: '23:45' }, punches: [{ in: '07:21', out: '13:13' }], entries: log('STO Selena Thomas 15A-23C / TRO 07:30-13:15') },
      ctx,
    );
    expect(hours(r)).toEqual({ STO: 8, TRO: 5.2 });
    expect(r.paidHours).toBe(5.2);
    expect(r.grossPay).toBe(234);
  });
});

describe("Jacob's original example day", () => {
  const day: DayInput = {
    date: '2026-12-01',
    dayType: 'workday',
    schedule: { start: '14:00', end: '22:30' },
    punches: [{ in: '06:00', out: '22:30' }],
    entries: [{ code: 'VOT', start: '06:00', end: '14:30' }],
  };

  it('VOT wins the overlap; REG counts first; VOT past 12 paid hrs → DT', () => {
    const r = calculateDay(day, ctx);
    expect(hours(r)).toEqual({ DT: 3.5, REG: 7.5, VOT: 4.5 });
    expect(seg(r)).toEqual(['06:00-11:00 1.5x VOT', '11:00-14:30 2x DT', '14:30-22:30 1x REG']);
    expect(r.grossPay).toBe((7.5 + 4.5 * 1.5 + 3.5 * 2) * 30);
  });

  it('with STW and LWOP pasted from a log: the trade keeps the overlap', () => {
    const r = calculateDay({ ...day, schedule: undefined, entries: log('VOT 06:00-14:30 / STW Selena Thomas 14:00-22:30 / LWOP 22:00-22:30') }, ctx);
    expect(hours(r)).toEqual({ DT: 3, LWOP: 0.5, STW: 7.5, VOT: 4.5 });
    expect(r.grossPay).toBe((7.5 + 4.5 * 1.5 + 3 * 2) * 30);
  });
});

describe('rules', () => {
  it('no double time with under 4 hrs OT; a block under 4 hrs gets no lunch', () => {
    const r = calculateDay(
      { date: '2026-12-02', dayType: 'workday', schedule: { start: '13:30', end: '22:30' }, punches: [{ in: '10:00', out: '22:30' }], entries: [{ code: 'VOT', start: '10:00', end: '13:30' }] },
      ctx,
    );
    expect(hours(r)).toEqual({ REG: 8.5, VOT: 3.5 });
  });

  it('MOT pays 2x on 2nd day off after 4+ hrs OT on 1st day off', () => {
    const [d1, d2] = calculatePeriod(
      [
        { date: '2026-12-06', dayType: 'dayOff1', punches: [{ in: '06:00', out: '12:00' }], entries: [{ code: 'VOT', start: '06:00', end: '12:00' }] },
        { date: '2026-12-07', dayType: 'dayOff2', punches: [{ in: '06:00', out: '12:00' }], entries: [{ code: 'MOT', start: '06:00', end: '12:00' }] },
      ],
      ctx,
    );
    expect(d1.result.grossPay).toBe(5.5 * 1.5 * 30);
    expect(d2.result.segments[0].multiplier).toBe(2);
    expect(d2.result.grossPay).toBe(5.5 * 2 * 30);
  });

  it('any OT code (not just MOT) pays 2x on a qualifying 2nd day off; a trade stays REG', () => {
    const [, d2] = calculatePeriod(
      [
        { date: '2026-12-06', dayType: 'dayOff1', punches: [{ in: '06:00', out: '12:00' }], entries: log('VOT 06-12') },
        { date: '2026-12-07', dayType: 'dayOff2', punches: [{ in: '06:00', out: '22:30' }], entries: log('VOT 06-14 / STW 14-22B') },
      ],
      ctx,
    );
    expect(d2.result.totals.map((t) => `${t.code} ${t.hours} ${t.multiplier}x`)).toEqual(['STW 8 1x', 'VOT 7.5 2x']);
  });

  it('on a scheduled day off, OT past 8 hrs is double time', () => {
    const r = calculateDay({ date: '2026-12-06', dayType: 'dayOff1', punches: [{ in: '06:00', out: '16:30' }], entries: log('VOT 06-16B') }, ctx);
    expect(hours(r)).toEqual({ DT: 2, VOT: 8 }); // 10.5 − lunch = 10 paid
  });

  it("…but a trade on a day off doesn't count toward the 8", () => {
    const r = calculateDay(
      { date: '2026-12-06', dayType: 'dayOff1', punches: [{ in: '06:00', out: '09:00' }, { in: '14:00', out: '22:30' }], entries: log('VOT 06-09 / STW 14-22B') },
      ctx,
    );
    expect(hours(r)).toEqual({ STW: 8, VOT: 3 }); // 11 paid, but only 3 are OT
  });

  it('MOT stays 1.5x on 2nd day off when 1st day off had under 4 hrs OT', () => {
    const [, d2] = calculatePeriod(
      [
        { date: '2026-12-06', dayType: 'dayOff1', punches: [{ in: '06:00', out: '09:00' }], entries: [{ code: 'VOT', start: '06:00', end: '09:00' }] },
        { date: '2026-12-07', dayType: 'dayOff2', punches: [{ in: '06:00', out: '12:00' }], entries: [{ code: 'MOT', start: '06:00', end: '12:00' }] },
      ],
      ctx,
    );
    expect(d2.result.segments[0].multiplier).toBe(1.5);
  });
});

describe('matches payroll — period of 11/16/26 (payslip 12/04/26)', () => {
  const pay = { ...ctx, baseRate: 37.08 };

  it('Mon 11/30: the trade keeps the overlap; its LWOP-shortened lunch comes out of MOT (REG 2.5, OT 7.0)', () => {
    const r = calculateDay(
      { date: '2026-11-30', dayType: 'dayOff1', punches: [{ in: '04:48', out: '15:31' }], entries: log('MOT 05-13B / STW ST 13-21B / LWOP 1531-21B') },
      pay,
    );
    expect(r.paidHours).toBe(9.5);
    expect(hours(r)).toEqual({ LWOP: 5.5, MOT: 7, STW: 2.5 });
    expect(r.lunches).toEqual([{ code: 'MOT', count: 2 }]);
  });

  it('Mon 11/23: STW 7.4 at REG, MOT 4.6, past 12 paid hrs DT 1.9', () => {
    const r = calculateDay(
      { date: '2026-11-23', dayType: 'dayOff1', punches: [{ in: '05:55', out: '20:54' }], entries: log('MOT 06-14B / STW ST 13-21B / LWOP 2054-21B') },
      pay,
    );
    expect(hours(r)).toEqual({ DT: 1.9, LWOP: 0.6, MOT: 4.6, STW: 7.4 });
    expect(r.paidHours).toBe(13.9);
  });

  it('Sat 12/05: TRO of exactly 4 hrs loses no lunch; the LWOP-shortened shift and the LWOP each lose one', () => {
    const r = calculateDay(
      { date: '2026-12-05', dayType: 'workday', schedule: { start: '14:00', end: '22:30' }, punches: [{ in: '09:50', out: '16:01' }], entries: log('TRO 10:00-14:00 / LWOP 16-22B') },
      pay,
    );
    expect(hours(r)).toEqual({ LWOP: 6, REG: 1.5, TRO: 4 });
  });

  it("LWOP doesn't add a lunch when the block already had one", () => {
    // Sat 11/21: 06:00–13:00 worked of 06:00–14:30, LWOP 13–14:30 → 6.5, as on the timesheet.
    const r = calculateDay({ date: '2026-11-21', dayType: 'workday', schedule: { start: '06:00', end: '14:30' }, punches: [{ in: '05:47', out: '13:00' }], entries: log('LWOP 13-14B') }, pay);
    expect(hours(r).REG).toBe(6.5);
  });
});

describe('shift trades and time outside the schedule', () => {
  const sched = { start: '14:00', end: '22:30' };

  it('STW replaces your own shift: only the traded shift is paid', () => {
    const r = calculateDay({ date: '2026-12-08', dayType: 'workday', schedule: sched, punches: [{ in: '14:57', out: '23:00' }], entries: log('STW GC 15-23B') }, ctx);
    expect(hours(r)).toEqual({ STW: 7.5 }); // 15:00–23:00 punched, minus lunch; 14:57–15:00 isn't REG
    expect(r.warnings.some((w) => w.includes('3 punched min with no code'))).toBe(true);
    expect(r.warnings.some((w) => w.includes('30 min outside your punches'))).toBe(true);
  });

  it('TTW swaps your schedule for the day: their hours are paid, yours no longer count', () => {
    const mine = { start: '15:00', end: '23:30' };
    const r = calculateDay({ date: '2026-12-08', dayType: 'workday', schedule: mine, punches: [{ in: '13:55', out: '22:30' }], entries: log('TTW GC 14-22B') }, ctx);
    expect(hours(r)).toEqual({ TTW: 8 });
    expect(r.grossPay).toBe(240);
    expect(r.warnings.some((w) => w.includes('5 punched min with no code'))).toBe(true);
    expect(parseLog('TTW GC 14-22B', PAY_CODES).entries[0]).toEqual({ code: 'TTW', start: '14:00', end: '22:30', note: 'GC' });
  });

  it('a worked trade beats STO where they overlap', () => {
    const r = calculateDay(
      { date: '2026-12-08', dayType: 'workday', schedule: sched, punches: [{ in: '15:00', out: '23:30' }], entries: log('STO 14-22B / STW GC 15-23B') },
      ctx,
    );
    expect(hours(r)).toEqual({ STO: 8, STW: 8 }); // STO still recorded like payroll; all 8.5 punched STW hrs paid, minus lunch
    expect(r.grossPay).toBe(8 * 30);
  });

  it('PSTW beats PSTO, but LWOP still wins over a trade', () => {
    const r = calculateDay(
      { date: '2026-12-08', dayType: 'workday', schedule: sched, punches: [{ in: '10:00', out: '22:30' }], entries: log('PSTO 18-22B / PSTW 18-22B / LWOP 10-14') },
      ctx,
    );
    // 10–14 LWOP; 14–18 REG; 18–22:30 PSTW (PSTO yields). 4.5 hrs PSTW loses a lunch; exactly 4 hrs REG doesn't.
    expect(hours(r).PSTW).toBe(4);
    expect(hours(r).REG).toBe(4);
  });

  it('PSTW is paid on top of your own scheduled hours', () => {
    const r = calculateDay({ date: '2026-12-08', dayType: 'workday', schedule: sched, punches: [{ in: '10:00', out: '22:30' }], entries: log('PSTW 10-14') }, ctx);
    expect(hours(r)).toEqual({ PSTW: 4, REG: 8 }); // exactly 4 hrs of PSTW: no lunch
  });

  it("doesn't pay punches before or after the schedule without a log entry", () => {
    const r = calculateDay({ date: '2026-12-08', dayType: 'workday', schedule: sched, punches: [{ in: '13:00', out: '23:15' }], entries: [] }, ctx);
    expect(hours(r)).toEqual({ REG: 8 });
    expect(r.warnings.some((w) => w.includes('105 punched min with no code'))).toBe(true);
  });
});

describe('edge cases', () => {
  it('NLO cancels the lunch and pays its time at 1.5x', () => {
    const r = calculateDay(
      { date: '2026-12-03', dayType: 'workday', schedule: { start: '14:00', end: '22:30' }, punches: [{ in: '14:00', out: '22:30' }], entries: [{ code: 'NLO', start: '18:00', end: '18:30' }] },
      ctx,
    );
    expect(r.lunches).toEqual([]);
    expect(hours(r)).toEqual({ NLO: 0.5, REG: 8 });
    expect(r.grossPay).toBe((8 + 0.5 * 1.5) * 30);
  });

  it('overnight shift crosses midnight', () => {
    const r = calculateDay(
      { date: '2026-12-03', dayType: 'workday', schedule: { start: '22:00', end: '06:30' }, punches: [{ in: '22:00', out: '06:30' }], entries: [{ code: 'LWOP', start: '02:00', end: '02:15' }] },
      ctx,
    );
    expect(r.workedMinutes).toBe(8.5 * 60 - 15);
    expect(r.lunches).toEqual([{ code: 'REG', count: 1 }]);
    expect(seg(r)).toContain('02:00-02:15 0x LWOP');
  });

  it('warns about code time outside punches', () => {
    const r = calculateDay(
      { date: '2026-12-03', dayType: 'workday', punches: [{ in: '06:00', out: '10:00' }], entries: [{ code: 'VOT', start: '05:00', end: '10:00' }] },
      ctx,
    );
    expect(r.warnings.some((w) => w.includes('outside your punches'))).toBe(true);
  });
});

describe('parseLog', () => {
  it('reads codes, names and ranges', () => {
    const { entries, errors } = parseLog('STW Selena Thomas 14:00-22:30 / LWOP 22:00-22:30', PAY_CODES);
    expect(errors).toEqual([]);
    expect(entries).toEqual([
      { code: 'STW', start: '14:00', end: '22:30', note: 'Selena Thomas' },
      { code: 'LWOP', start: '22:00', end: '22:30' },
    ]);
  });

  it.each([
    ['TRO 07B-14', { code: 'TRO', start: '07:30', end: '14:00' }],
    ['LWOP 22-22B', { code: 'LWOP', start: '22:00', end: '22:30' }],
    ['VOT 4-4C', { code: 'VOT', start: '04:00', end: '04:45' }],
    ['STO Selena Thomas 15A-23C', { code: 'STO', start: '15:15', end: '23:45', note: 'Selena Thomas' }],
    ['STW-JW 15A-23C', { code: 'STW', start: '15:15', end: '23:45', note: 'JW' }],
    ['IRO-0920-15', { code: 'IRO', start: '09:20', end: '15:00' }],
    ['IRO-23B-00', { code: 'IRO', start: '23:30', end: '00:00' }],
    ['LWOP @ 1447-15', { code: 'LWOP', start: '14:47', end: '15:00' }],
    ['TCO 08B-13:00', { code: 'TCO', start: '08:30', end: '13:00' }],
    ['Expired ID 0600-0730', { code: 'Expired ID', start: '06:00', end: '07:30' }],
  ])('%s', (input, expected) => {
    expect(parseLog(input, PAY_CODES).entries[0]).toEqual(expected);
  });

  it('reports unknown codes and missing times', () => {
    expect(parseLog('XYZ 06:00-07:00', PAY_CODES).errors).toHaveLength(1);
    expect(parseLog('VOT-ASAP-4C', PAY_CODES).errors).toHaveLength(1);
  });

  it.each([
    ['ONW 5', { code: 'ONW', start: '', end: '', hours: 5 }],
    ['TVL-PAID 5', { code: 'TVL-PAID', start: '', end: '', hours: 5 }],
    ['TRO 2', { code: 'TRO', start: '', end: '', hours: 2 }],
    ['TRO 2.5h', { code: 'TRO', start: '', end: '', hours: 2.5 }],
    ['TRN recurrent 4 hrs', { code: 'TRN', start: '', end: '', hours: 4, note: 'recurrent' }],
    ['HOL', { code: 'HOL', start: '', end: '' }],
    ['PTO family trip', { code: 'PTO', start: '', end: '', note: 'family trip' }],
  ])('hours: %s', (input, expected) => {
    const { entries, errors } = parseLog(input, PAY_CODES);
    expect(errors).toEqual([]);
    expect(entries[0]).toEqual(expected);
  });

  it('needs times or hours for worked codes, and sane hours', () => {
    expect(parseLog('TRO', PAY_CODES).errors[0]).toContain('needs a time range');
    expect(parseLog('ONW 30', PAY_CODES).errors[0]).toContain('at most 24');
  });
});

describe('hours logged without times', () => {
  const h = (code: string, hours?: number) => ({ code, start: '', end: '', ...(hours ? { hours } : {}) });
  const off = (entries: DayInput['entries']): DayInput => ({ date: '2026-12-08', dayType: 'workday', punches: [], entries });

  it('pays a paid-not-worked code alone as 8 hrs at the regular rate', () => {
    const r = calculateDay(off([h('HOL')]), ctx);
    expect(hours(r)).toEqual({ HOL: 8 });
    expect(r.grossPay).toBe(240);
  });

  it('pays the hours given, with no punches and no lunch', () => {
    expect(hours(calculateDay(off([h('ONW', 5)]), ctx))).toEqual({ ONW: 5 });
    expect(calculateDay(off([h('TVL-PAID', 5)]), ctx).grossPay).toBe(5 * 30);
    expect(calculateDay(off([h('TRO', 2)]), ctx).grossPay).toBe(2 * 1.5 * 30);
    expect(hours(calculateDay(off([h('TRO', 5)]), ctx))).toEqual({ TRO: 5 }); // no lunch out of 5 hrs
  });

  it('counts hours-only OT toward double time, after timed time', () => {
    // REG 8 punched, then TRO 6 by hours: 14 paid hrs, so the last 2 become TRD.
    const r = calculateDay(
      { date: '2026-12-08', dayType: 'workday', schedule: { start: '14:00', end: '22:30' }, punches: [{ in: '14:00', out: '22:30' }], entries: [h('TRO', 6)] },
      ctx,
    );
    expect(hours(r)).toEqual({ REG: 8, TRD: 2, TRO: 4 });
    expect(r.segments.at(-1)).toMatchObject({ start: '', source: 'TRD', minutes: 120 });
  });

  it('puts hours-only OT after timed OT', () => {
    // REG 8 + timed TRO 08–14 (5.5 after lunch) = 13.5 → 1.5 of the timed TRO is TRD; all 2 hours-only TRO are past 12 too.
    const r = calculateDay(
      { date: '2026-12-08', dayType: 'workday', schedule: { start: '14:00', end: '22:30' }, punches: [{ in: '08:00', out: '22:30' }], entries: [...log('TRO 08-14'), h('TRO', 2)] },
      ctx,
    );
    expect(hours(r)).toEqual({ REG: 8, TRD: 3.5, TRO: 4 });
  });

  it('warns about a worked code with neither times nor hours', () => {
    const r = calculateDay(off([h('TRO')]), ctx);
    expect(r.totals).toEqual([]);
    expect(r.warnings[0]).toContain('needs a time range or a number of hours');
  });
});
