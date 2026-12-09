// Important dates: birthdays, anniversaries, holidays and one-off occasions someone plans spending around.
// Claude uses them to suggest saving up in time, and the advisor chat sees them.
import { addDays, dayDiff, daysInMonth, isDate, parseDate, weekday, ymd } from './dates';

export type DateKind = 'birthday' | 'anniversary' | 'holiday' | 'other';
export const DATE_KINDS: { value: DateKind; label: string }[] = [
  { value: 'birthday', label: 'Birthday' },
  { value: 'anniversary', label: 'Anniversary' },
  { value: 'holiday', label: 'Holiday' },
  { value: 'other', label: 'Other' },
];

export interface ImportantDate {
  id: string;
  name: string;
  kind: DateKind;
  /** YYYY-MM-DD. For a yearly date only the month and day matter. Unused for a listed holiday. */
  date?: string;
  /** Comes back every year (birthdays, anniversaries); otherwise it happens once, on `date`. */
  yearly: boolean;
  /** One of HOLIDAYS, whose date is worked out each year. */
  holiday?: HolidayId;
  /** What they usually spend on it. */
  amount?: number;
}

export type HolidayId =
  | 'newYear' | 'valentines' | 'stPatricks' | 'easter' | 'mothersDay' | 'fathersDay' | 'july4'
  | 'halloween' | 'thanksgiving' | 'christmasEve' | 'christmas' | 'newYearsEve';

/** The Nth `day` (0 = Sunday) of a month. */
const nthWeekday = (y: number, m: number, day: number, n: number) => {
  const first = ymd(y, m, 1);
  return addDays(first, ((day - weekday(first) + 7) % 7) + 7 * (n - 1));
};

/** Western Easter (Anonymous Gregorian algorithm). */
export function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return ymd(y, month, ((h + l - 7 * m + 114) % 31) + 1);
}

export const HOLIDAYS: { id: HolidayId; name: string; on: (y: number) => string }[] = [
  { id: 'newYear', name: "New Year's Day", on: (y) => ymd(y, 1, 1) },
  { id: 'valentines', name: "Valentine's Day", on: (y) => ymd(y, 2, 14) },
  { id: 'stPatricks', name: "St. Patrick's Day", on: (y) => ymd(y, 3, 17) },
  { id: 'easter', name: 'Easter', on: easter },
  { id: 'mothersDay', name: "Mother's Day", on: (y) => nthWeekday(y, 5, 0, 2) },
  { id: 'fathersDay', name: "Father's Day", on: (y) => nthWeekday(y, 6, 0, 3) },
  { id: 'july4', name: 'Fourth of July', on: (y) => ymd(y, 7, 4) },
  { id: 'halloween', name: 'Halloween', on: (y) => ymd(y, 10, 31) },
  { id: 'thanksgiving', name: 'Thanksgiving', on: (y) => nthWeekday(y, 11, 4, 4) },
  { id: 'christmasEve', name: 'Christmas Eve', on: (y) => ymd(y, 12, 24) },
  { id: 'christmas', name: 'Christmas', on: (y) => ymd(y, 12, 25) },
  { id: 'newYearsEve', name: "New Year's Eve", on: (y) => ymd(y, 12, 31) },
];

/** Where it falls in year `y` (Feb 29 is the 28th in other years), or null if it can't be placed. */
function inYear(d: ImportantDate, y: number): string | null {
  const h = d.holiday && HOLIDAYS.find((x) => x.id === d.holiday);
  if (h) return h.on(y);
  if (!isDate(d.date)) return null;
  const [, m, day] = parseDate(d.date);
  return ymd(y, m, Math.min(day, daysInMonth(y, m)));
}

/** The next time it comes (today counts), or null for a one-off that's passed. */
export function nextOccurrence(d: ImportantDate, today: string): string | null {
  if (!d.yearly && !d.holiday) return isDate(d.date) && d.date >= today ? d.date : null;
  const y = parseDate(today)[0];
  for (const year of [y, y + 1]) {
    const on = inYear(d, year);
    if (on && on >= today) return on;
  }
  return null;
}

export interface Upcoming {
  date: ImportantDate;
  on: string;
  daysAway: number;
}

/** Dates coming in the next `withinDays` days, soonest first. */
export function upcomingDates(list: ImportantDate[], today: string, withinDays = 366): Upcoming[] {
  return list
    .flatMap((date) => {
      const on = nextOccurrence(date, today);
      return on ? [{ date, on, daysAway: dayDiff(today, on) }] : [];
    })
    .filter((u) => u.daysAway <= withinDays)
    .sort((a, b) => a.on.localeCompare(b.on) || a.date.name.localeCompare(b.date.name));
}
