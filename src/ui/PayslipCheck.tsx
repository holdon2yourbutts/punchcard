import { useState } from 'react';
import { checkSlip } from '../engine/payslips';
import { trackWrite } from '../data/store';
import { useUserData } from '../data/userData';
import Fold from './Fold';
import { money } from './format';

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${money(Math.abs(n))}`;

/** Enter what the real payslip says for this period, and see how far the app's gross and take-home are from it. */
export default function PayslipCheck({ periodStart, appGross, appNet }: { periodStart: string; appGross: number; appNet: number | null }) {
  const { payslips, savePayslip } = useUserData();
  const saved = payslips[periodStart];
  const [gross, setGross] = useState(saved ? String(saved.gross) : '');
  const [net, setNet] = useState(saved?.net != null ? String(saved.net) : '');
  const [message, setMessage] = useState('');
  const check = saved ? checkSlip(appGross, appNet, saved) : null;
  const dirty = gross !== (saved ? String(saved.gross) : '') || net !== (saved?.net != null ? String(saved.net) : '');
  const valid = Number(gross) > 0 && (net === '' || Number(net) > 0);

  const write = async (slip: { gross: number; net: number | null } | null) => {
    setMessage('');
    try {
      const outcome = await trackWrite(savePayslip(periodStart, slip), (ok) => setMessage(ok ? 'Saved.' : "Couldn't save. Check your connection and try again."));
      setMessage(outcome === 'queued' ? 'Saved on this device — will sync when you are back online.' : slip ? 'Saved.' : 'Removed.');
    } catch (e) {
      console.error(e);
      setMessage("Couldn't save. Check your connection and try again.");
    }
  };

  const summary = !check
    ? "Enter your payslip's gross and net"
    : check.matches
      ? '✓ Matches your payslip'
      : `Gross ${signed(check.gross)} vs payslip${check.net !== null ? ` · net ${signed(check.net)}` : ''}`;

  return (
    <Fold title="Compare with payslip" remember="pay.payslip" summary={summary}>
      <div className="row">
        <label>Payslip gross<input type="number" inputMode="decimal" min="0" step="0.01" value={gross} placeholder="0.00" onChange={(e) => setGross(e.target.value)} /></label>
        <label>Payslip net (optional)<input type="number" inputMode="decimal" min="0" step="0.01" value={net} placeholder="0.00" onChange={(e) => setNet(e.target.value)} /></label>
      </div>
      <div className="row-buttons">
        <button onClick={() => write({ gross: Number(gross), net: net === '' ? null : Number(net) })} disabled={!dirty || !valid}>Save</button>
        {saved && (
          <button className="ghost" onClick={() => { setGross(''); setNet(''); void write(null); }}>Remove</button>
        )}
      </div>
      {message && <p className={message.startsWith("Couldn't") ? 'warn' : 'status saved'}>{message.startsWith("Couldn't") ? message : `✓ ${message}`}</p>}

      {check && saved && (
        <table className="breakdown slipcheck">
          <thead><tr><th></th><th className="num">App</th><th className="num">Payslip</th><th className="num">Off by</th></tr></thead>
          <tbody>
            <tr>
              <td>Gross</td><td className="num">{money(appGross)}</td><td className="num">{money(saved.gross)}</td>
              <td className="num">{Math.abs(check.gross) < 1 ? '✓' : signed(check.gross)}</td>
            </tr>
            {check.net !== null && (
              <tr>
                <td>Take-home</td><td className="num">{money(appNet!)}</td><td className="num">{money(saved.net!)}</td>
                <td className="num">{Math.abs(check.net) < 1 ? '✓' : signed(check.net)}</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {check && !check.matches && (
        <p className="muted small">
          {Math.abs(check.gross) >= 1
            ? `The app's gross is ${check.gross > 0 ? 'higher' : 'lower'}. Compare Totals by pay code with the payslip's hours to find the day: a code paid at a different rate, a missing entry, or a lunch.`
            : 'Gross matches, so the difference is in taxes or deductions: check Settings → Taxes & deductions.'}
        </p>
      )}
    </Fold>
  );
}
