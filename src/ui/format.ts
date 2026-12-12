import { parseDate } from '../engine/dates';
import type { PayPeriod } from '../engine/payPeriod';
import { workCodes, workTimes, type BuiltDay } from '../engine/period';
import { PAY_CODES, type PayCode } from '../engine/payCodes';

export const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
export const hrs = (min: number) => (min / 60).toFixed(2);

const asDate = (date: string) => {
  const [y, m, d] = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d));
};

/** "Fri, Dec 18" (adds the year when asked). */
export const fmtDate = (date: string, withYear = false) =>
  asDate(date).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) });

/** "Dec 1 – 15, 2026" */
export function fmtPeriod(p: PayPeriod): string {
  const month = asDate(p.start).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' });
  return `${month} ${parseDate(p.start)[2]} – ${parseDate(p.end)[2]}, ${parseDate(p.start)[0]}`;
}

/** "14:00–22:30", "1st day off", "2nd day off", or "Not scheduled" — after any adjustment for the day. */
/**
 * A day's hours as you'll work them: "06:00–14:00 STW", "2nd day off · 07:00–15:30 MOT", "Off · STO". Logged trades,
 * overtime and time off count, not just the schedule (see workTimes).
 */
export function dayLabel(d: BuiltDay, codes: PayCode[] = PAY_CODES): string {
  const off = d.input.dayType === 'dayOff1' ? '1st day off' : d.input.dayType === 'dayOff2' ? '2nd day off' : '';
  const times = workTimes(d, codes).map((t) => `${t.start}–${t.end}`).join(', ');
  const tags = workCodes(d).join(' ');
  if (times) return [off, `${times}${tags ? ` ${tags}` : ''}`].filter(Boolean).join(' · ');
  if (tags) return `${off || 'Off'} · ${tags}`;
  return off || 'Not scheduled';
}
