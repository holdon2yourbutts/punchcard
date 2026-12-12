import { describe, expect, it } from 'vitest';
import { DEFAULT_LUNCH, DEFAULT_RULES } from './defaults';
import { PAY_CODES } from './payCodes';
import { nextPaycheckPeriod, payPeriodsPaidIn } from './payPeriod';
import { buildDay, calculateDates, calculatePaychecks, type DayEnv } from './period';
import { dayLabel } from '../ui/format';
import { monthlyPremiums } from './premiums';
import { rateOn } from './rates';
import { resolveSchedules, type ScheduleDay } from './schedule';
import type { DayRecord, DayType } from './types';

const W: ScheduleDay = { off: false, start: '14:00', end: '22:30' };
const O: ScheduleDay = { off: true };
const ctx = { codes: PAY_CODES, rules: DEFAULT_RULES, lunch: DEFAULT_LUNCH };
const rates = [{ from: '2000-01-01', rate: 30 }, { from: '2026-12-10', rate: 40 }];
// Mon 2026-11-30 start, 5 on / 2 off; today is Tue 12/8.
const env: DayEnv = {
  schedules: resolveSchedules({ firstStart: '2026-11-30', schedules: [{ id: 'A', name: 'A', endDate: null, cycleLength: 7, pattern: [W, W, W, W, W, O, O] }] }),
  rates,
  today: '2026-12-08',
  ctx,
};
const worked = (inn: string, out: string): DayRecord => ({ punches: [{ in: inn, out }], entries: [] });

describe('rateOn', () => {
  it('uses the latest change on or before the date', () => {
    expect(rateOn(rates, '2026-12-09')).toBe(30);
    expect(rateOn(rates, '2026-12-10')).toBe(40);
    expect(rateOn([{ from: '2026-01-01', rate: 25 }], '2025-06-01')).toBe(25); // before the first change
    expect(rateOn([], '2026-01-01')).toBe(0);
  });
});

describe('buildDay', () => {
  it('takes the day type and shift from the schedule', () => {
    const b = buildDay('2026-12-01', worked('14:00', '22:30'), env);
    expect(b.input.dayType).toBe('workday');
    expect(b.input.schedule).toEqual({ start: '14:00', end: '22:30' });
    expect(b.projected).toBe(false);
  });
  it('projects today and later from the schedule when nothing is logged', () => {
    const b = buildDay('2026-12-08', null, env);
    expect(b.projected).toBe(true);
    expect(b.input.punches).toEqual([{ in: '14:00', out: '22:30' }]);
  });
  it('flags a past scheduled workday with nothing logged', () => {
    const b = buildDay('2026-12-07', { punches: [{ in: '', out: '' }], entries: [] }, env);
    expect(b.unlogged).toBe(true);
    expect(b.input.punches).toEqual([]);
  });
  it("doesn't flag days off or days with a pay code logged", () => {
    expect(buildDay('2026-12-05', null, env).unlogged).toBe(false);
    expect(buildDay('2026-12-07', { punches: [], entries: [{ code: 'PTO', start: '14:00', end: '22:30' }] }, env).unlogged).toBe(false);
  });
  it('lets an override replace the day type and shift', () => {
    const b = buildDay('2026-12-09', { punches: [], entries: [], override: { dayType: 'dayOff1', schedule: null } }, env);
    expect(b.input.dayType).toBe('dayOff1');
    expect(b.input.schedule).toBeUndefined();
    expect(b.projected).toBe(false);
    expect(b.overridden).toBe(true);
  });
});

