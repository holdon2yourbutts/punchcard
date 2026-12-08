import { describe, expect, it } from 'vitest';
import { otShare, tradeNetHours } from './kpis';

describe('trend measures', () => {
  it('overtime share of paid hours', () => {
    expect(otShare({ paidHours: 80, otHours: 20 })).toBe(0.25);
    expect(otShare({ paidHours: 0, otHours: 0 })).toBe(0);
  });
  it('trade net hours: worked trades minus given-away hours', () => {
    const totals = [
      { code: 'STW', hours: 7.5, multiplier: 1, pay: 0, kind: 'worked' as const },
      { code: 'PSTW', hours: 4, multiplier: 1, pay: 0, kind: 'worked' as const },
      { code: 'STO', hours: 8, multiplier: 0, pay: 0, kind: 'unpaid' as const },
      { code: 'REG', hours: 60, multiplier: 1, pay: 0, kind: 'worked' as const },
      { code: 'LWOP', hours: 6, multiplier: 0, pay: 0, kind: 'unpaid' as const },
    ];
    expect(tradeNetHours({ totals })).toBe(3.5);
  });
});
