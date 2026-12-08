import { useState } from 'react';
import { rateOn, sortRates, type RateChange } from '../engine/rates';
import { trackWrite } from '../data/store';
import { useUserData } from '../data/userData';
import { fmtDate, money } from '../ui/format';
import Fold from '../ui/Fold';

/** Base rate history: a raise takes effect on its date, so past pay periods keep the rate they were paid at. */
export default function SettingsView() {
  const { rates, saveRates, env } = useUserData();
  const [draft, setDraft] = useState<RateChange[]>(rates);
  const [raise, setRaise] = useState({ from: env.today, rate: '' });
  const [message, setMessage] = useState('');
  const sorted = sortRates(draft);
  const dirty = JSON.stringify(sortRates(rates)) !== JSON.stringify(sorted);
  const invalid = sorted.some((r) => !(r.rate > 0)) || new Set(sorted.map((r) => r.from)).size !== sorted.length;

  const save = async () => {
    try {
      const outcome = await trackWrite(saveRates(sorted), (ok) => setMessage(ok ? 'Saved.' : "Couldn't save. Check your connection and try again."));
      setMessage(outcome === 'queued' ? 'Saved on this device — will sync when you are back online.' : 'Saved.');
    } catch (e) {
      console.error(e);
      setMessage("Couldn't save. Check your connection and try again.");
    }
  };

  const addRaise = () => {
    const rate = Number(raise.rate);
    if (!raise.from || !(rate > 0)) return;
    setDraft([...draft.filter((r) => r.from !== raise.from), { from: raise.from, rate }]);
    setRaise({ ...raise, rate: '' });
  };

  const setRate = (from: string, rate: number) => setDraft(draft.map((r) => (r.from === from ? { ...r, rate } : r)));

  return (
    <Fold card title="Base rate" summary={`${money(rateOn(sortRates(rates), env.today))}/hr${dirty ? ' · unsaved changes' : ''}`}>
      <p className="muted">A raise applies from its date on. Earlier days keep the rate they were paid at.</p>
      <table>
        <thead><tr><th>From</th><th>Rate / hr</th><th></th></tr></thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={r.from}>
              <td>{i === 0 ? 'Start' : fmtDate(r.from, true)}</td>
              <td><input type="number" step="0.01" min="0" value={r.rate} onChange={(e) => setRate(r.from, Number(e.target.value))} aria-label={`Rate from ${r.from}`} /></td>
              <td>{i > 0 && <button className="ghost" onClick={() => setDraft(draft.filter((x) => x.from !== r.from))} aria-label="Remove">✕</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Add a raise</h3>
      <div className="row">
        <label>Effective<input type="date" value={raise.from} onChange={(e) => setRaise({ ...raise, from: e.target.value })} /></label>
        <label>New rate<input type="number" step="0.01" min="0" value={raise.rate} placeholder={String(sorted.at(-1)?.rate ?? '')} onChange={(e) => setRaise({ ...raise, rate: e.target.value })} /></label>
        <button className="ghost" onClick={addRaise} disabled={!raise.from || !(Number(raise.rate) > 0)}>Add</button>
      </div>

      {invalid && <p className="warn">Every rate must be more than $0.</p>}
      <div className="row-buttons">
        <button onClick={save} disabled={!dirty || invalid}>Save</button>
        {dirty && <button className="ghost" onClick={() => setDraft(rates)}>Undo changes</button>}
      </div>
      {message && !dirty && <p className="muted status">{message}</p>}
      <p className="muted">Current rate: {money(rateOn(sorted, env.today))}/hr</p>
    </Fold>
  );
}
