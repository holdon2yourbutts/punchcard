// Supervisor/Team Leader shift premiums (Non-Contractual Payroll Guidelines, July 2025).
import { addDays, daysInMonth, weekday, ymd } from './dates';
import { scheduledDay, type ResolvedSchedule } from './schedule';
import { toMinutes } from './time';
import type { Segment } from './types';

export interface Premium {
  label: string;
  amount: number;
}

export const SHIFT_PREMIUMS = {
  /** Paid each month with at least `lateEarlyMinShifts` scheduled shifts starting after noon or before 5am. */
  lateEarlyMonthly: 85,
  lateEarlyMinShifts: 4,
  /** Paid each month with a work week holding 2+ scheduled shifts whose start times vary by 30+ min. */
  varyingStartMonthly: 25,
  varyingStartMinutes: 30,
  /** Shifts scheduled to start 1am–5am: time and one-half for the hours between 1am and 5am. */
  earlyWindow: { start: 60, end: 300 },
  earlyExtra: 0.5,
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The month's flat premiums, from the schedule (shifts as scheduled, not as adjusted day by day). Paid on the 20th,
 * with the 1st–15th period. Work weeks run Sunday–Saturday; only the month's own days count.
 */
export function monthlyPremiums(year: number, month: number, schedules: ResolvedSchedule[]): Premium[] {
  const starts: { date: string; start: number }[] = [];
  for (let d = 1; d <= daysInMonth(year, month); d++) {
    const date = ymd(year, month, d);
    const s = scheduledDay(schedules, date);
    if (!s || s.day.off || s.dayType !== 'workday' || !s.day.start) continue;
    const start = toMinutes(s.day.start);
    if (!Number.isNaN(start)) starts.push({ date, start });
  }
  const out: Premium[] = [];
  const lateEarly = starts.filter((s) => s.start > 12 * 60 || s.start < 5 * 60).length;
  if (lateEarly >= SHIFT_PREMIUMS.lateEarlyMinShifts) out.push({ label: `Shift premium (${lateEarly} shifts start after noon or before 5am)`, amount: SHIFT_PREMIUMS.lateEarlyMonthly });

  const weeks = new Map<string, number[]>();
  for (const s of starts) {
    const sunday = addDays(s.date, -weekday(s.date));
    weeks.set(sunday, [...(weeks.get(sunday) ?? []), s.start]);
  }
  const varies = [...weeks.values()].some((w) => w.length >= 2 && Math.max(...w) - Math.min(...w) >= SHIFT_PREMIUMS.varyingStartMinutes);
  if (varies) out.push({ label: 'Varying start times premium (30+ min within a work week)', amount: SHIFT_PREMIUMS.varyingStartMonthly });
  return out;
}

/** Extra half time for scheduled (REG) hours between 1am and 5am, on a shift scheduled to start then. */
export function earlyStartPremium(scheduleStart: string | undefined, segments: Segment[], baseRate: number): number {
  const start = toMinutes(scheduleStart ?? '');
  const { start: lo, end: hi } = SHIFT_PREMIUMS.earlyWindow;
  if (Number.isNaN(start) || start < lo || start >= hi) return 0;
  let minutes = 0;
  for (const s of segments) {
    if (s.source !== 'REG' || !s.start) continue;
    const a = toMinutes(s.start);
    const b = a + s.minutes;
    minutes += Math.max(0, Math.min(b, hi) - Math.max(a, lo));
  }
  return r2((Math.round(minutes / 6) / 10) * SHIFT_PREMIUMS.earlyExtra * baseRate);
}
