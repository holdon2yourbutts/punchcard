import type { Premium } from '../engine/premiums';
import type { CodeTotal } from '../engine/types';
import { money } from './format';

/** Hours and pay by pay code, like payroll's "Totals details" screen. With onPick, each code opens its days. */
export default function TotalsTable({ totals, premiums = [], onPick }: { totals: CodeTotal[]; premiums?: Premium[]; onPick?: (t: CodeTotal) => void }) {
  if (!totals.length && !premiums.length) return <p className="muted">No hours yet.</p>;
  return (
    <table>
      <thead><tr><th>Pay code</th><th>Hrs</th><th>Rate</th><th>Pay</th></tr></thead>
      <tbody>
        {totals.map((t) => (
          <tr key={`${t.code}|${t.multiplier}|${t.kind}`} className={onPick ? `${t.kind} pickable` : t.kind} onClick={onPick && (() => onPick(t))}>
            <td>{onPick ? <button className="code-link" onClick={(e) => { e.stopPropagation(); onPick(t); }}>{t.code}</button> : t.code}</td>
            <td>{t.hours.toFixed(2)}</td>
            <td>{t.kind === 'unpaid' ? '—' : `${t.multiplier}x`}</td>
            <td>{t.kind === 'unpaid' ? 'unpaid' : money(t.pay)}</td>
          </tr>
        ))}
        {premiums.map((p) => (
          <tr key={p.label} className="premium">
            <td colSpan={3}>{p.label}</td>
            <td>{money(p.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