describe('projecting a future log', () => {
  const entriesOnly = (...entries: DayRecord['entries']): DayRecord => ({ punches: [{ in: '', out: '' }], entries });
  const one = (date: string, record: DayRecord) => calculateDates([date], new Map([[date, record]]), env)[0];
  const hours = (d: ReturnType<typeof one>) => Object.fromEntries(d.result.totals.map((t) => [t.code, t.hours]));

  it('pays OT logged ahead of time on a future workday, as if worked', () => {
    const d = one('2026-12-09', entriesOnly({ code: 'VOT', start: '06:00', end: '14:30' }));
    expect(d.projected).toBe(true);
    expect(d.input.punches).toEqual([{ in: '06:00', out: '22:30' }]);
    expect(hours(d)).toEqual({ DT: 3.5, REG: 7.5, VOT: 4.5 }); // same as punching 06:00–22:30
    expect(d.result.grossPay).toBe((7.5 + 4.5 * 1.5 + 3.5 * 2) * 30);
    expect(d.scheduledPay).toBe(240);
  });

  it('pays OT logged on a future day off', () => {
    const d = one('2026-12-12', entriesOnly({ code: 'VOT', start: '06:00', end: '12:00' }));
    expect(d.projected).toBe(true);
    expect(d.result.grossPay).toBe(5.5 * 1.5 * 40); // after the 12/10 raise
  });

  it("doesn't pay PTO time twice", () => {
    const d = one('2026-12-09', entriesOnly({ code: 'PTO', start: '14:00', end: '22:30' }));
    expect(d.input.punches).toEqual([]);
    expect(Object.keys(hours(d))).toEqual(['PTO']);
  });

  it('counts the day as actual once punches are added', () => {
    const d = one('2026-12-09', { punches: [{ in: '14:00', out: '22:30' }], entries: [{ code: 'VOT', start: '06:00', end: '14:30' }] });
    expect(d.projected).toBe(false);
    expect(d.result.grossPay).toBe(240); // VOT time outside the punches isn't paid
  });

  it('projects an adjusted shift instead of the usual one', () => {
    const d = one('2026-12-09', { punches: [], entries: [], override: { schedule: { start: '09:00', end: '17:30' } } });
    expect(d.projected).toBe(true);
    expect(d.input.punches).toEqual([{ in: '09:00', out: '17:30' }]);
    expect(hours(d)).toEqual({ REG: 8 });
    expect(d.result.grossPay).toBe(d.scheduledPay); // same length as the 14:00–22:30 shift
  });

  it('pays an adjusted shift as REG, and time outside it is not REG', () => {
    const d = one('2026-12-07', { punches: [{ in: '09:00', out: '19:30' }], entries: [], override: { schedule: { start: '09:00', end: '17:30' } } });
    expect(hours(d)).toEqual({ REG: 8 });
    expect(d.result.warnings.some((w) => w.includes('120 punched min with no code'))).toBe(true);
  });

  it('projects a future HOL day as the holiday only, and counts a past one as logged', () => {
    const future = one('2026-12-09', entriesOnly({ code: 'HOL', start: '', end: '' }));
    expect(future.projected).toBe(true);
    expect(hours(future)).toEqual({ HOL: 8 });
    const past = one('2026-12-07', entriesOnly({ code: 'HOL', start: '', end: '' }));
    expect(past.unlogged).toBe(false);
    expect(past.result.grossPay).toBe(240);
  });

  it('adds hours-only training to a projected shift', () => {
    const d = one('2026-12-09', entriesOnly({ code: 'TRO', start: '', end: '', hours: 2 }));
    expect(hours(d)).toEqual({ REG: 8, TRO: 2 });
  });

  it("doesn't project past days", () => {
    const d = one('2026-12-07', entriesOnly({ code: 'VOT', start: '06:00', end: '14:30' }));
    expect(d.projected).toBe(false);
    expect(d.unlogged).toBe(false);
    expect(d.result.grossPay).toBe(0);
  });
});

describe('calculateDates', () => {
  it('pays logged, projected and unlogged days, using the rate in effect each day', () => {
    const records = new Map([['2026-12-04', worked('14:00', '22:30')]]);
    const days = calculateDates(['2026-12-04', '2026-12-07', '2026-12-09', '2026-12-10'], records, env);
    expect(days.map((d) => d.result.grossPay)).toEqual([8 * 30, 0, 8 * 30, 8 * 40]);
    expect(days.map((d) => d.projected)).toEqual([false, false, true, true]);
  });
});

