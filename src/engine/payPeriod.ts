// Semi-monthly pay periods (1st–15th, 16th–end of month) and their pay dates (the 20th and the 5th of the next
// month, moved to the business day before when they land on a weekend or bank holiday).
import { addDays, daysInMonth, parseDate, weekday, ymd } from './dates';

export { addDays };

export interface PayPeriod {
  start: string;
  end: string;
}

/** The pay period containing `date`. */
export function getPayPeriod(date: string): PayPeriod {
  const [y, m, d] = parseDate(date);
  return d <= 15 ? { start: ymd(y, m, 1), end: ymd(y, m, 15) } : { start: ymd(y, m, 16), end: ymd(y, m, daysInMonth(y, m)) };
}

/** The period `n` periods after `period` (negative for earlier ones). */
export function shiftPayPeriod(period: PayPeriod, n: number): PayPeriod {
  let p = period;
  for (let i = 0; i < Math.abs(n); i++) p = getPayPeriod(n > 0 ? addDays(p.end, 1) : addDays(p.start, -1));
  return p;
}

/** Every date in the period, in order. */
export function periodDates(period: PayPeriod): string[] {
  const dates: string[] = [];
  for (let d = period.start; d <= period.end; d = addDays(d, 1)) dates.push(d);
  return dates;
}

/** nth (1-based) given weekday of a month; n = -1 for the last one. */
function nthWeekday(y: number, m: number, dow: number, n: number): number {
  if (n > 0) return 1 + ((dow - weekday(ymd(y, m, 1)) + 7) % 7) + (n - 1) * 7;
  const last = daysInMonth(y, m);
  return last - ((weekday(ymd(y, m, last)) - dow + 7) % 7);
}

const holidayCache = new Map<number, Set<string>>();

/**
 * US bank holidays (Federal Reserve calendar) as observed in year `y`.
 * The Fed observes a Sunday holiday on Monday, but not a Saturday holiday on Friday, so banks (and payroll
 * deposits) run that Friday.
 */
export function bankHolidays(y: number): Set<string> {
  const cached = holidayCache.get(y);
  if (cached) return cached;
  const fixed: [number, number][] = [[1, 1], [6, 19], [7, 4], [11, 11], [12, 25]]; // New Year's, Juneteenth, Independence, Veterans, Christmas
  const days = new Set<string>();
  for (const [m, d] of fixed) {
    const date = ymd(y, m, d);
    if (weekday(date) === 0) days.add(addDays(date, 1));
    else if (weekday(date) !== 6) days.add(date);
  }
  days.add(ymd(y, 1, nthWeekday(y, 1, 1, 3))); // Martin Luther King Jr. Day: 3rd Monday of January
  days.add(ymd(y, 2, nthWeekday(y, 2, 1, 3))); // Presidents' Day: 3rd Monday of February
  days.add(ymd(y, 5, nthWeekday(y, 5, 1, -1))); // Memorial Day: last Monday of May
  days.add(ymd(y, 9, nthWeekday(y, 9, 1, 1))); // Labor Day: 1st Monday of September
  days.add(ymd(y, 10, nthWeekday(y, 10, 1, 2))); // Columbus Day: 2nd Monday of October
  days.add(ymd(y, 11, nthWeekday(y, 11, 4, 4))); // Thanksgiving: 4th Thursday of November
  holidayCache.set(y, days);
  return days;
}

export const isBusinessDay = (date: string): boolean => {
  const dow = weekday(date);
  return dow !== 0 && dow !== 6 && !bankHolidays(parseDate(date)[0]).has(date);
};

/** The pay date before any weekend/holiday move: 1st–15th on the 20th, 16th–end on the 5th of next month. */
export function scheduledPayDate(period: PayPeriod): string {
  const [y, m, d] = parseDate(period.start);
  return d === 1 ? ymd(y, m, 20) : m === 12 ? ymd(y + 1, 1, 5) : ymd(y, m + 1, 5);
}

/** When `period` is paid: its scheduled date, moved earlier to a business day. */
export function getPayDate(period: PayPeriod): string {
  let pay = scheduledPayDate(period);
  while (!isBusinessDay(pay)) pay = addDays(pay, -1);
  return pay;
}

/** The next paycheck on or after `today`: last period's if it hasn't been paid yet, otherwise the current one's. */
export function nextPaycheckPeriod(today: string): PayPeriod {
  const current = getPayPeriod(today);
  const previous = shiftPayPeriod(current, -1);
  return getPayDate(previous) >= today ? previous : current;
}

/** The pay periods whose pay date falls in `year` (Dec 16 of the year before through Dec 15), in order. */
export function payPeriodsPaidIn(year: number): PayPeriod[] {
  const periods: PayPeriod[] = [];
  for (let p = getPayPeriod(ymd(year - 1, 12, 16)); p.start <= ymd(year, 12, 31); p = shiftPayPeriod(p, 1)) {
    if (parseDate(getPayDate(p))[0] === year) periods.push(p);
  }
  return periods;
}
