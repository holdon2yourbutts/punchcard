// Paycheck taxes and take-home pay, worked out locally (no outside service).
//
//   Federal: IRS Pub 15-T percentage method, annualized, for 2020+ Form W-4.
//   California: EDD Method B (exact calculation), annualized — e.g. Example E in the 2026 schedules.
//   Social Security 6.2%, Medicare 1.45%, CA SDI 1.3% (no wage cap).
//
// Checked to the penny against a real 2026 semimonthly payslip (see taxes.test.ts).
// Only 2026 tables are built in; other years use them too and say so (TaxResult.tablesYear).

export type FederalFilingStatus = 'single' | 'mfj' | 'hoh'; // W-4 Step 1(c): single covers married filing separately
export type CaFilingStatus = 'single' | 'married' | 'hoh'; // DE 4: single = "Single or Married (with two or more incomes)"
export type DeductionType = 'pretax' | 'retirement' | 'aftertax';

export interface PaycheckDeduction {
  id: string;
  name: string;
  /** Per paycheck. */
  amount: number;
  /**
   * pretax: Section 125 (medical, dental, vision, FSA…) — lowers income tax, Social Security, Medicare and SDI wages.
   * retirement: traditional 401(k)/403(b) — lowers income tax wages only.
   * aftertax: taken out after taxes (life insurance, legal plan…).
   */
  type: DeductionType;
  /** First pay date it applies to (YYYY-MM-DD); missing = always has. */
  from?: string;
  /** Last pay date it applies to; missing = still going. Past amounts keep theirs, so old paychecks still use them. */
  until?: string;
  /** "Good through": costs like insurance change yearly, so after this it still applies but is flagged to update. */
  reviewBy?: string;
}

/** The deductions taken from a paycheck paid on `date`. */
export const deductionsOn = (ds: PaycheckDeduction[], date: string) => ds.filter((d) => (!d.from || d.from <= date) && (!d.until || date <= d.until));

/** Deductions in use today whose good-through date has passed: their amounts may be out of date. */
export const deductionsToReview = (ds: PaycheckDeduction[], today: string) => deductionsOn(ds, today).filter((d) => !!d.reviewBy && d.reviewBy < today);

export interface TaxSettings {
  federal: {
    filingStatus: FederalFilingStatus;
    /** W-4 Step 2 box: multiple jobs or spouse works. */
    multipleJobs: boolean;
    /** Step 3: dependents and other credits, per year. */
    credits: number;
    /** Step 4(a): other income, per year. */
    otherIncome: number;
    /** Step 4(b): deductions, per year. */
    deductions: number;
    /** Step 4(c): extra withholding, per paycheck. */
    extra: number;
  };
  california: {
    filingStatus: CaFilingStatus;
    /** DE 4 line 1: regular withholding allowances. */
    allowances: number;
    /** DE 4 line 1 (b): additional allowances for estimated deductions. */
    estimatedDeductionAllowances: number;
    /** DE 4 line 2: extra withholding, per paycheck. */
    extra: number;
  };
  /** Taxable non-cash pay added to wages each paycheck (e.g. group-term life insurance). */
  imputedIncome: number;
  deductions: PaycheckDeduction[];
  /** false = the user only wants gross pay: take-home and taxes are hidden. Left out = shown. */
  showTakeHome?: boolean;
}

/** The settings to figure take-home pay with, or null when there are none or the user turned take-home off. */
export const takeHomeSettings = (t: TaxSettings | null | undefined): TaxSettings | null => (t && t.showTakeHome !== false ? t : null);

export const DEFAULT_TAX_SETTINGS: TaxSettings = {
  federal: { filingStatus: 'single', multipleJobs: false, credits: 0, otherIncome: 0, deductions: 0, extra: 0 },
  california: { filingStatus: 'single', allowances: 0, estimatedDeductionAllowances: 0, extra: 0 },
  imputedIncome: 0,
  deductions: [],
  showTakeHome: true,
};

