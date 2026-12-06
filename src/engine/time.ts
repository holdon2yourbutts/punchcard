/** Parse "HH:MM", "H:MM" or "HHMM" to minutes after midnight. Returns NaN if invalid. */
export function toMinutes(clock: string): number {
  const m = /^\s*(\d{1,2}):?(\d{2})\s*$/.exec(clock);
  if (!m) return NaN;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59) return NaN;
  return h * 60 + min;
}

/** Minutes (may exceed 1440 for overnight) back to "HH:MM". */
export function toClock(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export interface Interval {
  start: number;
  end: number;
}

/**
 * Place a clock range on the work day's timeline.
 * - A range ending at or before its start crosses midnight (22:00-06:30).
 * - A range starting more than 6 hours before the day's anchor (first punch)
 *   is taken to be after midnight (02:00 in a shift that began at 22:00).
 */
export function placeInterval(start: string, end: string, anchor: number): Interval | null {
  let s = toMinutes(start);
  let e = toMinutes(end);
  if (Number.isNaN(s) || Number.isNaN(e)) return null;
  if (s < anchor - 360) {
    s += 1440;
    e += 1440;
  }
  if (e <= s) e += 1440;
  return { start: s, end: e };
}

export const covers = (i: Interval, minute: number) => minute >= i.start && minute < i.end;
