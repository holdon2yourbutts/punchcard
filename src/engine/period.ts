// Turns saved days + schedules + rate history into calculated days, and adds them up for pay periods and years.
import { calculateDay, calculatePeriod } from './calculate';
import { addDays } from './dates';
import { getPayDate, periodDates, type PayPeriod } from './payPeriod';
import { projectedPunches } from './project';
import { isComplete } from './entries';
import type { PayCode } from './payCodes';
import { rateOn, type RateChange } from './rates';
import { scheduledDay, type ResolvedSchedule, type ScheduledDay } from './schedule';
import type { CalcContext, CodeTotal, DayInput, DayRecord, DayResult } from './types';

export interface DayEnv {
  schedules: ResolvedSchedule[];
  rates: RateChange[];
  /** Days from today on with nothing logged are projected from the schedule. */
  today: string;
  ctx: Omit<CalcContext, 'baseRate' | 'previousDayOff1OtMinutes'>;
}

export interface BuiltDay {
  date: string;
  input: DayInput;
  scheduled: ScheduledDay | null;
  /**
   * Today or later with no punches yet: pay is projected as if the scheduled shift and every logged entry are
   * worked. Once punches are added the day counts as actual.
   */
  projected: boolean;
  /** A past scheduled workday with nothing logged. */
  unlogged: boolean;
  /** The day type or shift was adjusted for this day ("Adjusted schedule today" on the Day screen). */
  overridden: boolean;
}

export interface CalculatedDay extends BuiltDay {
  result: DayResult;
  baseRate: number;
  /** Pay for working exactly the schedule's shift (no log, no per-day changes); 0 on days off. */
  scheduledPay: number;
}

const hasPunches = (r: DayRecord | null | undefined) => !!r && r.punches.some((p) => p.in && p.out);
const hasEntries = (r: DayRecord | null | undefined, codes: PayCode[]) => !!r && r.entries.some((e) => isComplete(e, codes));
export const hasLogged = (r: DayRecord | null | undefined, codes: PayCode[]): boolean => hasPunches(r) || hasEntries(r, codes);

/** Combine a saved day with the schedule into the engine's input. */
export function buildDay(date: string, record: DayRecord | null | undefined, env: DayEnv): BuiltDay {
  const scheduled = scheduledDay(env.schedules, date);
  const o = record?.override;
  const dayType = o?.dayType ?? scheduled?.dayType ?? 'workday';
  const fromSchedule = scheduled && !scheduled.day.off ? { start: scheduled.day.start, end: scheduled.day.end } : null;
  const shift = o && o.schedule !== undefined ? o.schedule : fromSchedule;
  const schedule = shift?.start && shift.end ? shift : undefined;

  const scheduledToWork = dayType === 'workday' && !!schedule;
  const entries = (record?.entries ?? []).filter((e) => isComplete(e, env.ctx.codes));
  const projected = date >= env.today && !hasPunches(record) && (scheduledToWork || entries.length > 0);
  const unlogged = date < env.today && scheduledToWork && !hasLogged(record, env.ctx.codes);

  const input: DayInput = {
    date,
    dayType,
    schedule,
    punches: projected ? projectedPunches(schedule, entries, env.ctx.codes) : (record?.punches ?? []).filter((p) => p.in && p.out),
    entries,
  };
  return { date, input, scheduled, projected, unlogged, overridden: !!o && (o.dayType !== undefined || o.schedule !== undefined) };
}

const ctxFor = (env: DayEnv, date: string): Omit<CalcContext, 'previousDayOff1OtMinutes'> => ({ ...env.ctx, baseRate: rateOn(env.rates, date) });

/** OT minutes on the day before `date` if it was a 1st day off — the 2nd-day-off rule needs it even across pay periods. */
export function carryInto(date: string, records: Map<string, DayRecord>, env: DayEnv): number {
  const prev = addDays(date, -1);
  const built = buildDay(prev, records.get(prev), env);
  return built.input.dayType === 'dayOff1' ? calculateDay(built.input, ctxFor(env, prev)).otMinutes : 0;
}

