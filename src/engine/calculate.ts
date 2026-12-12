import type { PayCode } from './payCodes';
import type { CalcContext, CodeTotal, DayInput, DayResult, LunchLine, PayRule, Segment } from './types';
import { covers, placeInterval, toClock, toMinutes, type Interval } from './time';
import { flatHours, hasTimes } from './entries';

interface PlacedEntry {
  code: PayCode;
  interval: Interval;
  raw: string;
}

interface FlatEntry {
  code: PayCode;
  minutes: number;
}

interface MinuteInfo {
  source: string; // code, or "REG" for scheduled time
  multiplier: number;
  kind: 'worked' | 'unpaid';
  countsAsOT: boolean;
  dtCode?: string;
}

interface Block {
  source: string;
  multiplier: number;
  countsAsOT: boolean;
  dtCode?: string;
  minuteIdx: number[]; // indexes into the day's minute array, in time order
  /** Hours-only entries ("TRO 2"): minutes with no place on the timeline. */
  flatMinutes?: number;
  lunches: number;
  /** Lunches from the minutes actually worked in this block (no LWOP counted). */
  ownLunches: number;
  paid: number; // minutes after lunch
  converted: number; // paid minutes moved to the DT code
}

/**
 * Lunches for one block of work: 4h or less → 0, over 4–11.99h → 1, 12–19.99h → 2, 20h+ → 3.
 * Exactly 4 hrs keeps its lunch: payroll paid TRO 10:00–14:00 as a full 4.0 on 12/05/26.
 */
export function lunchCount(hours: number, minHours: number, everyHours: number): number {
  if (hours <= minHours + 1e-9) return 0;
  return 1 + Math.floor((hours - minHours) / everyHours + 1e-9);
}

const round1 = (n: number) => Math.round(n * 10 + 1e-9) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Calculate pay for one work day, the way payroll does.
 *
 *  1. Punches, schedule and log entries go on one timeline (overnight handled).
 *  2. Only punched time can be paid. Unpaid codes (LWOP, STO…) remove time first.
 *     A shift trade (STW, TTW, PSTW) keeps the minutes it covers. Each other minute
 *     goes to the highest-paying code covering it, or REG if it's scheduled.
 *     Punched time with no code and no schedule is not paid.
 *  3. Minutes are grouped into blocks by code. Each block over 4 hrs loses its own
 *     lunch(es), at that block's rate. NLR/NLO/NLD each cancel one lunch. A block
 *     that only passes 4 hrs counting the LWOP that cut it short has its lunch taken from the
 *     day's longest other block instead.
 *  4. Double time: with 4+ hrs OT, paid hours are counted REG first, then OT blocks
 *     in time order. OT hours past 12 paid hours move to the code's DT version
 *     (TRO → TRD, VOT → DT). On a scheduled day off, OT hours past 8 (trades not
 *     counted) do too.
 *  5. Hours round to tenths per code. Unpaid codes are reported as hours (minus
 *     lunch) like payroll's LWOP/STO lines, but pay nothing.
 */
