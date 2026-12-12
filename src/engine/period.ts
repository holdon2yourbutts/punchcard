// Turns saved days + schedules + rate history into calculated days, and adds them up for pay periods and years.
import { calculateDay, calculatePeriod } from './calculate';
import { addDays, parseDate } from './dates';
import { getPayDate, periodDates, type PayPeriod } from './payPeriod';
import { projectedPunches } from './project';
import { isComplete } from './entries';
import type { PayCode } from './payCodes';
import { earlyStartPremium, monthlyPremiums, type Premium } from './premiums';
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
  /** Extra half time for scheduled hours between 1am and 5am (on top of result.grossPay). */
  premiumPay: number;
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

  // A shift set for this day (Adjusted schedule) is worked even with a full trade logged.
  const adjusted = !!(o?.schedule && schedule);
  const input: DayInput = {
    date,
    dayType,
    schedule,
    ...(adjusted ? { adjusted } : {}),
    punches: projected ? projectedPunches(schedule, entries, env.ctx.codes, adjusted) : (record?.punches ?? []).filter((p) => p.in && p.out),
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
  return built.map((b) => {
    const result = byDate.get(b.date)!;
    const baseRate = rateOn(env.rates, b.date);
    return { ...b, result, baseRate, scheduledPay: scheduledPay(b.scheduled, b.date, env), premiumPay: earlyStartPremium(b.input.schedule?.start, result.segments, baseRate) };
  });
}

/** Pay for working exactly the schedule's shift that day. */
function scheduledPay(s: ScheduledDay | null, date: string, env: DayEnv): number {
  if (!s || s.day.off) return 0;
  const shift = { start: s.day.start, end: s.day.end };
  const { baseRate, ...ctx } = ctxFor(env, date);
  const r = calculateDay({ date, dayType: 'workday', schedule: shift, punches: [{ in: shift.start, out: shift.end }], entries: [] }, { ...ctx, baseRate });
  return r.grossPay + earlyStartPremium(shift.start, r.segments, baseRate);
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
  /** Shift premiums included in gross: early-start half time, and the monthly flat amounts on the 20th's check. */
  premiums: Premium[];
  unloggedDates: string[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Add up days, plus any monthly premiums paid with them (a paycheck's `premiums`). */
export function summarize(days: CalculatedDay[], monthly: Premium[] = []): Summary {
  const totals = new Map<string, CodeTotal>();
  let actualGross = 0;
  let projectedGross = 0;
  let scheduledGross = 0;
  let paidHours = 0;
  let otHours = 0;
  let early = 0;
  for (const d of days) {
    early += d.premiumPay;
    if (d.projected) projectedGross += d.result.grossPay + d.premiumPay;
    else actualGross += d.result.grossPay + d.premiumPay;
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
  const flat = monthly.reduce((sum, p) => sum + p.amount, 0);
  // Monthly premiums come from the schedule: projected until every day of the check is done.
  if (days.some((d) => d.projected)) projectedGross += flat;
  else actualGross += flat;
  scheduledGross += flat;
  const premiums = [...(early > 0 ? [{ label: 'Early start 1–5am (extra half time)', amount: r2(early) }] : []), ...monthly];
  return {
    gross: r2(actualGross + projectedGross),
    actualGross: r2(actualGross),
    projectedGross: r2(projectedGross),
    scheduledGross: r2(scheduledGross),
    paidHours: r2(paidHours),
    otHours: r2(otHours),
    totals: [...totals.values()].sort((a, b) => a.code.localeCompare(b.code) || a.multiplier - b.multiplier),
    unloggedDates: days.filter((d) => d.unlogged).map((d) => d.date),
    premiums,
  };
}

export interface Paycheck {
  period: PayPeriod;
  payDate: string;
  days: CalculatedDay[];
  /** Monthly flat premiums paid with this check (the 1st–15th period, paid the 20th). */
  premiums: Premium[];
  summary: Summary;
}

/** Calculate several pay periods in one pass (they must be consecutive), so the 2nd-day-off carry flows between them. */
export function calculatePaychecks(periods: PayPeriod[], records: Map<string, DayRecord>, env: DayEnv): Paycheck[] {
  const dates = periods.flatMap(periodDates);
  const days = calculateDates(dates, records, env);
  return periods.map((period) => {
    const inPeriod = days.filter((d) => d.date >= period.start && d.date <= period.end);
    const [y, m, d] = parseDate(period.start);
    const premiums = d === 1 ? monthlyPremiums(y, m, env.schedules) : [];
    return { period, payDate: getPayDate(period), days: inPeriod, premiums, summary: summarize(inPeriod, premiums) };
  });
}

/**
 * When you're working on a day, for showing it (the schedule on Pay, upcoming shifts): your punches once you've
 * punched; otherwise what the projection assumes, your shift plus every timed worked log entry (STW, MOT, VOT…),
 * without your own shift on a full trade or a full day off. Time you're off (PTO windows, STO, LWOP) is taken out, so a
 * shift you traded away shows as off. Overlapping and back-to-back stretches are joined.
 */
export function workTimes(d: BuiltDay, codes: PayCode[]): { start: string; end: string }[] {
  const punched = d.input.punches.filter((p) => p.in && p.out);
  if (!d.projected && punched.length) return punched.map((p) => ({ start: p.in, end: p.out }));
  // Unpaid time (a traded-away shift) is time off too, for showing when you work.
  const off = codes.map((c) => (c.kind === 'unpaid' ? { ...c, kind: 'nonworked' as const } : c));
  // An adjusted shift is worked whatever the day type says (as the projection counts it).
  const shift = d.input.dayType === 'workday' || d.input.adjusted ? d.input.schedule : undefined;
  return projectedPunches(shift, d.input.entries, off, !!d.input.adjusted).map((p) => ({ start: p.in, end: p.out }));
}

/** The log codes on a day, for labels ("STW", "MOT", "PTO"), without plain REG. */
export const workCodes = (d: BuiltDay): string[] => [...new Set(d.input.entries.map((e) => e.code.toUpperCase()).filter((c) => c && c !== 'REG'))];
