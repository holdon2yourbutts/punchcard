// Repeating work schedules. Each schedule is a cycle (28 days by default) that starts on the schedule's first day
// and repeats until its end date. Only the first schedule has a typed start date; every later one starts the day
// after the previous one ends, so there are never gaps or overlaps.
import { addDays, dayDiff, weekdayName } from './dates';
import type { Clock, DayType } from './types';

export type ScheduleDay = { off: true } | { off: false; start: Clock; end: Clock };

export interface Schedule {
  id: string;
  name: string;
  /** Last day, inclusive. null = no end date (only allowed on the last schedule). */
  endDate: string | null;
  /** Days in the repeating cycle: a multiple of 7. */
  cycleLength: number;
  /** One entry per cycle day; index 0 is the schedule's first day. */
  pattern: ScheduleDay[];
}

export interface ScheduleSet {
  /** First day of the first schedule. */
  firstStart: string | null;
  /** In date order. */
  schedules: Schedule[];
}

export interface ResolvedSchedule extends Schedule {
  startDate: string;
}

export const CYCLE_LENGTHS = [7, 14, 21, 28, 35, 42, 49, 56];
export const DEFAULT_CYCLE_LENGTH = 28;

/** Work out each schedule's start date from the one before it. */
export function resolveSchedules(set: ScheduleSet): ResolvedSchedule[] {
  if (!set.firstStart) return [];
  const resolved: ResolvedSchedule[] = [];
  let start = set.firstStart;
  for (const s of set.schedules) {
    resolved.push({ ...s, startDate: start });
    if (!s.endDate) break; // anything after a schedule with no end date can never start
    start = addDays(s.endDate, 1);
  }
  return resolved;
}

export function scheduleOn(schedules: ResolvedSchedule[], date: string): ResolvedSchedule | null {
  return schedules.find((s) => date >= s.startDate && (!s.endDate || date <= s.endDate)) ?? null;
}

const cycleIndex = (s: ResolvedSchedule, date: string) => {
  const n = s.cycleLength;
  return ((dayDiff(s.startDate, date) % n) + n) % n;
};

const patternDay = (s: Schedule, i: number): ScheduleDay => s.pattern[i] ?? { off: true };

export interface ScheduledDay {
  schedule: ResolvedSchedule;
  cycleDay: number; // 0-based
  day: ScheduleDay;
  dayType: DayType;
}

/**
 * What the schedule says about `date`. A day off is the 1st day off unless the day before is also off in the same
 * schedule; the count starts over on a new schedule's first day, so a schedule change can make 3–4 days off in a
 * row, with the new schedule's first two being its own 1st and 2nd days off.
 */
export function scheduledDay(schedules: ResolvedSchedule[], date: string): ScheduledDay | null {
  const schedule = scheduleOn(schedules, date);
  if (!schedule) return null;
  const cycleDay = cycleIndex(schedule, date);
  const day = patternDay(schedule, cycleDay);
  let dayType: DayType = 'workday';
  if (day.off) {
    const prev = addDays(date, -1);
    dayType = prev >= schedule.startDate && patternDay(schedule, cycleIndex(schedule, prev)).off ? 'dayOff2' : 'dayOff1';
  }
  return { schedule, cycleDay, day, dayType };
}

/** "Wk 2 Tue" for a cycle day, given the schedule's start date (or "Day 9" without one). */
export function cycleDayLabel(i: number, startDate?: string | null): string {
  return startDate ? `Wk ${Math.floor(i / 7) + 1} ${weekdayName(addDays(startDate, i))}` : `Day ${i + 1}`;
}

/** Problems with a cycle pattern; empty when it's valid. Days off must come in pairs, including across the wrap. */
export function validatePattern(pattern: ScheduleDay[], startDate?: string | null): string[] {
  const errors: string[] = [];
  const n = pattern.length;
  const label = (i: number) => cycleDayLabel(i, startDate);
  if (!CYCLE_LENGTHS.includes(n)) errors.push(`The cycle must be a whole number of weeks (7–56 days), not ${n} days.`);

  pattern.forEach((d, i) => {
    if (!d.off && (!d.start || !d.end)) errors.push(`${label(i)} needs a start and end time.`);
    else if (!d.off && d.start === d.end) errors.push(`${label(i)} starts and ends at the same time.`);
  });

  const firstWork = pattern.findIndex((d) => !d.off);
  if (firstWork === -1) return [...errors, 'The schedule needs at least one workday.'];

  // Walk once around the cycle from a workday, measuring each run of days off (the cycle wraps, so day 28 → day 1).
  let runStart = -1;
  for (let k = 1; k <= n; k++) {
    const i = (firstWork + k) % n;
    if (pattern[i].off) {
      if (runStart === -1) runStart = i;
      continue;
    }
    if (runStart !== -1) {
      const len = (i - runStart + n) % n;
      if (len !== 2) {
        const last = (i - 1 + n) % n;
        errors.push(
          len === 1
            ? `${label(runStart)} is a single day off. Days off come in pairs.`
            : `${label(runStart)} – ${label(last)} is ${len} days off in a row. Days off come in pairs.`,
        );
      }
      runStart = -1;
    }
  }
  return errors;
}

/** A starting pattern: 5 days on, 2 off, repeated. */
export function defaultPattern(cycleLength = DEFAULT_CYCLE_LENGTH, shift = { start: '08:00', end: '16:30' }): ScheduleDay[] {
  return Array.from({ length: cycleLength }, (_, i): ScheduleDay => (i % 7 < 5 ? { off: false, ...shift } : { off: true }));
}

/** Change a pattern's length: repeat it to grow, cut it to shrink. */
export function resizePattern(pattern: ScheduleDay[], cycleLength: number): ScheduleDay[] {
  if (!pattern.length) return defaultPattern(cycleLength);
  return Array.from({ length: cycleLength }, (_, i) => ({ ...pattern[i % pattern.length] }));
}