export function calculateDay(day: DayInput, ctx: CalcContext): DayResult {
  const warnings: string[] = [];
  const codeMap = new Map(ctx.codes.map((c) => [c.code.toUpperCase(), c]));
  const { minHours, everyHours, lengthHours } = ctx.lunch;
  const lunchMin = lengthHours * 60;

  const firstValid = [day.punches[0]?.in, day.schedule?.start, day.entries[0]?.start].map((t) => toMinutes(t ?? '')).find((n) => !Number.isNaN(n));
  const anchor = firstValid ?? 0;

  const punches: Interval[] = [];
  for (const p of day.punches) {
    const i = placeInterval(p.in, p.out, anchor);
    if (i) punches.push(i);
    else warnings.push(`Invalid punch ${p.in}-${p.out}`);
  }
  const entries: PlacedEntry[] = [];
  /** Entries logged as a number of hours ("TRO 2", "ONW 5", or a bare "HOL" = 8): paid as written, no punches needed. */
  const flat: FlatEntry[] = [];
  for (const e of day.entries) {
    const code = codeMap.get(e.code.toUpperCase());
    if (!code) {
      warnings.push(`Unknown pay code "${e.code}" — ignored`);
      continue;
    }
    if (!hasTimes(e)) {
      const hours = flatHours(e, code);
      if (hours === null) warnings.push(`${e.code} needs a time range or a number of hours — ignored`);
      else flat.push({ code, minutes: Math.round(hours * 60) });
      continue;
    }
    const raw = `${e.code} ${e.start}-${e.end}`;
    const interval = placeInterval(e.start, e.end, anchor);
    if (!interval) {
      warnings.push(`Invalid time range in "${raw}"`);
      continue;
    }
    entries.push({ code, interval, raw });
  }

  // A full shift trade (STW) is worked in place of your own shift, so your schedule doesn't count that day.
  // A full trade replaces the scheduled shift, but not one set for the day (Adjusted schedule): that's worked too.
  const replaced = !day.adjusted && (entries.some((e) => e.code.replacesSchedule) || flat.some((e) => e.code.replacesSchedule));
  const schedule = day.schedule && !replaced ? placeInterval(day.schedule.start, day.schedule.end, anchor) : null;

  const enabled = ctx.rules.filter((r) => r.enabled);
  const afterHoursRules = enabled.filter((r): r is Extract<PayRule, { type: 'after-hours' }> => r.type === 'after-hours');
  const dayOffRules = enabled.filter((r): r is Extract<PayRule, { type: 'second-day-off' }> => r.type === 'second-day-off');

  /** A code's multiplier after day-level rules (OT → 2x on a qualifying 2nd day off). */
  const effective = (code: PayCode): number => {
    let m = code.multiplier;
    if (day.dayType === 'dayOff2') {
      for (const r of dayOffRules) {
        const qualifies =
          (r.codes ? r.codes.some((c) => c.toUpperCase() === code.code.toUpperCase()) : code.countsAsOT) &&
          (ctx.previousDayOff1OtMinutes ?? 0) >= r.requiresPrevDayOffOtHours * 60;
        if (qualifies) m = Math.max(m, r.multiplier);
      }
    }
    return m;
  };

  const unpaid = entries.filter((e) => e.code.kind === 'unpaid');
  const worked = entries.filter((e) => e.code.kind === 'worked');
  const nonworked = entries.filter((e) => e.code.kind === 'nonworked');

  const totals = new Map<string, CodeTotal>();
  const addTotal = (code: string, minutes: number, multiplier: number, kind: CodeTotal['kind']) => {
    if (minutes <= 0) return;
    const key = `${code}|${multiplier}`;
    const t = totals.get(key) ?? { code, hours: 0, multiplier, pay: 0, kind };
    t.hours += minutes / 60; // rounded at the end
    totals.set(key, t);
  };

  // ---- Step 2: classify each punched minute ----
  const from = punches.length ? Math.min(...punches.map((p) => p.start)) : 0;
  const to = punches.length ? Math.max(...punches.map((p) => p.end)) : 0;
  const minutes: (MinuteInfo | null)[] = [];
  let uncoded = 0;
  for (let m = from; m < to; m++) {
    if (!punches.some((p) => covers(p, m))) {
      minutes.push(null);
      continue;
    }
    // Unpaid time wins, except where a worked code it yields to covers the minute (a worked trade beats STO).
    const u = unpaid.find(
      (x) => covers(x.interval, m) && !(x.code.yieldsTo && worked.some((w) => covers(w.interval, m) && x.code.yieldsTo!.includes(w.code.code.toUpperCase()))),
    );
    if (u) {
      minutes.push({ source: u.code.code, multiplier: 0, kind: 'unpaid', countsAsOT: false });
      continue;
    }
    let best: MinuteInfo | null = schedule && covers(schedule, m) ? { source: 'REG', multiplier: 1, kind: 'worked', countsAsOT: false } : null;
    // A shift trade keeps its minutes even where an OT code overlaps it (payroll pays the trade as REG, the rest as OT).
    const trade = worked.find((w) => w.code.trade && covers(w.interval, m));
    if (trade) {
      minutes.push({ source: trade.code.code, multiplier: effective(trade.code), kind: 'worked', countsAsOT: false });
      continue;
    }
    for (const w of worked) {
      if (!covers(w.interval, m)) continue;
      const mult = effective(w.code);
      // Highest rate wins; on a tie a logged code beats plain scheduled time.
      if (!best || mult > best.multiplier || (mult === best.multiplier && best.source === 'REG')) {
        best = { source: w.code.code, multiplier: mult, kind: 'worked', countsAsOT: w.code.countsAsOT, dtCode: w.code.dtCode };
      }
    }
    if (!best) uncoded++;
    minutes.push(best);
  }
  if (uncoded > 0) warnings.push(`${uncoded} punched min with no code or schedule — not paid`);

  for (const w of worked) {
    let outside = 0;
    for (let m = w.interval.start; m < w.interval.end; m++) if (!punches.some((p) => covers(p, m))) outside++;
    if (outside > 0) warnings.push(`${w.raw}: ${outside} min outside your punches — not paid`);
  }

  // ---- Step 3: blocks and lunches ----
  const blockMap = new Map<string, Block>();
  minutes.forEach((info, idx) => {
    if (!info || info.kind !== 'worked') return;
    const key = `${info.source}|${info.multiplier}`;
    const b = blockMap.get(key) ?? { source: info.source, multiplier: info.multiplier, countsAsOT: info.countsAsOT, dtCode: info.dtCode, minuteIdx: [], lunches: 0, ownLunches: 0, paid: 0, converted: 0 };
    b.minuteIdx.push(idx);
    blockMap.set(key, b);
  });
  const blocks = [...blockMap.values()];
  // Payroll still takes a block's lunch when unpaid time (LWOP…) cuts it short: unpaid minutes inside the block's own
  // span — the schedule for REG, the entry's times for a logged code — count toward its lunches, punched or not.
  const isUnpaidAt = (m: number) =>
    unpaid.some((x) => covers(x.interval, m) && !(x.code.yieldsTo && worked.some((w) => covers(w.interval, m) && x.code.yieldsTo!.includes(w.code.code.toUpperCase()))));
  const spansOf = (b: Block): Interval[] => (b.source === 'REG' ? (schedule ? [schedule] : []) : worked.filter((w) => w.code.code === b.source).map((w) => w.interval));
  for (const b of blocks) {
    let cutShort = 0;
    const spans = spansOf(b);
    if (spans.length && unpaid.length) {
      const lo = Math.min(...spans.map((s) => s.start));
      const hi = Math.max(...spans.map((s) => s.end));
      for (let m = lo; m < hi; m++) if (spans.some((s) => covers(s, m)) && isUnpaidAt(m)) cutShort++;
    }
    b.lunches = lunchCount((b.minuteIdx.length + cutShort) / 60, minHours, everyHours);
    b.ownLunches = lunchCount(b.minuteIdx.length / 60, minHours, everyHours);
  }
  // A block that only qualifies for a lunch because LWOP cut it short (worked 4 hrs or less) doesn't lose it from its own
  // few hours: payroll takes it from the day's longest other block (11/30: STW 2.5 kept whole, both lunches from MOT).
  for (const b of blocks) {
    const extra = b.lunches - b.ownLunches;
    if (extra <= 0 || b.ownLunches > 0) continue;
    const other = blocks.filter((x) => x !== b && x.ownLunches > 0).sort((x, y) => y.minuteIdx.length - x.minuteIdx.length)[0];
    if (!other) continue;
    b.lunches -= extra;
    other.lunches += extra;
  }
  // Worked hours logged as a number: their own blocks, no lunch, counted after timed blocks for double time.
  for (const f of flat.filter((x) => x.code.kind === 'worked')) {
    blocks.push({ source: f.code.code, multiplier: effective(f.code), countsAsOT: f.code.countsAsOT, dtCode: f.code.dtCode, minuteIdx: [], flatMinutes: f.minutes, lunches: 0, ownLunches: 0, paid: 0, converted: 0 });
  }
  const size = (b: Block) => b.minuteIdx.length + (b.flatMinutes ?? 0);

  let lunchWaivers = entries.filter((e) => e.code.lunch === 'waive').length;
  const waiversLogged = lunchWaivers;
  while (lunchWaivers > 0) {
    const target = blocks.filter((b) => b.lunches > 0).sort((a, b) => b.lunches - a.lunches || a.multiplier - b.multiplier)[0];
    if (!target) break;
    target.lunches--;
    lunchWaivers--;
  }
  for (const b of blocks) b.paid = Math.max(0, size(b) - b.lunches * lunchMin);

  const workedMinutes = blocks.reduce((s, b) => s + size(b), 0);
  const otMinutes = blocks.filter((b) => b.countsAsOT).reduce((s, b) => s + size(b), 0);

  // ---- Step 4: OT past 12 paid hours → DT code ----
  // Straight time first, then OT in time order; hours-only blocks have no time, so they go last.
  const startOf = (b: Block) => b.minuteIdx[0] ?? Infinity;
  const ordered = [...blocks].sort((a, b) => Number(a.countsAsOT) - Number(b.countsAsOT) || startOf(a) - startOf(b));
  for (const r of afterHoursRules) {
    if (otMinutes < r.requiresOtHours * 60) continue;
    if (r.dayTypes && !r.dayTypes.includes(day.dayType)) continue;
    const capacity = r.afterHours * 60;
    let cum = 0;
    for (const b of ordered) {
      if (r.otOnly && !b.countsAsOT) continue;
      // Rules overlap rather than add up: each converts the tail of a block past its own threshold.
      if (b.countsAsOT && b.multiplier < r.multiplier) b.converted = Math.max(b.converted, Math.min(b.paid, Math.max(0, cum + b.paid - capacity)));
      cum += b.paid;
    }
  }

  // ---- Totals ----
  const ruleMult = afterHoursRules[0]?.multiplier ?? 2;
  for (const b of blocks) {
    addTotal(b.source, b.paid - b.converted, b.multiplier, 'worked');
    if (b.converted) addTotal(b.dtCode ?? 'DT', b.converted, ruleMult, 'worked');
  }
  for (const n of nonworked) addTotal(n.code.code, n.interval.end - n.interval.start, n.code.multiplier, 'nonworked');
  for (const u of unpaid) {
    const len = u.interval.end - u.interval.start;
    addTotal(u.code.code, len - lunchCount(len / 60, minHours, everyHours) * lunchMin, 0, 'unpaid');
  }
  for (const f of flat) {
    if (f.code.kind === 'nonworked') addTotal(f.code.code, f.minutes, f.code.multiplier, 'nonworked');
    else if (f.code.kind === 'unpaid') addTotal(f.code.code, f.minutes, 0, 'unpaid');
  }

  const totalList = [...totals.values()].map((t) => {
    const hours = round1(t.hours);
    return { ...t, hours, pay: round2(hours * t.multiplier * ctx.baseRate) };
  });
  totalList.sort((a, b) => a.code.localeCompare(b.code));

  // ---- Segments (converted minutes shown at the end of each OT block) ----
  const convertedIdx = new Map<number, string>();
  for (const b of blocks) {
    if (!b.converted) continue;
    b.minuteIdx.slice(b.minuteIdx.length - b.converted).forEach((i) => convertedIdx.set(i, b.dtCode ?? 'DT'));
  }
  const segments: Segment[] = [];
  minutes.forEach((info, idx) => {
    if (!info) return;
    const dt = convertedIdx.get(idx);
    const source = dt ?? info.source;
    const multiplier = dt ? ruleMult : info.multiplier;
    const m = from + idx;
    const last = segments[segments.length - 1];
    if (last && last.source === source && last.multiplier === multiplier && toMinutes(last.end) === m % 1440) {
      last.end = toClock(m + 1);
      last.minutes++;
    } else {
      segments.push({ start: toClock(m), end: toClock(m + 1), minutes: 1, multiplier, source, kind: info.kind });
    }
  });
  // Hours-only worked blocks have no clock times: list them after the timed segments (start/end blank).
  for (const b of blocks.filter((x) => x.flatMinutes)) {
    if (b.paid - b.converted > 0) segments.push({ start: '', end: '', minutes: b.paid - b.converted, multiplier: b.multiplier, source: b.source, kind: 'worked' });
    if (b.converted) segments.push({ start: '', end: '', minutes: b.converted, multiplier: ruleMult, source: b.dtCode ?? 'DT', kind: 'worked' });
  }

  const lunches: LunchLine[] = blocks.filter((b) => b.lunches > 0).map((b) => ({ code: b.source, count: b.lunches }));
  const paidList = totalList.filter((t) => t.kind !== 'unpaid');

  return {
    segments,
    totals: totalList,
    workedMinutes,
    otMinutes,
    lunches,
    lunchWaivers: waiversLogged,
    paidHours: round1(paidList.reduce((s, t) => s + t.hours, 0)),
    grossPay: round2(paidList.reduce((s, t) => s + t.pay, 0)),
    warnings,
  };
}

export interface PeriodOptions {
  /** OT minutes on the 1st day off just before the first day, which may fall in the previous pay period. */
  carryInMinutes?: number;
  /** Base rate for each date, for raises part-way through. Defaults to ctx.baseRate. */
  baseRateFor?: (date: string) => number;
}

/** Calculate a run of days in date order, carrying 1st-day-off OT into the 2nd day off. */
export function calculatePeriod(days: DayInput[], ctx: Omit<CalcContext, 'previousDayOff1OtMinutes'>, opts: PeriodOptions = {}) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let dayOff1Ot = opts.carryInMinutes ?? 0;
  return sorted.map((day) => {
    const baseRate = opts.baseRateFor?.(day.date) ?? ctx.baseRate;
    const result = calculateDay(day, { ...ctx, baseRate, previousDayOff1OtMinutes: dayOff1Ot });
    if (day.dayType === 'dayOff1') dayOff1Ot = result.otMinutes;
    else if (day.dayType === 'workday') dayOff1Ot = 0;
    return { day, result };
  });
}
