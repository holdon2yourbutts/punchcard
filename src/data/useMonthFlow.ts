import { billAccount, transferRows } from '../engine/accounts';
import { cashFlowMonth, monthAfter, notSeen, type FlowRow } from '../engine/budget';
import { projectBalance } from '../engine/bank';
import { addDays } from '../engine/dates';
import { firstCheckPeriod, type useMoney } from './useMoney';
import { usePaychecks } from './usePaychecks';
import { useUserData } from './userData';

/**
 * A month's money in and out (`offset` months after this one), with what already cleared at the bank, and for this
 * month the Everyday balance after each row. With a Bills account, its bills don't touch Everyday; the moves to Bills
 * and Savings on paydays do.
 */
export function useMonthFlow(mp: ReturnType<typeof useMoney>, offset = 0) {
  const { budget, bank } = useUserData();
  const { today, amountOf, bankOn, checking, billMatches, depositMatches, transfers, billsAccounts, everyday, transferIds } = mp;
  const { paychecks } = usePaychecks(firstCheckPeriod(monthAfter(today, offset)), 2);
  const group = paychecks ? cashFlowMonth(today, paychecks.map(amountOf), budget, offset) : null;
  const hasBills = billsAccounts.length > 0;

  /** Autopay that should have come out by now, but no charge for it showed up at the bank. */
  const missed = (r: FlowRow) => !!r.bill && bankOn && notSeen(r.bill, billMatches.has(r.key), today);
  /**
   * A bill is out of the balance once it cleared, or was ticked. With the bank connected, autopay counts only once its
   * charge shows up: until then it may still be posting, or it didn't go through.
   */
  const cleared = (r: FlowRow) => !!r.bill && (billMatches.has(r.key) || (r.bill.paid && !(bankOn && r.bill.auto)));
  // Cleared bills show what actually went out, not the estimate.
  const rows = transferRows(
    (group?.rows ?? [])
      .filter((r) => !(r.bill && r.date < today && billMatches.has(r.key)))
      .map((r) => {
        const mt = r.bill ? billMatches.get(r.key) : undefined;
        return mt ? { ...r, amount: mt.paid, estimate: r.amount } : r;
      }),
    transfers,
  );
  /** Paid from the Bills account: not part of the Everyday balance. */
  const fromBills = (r: FlowRow) => !!r.bill && hasBills && billAccount(r.bill.bill, true) === 'bills';
  // A move counts as made once money left an Everyday account for another of theirs around that payday.
  const everydayIds = new Set(everyday.map((a) => a.id));
  const moved = (r: FlowRow) =>
    !!bank?.transactions.some((t) => transferIds.has(t.id) && t.amount < 0 && everydayIds.has(t.account) && t.date >= addDays(r.date, -1) && t.date <= addDays(r.date, 4));
  const balance =
    offset === 0 && checking
      ? projectBalance(checking.balance, rows.filter((r) => !fromBills(r)), today, (r) => (r.kind === 'transfer' ? moved(r) : depositMatches.has(r.key)), cleared)
      : null;
  /** Paid: ticked, autopay that showed up (or has a few days yet), or cleared at the bank. */
  const isPaid = (r: FlowRow) => (!!r.bill?.paid && !missed(r)) || billMatches.has(r.key);
  return { group, rows, balance, isPaid, missed, fromBills };
}