describe('calculatePaychecks', () => {
  const noSchedule: DayEnv = { ...env, schedules: [], today: '2027-01-01' };
  const records = new Map<string, DayRecord>([
    ['2026-12-15', { punches: [{ in: '06:00', out: '12:00' }], entries: [{ code: 'VOT', start: '06:00', end: '12:00' }], override: { dayType: 'dayOff1' } }],
    ['2026-12-16', { punches: [{ in: '06:00', out: '12:00' }], entries: [{ code: 'MOT', start: '06:00', end: '12:00' }], override: { dayType: 'dayOff2' } }],
  ]);

  it('carries 1st-day-off OT into a 2nd day off in the next pay period', () => {
    const [check] = calculatePaychecks([{ start: '2026-12-16', end: '2026-12-31' }], records, noSchedule);
    const dec16 = check.days[0];
    expect(dec16.result.segments[0].multiplier).toBe(2);
    expect(check.summary.gross).toBe(5.5 * 2 * 40);
    expect(check.payDate).toBe('2027-01-05');
  });

  it('adds up totals by pay code across periods', () => {
    const checks = calculatePaychecks([{ start: '2026-12-01', end: '2026-12-15' }, { start: '2026-12-16', end: '2026-12-31' }], records, noSchedule);
    expect(checks[0].summary.totals).toEqual([{ code: 'VOT', hours: 5.5, multiplier: 1.5, pay: 5.5 * 1.5 * 40, kind: 'worked' }]);
    expect(checks[1].summary.otHours).toBe(5.5);
  });

  it('splits actual, projected and scheduled pay', () => {
    const [check] = calculatePaychecks([{ start: '2026-12-01', end: '2026-12-15' }], new Map([['2026-12-01', worked('14:00', '22:30')]]), env);
    // Actual: 12/1. Unlogged (0): 12/2–12/4, 12/7. Projected: 12/8, 12/9 at $30; 12/10, 12/11, 12/14, 12/15 at $40.
    // The 14:00 shifts start after noon, so this 1st–15th check also carries December's $85 shift premium.
    expect(check.premiums).toEqual([{ label: expect.stringContaining('Shift premium'), amount: 85 }]);
    expect(check.summary.actualGross).toBe(240);
    expect(check.summary.projectedGross).toBe(2 * 240 + 4 * 320 + 85);
    expect(check.summary.unloggedDates).toEqual(['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07']);
    // Scheduled: all 11 workdays worked as scheduled, 7 at $30 and 4 at $40.
    expect(check.summary.scheduledGross).toBe(7 * 240 + 4 * 320 + 85);
    expect(check.days.find((d) => d.date === '2026-12-05')?.scheduledPay).toBe(0);
  });
});

describe('paychecks', () => {
  it('finds the next paycheck', () => {
    expect(nextPaycheckPeriod('2026-12-03')).toEqual({ start: '2026-11-16', end: '2026-11-30' }); // paid Fri 12/4
    expect(nextPaycheckPeriod('2026-12-04')).toEqual({ start: '2026-11-16', end: '2026-11-30' });
    expect(nextPaycheckPeriod('2026-12-05')).toEqual({ start: '2026-12-01', end: '2026-12-15' }); // paid Fri 12/18
  });
  it('lists the 24 periods paid in a year, starting with the previous December 16th', () => {
    const periods = payPeriodsPaidIn(2027);
    expect(periods).toHaveLength(24);
    expect(periods[0]).toEqual({ start: '2026-12-16', end: '2026-12-31' });
    expect(periods.at(-1)).toEqual({ start: '2027-12-01', end: '2027-12-15' });
  });
});

describe('Supervisor shift premiums', () => {
  const sched = (pattern: ScheduleDay[]) => resolveSchedules({ firstStart: '2026-11-29', schedules: [{ id: 'A', name: 'A', endDate: null, cycleLength: 7, pattern }] });
  const day = (start: string, end: string): ScheduleDay => ({ off: false, start, end });

  it('$85 with 4+ shifts in the month starting after noon or before 5am; none on 06:00 or exactly-noon starts', () => {
    expect(monthlyPremiums(2026, 12, sched([O, day('06:00', '14:30'), day('12:00', '20:30'), W, W, W, O])).map((p) => p.amount)).toEqual([85, 25]); // 06:00 and 14:00 in one week also vary
    expect(monthlyPremiums(2026, 12, sched([O, W, W, W, W, W, O]))).toHaveLength(1);
    expect(monthlyPremiums(2026, 12, sched([O, day('06:00', '14:30'), day('06:00', '14:30'), day('06:00', '14:30'), day('06:00', '14:30'), day('12:00', '20:30'), O]))).toEqual([
      { label: expect.stringContaining('Varying'), amount: 25 },
    ]);
  });

  it('$25 when start times vary 30+ min within a work week, not for 29 min', () => {
    const vary = (b: string) => monthlyPremiums(2026, 12, sched([O, day('06:00', '14:30'), day(b, '15:00'), day('06:00', '14:30'), O, O, O]));
    expect(vary('06:30')).toEqual([{ label: expect.stringContaining('Varying'), amount: 25 }]);
    expect(vary('06:29')).toEqual([]);
  });

  it('only the 1st–15th check carries the monthly premiums', () => {
    const [first, second] = calculatePaychecks([{ start: '2026-12-01', end: '2026-12-15' }, { start: '2026-12-16', end: '2026-12-31' }], new Map(), env);
    expect(first.premiums.map((p) => p.amount)).toEqual([85]);
    expect(second.premiums).toEqual([]);
  });

  it('a shift scheduled 03:00–11:30 adds half time for 03:00–05:00', () => {
    const early: DayEnv = { ...env, schedules: sched([day('03:00', '11:30'), O, O, O, O, O, O]) };
    const [d] = calculateDates(['2026-12-06'], new Map([['2026-12-06', worked('03:00', '11:30')]]), early);
    expect(d.premiumPay).toBe(2 * 0.5 * 30);
    expect(d.scheduledPay).toBe(240 + 30);
  });
});

