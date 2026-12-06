// Pay code seed data — Noncontract hourly (IAM-only / TWU-only / IAM & TWU-only codes removed)
//
// kind:
//   worked     – time on the clock; competes on rate (highest multiplier wins a minute);
//                counts toward the 12-hour clock
//   nonworked  – paid but not worked (PTO, jury, holiday); does NOT count toward 12h or OT triggers
//   unpaid     – exclusion; removes time before rates are compared; always wins
//   premium    – added on top of whatever rate wins (e.g. shift differential)
//   marker     – attendance record only; no pay effect beyond the time not worked
//
// countsAsOT – counts toward the "≥4 hours of OT" trigger for the 2x-after-12 rule
// lunch      – "waive": cancels a lunch deduction and pays it at the code's rate

export type PayKind = 'worked' | 'nonworked' | 'unpaid' | 'premium' | 'marker';

export interface PayCode {
  code: string;
  description: string;
  kind: PayKind;
  multiplier: number;      // × base rate (0 for unpaid/marker)
  bucket: 'REG' | 'OT' | 'DT' | 'DT1.5' | 'TT' | 'VAC' | 'SCK' | 'SCK-FAM' | 'PREMIUM' | 'NONE';
  countsAsOT: boolean;
  lunch?: 'waive';
  /** Code used when this OT code's hours pass the double-time threshold (TRO → TRD). */
  dtCode?: string;
  /**
   * Working this code means you aren't working your own shift that day (STW: someone else's whole shift), so your
   * schedule doesn't count: only the code's own time (and other logged codes) is paid.
   */
  replacesSchedule?: true;
  /** Unpaid codes only: worked codes that still get paid where they overlap this one (a worked trade beats STO). */
  yieldsTo?: string[];
  /**
   * A shift trade (STW, TTW, PSTW): its hours are straight time and never OT, and where it overlaps an OT code the
   * trade keeps those minutes, like payroll does.
   */
  trade?: true;
  needsReview?: string;    // open question to confirm before trusting the math
}

const REG = 1, OT = 1.5, DT = 2, DT15 = 2.5, TT = 3;

