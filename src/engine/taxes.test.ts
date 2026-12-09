import { describe, expect, it } from 'vitest';
import { caAllowanceCredit, DEFAULT_TAX_SETTINGS, dependentCredits, LATEST_TAX_YEAR, paycheckTaxes, paychecksTaxes, takeHomeSettings, withholdingDrag, type TaxSettings } from './taxes';

const d = (name: string, amount: number, type: 'pretax' | 'retirement' | 'aftertax') => ({ id: name, name, amount, type });

describe('matches a real payslip (semimonthly, check date 12/04/2026)', () => {
  const settings: TaxSettings = {
    federal: { filingStatus: 'mfj', multipleJobs: false, credits: 0, otherIncome: 0, deductions: 0, extra: 0 },
    california: { filingStatus: 'single', allowances: 0, estimatedDeductionAllowances: 0, extra: 0 },
    imputedIncome: 1.12,
    deductions: [
      d('Medical', 249, 'pretax'), d('Dental', 35.5, 'pretax'), d('Vision', 10.31, 'pretax'), d('Health FSA', 141.66, 'pretax'), d('AD&D', 11.58, 'pretax'),
      d('Child life', 0.53, 'aftertax'), d('Optional life', 12.74, 'aftertax'), d('Hospital', 29.19, 'aftertax'), d('Long-term disability', 7.75, 'aftertax'),
      d('Critical illness', 7.05, 'aftertax'), d('Accident', 8.42, 'aftertax'), d('Legal plan', 8.25, 'aftertax'), d('ID theft', 6.3, 'aftertax'),
    ],
  };
  const r = paycheckTaxes(4141.83, settings, { year: 2026 });

  it('figures the same taxable wages', () => expect(r.wages.incomeTax).toBeCloseTo(3694.9, 2));
  it('withholds the same federal and California tax', () => {
    expect(r.federal).toBe(261.72);
    expect(r.california).toBe(190.44);
  });
  it('takes the same Social Security, Medicare and SDI', () => {
    expect(r.socialSecurity).toBe(229.08);
    expect(r.medicare).toBe(53.58);
    expect(r.sdi).toBe(48.02);
  });
  it('lands on the same totals and net pay', () => {
    expect(r.totalTaxes).toBe(782.84);
    expect(r.totalDeductions).toBe(528.28);
    expect(r.net).toBe(2830.71);
  });
});

describe('California (EDD Method B)', () => {
  const ca = (over: Partial<TaxSettings['california']>, gross: number) =>
    paycheckTaxes(gross, { ...DEFAULT_TAX_SETTINGS, california: { ...DEFAULT_TAX_SETTINGS.california, ...over } }, { year: 2026 }).california;

  it("matches the EDD's Example E: $2,400 semimonthly, married, 4 allowances → $4.13", () => {
    expect(ca({ filingStatus: 'married', allowances: 4 }, 2400)).toBe(4.13);
  });
  it('withholds nothing under the low income exemption', () => {
    expect(ca({ filingStatus: 'single' }, 787)).toBe(0); // $18,888/yr ≤ $18,896
  });
  it('subtracts $1,000/yr per estimated-deduction allowance and adds extra withholding', () => {
    const base = ca({ filingStatus: 'single' }, 3000);
    expect(ca({ filingStatus: 'single', estimatedDeductionAllowances: 2 }, 3000)).toBeLessThan(base);
    expect(ca({ filingStatus: 'single', extra: 10 }, 3000)).toBe(Math.round((base + 10) * 100) / 100);
  });
});

describe('federal (Pub 15-T, 2020+ W-4)', () => {
  const fed = (over: Partial<TaxSettings['federal']>, gross = 2000) =>
    paycheckTaxes(gross, { ...DEFAULT_TAX_SETTINGS, federal: { ...DEFAULT_TAX_SETTINGS.federal, ...over } }, { year: 2026 }).federal;

  it('single: $48,000/yr − $16,100 → 10% / 12% brackets', () => {
    expect(fed({})).toBe(149.17); // (1,240 + 12% × 19,500) / 24
  });
  it('Step 2 checked: half the standard deduction and half-width brackets', () => {
    expect(fed({ multipleJobs: true })).toBe(256.04); // (620 + 2,280 + 22% × 14,750) / 24
  });
  it('Step 3 credits and 4(c) extra', () => {
    expect(fed({ credits: 2000 })).toBe(65.83);
    expect(fed({ extra: 25 })).toBe(174.17);
  });
  it('never withholds below zero (before extra)', () => expect(fed({ credits: 100_000 })).toBe(0));
});

