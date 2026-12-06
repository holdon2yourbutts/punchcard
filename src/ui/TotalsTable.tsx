import type { CodeTotal } from '../engine/types';
import { money } from './format';

/** Hours and pay by pay code, like payroll's "Totals details" screen. */
export default function TotalsTable({ totals }: { totals: CodeTotal[] }) {
  if (!totals.length) return <p className="muted">No hours yet.</p>;
  return (
    <table>
      <thead><tr><th>Pay code</th><th>Hrs</th><th>Rate</th><th>Pay</th></tr></thead>
      <tbody>
        {totals.map((t) => (
          <tr key={`${t.code}|${t.multiplier}|${t.kind}`} className={t.kind}>
            <td>{t.code}</td>
            <td>{t.hours.toFixed(2)}</td>
            <td>{t.kind === 'unpaid' ? '—' : `${t.multiplier}x`}</td>
            <td>{t.kind === 'unpaid' ? 'unpaid' : money(t.pay)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
