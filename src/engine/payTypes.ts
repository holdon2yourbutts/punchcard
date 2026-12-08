// A paycheck's gross split by pay type, for charts and KPIs.
import type { Summary } from './period';

export type PayTypeKey = 'straight' | 'ot' | 'dt' | 'other';

/** Gross split by pay type. Adds up to the gross exactly ("other" takes paid time off and premiums). */
export function payTypes(s: Pick<Summary, 'gross' | 'totals'>): Record<PayTypeKey, number> {
  const worked = s.totals.filter((t) => t.kind === 'worked');
  const sum = (pred: (m: number) => boolean) => worked.filter((t) => pred(t.multiplier)).reduce((acc, t) => acc + t.pay, 0);
  const straight = sum((m) => m <= 1);
  const ot = sum((m) => m > 1 && m < 2);
  const dt = sum((m) => m >= 2);
  return { straight, ot, dt, other: Math.max(0, s.gross - straight - ot - dt) };
}
