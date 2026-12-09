import { describe, expect, it } from 'vitest';
import { DEFAULT_LUNCH, DEFAULT_RULES } from './defaults';
import { PAY_CODES } from './payCodes';
import { basePayEstimator } from './basePay';
import { getPayPeriod, shiftPayPeriod } from './payPeriod';
import { calculatePaychecks, type DayEnv } from './period';
import { resolveSchedules, type ScheduleDay } from './schedule';
import { forecastMonths } from './workPlan';
import type { Budget } from './budget';

const W: ScheduleDay = { off: false, start: '08:00', end: '16:30' };
const O: ScheduleDay = { off: true };
const pattern = [W, W, W, W, W, O, O];
const ctx = { codes: PAY_CODES, rules: DEFAULT_RULES, lunch: DEFAULT_LUNCH };
// 5 on / 2 off from Mon 2026-11-30, entered only through 2027-03-31; $40/hr, a raise to $44 in July.
const ending: DayEnv = {
  schedules: resolveSchedules({ firstStart: '2026-11-30', schedules: [{ id: 'A', name: 'A', endDate: '2027-03-31', cycleLength: 7, pattern }] }),
  rates: [{ from: '2000-01-01', rate: 40 }, { from: '2027-07-01', rate: 44 }],
  today: '2026-12-09',
  ctx,
};
const forever: DayEnv = { ...ending, schedules: resolveSchedules({ firstStart: '2026-11-30', schedules: [{ id: 'A', name: 'A', endDate: null, cycleLength: 7, pattern }] }) };

const checks = (env: DayEnv, from: string, n: number) => {
  const start = getPayPeriod(from);
  return calculatePaychecks(Array.from({ length: n }, (_, i) => shiftPayPeriod(start, i)), new Map(), env);
};

describe('basePayEstimator', () => {
  it('leaves checks the schedule covers alone', () => {
    const est = basePayEstimator(ending);
    for (const c of checks(ending, '2027-01-01', 6)) expect(est(c)).toEqual({ gross: c.summary.scheduledGross, estimated: false });
  });

  it('carries base pay on past the last schedule, at the raised rate once it applies', () => {
    const est = basePayEstimator(ending);
    const [apr1, apr16, , , , , jul1] = checks(ending, '2027-04-01', 7);
    expect(apr1.summary.scheduledGross).toBe(0);
    const a = est(apr1);
    expect(a.estimated).toBe(true);
    // About what the same pattern pays for half a month at $40.
    expect(a.gross).toBeGreaterThan(3000);
    expect(a.gross).toBeLessThan(4000);
    expect(est(apr16).estimated).toBe(true);
    expect(est(jul1).gross).toBeCloseTo((a.gross * 44) / 40, 0);
  });

  it('comes close to what the schedule would have paid', () => {
    const est = basePayEstimator(ending);
    const filled = checks(ending, '2027-04-01', 12).reduce((s, c) => s + est(c).gross, 0);
    const real = checks({ ...forever, rates: ending.rates }, '2027-04-01', 12).reduce((s, c) => s + c.summary.scheduledGross, 0);
    expect(Math.abs(filled - real) / real).toBeLessThan(0.05);
  });

  it('estimates only the days past the end in a check the schedule half covers', () => {
    const env: DayEnv = { ...ending, schedules: resolveSchedules({ firstStart: '2026-11-30', schedules: [{ id: 'A', name: 'A', endDate: '2027-03-07', cycleLength: 7, pattern }] }) };
    const [mar1] = checks(env, '2027-03-01', 1);
    const r = basePayEstimator(env)(mar1);
    expect(r.estimated).toBe(true);
    expect(r.gross).toBeGreaterThan(mar1.summary.scheduledGross);
    expect(r.gross).toBeLessThan(4000);
  });

  it('has nothing to go on without a schedule', () => {
    const env: DayEnv = { ...ending, schedules: [] };
    const [c] = checks(env, '2027-04-01', 1);
    expect(basePayEstimator(env)(c)).toEqual({ gross: 0, estimated: false });
  });
});

describe('forecastMonths past the schedule', () => {
  const budget = {
    bills: [],
    incomes: [{ id: 'va', name: 'VA', amount: 900, recurrence: { frequency: 'monthly', start: '2026-01-15', end: null }, earlyOnHolidays: false }],
    setAsides: [],
  } as unknown as Budget;
  it('keeps paychecks and other income coming', () => {
    const months = forecastMonths(ending, budget, (g) => g, '2026-12-09', 12);
    expect(months[2]).toMatchObject({ month: '2027-03', estimated: false });
    for (const m of months.slice(4)) {
      expect(m.estimated).toBe(true);
      expect(m.basePay).toBeGreaterThan(5000);
      expect(m.otherIncome).toBe(900);
      expect(m.paychecks.every((p) => p.amount > 0)).toBe(true);
    }
  });
});
