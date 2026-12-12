import type { PayCode } from './payCodes';

/** "HH:MM" clock time as typed by the user. */
export type Clock = string;

export type DayType = 'workday' | 'dayOff1' | 'dayOff2';

export interface LogEntry {
  code: string;
  /** Blank when the entry is logged as a number of hours instead. */
  start: Clock;
  end: Clock;
  /** Paid hours when there's no time range ("TRO 2", "ONW 5"); no lunch comes out. Paid-not-worked codes default to 8. */
  hours?: number;
  note?: string; // e.g. trade partner "Selena Thomas"
}

export interface Punch {
  in: Clock;
  out: Clock;
}

export interface DayInput {
  date: string; // YYYY-MM-DD (the date of the first punch)
  dayType: DayType;
  schedule?: { start: Clock; end: Clock };
  /**
   * The shift was set for this day ("Adjusted schedule today"): it's worked even alongside a full trade (STW, TTW),
   * which otherwise replaces the day's shift.
   */
  adjusted?: boolean;
  punches: Punch[];
  entries: LogEntry[];
}

/** A per-day change to what the schedule says. undefined fields fall back to the schedule. */
export interface DayOverride {
  dayType?: DayType;
  /** null = not scheduled that day. */
  schedule?: { start: Clock; end: Clock } | null;
}

/** What the user logged for a day, as saved at users/{uid}/days/{YYYY-MM-DD}. Day type and shift come from the schedule. */
export interface DayRecord {
  punches: Punch[];
  entries: LogEntry[];
  override?: DayOverride;
}

export type PayRule =
  | {
      id: string;
      name: string;
      enabled: boolean;
      type: 'after-hours';
      /**
       * Paid hours (after lunch) after which OT hours convert to their double-time code.
       * REG hours count first, then OT blocks in time order.
       */
      afterHours: number;
      /** Minimum OT hours that day before the rule kicks in. */
      requiresOtHours: number;
      multiplier: number;
      /** Count only OT hours toward afterHours (shift trades and REG don't count). */
      otOnly?: boolean;
      /** Only on these day types; every day when left out. */
      dayTypes?: DayType[];
    }
  | {
      id: string;
      name: string;
      enabled: boolean;
      type: 'second-day-off';
      /** Codes upgraded by this rule; every OT code (never a shift trade) when left out. */
      codes?: string[];
      /** OT hours required on the first day off. */
      requiresPrevDayOffOtHours: number;
      multiplier: number;
    };

export interface LunchSettings {
  /** No lunch under this many worked hours. */
  minHours: number;
  /** One more lunch for each full block of this many hours past minHours. */
  everyHours: number;
  /** Length of each lunch in hours (deducted at base rate). */
  lengthHours: number;
}

export interface CalcContext {
  baseRate: number;
  codes: PayCode[];
  rules: PayRule[];
  lunch: LunchSettings;
  /** OT minutes worked on the most recent first day off (for the 2nd-day-off rule). */
  previousDayOff1OtMinutes?: number;
}

export interface Segment {
  start: Clock;
  end: Clock;
  minutes: number;
  multiplier: number;
  source: string; // pay code, "REG" for scheduled time
  kind: 'worked' | 'unpaid';
}

export interface CodeTotal {
  code: string;
  hours: number; // rounded to tenths, like payroll
  multiplier: number;
  pay: number;
  kind: 'worked' | 'nonworked' | 'unpaid';
}

export interface LunchLine {
  code: string; // block the lunch came out of
  count: number;
}

export interface DayResult {
  segments: Segment[];
  /** Same shape as the payroll "Totals details" screen. */
  totals: CodeTotal[];
  workedMinutes: number;
  otMinutes: number;
  lunches: LunchLine[];
  lunchWaivers: number;
  paidHours: number;
  grossPay: number;
  warnings: string[];
}