/** Calculate consecutive dates. `records` should also hold the day before the first date, for the 2nd-day-off carry. */
export function calculateDates(dates: string[], records: Map<string, DayRecord>, env: DayEnv): CalculatedDay[] {
  if (!dates.length) return [];
  const built = dates.map((d) => buildDay(d, records.get(d), env));
  const results = calculatePeriod(
    built.map((b) => b.input),
    { ...env.ctx, baseRate: 0 },
    { carryInMinutes: carryInto(dates[0], records, env), baseRateFor: (d) => rateOn(env.rates, d) },
  );
  const byDate = new Map(results.map((r) => [r.day.date, r.result]));
  return built.map((b) => ({ ...b, result: byDate.get(b.date)!, baseRate: rateOn(env.rates, b.date), scheduledPay: scheduledPay(b.scheduled, b.date, env) }));
}

/** Pay for working exactly the schedule's shift that day. */
function scheduledPay(s: ScheduledDay | null, date: string, env: DayEnv): number {
  if (!s || s.day.off) return 0;
  const shift = { start: s.day.start, end: s.day.end };
  return calculateDay({ date, dayType: 'workday', schedule: shift, punches: [{ in: shift.start, out: shift.end }], entries: [] }, ctxFor(env, date)).grossPay;
}

export interface Summary {
  /** Actual + projected. */
  gross: number;
  /** Pay from days that are done: past days, and today or later once punched. */
  actualGross: number;
  /** Pay projected for days not punched yet, from the schedule plus anything already in their log. */
  projectedGross: number;
  /** Pay for working exactly the schedule, for comparison. */
  scheduledGross: number;
  paidHours: number;
  /** Paid worked hours at more than 1x (after lunch), like the OT lines on a paystub. */
  otHours: number;
  /** Same shape as payroll's "Totals details", added up across the days. */
  totals: CodeTotal[];
  unloggedDates: string[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function summarize(days: CalculatedDay[]): Summary {
  const totals = new Map<string, CodeTotal>();
  let actualGross = 0;
  let projectedGross = 0;
  let scheduledGross = 0;
  let paidHours = 0;
  let otHours = 0;
  for (const d of days) {
    if (d.projected) projectedGross += d.result.grossPay;
    else actualGross += d.result.grossPay;
    scheduledGross += d.scheduledPay;
    paidHours += d.result.paidHours;
    for (const t of d.result.totals) {
      if (t.kind === 'worked' && t.multiplier > 1) otHours += t.hours;
      const key = `${t.code}|${t.multiplier}|${t.kind}`;
      const cur = totals.get(key);
      if (cur) {
        cur.hours = r2(cur.hours + t.hours);
        cur.pay = r2(cur.pay + t.pay);
      } else totals.set(key, { ...t });
    }
  }
  return {
    gross: r2(actualGross + projectedGross),
    actualGross: r2(actualGross),
    projectedGross: r2(projectedGross),
    scheduledGross: r2(scheduledGross),
    paidHours: r2(paidHours),
    otHours: r2(otHours),
    totals: [...totals.values()].sort((a, b) => a.code.localeCompare(b.code) || a.multiplier - b.multiplier),
    unloggedDates: days.filter((d) => d.unlogged).map((d) => d.date),
  };
}

export interface Paycheck {
  period: PayPeriod;
  payDate: string;
  days: CalculatedDay[];
  summary: Summary;
}

/** Calculate several pay periods in one pass (they must be consecutive), so the 2nd-day-off carry flows between them. */
export function calculatePaychecks(periods: PayPeriod[], records: Map<string, DayRecord>, env: DayEnv): Paycheck[] {
  const dates = periods.flatMap(periodDates);
  const days = calculateDates(dates, records, env);
  return periods.map((period) => {
    const inPeriod = days.filter((d) => d.date >= period.start && d.date <= period.end);
    return { period, payDate: getPayDate(period), days: inPeriod, summary: summarize(inPeriod) };
  });
}