export const PAY_CODES: PayCode[] = [
  // --- Added: used in your logs but missing from the list ---
  { code: 'STW', description: "Shift Trade Worked - someone else's whole shift, in place of yours", kind: 'worked', multiplier: REG, bucket: 'REG', countsAsOT: false, replacesSchedule: true, trade: true },
  { code: 'TTW', description: 'Time Trade Worked - swapped schedules for the day; you work their hours instead of yours', kind: 'worked', multiplier: REG, bucket: 'REG', countsAsOT: false, replacesSchedule: true, trade: true },
  { code: 'VOT', description: 'Voluntary Overtime', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'DT' },
  { code: 'MOT', description: 'Mandatory Overtime', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'DT' }, // 2x on 2nd day off: rule 'second-day-off-mot'

  { code: 'PSTW', description: "Partial shift trade - worked part of someone else's hours, on top of your own schedule", kind: 'worked', multiplier: REG, bucket: 'REG', countsAsOT: false, trade: true, needsReview: 'Assumed straight time' },
  { code: 'STO', description: 'Shift Trade Off - gave shift away (hours recorded, not paid)', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false, yieldsTo: ['STW', 'PSTW', 'TTW'] },
  { code: 'PSTO', description: 'Partial shift trade - off (not paid)', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false, needsReview: 'Assumed unpaid like STO', yieldsTo: ['STW', 'PSTW', 'TTW'] },

  // --- Travel ---
  { code: 'TVL-PAID', description: 'Paid Travel', kind: 'worked', multiplier: REG, bucket: 'REG', countsAsOT: false },
  { code: 'TVL-UNPAID', description: 'Unpaid Travel - Lateral transfers', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'TVL-OT', description: 'Travel Overtime', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'TVL-DT' },
  { code: 'TVL-DT', description: 'Travel Double Time', kind: 'worked', multiplier: DT, bucket: 'DT', countsAsOT: true },
  { code: 'TVL-TRO', description: 'Training Travel Overtime', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'TVL-TRD' },
  { code: 'TVL-TRD', description: 'Training Travel Double Time', kind: 'worked', multiplier: DT, bucket: 'DT', countsAsOT: true },

  // --- Overtime / Double time ---
  { code: 'OT', description: 'Overtime', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'DT' },
  { code: 'DT', description: 'Double Time', kind: 'worked', multiplier: DT, bucket: 'DT', countsAsOT: true },
  { code: 'IRO', description: 'Irregular Overtime', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'IRD' },
  { code: 'IRD', description: 'Irregular Double Time', kind: 'worked', multiplier: DT, bucket: 'DT', countsAsOT: true },
  { code: 'SCO', description: 'Scheduled OT on REG Assignment', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'DT' },
  { code: 'OTB', description: 'Overtime Bypass (Discrepancy & Revision Intake Form)', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'DTB' },
  { code: 'DTB', description: 'Double Time Bypass (Discrepancy & Revision Intake Form)', kind: 'worked', multiplier: DT, bucket: 'DT', countsAsOT: true },
  { code: 'TT', description: 'Triple Time (Thanksgiving & Christmas)', kind: 'worked', multiplier: TT, bucket: 'TT', countsAsOT: true, needsReview: 'No pay type in list — assumed 3x' },

  // --- Lunch ---
  { code: 'NLR', description: 'No Lunch', kind: 'worked', multiplier: REG, bucket: 'REG', countsAsOT: false, lunch: 'waive' },
  { code: 'NLO', description: 'No Lunch Overtime Pay', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'NLD', lunch: 'waive' },
  { code: 'NLD', description: 'No Lunch Double Time Pay', kind: 'worked', multiplier: DT, bucket: 'DT', countsAsOT: true, lunch: 'waive' },

  // --- Training ---
  { code: 'TRN', description: 'Training', kind: 'worked', multiplier: REG, bucket: 'REG', countsAsOT: false },
  { code: 'TSCO', description: 'Scheduled OT on Training assignment (base schedule before 5:00am)', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'TRD' },
  { code: 'TRO', description: 'Training Overtime', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'TRD' },
  { code: 'TRD', description: 'Training Double Time', kind: 'worked', multiplier: DT, bucket: 'DT', countsAsOT: true },
  { code: 'TRMD', description: 'Training Mandatory', kind: 'worked', multiplier: DT, bucket: 'DT', countsAsOT: true },
  { code: 'TRMD2', description: 'Training Mandatory Double Time and one-half', kind: 'worked', multiplier: DT15, bucket: 'DT1.5', countsAsOT: true },
  { code: 'NH-TRN', description: 'New Hire/Initial Training - Reg', kind: 'worked', multiplier: REG, bucket: 'REG', countsAsOT: false },
  { code: 'NH-TRO', description: 'New Hire/Initial Training - Overtime', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'NH-TRD' },
  { code: 'NH-TRD', description: 'New Hire/Initial Training - Double Time', kind: 'worked', multiplier: DT, bucket: 'DT', countsAsOT: true },
  { code: 'NH-TRMD', description: 'New Hire/Initial Mandatory Training Double Time', kind: 'worked', multiplier: DT, bucket: 'DT', countsAsOT: true },
  { code: 'NH-TRMD2', description: 'New Hire/Initial Mandatory Training DT and one-half', kind: 'worked', multiplier: DT15, bucket: 'DT1.5', countsAsOT: true },
  { code: 'TCR', description: 'Training Coverage - REG', kind: 'worked', multiplier: REG, bucket: 'REG', countsAsOT: false },
  { code: 'TCO', description: 'Training Coverage - Overtime', kind: 'worked', multiplier: OT, bucket: 'OT', countsAsOT: true, dtCode: 'TCD' },
  { code: 'TCD', description: 'Training Coverage - Double Time', kind: 'worked', multiplier: DT, bucket: 'DT', countsAsOT: true },
  { code: 'TCM', description: 'Training Coverage Mandatory', kind: 'worked', multiplier: DT, bucket: 'DT', countsAsOT: true },
  { code: 'TCM2', description: 'Training Coverage Mandatory - DT and one-half', kind: 'worked', multiplier: DT15, bucket: 'DT1.5', countsAsOT: true },

  // --- Paid, not worked ---
  { code: 'CHT', description: 'Charter Pay for Crew Rest', kind: 'nonworked', multiplier: REG, bucket: 'REG', countsAsOT: false, needsReview: 'Worked or non-worked? Rate?' },
  { code: 'FNL', description: 'Bereavement', kind: 'nonworked', multiplier: REG, bucket: 'REG', countsAsOT: false },
  { code: 'HOL', description: 'Holiday (Christmas & Thanksgiving Only)', kind: 'nonworked', multiplier: REG, bucket: 'REG', countsAsOT: false },
  { code: 'GOC-HOL', description: 'Holiday', kind: 'nonworked', multiplier: REG, bucket: 'REG', countsAsOT: false },
  { code: 'JRY', description: 'Jury Duty', kind: 'nonworked', multiplier: REG, bucket: 'REG', countsAsOT: false },
  { code: 'ONW', description: 'Other Non-worked hours', kind: 'nonworked', multiplier: REG, bucket: 'REG', countsAsOT: false },
  { code: 'UB', description: 'Union Business', kind: 'nonworked', multiplier: REG, bucket: 'REG', countsAsOT: false },
  { code: 'NCH-FTO', description: 'Flexible Time Off (SSO, SKY, ADM Only)', kind: 'nonworked', multiplier: REG, bucket: 'REG', countsAsOT: false },
  { code: 'NC-RMO-PTO', description: 'Noncontract Refusal of Mandatory OT - Paid PTO', kind: 'nonworked', multiplier: REG, bucket: 'VAC', countsAsOT: false },
  { code: 'NC-SCK-PAID-HR', description: 'Noncontract Paid Sick', kind: 'nonworked', multiplier: REG, bucket: 'SCK', countsAsOT: false },
  { code: 'NC-SCK-PAID-HR-IFM', description: 'Noncontract Paid Sick with intermittent FAM', kind: 'nonworked', multiplier: REG, bucket: 'SCK-FAM', countsAsOT: false },
  { code: 'PTO', description: 'Paid Time Off', kind: 'nonworked', multiplier: REG, bucket: 'VAC', countsAsOT: false },
  { code: 'PTO-Unscheduled', description: 'Unscheduled PTO', kind: 'nonworked', multiplier: REG, bucket: 'VAC', countsAsOT: false },
  { code: 'SEAD', description: 'Earned Award Day', kind: 'nonworked', multiplier: REG, bucket: 'REG', countsAsOT: false },

  // --- Unpaid (exclusions) ---
  { code: 'LWOP', description: 'Leave Without Pay - Company Approved', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'SBR', description: 'Shift Bid Release', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'UBU', description: 'Union Business - Unpaid', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'DSC', description: 'Discipline Day (write "Paid Suspension" if paid)', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'NC-RMO-UNPD', description: 'Noncontract Refusal of Mandatory OT - Unpaid', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'SWA-PRNT', description: 'Baby Bonding / Parental Leave', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'Unpd Unscheduled Time Off', description: 'Unpaid Unscheduled Time Off', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'GOC HOL ADJ', description: 'Unpaid Holiday (adjust hours to total 8)', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'NCH FTO ADJ', description: 'Unpaid FTO Adjust (adjust hours to total 8)', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'SEAD-ADJ', description: 'Earned Award Day (adjust hours to total 8)', kind: 'unpaid', multiplier: 0, bucket: 'NONE', countsAsOT: false },

  // --- Attendance markers ---
  { code: 'Expired ID', description: 'Expired SWA ID', kind: 'marker', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'FBID', description: 'Failure to bring ID', kind: 'marker', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'LID', description: 'Lost SWA ID', kind: 'marker', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'NPI', description: 'No Punch In', kind: 'marker', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'NPO', description: 'No Punch Out', kind: 'marker', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'NS', description: 'No Show', kind: 'marker', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'NSL', description: 'No Show Late (call within 1/2 hr & < 1.5 hr tardy)', kind: 'marker', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'RMO', description: 'Refusal of Mandatory Overtime', kind: 'marker', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'RT', description: 'Reported Tardy', kind: 'marker', multiplier: 0, bucket: 'NONE', countsAsOT: false },
  { code: 'URT', description: 'Unreported Tardy', kind: 'marker', multiplier: 0, bucket: 'NONE', countsAsOT: false },
];
