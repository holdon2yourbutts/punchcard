import { useState } from 'react';
import { setPaid, setUnpaid, type BillDue } from '../engine/budget';
import { useUserData } from '../data/userData';

/**
 * Buttons to settle a bill whose payment is in doubt:
 * - autopay that never showed up at the bank (`missed`): it went through, or it didn't;
 * - autopay assumed paid with no bank to check (`assumed`): it didn't go through;
 * - overdue (`overdue`): paid, or not paid yet;
 * - marked not paid: paid now, or undo.
 */
export default function BillMarks({ b, missed = false, assumed = false, overdue = false }: { b: BillDue; missed?: boolean; assumed?: boolean; overdue?: boolean }) {
  const { budget, saveBudget, readOnly } = useUserData();
  const [error, setError] = useState('');
  const save = (next: typeof budget) => {
    setError('');
    saveBudget({ bills: next.bills }).catch((e) => {
      console.error(e);
      setError("Couldn't save.");
    });
  };
  const paid = () => save(setPaid(budget, b.bill.id, b.due, true));
  const notPaid = () => save(setUnpaid(budget, b.bill.id, b.due, true));
  const clear = () => save(setUnpaid(budget, b.bill.id, b.due, false));

  if (readOnly) return null;
  let buttons: [string, () => void][] = [];
  if (b.unpaid) buttons = [['Paid now', paid], ['Undo', clear]];
  else if (missed) buttons = [['It went through', paid], ["Didn't go through", notPaid]];
  else if (assumed) buttons = [["Didn't go through", notPaid]];
  else if (overdue) buttons = [['Paid', paid], ['Not paid yet', notPaid]];
  if (!buttons.length) return null;
  return (
    <span className="bill-marks">
      {buttons.map(([label, act]) => (
        <button key={label} type="button" className="link" onClick={act}>
          {label}
        </button>
      ))}
      {error && <span className="warn small">{error}</span>}
    </span>
  );
}
