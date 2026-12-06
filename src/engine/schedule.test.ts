import { describe, expect, it } from 'vitest';
import { cycleDayLabel, resizePattern, resolveSchedules, scheduledDay, validatePattern, type Schedule, type ScheduleDay } from './schedule';

const W: ScheduleDay = { off: false, start: '14:00', end: '22:30' };
const O: ScheduleDay = { off: true };
const week5on2off = [W, W, W, W, W, O, O];
const sched = (id: string, endDate: string | null, pattern: ScheduleDay[]): Schedule => ({ id, name: id, endDate, cycleLength: pattern.length, pattern });

// 2026-11-30 is a Monday.
describe('resolveSchedules', () => {
  it('starts each schedule the day after the previous one ends', () => {
    const r = resolveSchedules({ firstStart: '2026-11-30', schedules: [sched('A', '2026-12-27', week5on2off), sched('B', null, week5on2off)] });
    expect(r.map((s) => [s.id, s.startDate, s.endDate])).toEqual([['A', '2026-11-30', '2026-12-27'], ['B', '2026-12-28', null]]);
  });
  it('is empty without a first start date', () => {
    expect(resolveSchedules({ firstStart: null, schedules: [sched('A', null, week5on2off)] })).toEqual([]);
  });
  it('ignores schedules after one with no end date', () => {
    expect(resolveSchedules({ firstStart: '2026-11-30', schedules: [sched('A', null, week5on2off), sched('B', null, week5on2off)] })).toHaveLength(1);
  });
});

describe('scheduledDay', () => {
  const one = resolveSchedules({ firstStart: '2026-11-30', schedules: [sched('A', null, week5on2off)] });
  const type = (list: typeof one, date: string) => scheduledDay(list, date)?.dayType;

  it('repeats the cycle', () => {
    expect(type(one, '2026-11-30')).toBe('workday');
    expect(type(one, '2026-12-05')).toBe('dayOff1');
    expect(type(one, '2026-12-06')).toBe('dayOff2');
    expect(type(one, '2026-12-07')).toBe('workday');
    expect(type(one, '2027-03-06')).toBe('dayOff1'); // many cycles later
    expect(scheduledDay(one, '2026-12-07')?.day).toEqual(W);
  });

  it('returns null outside every schedule', () => {
    expect(scheduledDay(one, '2026-11-29')).toBeNull();
  });

  it('counts a pair that wraps from the last cycle day to the first', () => {
    const wrap = resolveSchedules({ firstStart: '2026-11-30', schedules: [sched('A', null, [O, W, W, W, W, W, O])] });
    expect(type(wrap, '2026-11-30')).toBe('dayOff1'); // first day of the schedule: nothing before it to pair with
    expect(type(wrap, '2026-12-06')).toBe('dayOff1');
    expect(type(wrap, '2026-12-07')).toBe('dayOff2');
  });

  it('starts the count over when a schedule change makes 3 days off in a row', () => {
    // A ends Sat 12/5 on its 1st day off; B starts Sun 12/6 with its own pair.
    const list = resolveSchedules({ firstStart: '2026-11-30', schedules: [sched('A', '2026-12-05', week5on2off), sched('B', null, [O, O, W, W, W, W, W])] });
    expect(['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'].map((d) => type(list, d))).toEqual(['dayOff1', 'dayOff1', 'dayOff2', 'workday']);
  });

  it('starts the count over when a schedule change makes 4 days off in a row', () => {
    const list = resolveSchedules({ firstStart: '2026-11-30', schedules: [sched('A', '2026-12-06', week5on2off), sched('B', null, [O, O, W, W, W, W, W])] });
    expect(['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'].map((d) => type(list, d))).toEqual(['dayOff1', 'dayOff2', 'dayOff1', 'dayOff2']);
  });
});

describe('validatePattern', () => {
  it('accepts pairs, including one across the wrap', () => {
    expect(validatePattern(week5on2off)).toEqual([]);
    expect(validatePattern([O, W, W, W, W, W, O])).toEqual([]);
    expect(validatePattern([...week5on2off, ...week5on2off, ...week5on2off, ...week5on2off])).toEqual([]);
  });
  it('rejects a single day off', () => {
    expect(validatePattern([W, W, W, W, W, W, O], '2026-11-30')).toEqual(['Wk 1 Sun is a single day off. Days off come in pairs.']);
  });
  it('rejects 3 days off in a row, including across the wrap', () => {
    expect(validatePattern([W, W, W, W, O, O, O])[0]).toContain('3 days off in a row');
    expect(validatePattern([O, W, W, W, W, O, O])[0]).toContain('3 days off in a row');
  });
  it('rejects missing times, all days off, and odd lengths', () => {
    expect(validatePattern([{ off: false, start: '', end: '' }, W, W, W, W, O, O])).toEqual(['Day 1 needs a start and end time.']);
    expect(validatePattern([O, O, O, O, O, O, O])).toContain('The schedule needs at least one workday.');
    expect(validatePattern([W, W, W, O, O])[0]).toContain('whole number of weeks');
  });
});

describe('helpers', () => {
  it('labels cycle days with real weekdays', () => {
    expect(cycleDayLabel(0, '2026-11-30')).toBe('Wk 1 Mon');
    expect(cycleDayLabel(9, '2026-11-30')).toBe('Wk 2 Wed');
    expect(cycleDayLabel(9)).toBe('Day 10');
  });
  it('resizes by repeating or cutting', () => {
    expect(resizePattern(week5on2off, 14)).toEqual([...week5on2off, ...week5on2off]);
    expect(resizePattern([...week5on2off, ...week5on2off], 7)).toEqual(week5on2off);
  });
});
