import { describe, expect, it } from 'vitest';
import { payTypes } from './YearCharts';
import type { Paycheck } from '../engine/period';

const check = (gross: number, totals: Paycheck['summary']['totals'], premiums = 0): Paycheck =>
  ({ summary: { gross, totals, premiums: premiums ? [{ label: 'p', amount: premiums }] : [] } }) as unknown as Paycheck;

describe('paycheck split by pay type', () => {
  it('adds up to the gross, with paid time off and premiums together', () => {
    const t = payTypes(
      check(4141.83 + 85, [
        { code: 'REG', hours: 70.2, multiplier: 1, pay: 2603.02, kind: 'worked' },
        { code: 'STW', hours: 8, multiplier: 1, pay: 296.64, kind: 'worked' },
        { code: 'VOT', hours: 18.6, multiplier: 1.5, pay: 1034.53, kind: 'worked' },
        { code: 'TRMD2', hours: 1, multiplier: 2.5, pay: 92.7, kind: 'worked' },
        { code: 'HOL', hours: 3, multiplier: 1, pay: 114.94, kind: 'nonworked' },
        { code: 'LWOP', hours: 6, multiplier: 0, pay: 0, kind: 'unpaid' },
      ], 85),
    );
    expect(t.straight).toBeCloseTo(2899.66, 2);
    expect(t.ot).toBeCloseTo(1034.53, 2);
    expect(t.dt).toBeCloseTo(92.7, 2);
    expect(t.other).toBeCloseTo(114.94 + 85, 2);
    expect(t.straight + t.ot + t.dt + t.other).toBeCloseTo(4141.83 + 85, 2);
  });
});
