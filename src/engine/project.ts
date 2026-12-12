// Punches to assume for a day that hasn't been punched yet, so its pay can be projected from the schedule and the log.
import { DEFAULT_NONWORKED_HOURS, flatHours, hasTimes } from './entries';
import type { PayCode } from './payCodes';
import { placeInterval, toClock, toMinutes, type Interval } from './time';
import type { Clock, LogEntry, Punch } from './types';

/**
 * Projected punches: the scheduled shift plus every timed worked log entry (VOT, TRO…), minus timed paid non-worked
 * entries (PTO, jury…) since those are paid on their own and nobody punches for them. Unpaid entries (LWOP, STO…) are
 * left in: the engine already takes their time out first. Entries logged as hours ("TRO 2") need no punches.
 */
export function projectedPunches(shift: { start: Clock; end: Clock } | undefined, entries: LogEntry[], codes: PayCode[], adjusted = false): Punch[] {
  const codeOf = new Map(codes.map((c) => [c.code.toUpperCase(), c]));
  const all = entries.filter((e) => codeOf.has(e.code.toUpperCase()));
  const code = (e: LogEntry) => codeOf.get(e.code.toUpperCase())!;
  const known = all.filter(hasTimes);
  // A full shift trade (STW) is worked in place of your own shift, so don't assume the shift too, unless the shift was
  // set for the day (Adjusted schedule), which says it's worked as well.
  const replaced = !adjusted && all.some((e) => code(e).replacesSchedule);
  // A full day of paid-not-worked time with no times (HOL, PTO, "PTO 8") means a day off: don't assume the shift.
  const dayOff = all.some((e) => code(e).kind === 'nonworked' && (flatHours(e, code(e)) ?? 0) >= DEFAULT_NONWORKED_HOURS);
  const worked: { start: Clock; end: Clock }[] = [...(shift && !replaced && !dayOff ? [shift] : []), ...known.filter((e) => code(e).kind !== 'nonworked')];
  const nonworked = known.filter((e) => code(e).kind === 'nonworked');
  if (!worked.length) return [];

  // Pick the anchor that keeps everything closest together, so an overnight shift with OT after it stays one
  // stretch (22:00–06:30 + 06:30–10:30) and early OT before a shift stays before it (06:00–14:00 + 14:00–22:30).
  const candidates = worked.map((w) => toMinutes(w.start)).filter((n) => !Number.isNaN(n));
  let best: Interval[] = [];
  let bestSpan = Infinity;
  let bestAnchor = 0;
  for (const anchor of candidates) {
    const placed = worked.map((w) => placeInterval(w.start, w.end, anchor)).filter((i): i is Interval => !!i);
    if (!placed.length) continue;
    const span = Math.max(...placed.map((i) => i.end)) - Math.min(...placed.map((i) => i.start));
    if (span < bestSpan) [best, bestSpan, bestAnchor] = [placed, span, anchor];
  }

  const merged = merge(best);
  const holes = nonworked.map((e) => placeInterval(e.start, e.end, bestAnchor)).filter((i): i is Interval => !!i);
  return subtract(merged, holes).map((i) => ({ in: toClock(i.start), out: toClock(i.end) }));
}

function merge(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i.start <= last.end) last.end = Math.max(last.end, i.end);
    else out.push({ ...i });
  }
  return out;
}

function subtract(intervals: Interval[], holes: Interval[]): Interval[] {
  let out = intervals;
  for (const h of holes) {
    out = out.flatMap((i) => {
      if (h.end <= i.start || h.start >= i.end) return [i];
      const pieces: Interval[] = [];
      if (h.start > i.start) pieces.push({ start: i.start, end: h.start });
      if (h.end < i.end) pieces.push({ start: h.end, end: i.end });
      return pieces;
    });
  }
  return out;
}