describe('workTimes: when you work, logged trades and overtime included', () => {
  const log = (...entries: DayRecord['entries']): DayRecord => ({ punches: [], entries });
  const label = (date: string, r?: DayRecord) => dayLabel(buildDay(date, r, { ...env, today: '2026-12-01' }));

  it('shows overtime on a day off', () => {
    expect(label('2026-12-06', log({ code: 'MOT', start: '07:00', end: '15:30' }))).toBe('2nd day off · 07:00–15:30 MOT');
  });
  it('shows the traded shift instead of yours on a full trade', () => {
    expect(label('2026-12-02', log({ code: 'STW', start: '06:00', end: '14:00' }))).toBe('06:00–14:00 STW');
  });
  it('joins overtime that runs on from the shift', () => {
    expect(label('2026-12-02', log({ code: 'VOT', start: '22:30', end: '02:30' }))).toBe('14:00–02:30 VOT');
  });
  it('shows a shift you gave away as off', () => {
    expect(label('2026-12-02', log({ code: 'STO', start: '14:00', end: '22:30' }))).toBe('Off · STO');
  });
  it('keeps the plain schedule, and punches once punched', () => {
    expect(label('2026-12-02')).toBe('14:00–22:30');
    expect(label('2026-12-05')).toBe('1st day off');
    expect(dayLabel(buildDay('2026-12-02', worked('13:55', '22:40'), env))).toBe('13:55–22:40');
  });
});

describe('an adjusted shift with a full trade (Dec 19: adjusted 13:30–22:00, STW 06:00–14:00)', () => {
  const day = (punches: DayRecord['punches'] = [], dayType: DayType = 'workday'): DayRecord => ({
    punches,
    entries: [{ code: 'STW', start: '06:00', end: '14:00' }],
    override: { dayType, schedule: { start: '13:30', end: '22:00' } },
  });
  const later = { ...env, today: '2026-12-01' };

  it('projects both: the adjusted shift is worked too', () => {
    const b = buildDay('2026-12-02', day(), later);
    expect(b.input.punches).toEqual([{ in: '06:00', out: '22:00' }]);
    expect(dayLabel(b)).toBe('06:00–22:00 STW');
    const [c] = calculateDates(['2026-12-02'], new Map([['2026-12-02', day()]]), later);
    expect(c.result.paidHours).toBeGreaterThan(14);
  });
  it('counts it on a day still marked as a day off', () => {
    expect(dayLabel(buildDay('2026-12-05', day([], 'dayOff1'), later))).toBe('1st day off · 06:00–22:00 STW');
  });
  it('pays punched time in the adjusted shift, not just the trade', () => {
    const rec = day([{ in: '06:00', out: '22:00' }]);
    const [c] = calculateDates(['2026-12-02'], new Map([['2026-12-02', rec]]), env);
    const stwOnly = calculateDates(['2026-12-02'], new Map([['2026-12-02', { ...rec, override: undefined }]]), env)[0];
    expect(c.result.paidHours).toBeGreaterThan(stwOnly.result.paidHours + 7);
  });
  it('still replaces the plain schedule when nothing was adjusted', () => {
    const b = buildDay('2026-12-02', { punches: [], entries: [{ code: 'STW', start: '06:00', end: '14:00' }] }, later);
    expect(b.input.punches).toEqual([{ in: '06:00', out: '14:00' }]);
  });
});
