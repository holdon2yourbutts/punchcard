// Base pay past the end of the schedule. A schedule that ends only means the next one isn't entered yet, so days
// after it are filled in from the last few months the schedule does cover: the same pay per check, at the rate in
// effect then (raises already entered still count).
import { addDays, dayDiff, parseDate } from './dates';
import { getPayPeriod, shiftPayPeriod } from './payPeriod';
import { calculatePaychecks, type DayEnv, type Paycheck } from './period';
import { rateOn } from './rates';

/** Checks the estimate averages over: three months. */
const REFERENCE_CHECKS = 6;

const r2 = (n: number) => Math.round(n * 100) / 100;
const isSecondHalf = (start: string) => parseDate(start)[2] === 1; // the 1st–15th check, which carries the monthly premiums

export interface BasePay {
  /** Gross at base pay: the schedule, with any days past it estimated. */
  gross: number;
  /** Some of it is estimated (the check runs past the last schedule). */
  estimated: boolean;
}

/**
 * Returns a function giving each check's base gross. Checks past the last schedule's end date get, for the days it
 * doesn't cover, the average scheduled pay per check of the last three months it does (the 1st–15th and 16th–end
 * checks averaged separately, since monthly premiums come with the 1st–15th one), scaled by any raise since.
 */
export function basePayEstimator(env: DayEnv): (check: Paycheck) => BasePay {
  const end = env.schedules.at(-1)?.endDate ?? null;
  let perRate: { first: number; second: number } | null | undefined;
  const reference = () => {
    if (perRate !== undefined || !end) return perRate ?? null;
    let last = getPayPeriod(end);
    if (last.end > end) last = shiftPayPeriod(last, -1);
    const from = env.schedules[0].startDate;
    const periods = Array.from({ length: REFERENCE_CHECKS }, (_, i) => shiftPayPeriod(last, i - REFERENCE_CHECKS + 1)).filter((p) => p.start >= from);
    const checks = periods.length ? calculatePaychecks(periods, new Map(), env) : [];
    const avg = (second: boolean) => {
      const xs = checks.filter((c) => isSecondHalf(c.period.start) === second).map((c) => c.summary.scheduledGross / (rateOn(env.rates, c.period.start) || 1));
      return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
    };
    const [a, b] = [avg(false), avg(true)];
    perRate = a === null && b === null ? null : { first: a ?? b!, second: b ?? a! };
    return perRate;
  };
  return (c) => {
    const scheduled = c.summary.scheduledGross;
    if (!end || c.period.end <= end) return { gross: scheduled, estimated: false };
    const ref = reference();
    if (!ref) return { gross: scheduled, estimated: false };
    const from = c.period.start > end ? c.period.start : addDays(end, 1);
    const share = (dayDiff(from, c.period.end) + 1) / (dayDiff(c.period.start, c.period.end) + 1);
    const typical = (isSecondHalf(c.period.start) ? ref.second : ref.first) * (rateOn(env.rates, c.period.start) || 1);
    return { gross: r2(scheduled + typical * share), estimated: true };
  };
}
