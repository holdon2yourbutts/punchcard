// What extra work is worth, and base pay months ahead, for the budgeting advisor: so it can say "pick up two
// shifts a month" with numbers from the person's own schedule, rates and pay rules.
import { basePayEstimator } from './basePay';
import { billsDue, incomeDue, paycheckArrival, type Budget } from './budget';
import { addDays, parseDate, ymd } from './dates';
import { getPayPeriod, shiftPayPeriod, type PayPeriod } from './payPeriod';
import { calculateDates, calculatePaychecks, type DayEnv } from './period';
import { rateOn } from './rates';
import { scheduledDay } from './schedule';
import type { DayRecord } from './types';

const r2 = (n: number) => Math.round(n * 100) / 100;
const toMin = (c: string) => {
  const [h, m] = c.split(':').map(Number);
  return h * 60 + m;
};
/** Shift length in hours (an end before the start runs past midnight). */
const shiftHours = (s: { start: string; end: string }) => (((toMin(s.end) - toMin(s.start)) % 1440) + 1440) % 1440 / 60;

/** The shift worked most often over the next `days` days of the schedule. */
export function usualShift(env: DayEnv, from: string, days = 56): { start: string; end: string } | null {
  const counts = new Map<string, number>();
  for (let i = 0; i < days; i++) {
    const s = scheduledDay(env.schedules, addDays(from, i));
    if (s && !s.day.off) counts.set(`${s.day.start}-${s.day.end}`, (counts.get(`${s.day.start}-${s.day.end}`) ?? 0) + 1);
  }
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (!top) return null;
  const [start, end] = top[0].split('-');
  return { start, end };
}

export interface ExtraWork {
  /** The shift used for pickups: their usual one. */
  shift: { start: string; end: string; hours: number };
  baseRate: number;
  /** Gross for one voluntary-OT hour at 1.5×. */
  otHourGross: number;
  /** Gross for picking up the usual shift as voluntary OT on a 1st day off. */
  firstDayOffShiftGross: number;
  firstDayOffPaidHours: number;
  /** Gross for working both days off that way (the 2nd day off can pay more under their rules). */
  bothDaysOffGross: number | null;
  /** The days used for the example. */
  example: { firstDayOff: string; secondDayOff: string | null };
}

/**
 * What picking up work is worth in gross pay, calculated with their own pay rules (lunch, double time past 8 OT hours
 * on a day off, 2nd day off at double time): the usual shift worked as voluntary OT on the next 1st day off, and on
 * both days off. null when there's no schedule to go by.
 */
export function extraWork(env: DayEnv, today: string): ExtraWork | null {
  const shift = usualShift(env, today);
  if (!shift) return null;
  let first: string | null = null;
  let second: string | null = null;
  for (let i = 1; i <= 56 && !second; i++) {
    const d = addDays(today, i);
    if (scheduledDay(env.schedules, d)?.dayType !== 'dayOff1') continue;
    first ??= d;
    if (scheduledDay(env.schedules, addDays(d, 1))?.dayType === 'dayOff2') {
      first = d;
      second = addDays(d, 1);
    }
  }
  if (!first) return null;
  const pickup = (): DayRecord => ({ punches: [{ in: shift.start, out: shift.end }], entries: [{ code: 'VOT', start: shift.start, end: shift.end }] });
  const pay = (dates: string[]) => {
    const days = calculateDates(dates, new Map(dates.map((d) => [d, pickup()])), env);
    return { gross: days.reduce((s, d) => s + d.result.grossPay + d.premiumPay, 0), hours: days.reduce((s, d) => s + d.result.paidHours, 0) };
  };
  const one = pay([first]);
  const baseRate = rateOn(env.rates, first);
  return {
    shift: { ...shift, hours: r2(shiftHours(shift)) },
    baseRate,
    otHourGross: r2(baseRate * 1.5),
    firstDayOffShiftGross: r2(one.gross),
    firstDayOffPaidHours: r2(one.hours),
    bothDaysOffGross: second ? r2(pay([first, second]).gross) : null,
    example: { firstDayOff: first, secondDayOff: second },
  };
}

export interface MonthForecast {
  /** YYYY-MM */
  month: string;
  /** Each paycheck: when it lands (bank's day early included) and its base amount. */
  paychecks: { lands: string; amount: number }[];
  /** The month's two paychecks at base pay (the schedule, no overtime), as `valueOf` gives them. */
  basePay: number;
  /** Base pay is (partly) estimated: the schedule isn't entered that far, so it's the last months it covers. */
  estimated: boolean;
  otherIncome: number;
  /** Bills due that month (yearly and quarterly bills land in their month). */
  bills: number;
  setAsides: number;
  /** basePay + otherIncome − bills − setAsides. */
  free: number;
}

/**
 * Base pay, income, bills and set-asides for `months` months starting with the month after `today`, from the schedule
 * and rate history (raises already entered count). Past the last schedule, base pay continues as in its last months. A month's checks are the 16th–end of the month before (paid
 * around the 5th) and the 1st–15th (paid around the 20th), as in the monthly plan.
 */
export function forecastMonths(
  env: DayEnv,
  budget: Budget,
  valueOf: (gross: number, payDate: string) => number,
  today: string,
  months: number,
): MonthForecast[] {
  const [ty, tm] = parseDate(today);
  const firstMonth = tm === 12 ? [ty + 1, 1] : [ty, tm + 1];
  const start: PayPeriod = getPayPeriod(addDays(ymd(firstMonth[0], firstMonth[1], 1), -1));
  const periods: PayPeriod[] = [];
  for (let i = 0; i < months * 2; i++) periods.push(shiftPayPeriod(start, i));
  // Nothing logged that far ahead: only the schedule matters (scheduledGross ignores logs anyway).
  const checks = calculatePaychecks(periods, new Map(), env);
  const baseOf = basePayEstimator(env);
  const setAsides = (budget.setAsides ?? []).reduce((s, x) => s + Math.max(0, x.amount), 0);
  const out: MonthForecast[] = [];
  for (let i = 0; i < months; i++) {
    const [a, b] = [checks[i * 2], checks[i * 2 + 1]];
    const y = firstMonth[0] + Math.floor((firstMonth[1] - 1 + i) / 12);
    const m = ((firstMonth[1] - 1 + i) % 12) + 1;
    const from = ymd(y, m, 1);
    const to = addDays(m === 12 ? ymd(y + 1, 1, 1) : ymd(y, m + 1, 1), -1);
    const [ba, bb] = [baseOf(a), baseOf(b)];
    const basePay = valueOf(ba.gross, a.payDate) + valueOf(bb.gross, b.payDate);
    const otherIncome = incomeDue(budget.incomes, from, to).reduce((s, x) => s + x.income.amount, 0);
    const bills = billsDue(budget.bills, from, to).reduce((s, x) => s + x.bill.amount, 0);
    out.push({
      month: from.slice(0, 7),
      paychecks: ([[a, ba], [b, bb]] as const).map(([c, base]) => ({ lands: paycheckArrival(c.period, budget.paycheckDayEarly), amount: r2(valueOf(base.gross, c.payDate)) })),
      basePay: r2(basePay),
      estimated: ba.estimated || bb.estimated,
      otherIncome: r2(otherIncome),
      bills: r2(bills),
      setAsides: r2(setAsides),
      free: r2(basePay + otherIncome - bills - setAsides),
    });
  }
  return out;
}
