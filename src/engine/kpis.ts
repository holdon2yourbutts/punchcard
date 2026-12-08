// Small per-paycheck measures for the Home trend tiles.
import { PAY_CODES } from './payCodes';
import type { Summary } from './period';

const TRADE_WORKED = new Set(PAY_CODES.filter((c) => c.trade).map((c) => c.code));
/** Hours given away in a trade: the unpaid codes that yield to a worked trade (STO, PSTO). */
const TRADE_OFF = new Set(PAY_CODES.filter((c) => c.kind === 'unpaid' && c.yieldsTo?.some((y) => TRADE_WORKED.has(y))).map((c) => c.code));

/** Share of paid hours at more than straight time (overtime, double time…), 0–1. */
export function otShare(s: Pick<Summary, 'paidHours' | 'otHours'>): number {
  return s.paidHours > 0 ? s.otHours / s.paidHours : 0;
}

/** Hours worked on trades (STW, TTW, PSTW) minus hours given away (STO, PSTO). Positive: you picked up more than you gave. */
export function tradeNetHours(s: Pick<Summary, 'totals'>): number {
  let net = 0;
  for (const t of s.totals) {
    const code = t.code.toUpperCase();
    if (TRADE_WORKED.has(code)) net += t.hours;
    else if (TRADE_OFF.has(code)) net -= t.hours;
  }
  return Math.round(net * 10) / 10;
}
