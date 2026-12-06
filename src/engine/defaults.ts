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
    id: 'day-off-double-after-8',
    name: 'Scheduled day off: OT past 8 hrs → double time (shift trades excluded)',
    enabled: true,
    type: 'after-hours',
    afterHours: 8,
    requiresOtHours: 0,
    multiplier: 2,
    otOnly: true,
    dayTypes: ['dayOff1', 'dayOff2'],
  },
  {
    id: 'second-day-off',
    name: 'All OT on 2nd day off at double time (4+ hrs OT on 1st day off; shift trades excluded)',
    enabled: true,
    type: 'second-day-off',
    requiresPrevDayOffOtHours: 4,
    multiplier: 2,
  },
];

export const DEFAULT_LUNCH: LunchSettings = {
  minHours: 4,
  everyHours: 8,
  lengthHours: 0.5,
};
