import { describe, expect, it } from 'vitest';
import { DEFAULT_LUNCH, DEFAULT_RULES } from './defaults';
import { PAY_CODES } from './payCodes';
import type { DayEnv } from './period';
import { resolveSchedules, type ScheduleDay } from './schedule';
import { extraWork, forecastMonths, usualShift } from './workPlan';
import type { Budget } from './budget';

const W: ScheduleDay = { off: false, start: '08:00', end: '16:30' };
const O: ScheduleDay = { off: true };
// Mon 2026-11-30 start, 5 on / 2 off (Sat 1st day off, Sun 2nd); $40/hr.
const env: DayEnv = {
  schedules: resolveSchedules({ firstStart: '2026-11-30', schedules: [{ id: 'A', name: 'A', endDate: null, cycleLength: 7, pattern: [W, W, W, W, W, O, O] }] }),
  rates: [{ from: '2000-01-01', rate: 40 }],
  today: '2026-12-09',
  ctx: { codes: PAY_CODES, rules: DEFAULT_RULES, lunch: DEFAULT_LUNCH },
};

describe('usualShift', () => {
  it('finds the most common shift', () => {
    expect(usualShift(env, '2026-12-09')).toEqual({ start: '08:00', end: '16:30' });
  });
});

describe('extraWork', () => {
  it('prices a picked-up shift on a day off with their rules', () => {
    const x = extraWork(env, '2026-12-09')!;
    expect(x.example).toEqual({ firstDayOff: '2026-12-12', secondDayOff: '2026-12-13' });
    expect(x.shift.hours).toBe(8.5);
    expect(x.otHourGross).toBe(60);
    // 8.5 hrs less a 30-minute lunch = 8 paid OT hours at 1.5×.
    expect(x.firstDayOffPaidHours).toBe(8);
    expect(x.firstDayOffShiftGross).toBe(480);
    // The 2nd day off after 4+ OT hours on the 1st is double time: 480 + 8 × 80.
    expect(x.bothDaysOffGross).toBe(1120);
  });
  it('is null without a schedule', () => {
    expect(extraWork({ ...env, schedules: [] }, '2026-12-09')).toBeNull();
  });
});

describe('forecastMonths', () => {
  const budget: Budget = {
    bills: [
      { id: 'r', name: 'Rent', amount: 1500, recurrence: { frequency: 'monthly', start: '2026-01-01' }, paid: [] },
      { id: 'i', name: 'Insurance', amount: 600, recurrence: { frequency: 'yearly', start: '2026-03-10' }, paid: [] },
    ],
    incomes: [],
    setAsides: [{ id: 's', name: 'Trip', amount: 100 }],
  } as unknown as Budget;
  it('gives base pay, bills and what is free for each month ahead', () => {
    const months = forecastMonths(env, budget, (g) => g, '2026-12-09', 12);
    expect(months).toHaveLength(12);
    expect(months[0].month).toBe('2027-01');
    expect(months[11].month).toBe('2027-12');
    for (const m of months) {
      expect(m.basePay).toBeGreaterThan(5000);
      expect(m.free).toBeCloseTo(m.basePay + m.otherIncome - m.bills - m.setAsides, 2);
    }
    expect(months[2].bills).toBe(2100); // March: rent + the yearly insurance
    expect(months[3].bills).toBe(1500);
  });
});