type Bracket = [upTo: number, rate: number]; // the last bracket's upTo is Infinity

interface YearTables {
  federal: {
    standardDeduction: Record<FederalFilingStatus, number>;
    brackets: Record<FederalFilingStatus, Bracket[]>;
    /** W-4 Step 3 amounts: per qualifying child under 17, and per other dependent. */
    childCredit: number;
    otherDependentCredit: number;
  };
  fica: { socialSecurity: number; socialSecurityWageBase: number; medicare: number };
  california: {
    sdi: number;
    lowIncome: { single: number; married01: number; married2: number; hoh: number };
    standardDeduction: { single: number; married01: number; married2: number; hoh: number };
    allowanceCredit: number;
    estimatedDeduction: number;
    brackets: Record<CaFilingStatus, Bracket[]>;
  };
}

const TABLES: Record<number, YearTables> = {
  2026: {
    // Rev. Proc. 2025-32.
    federal: {
      standardDeduction: { single: 16_100, mfj: 32_200, hoh: 24_150 },
      brackets: {
        single: [[12_400, 0.1], [50_400, 0.12], [105_700, 0.22], [201_775, 0.24], [256_225, 0.32], [640_600, 0.35], [Infinity, 0.37]],
        mfj: [[24_800, 0.1], [100_800, 0.12], [211_400, 0.22], [403_550, 0.24], [512_450, 0.32], [768_700, 0.35], [Infinity, 0.37]],
        hoh: [[17_700, 0.1], [67_450, 0.12], [105_700, 0.22], [201_750, 0.24], [256_200, 0.32], [640_600, 0.35], [Infinity, 0.37]],
      },
      childCredit: 2_200,
      otherDependentCredit: 500,
    },
    fica: { socialSecurity: 0.062, socialSecurityWageBase: 184_500, medicare: 0.0145 },
    // EDD 2026 Withholding Schedules, Method B, annual payroll period (Tables 1–7).
    california: {
      sdi: 0.013,
      lowIncome: { single: 18_896, married01: 18_896, married2: 37_791, hoh: 37_791 },
      standardDeduction: { single: 5_706, married01: 5_706, married2: 11_412, hoh: 11_412 },
      allowanceCredit: 168.3,
      estimatedDeduction: 1_000,
      brackets: {
        single: [[11_079, 0.011], [26_264, 0.022], [41_452, 0.044], [57_542, 0.066], [72_724, 0.088], [371_479, 0.1023], [445_771, 0.1133], [742_953, 0.1243], [1_000_000, 0.1353], [Infinity, 0.1463]],
        married: [[22_158, 0.011], [52_528, 0.022], [82_904, 0.044], [115_084, 0.066], [145_448, 0.088], [742_958, 0.1023], [891_542, 0.1133], [1_000_000, 0.1243], [1_485_906, 0.1353], [Infinity, 0.1463]],
        hoh: [[22_173, 0.011], [52_530, 0.022], [67_716, 0.044], [83_805, 0.066], [98_990, 0.088], [505_208, 0.1023], [606_251, 0.1133], [1_000_000, 0.1243], [1_010_417, 0.1353], [Infinity, 0.1463]],
      },
    },
  },
};

const LATEST = Math.max(...Object.keys(TABLES).map(Number));

/** The newest year with tax tables built in. */
export const LATEST_TAX_YEAR = LATEST;

/** W-4 Step 3 amount for a number of children under 17 and other dependents, using `year`'s credits. */
export function dependentCredits(children: number, otherDependents: number, year: number): number {
  const t = (TABLES[year] ?? TABLES[LATEST]).federal;
  return children * t.childCredit + otherDependents * t.otherDependentCredit;
}

/** California's yearly withholding credit per DE 4 allowance. */
export function caAllowanceCredit(year: number): number {
  return (TABLES[year] ?? TABLES[LATEST]).california.allowanceCredit;
}
/** Round to cents, half up, ignoring float noise (4402.20 / 24 = 183.425 must give 183.43, not 183.42). */
const round2 = (n: number) => Math.round(Number((n * 100).toFixed(6))) / 100;
const sumOf = (ds: PaycheckDeduction[], type: DeductionType) => ds.filter((d) => d.type === type).reduce((s, d) => s + (d.amount || 0), 0);

