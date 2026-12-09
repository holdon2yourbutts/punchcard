import { describe, expect, it } from 'vitest';
import { easter, HOLIDAYS, nextOccurrence, upcomingDates, type ImportantDate } from './importantDates';

const on = (id: string, y: number) => HOLIDAYS.find((h) => h.id === id)!.on(y);
const d = (x: Partial<ImportantDate>): ImportantDate => ({ id: x.name ?? 'x', name: 'x', kind: 'other', yearly: true, ...x });

describe('holidays', () => {
  it('works out the ones that move', () => {
    expect(easter(2026)).toBe('2026-04-05');
    expect(easter(2027)).toBe('2027-03-28');
    expect(easter(2030)).toBe('2030-04-21');
    expect(on('mothersDay', 2027)).toBe('2027-05-09');
    expect(on('fathersDay', 2027)).toBe('2027-06-20');
    expect(on('thanksgiving', 2026)).toBe('2026-11-26');
    expect(on('thanksgiving', 2027)).toBe('2027-11-25');
  });
});

describe('nextOccurrence', () => {
  it('rolls a yearly date to next year once it has passed', () => {
    const anniversary = d({ date: '2019-03-14' });
    expect(nextOccurrence(anniversary, '2026-12-09')).toBe('2027-03-14');
    expect(nextOccurrence(anniversary, '2027-03-14')).toBe('2027-03-14');
  });

  it('puts a Feb 29 birthday on the 28th in other years', () => {
    expect(nextOccurrence(d({ date: '2000-02-29' }), '2026-12-09')).toBe('2027-02-28');
    expect(nextOccurrence(d({ date: '2000-02-29' }), '2027-12-09')).toBe('2028-02-29');
  });

  it('keeps a one-off date until it passes', () => {
    const trip = d({ date: '2027-06-01', yearly: false });
    expect(nextOccurrence(trip, '2026-12-09')).toBe('2027-06-01');
    expect(nextOccurrence(trip, '2027-06-02')).toBeNull();
  });

  it('uses the holiday rule', () => {
    expect(nextOccurrence(d({ holiday: 'christmas', kind: 'holiday' }), '2026-12-26')).toBe('2027-12-25');
    expect(nextOccurrence(d({ holiday: 'mothersDay', kind: 'holiday' }), '2026-12-09')).toBe('2027-05-09');
  });

  it('skips a date it cannot place', () => {
    expect(nextOccurrence(d({}), '2026-12-09')).toBeNull();
  });
});

describe('upcomingDates', () => {
  it('lists dates in the window, soonest first', () => {
    const list = [d({ name: 'Anniversary', date: '2019-03-14' }), d({ name: 'Christmas', holiday: 'christmas' }), d({ name: 'Old trip', date: '2026-01-01', yearly: false })];
    expect(upcomingDates(list, '2026-12-09').map((u) => [u.date.name, u.on, u.daysAway])).toEqual([
      ['Christmas', '2026-12-25', 16],
      ['Anniversary', '2027-03-14', 95],
    ]);
    expect(upcomingDates(list, '2026-12-09', 30)).toHaveLength(1);
  });
});
