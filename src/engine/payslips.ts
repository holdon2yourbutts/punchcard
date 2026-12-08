// Actual payslip amounts, to compare with what the app worked out for the same pay period.

/** What a payslip says, keyed in storage by the pay period's first day. */
export interface Payslip {
  gross: number;
  /** Net pay; null when only the gross was entered. */
  net: number | null;
}

export type Payslips = Record<string, Payslip>;

export interface SlipCheck {
  /** App minus payslip: positive means the app is high. */
  gross: number;
  net: number | null;
  /** Gross within a dollar, and net too when both have one. */
  matches: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** How far the app's numbers are from the payslip's. */
export function checkSlip(appGross: number, appNet: number | null, slip: Payslip): SlipCheck {
  const gross = r2(appGross - slip.gross);
  const net = appNet !== null && slip.net !== null ? r2(appNet - slip.net) : null;
  return { gross, net, matches: Math.abs(gross) < 1 && (net === null || Math.abs(net) < 1) };
}