/** Tax on `income` through progressive brackets, optionally with every threshold scaled (W-4 Step 2 halves them). */
function bracketTax(income: number, brackets: Bracket[], scale = 1): number {
  let tax = 0;
  let lower = 0;
  for (const [upTo, rate] of brackets) {
    const top = upTo * scale;
    if (income <= lower) break;
    tax += (Math.min(income, top) - lower) * rate;
    lower = top;
  }
  return tax;
}

/** Federal income tax withholding for one paycheck (Pub 15-T Worksheet 1A, annualized percentage method). */
export function federalWithholding(wages: number, f: TaxSettings['federal'], periods: number, t: YearTables['federal']): number {
  const std = t.standardDeduction[f.filingStatus];
  // Annual wages + 4(a) − 4(b) − standard deduction (half of it, with half-width brackets, when Step 2 is checked).
  const taxable = Math.max(0, wages * periods + f.otherIncome - f.deductions - (f.multipleJobs ? std / 2 : std));
  const annual = bracketTax(taxable, t.brackets[f.filingStatus], f.multipleJobs ? 0.5 : 1);
  const perPeriod = Math.max(0, annual / periods - f.credits / periods);
  return round2(perPeriod + f.extra);
}

/** California income tax withholding for one paycheck (EDD Method B, annual payroll period, prorated). */
export function californiaWithholding(wages: number, c: TaxSettings['california'], periods: number, t: YearTables['california']): number {
  const annual = wages * periods;
  const column = c.filingStatus === 'single' ? 'single' : c.filingStatus === 'hoh' ? 'hoh' : c.allowances >= 2 ? 'married2' : 'married01';
  if (annual <= t.lowIncome[column]) return round2(c.extra); // Step 1: low income exemption
  const taxable = Math.max(0, annual - c.estimatedDeductionAllowances * t.estimatedDeduction - t.standardDeduction[column]);
  const tax = bracketTax(taxable, t.brackets[c.filingStatus]) - c.allowances * t.allowanceCredit;
  return round2(Math.max(0, tax) / periods + c.extra);
}

export interface TaxResult {
  gross: number;
  imputedIncome: number;
  pretax: number;
  retirement: number;
  aftertax: number;
  /** Wages each tax is figured on. */
  wages: { incomeTax: number; fica: number; sdi: number };
  federal: number;
  socialSecurity: number;
  medicare: number;
  california: number;
  sdi: number;
  totalTaxes: number;
  totalDeductions: number;
  net: number;
  /** The pay date's year. */
  year: number;
  /** The year whose tables were used: `year`, or the latest built in when `year`'s aren't added yet. */
  tablesYear: number;
}

/** A year's paychecks in pay-date order, carrying Social Security wages forward so the wage base is respected. */
export function paychecksTaxes(grosses: number[], s: TaxSettings, year: number, periods = 24, dates?: string[]): TaxResult[] {
  const out: TaxResult[] = [];
  let ssWages = 0;
  for (const [i, gross] of grosses.entries()) {
    const r = paycheckTaxes(gross, s, { year, periods, socialSecurityWagesBefore: ssWages, date: dates?.[i] });
    ssWages += r.wages.fica;
    out.push(r);
  }
  return out;
}

/**
 * Taxes, deductions and take-home pay for one paycheck. `year` is the pay date's year (withholding follows the date
 * you're paid). Social Security stops at the wage base once `socialSecurityWagesBefore` (earlier this year) reaches it.
 */
