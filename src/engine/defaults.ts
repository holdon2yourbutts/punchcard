import type { LunchSettings, PayRule } from './types';

export const DEFAULT_RULES: PayRule[] = [
  {
    id: 'double-after-12',
    name: 'OT past 12 paid hrs → double time (4+ hrs OT)',
    enabled: true,
    type: 'after-hours',
    afterHours: 12,
    requiresOtHours: 4,
    multiplier: 2,
  },
  {
    id: 'second-day-off-mot',
    name: 'MOT at double time on 2nd day off (4+ hrs OT on 1st day off)',
    enabled: true,
    type: 'second-day-off',
    codes: ['MOT'],
    requiresPrevDayOffOtHours: 4,
    multiplier: 2,
  },
];

export const DEFAULT_LUNCH: LunchSettings = {
  minHours: 4,
  everyHours: 8,
  lengthHours: 0.5,
};
