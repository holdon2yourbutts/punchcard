// "YYYY-MM-DD" date helpers. Math is done in UTC so the user's time zone can't shift a day.

const pad = (n: number) => String(n).padStart(2, '0');

export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
export const parseDate = (date: string) => date.split('-').map(Number) as [number, number, number];
const toUtc = (date: string) => {
  const [y, m, d] = parseDate(date);
  return Date.UTC(y, m - 1, d);
};

export const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Day of the week, 0 = Sunday. */
export const weekday = (date: string) => new Date(toUtc(date)).getUTCDay();

export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Day `days` after (or before, if negative) `date`. */
export function addDays(date: string, days: number): string {
  const t = new Date(toUtc(date) + days * 86_400_000);
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Whole days from `a` to `b` (negative if b is earlier). */
export const dayDiff = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / 86_400_000);

/** Today in the user's time zone (toISOString would give the UTC date, which is tomorrow on US evenings). */
export function localToday(now = new Date()): string {
  return ymd(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const weekdayName = (date: string) => WEEKDAYS[weekday(date)];
