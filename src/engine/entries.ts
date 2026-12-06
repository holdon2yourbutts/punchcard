// How a log entry says how much time it covers: a clock range ("TRO 07B-14"), a number of hours ("TRO 2",
// "ONW 5"), or — for paid-not-worked codes only — nothing at all ("HOL" = a full 8-hour day).
import type { PayCode } from './payCodes';
import type { LogEntry } from './types';

/** Hours paid for a paid-not-worked code logged with no times and no hours (HOL, PTO…). */
export const DEFAULT_NONWORKED_HOURS = 8;

export const hasTimes = (e: LogEntry) => !!(e.start && e.end);

/**
 * Hours for an entry without a time range: its own number, else 8 for a paid-not-worked code, else null (the entry
 * is incomplete). Entries with a time range return null too — their time comes from the range.
 */
export function flatHours(e: LogEntry, code: PayCode | undefined): number | null {
  if (hasTimes(e)) return null;
  if (e.hours && e.hours > 0) return e.hours;
  return code?.kind === 'nonworked' ? DEFAULT_NONWORKED_HOURS : null;
}

/** The entry has a known code and either a time range or some hours. */
export function isComplete(e: LogEntry, codes: PayCode[]): boolean {
  if (!e.code) return false;
  const code = codes.find((c) => c.code.toUpperCase() === e.code.toUpperCase());
  if (!code) return hasTimes(e); // unknown codes are kept so the engine can warn about them
  return hasTimes(e) || flatHours(e, code) !== null;
}
