import { useState } from 'react';
import { trackWrite } from '../data/store';
import { useUserData } from '../data/userData';
import Fold from '../ui/Fold';

/** When paychecks reach the bank. Saved as soon as it's ticked (stored with bills and income, which it affects). */
export default function PaycheckSettingsView() {
  const { budget, saveBudget } = useUserData();
  const [message, setMessage] = useState('');
  const on = !!budget.paycheckDayEarly;

  const toggle = async (paycheckDayEarly: boolean) => {
    setMessage('');
    try {
      const outcome = await trackWrite(saveBudget({ ...budget, paycheckDayEarly }), (ok) => setMessage(ok ? 'Saved.' : "Couldn't save. Check your connection and try again."));
      setMessage(outcome === 'queued' ? 'Saved on this device — will sync when you are back online.' : 'Saved.');
    } catch (e) {
      console.error(e);
      setMessage("Couldn't save. Check your connection and try again.");
    }
  };

  return (
    <Fold card title="Paychecks" summary={on ? 'Deposited a day early' : 'Deposited on payday'}>
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} />
        My bank deposits my paycheck a business day early (not on top of a weekend or holiday move)
      </label>
      <p className="muted small">
        Moves paychecks on Home to the day the money arrives. The Pay and Year screens keep payroll's pay date, which decides the tax year.
      </p>
      {message && <p className={message.startsWith("Couldn't") ? 'warn' : 'status saved'}>{message.startsWith("Couldn't") ? message : `✓ ${message}`}</p>}
    </Fold>
  );
}
