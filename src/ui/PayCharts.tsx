import type { Summary } from '../engine/period';
import type { TaxResult } from '../engine/taxes';
import { money } from './format';

/**
 * Where the period stands: a meter filled with pay from days that are done, then (lighter) what the rest of the
 * period is projected to add, with a tick at what working exactly the schedule pays.
 */
export function PacingBar({ s }: { s: Summary }) {
  const max = Math.max(s.gross, s.scheduledGross, 1);
  const at = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  const done = s.projectedGross === 0;
  return (
    <div className="pacing">
      <div
        className="pacing-track"
        role="img"
        aria-label={`Earned ${money(s.actualGross)} so far${s.projectedGross ? `, ${money(s.projectedGross)} more projected` : ''}; scheduled ${money(s.scheduledGross)}`}
      >
        {s.actualGross > 0 && <span className="pacing-fill earned" style={{ left: 0, width: at(s.actualGross) }} />}
        {s.projectedGross > 0 && (
          <span className="pacing-fill projected" style={{ left: `calc(${at(s.actualGross)} + ${s.actualGross > 0 ? 2 : 0}px)`, width: `calc(${at(s.projectedGross)} - ${s.actualGross > 0 ? 2 : 0}px)` }} />
        )}
        {s.scheduledGross > 0 && <span className="pacing-mark" style={{ left: at(s.scheduledGross) }} />}
      </div>
      <div className="viz-legend small">
        <span><i className="swatch earned" aria-hidden />Earned {money(s.actualGross)}</span>
        {!done && <span><i className="swatch projected" aria-hidden />Projected +{money(s.projectedGross)}</span>}
        {s.scheduledGross > 0 && <span><i className="swatch mark" aria-hidden />Scheduled {money(s.scheduledGross)}</span>}
      </div>
    </div>
  );
}

interface Step {
  label: string;
  /** Totals stand on zero; changes float from the running total. */
  kind: 'total' | 'up' | 'down';
  value: number;
}

/** Scheduled pay → the changes this period → gross → taxes and deductions → take-home, as a horizontal waterfall. */
export function PayWaterfall({ s, taxes }: { s: Summary; taxes: TaxResult | null }) {
  const pay = (pred: (m: number) => boolean) => s.totals.filter((t) => t.kind !== 'unpaid' && pred(t.multiplier)).reduce((sum, t) => sum + t.pay, 0);
  const ot = pay((m) => m > 1 && m < 2);
  const dt = pay((m) => m >= 2);
  // Everything else (straight time, paid time off, premiums) against the schedule, so the steps add up exactly.
  const straight = s.gross - ot - dt - s.scheduledGross;

  const steps: Step[] = [{ label: 'Scheduled', kind: 'total', value: s.scheduledGross }];
  const change = (label: string, v: number) => {
    if (Math.abs(v) >= 0.005) steps.push({ label, kind: v > 0 ? 'up' : 'down', value: v });
  };
  change('Straight time vs schedule', straight);
  change('Overtime (1.5x)', ot);
  change('Double time (2x+)', dt);
  steps.push({ label: 'Gross', kind: 'total', value: s.gross });
  if (taxes) {
    change('Taxes', -taxes.totalTaxes);
    change('Deductions', -taxes.totalDeductions);
    steps.push({ label: 'Take-home', kind: 'total', value: taxes.net });
  }

  let running = 0;
  const bars = steps.map((st) => {
    const from = st.kind === 'total' ? 0 : running;
    const to = st.kind === 'total' ? st.value : running + st.value;
    running = to;
    return { ...st, lo: Math.min(from, to), hi: Math.max(from, to) };
  });
  const max = Math.max(...bars.map((b) => b.hi), 1);

  return (
    <table className="waterfall">
      <caption className="sr-only">How this check adds up, from scheduled pay to {taxes ? 'take-home' : 'gross'}</caption>
      <tbody>
        {bars.map((b) => (
          <tr key={b.label} className={`wf-${b.kind}`}>
            <th scope="row">{b.label}</th>
            <td className="wf-plot" aria-hidden>
              <span className={`wf-bar ${b.kind}`} style={{ left: `${(b.lo / max) * 100}%`, width: `max(2px, ${((b.hi - b.lo) / max) * 100}%)` }} />
            </td>
            <td className="num">{b.kind === 'total' ? money(b.value) : `${b.value > 0 ? '+' : '−'}${money(Math.abs(b.value))}`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
