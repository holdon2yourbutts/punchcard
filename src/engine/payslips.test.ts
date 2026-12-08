import { describe, expect, it } from 'vitest';
import { checkSlip } from './payslips';

describe('checking against a payslip', () => {
  it('reports how far off the app is, positive when the app is high', () => {
    expect(checkSlip(4160.36, 2843.04, { gross: 4141.83, net: 2830.71 })).toEqual({ gross: 18.53, net: 12.33, matches: false });
  });
  it('matches within a dollar', () => {
    expect(checkSlip(4141.82, 2830.71, { gross: 4141.83, net: 2830.71 }).matches).toBe(true);
  });
  it('compares gross only when the payslip net or the app take-home is missing', () => {
    expect(checkSlip(4141.82, null, { gross: 4141.83, net: 2830.71 })).toEqual({ gross: -0.01, net: null, matches: true });
    expect(checkSlip(4100, 2800, { gross: 4141.83, net: null }).net).toBeNull();
  });
});