export function paycheckTaxes(gross: number, settings: TaxSettings, opts: { year: number; periods?: number; socialSecurityWagesBefore?: number; date?: string }): TaxResult {
  // With the pay date, only the deductions (and amounts) in effect on it.
  const s = opts.date ? { ...settings, deductions: deductionsOn(settings.deductions, opts.date) } : settings;
  const periods = opts.periods ?? 24;
  const tablesYear = TABLES[opts.year] ? opts.year : LATEST;
  const t = TABLES[tablesYear];
  const pretax = round2(sumOf(s.deductions, 'pretax'));
  const retirement = round2(sumOf(s.deductions, 'retirement'));
  const aftertax = round2(sumOf(s.deductions, 'aftertax'));
  const imputed = s.imputedIncome || 0;

  if (gross <= 0) {
    return { gross: 0, imputedIncome: 0, pretax: 0, retirement: 0, aftertax: 0, wages: { incomeTax: 0, fica: 0, sdi: 0 }, federal: 0, socialSecurity: 0, medicare: 0, california: 0, sdi: 0, totalTaxes: 0, totalDeductions: 0, net: 0, year: opts.year, tablesYear };
  }

  const wages = {
    incomeTax: Math.max(0, gross + imputed - pretax - retirement),
    fica: Math.max(0, gross + imputed - pretax),
    sdi: Math.max(0, gross - pretax), // imputed life insurance isn't SDI wages
  };
  const ssRoom = Math.max(0, t.fica.socialSecurityWageBase - (opts.socialSecurityWagesBefore ?? 0));
  const federal = federalWithholding(wages.incomeTax, s.federal, periods, t.federal);
  const socialSecurity = round2(Math.min(wages.fica, ssRoom) * t.fica.socialSecurity);
  const medicare = round2(wages.fica * t.fica.medicare);
  const california = californiaWithholding(wages.incomeTax, s.california, periods, t.california);
  const sdi = round2(wages.sdi * t.california.sdi);
  const totalTaxes = round2(federal + socialSecurity + medicare + california + sdi);
  const totalDeductions = round2(pretax + retirement + aftertax);
  return {
    gross,
    imputedIncome: imputed,
    pretax,
    retirement,
    aftertax,
    wages,
    federal,
    socialSecurity,
    medicare,
    california,
    sdi,
    totalTaxes,
    totalDeductions,
    net: round2(gross - totalTaxes - totalDeductions),
    year: opts.year,
    tablesYear,
  };
}

export interface WithholdingDrag {
  /** Federal + California income tax this check withheld (not counting fixed extra withholding). */
  withheld: number;
  /** The same check's income tax at the year's projected rate. */
  atYearRate: number;
  /** withheld − atYearRate: positive on a big (overtime) check, negative on a small one. Evens out at tax time. */
  extra: number;
  /** Projected income tax rate for the year (federal + California, on income tax wages). */
  yearRate: number;
}

/**
 * Payroll withholds as if every check were this one, so a big overtime check is withheld at a higher bracket than the
 * year as a whole will be taxed. This compares the check against the year's projected rate: the rate on an average
 * check of `yearGrosses` (every paycheck paid in the year, actual and projected).
 */
export function withholdingDrag(gross: number, yearGrosses: number[], settings: TaxSettings, year: number, periods = 24, date?: string): WithholdingDrag | null {
  const s = date ? { ...settings, deductions: deductionsOn(settings.deductions, date) } : settings;
  const checks = yearGrosses.filter((g) => g > 0);
  if (gross <= 0 || !checks.length) return null;
  const fixed = s.federal.extra + s.california.extra;
  const incomeTax = (r: TaxResult) => r.federal + r.california - fixed;
  const avg = paycheckTaxes(checks.reduce((a, b) => a + b, 0) / checks.length, s, { year, periods });
  if (avg.wages.incomeTax <= 0) return null;
  const yearRate = Math.max(0, incomeTax(avg)) / avg.wages.incomeTax;
  const r = paycheckTaxes(gross, s, { year, periods });
  const withheld = round2(Math.max(0, incomeTax(r)));
  const atYearRate = round2(yearRate * r.wages.incomeTax);
  return { withheld, atYearRate, extra: round2(withheld - atYearRate), yearRate };
}
