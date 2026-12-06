import { parseDate } from '../engine/dates';
import type { PayPeriod } from '../engine/payPeriod';
import type { BuiltDay } from '../engine/period';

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
export function dayLabel(d: BuiltDay): string {
  if (d.input.dayType === 'dayOff1') return '1st day off';
  if (d.input.dayType === 'dayOff2') return '2nd day off';
  return d.input.schedule ? `${d.input.schedule.start}–${d.input.schedule.end}` : 'Not scheduled';
}