describe('Social Security wage base and other years', () => {
  it('stops Social Security at the wage base', () => {
    const r = paycheckTaxes(5000, DEFAULT_TAX_SETTINGS, { year: 2026, socialSecurityWagesBefore: 182_000 });
    expect(r.socialSecurity).toBe(155); // only $2,500 left under $184,500
    expect(r.medicare).toBe(72.5); // Medicare has no cap
  });
  it('claiming 2 children under 17 lowers federal withholding by $4,400 / 24 per check', () => {
    const mfj = { ...DEFAULT_TAX_SETTINGS, federal: { ...DEFAULT_TAX_SETTINGS.federal, filingStatus: 'mfj' as const } };
    expect(dependentCredits(2, 0, 2026)).toBe(4400);
    const before = paycheckTaxes(3694.9, mfj, { year: 2026 }).federal;
    const after = paycheckTaxes(3694.9, { ...mfj, federal: { ...mfj.federal, credits: dependentCredits(2, 0, 2026) } }, { year: 2026 }).federal;
    expect(before).toBe(261.72);
    expect(after).toBe(78.39);
  });
  it('each California allowance lowers withholding by $168.30 / 24', () => {
    const one = paycheckTaxes(3694.9, { ...DEFAULT_TAX_SETTINGS, california: { ...DEFAULT_TAX_SETTINGS.california, allowances: 1 } }, { year: 2026 }).california;
    // Annual method: (4,570.49948 − 168.30) / 24 = 183.42498 — not 190.44 − 7.01, which rounds twice.
    expect(one).toBe(183.42);
    expect(caAllowanceCredit(2026)).toBe(168.3);
  });
  it('flags a paycheck whose year has no tables yet', () => {
    const r = paycheckTaxes(3000, DEFAULT_TAX_SETTINGS, { year: LATEST_TAX_YEAR + 1 });
    expect(r.year).not.toBe(r.tablesYear);
  });
  it('carries Social Security wages across a year of paychecks', () => {
    const rs = paychecksTaxes([100_000, 100_000], DEFAULT_TAX_SETTINGS, 2026);
    expect(rs[0].socialSecurity).toBe(6200);
    expect(rs[1].socialSecurity).toBe(5239); // only $84,500 left under $184,500
  });
  it('uses the latest tables for a year it does not have, and says so', () => {
    expect(paycheckTaxes(3000, DEFAULT_TAX_SETTINGS, { year: 2027 }).tablesYear).toBe(2026);
  });
  it('pays nothing on a $0 paycheck', () => expect(paycheckTaxes(0, DEFAULT_TAX_SETTINGS, { year: 2026 }).net).toBe(0));
});

describe('take-home switch', () => {
  it('hides take-home only when turned off', () => {
    expect(takeHomeSettings(DEFAULT_TAX_SETTINGS)).toBe(DEFAULT_TAX_SETTINGS);
    expect(takeHomeSettings({ ...DEFAULT_TAX_SETTINGS, showTakeHome: undefined })).not.toBeNull(); // older saved settings
    expect(takeHomeSettings({ ...DEFAULT_TAX_SETTINGS, showTakeHome: false })).toBeNull();
    expect(takeHomeSettings(null)).toBeNull();
  });
});

describe('withholdingDrag', () => {
  const year = Array.from({ length: 24 }, (_, i) => (i === 5 ? 6000 : 3000));
  it('shows a big overtime check withheld above the year rate, and a normal one a little below', () => {
    const big = withholdingDrag(6000, year, DEFAULT_TAX_SETTINGS, 2026)!;
    const normal = withholdingDrag(3000, year, DEFAULT_TAX_SETTINGS, 2026)!;
    expect(big.extra).toBeGreaterThan(50);
    expect(normal.extra).toBeLessThan(0);
    expect(big.withheld).toBeCloseTo(big.atYearRate + big.extra, 2);
    // Across the year it roughly evens out (brackets are convex, so not exactly).
    expect(Math.abs(big.extra + 23 * normal.extra)).toBeLessThan(big.extra);
  });
  it('ignores fixed extra withholding and handles empty input', () => {
    const plain = withholdingDrag(6000, year, DEFAULT_TAX_SETTINGS, 2026)!;
    const withExtra = withholdingDrag(6000, year, { ...DEFAULT_TAX_SETTINGS, federal: { ...DEFAULT_TAX_SETTINGS.federal, extra: 100 } }, 2026)!;
    expect(withExtra.extra).toBeCloseTo(plain.extra, 2);
    expect(withholdingDrag(0, year, DEFAULT_TAX_SETTINGS, 2026)).toBeNull();
    expect(withholdingDrag(3000, [], DEFAULT_TAX_SETTINGS, 2026)).toBeNull();
  });
});
