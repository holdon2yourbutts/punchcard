import { cashFlowMonth, monthAfter, type FlowRow } from '../engine/budget';
import { projectBalance } from '../engine/bank';
import { addDays } from '../engine/dates';
import { firstCheckPeriod, type useMoney } from './useMoney';
import { usePaychecks } from './usePaychecks';
import { useUserData } from './userData';

/**
 * A month's money in and out (`offset` months after this one), with what already cleared at the bank, and for this
 * month the checking balance after each row.
 */
export function useMonthFlow(mp: ReturnType<typeof useMoney>, offset = 0) {
  const { budget } = useUserData();
  const { today, amountOf, bankOn, checking, billMatches, depositMatches } = mp;
  const { paychecks } = usePaychecks(firstCheckPeriod(monthAfter(today, offset)), 2);
  const group = paychecks ? cashFlowMonth(today, paychecks.map(amountOf), budget, offset) : null;

  /** A bill is out of the balance once it cleared, or was ticked. Autopay from the last few days may not have posted yet. */
  const cleared = (r: FlowRow) => !!r.bill && (billMatches.has(r.key) || (r.bill.paid && !(bankOn && r.bill.auto && r.date >= addDays(today, -3))));
  // Cleared bills show what actually went out, not the estimate.
  const rows = (group?.rows ?? [])
    .filter((r) => !(r.bill && r.date < today && billMatches.has(r.key)))
    .map((r) => {
      const mt = r.bill ? billMatches.get(r.key) : undefined;
      return mt ? { ...r, amount: mt.paid, estimate: r.amount } : r;
    });
  const balance = offset === 0 && checking ? projectBalance(checking.balance, rows, today, (r) => depositMatches.has(r.key), cleared) : null;
  /** Paid: ticked, or cleared at the bank. */
  const isPaid = (r: FlowRow) => !!r.bill?.paid || billMatches.has(r.key);
  return { group, rows, balance, isPaid };
}
