import type { Summary } from '../engine/period';
import { money } from './format';

/** "+$123.00 vs scheduled" / "−$45.00 vs scheduled" / "Same as scheduled". */
export function VsScheduled({ s }: { s: Summary }) {
  const diff = Math.round((s.gross - s.scheduledGross) * 100) / 100;
  if (!s.scheduledGross) return null;
  if (diff === 0) return <span className="muted">Same as scheduled</span>;
  return <span className={diff > 0 ? 'up' : 'down'}>{diff > 0 ? '+' : '−'}{money(Math.abs(diff))} vs scheduled</span>;
}

/** Scheduled / Actual / Projected side by side. */
export function PayBreakdown({ s, labels = ['working your schedule', 'days done', 'days ahead'] }: { s: Summary; labels?: [string, string, string] }) {
  return (
    <div className="stats">
      <div><span className="muted">Scheduled</span><strong>{money(s.scheduledGross)}</strong><span className="muted">{labels[0]}</span></div>
      <div><span className="muted">Actual</span><strong>{money(s.actualGross)}</strong><span className="muted">{labels[1]}</span></div>
      <div><span className="muted">Projected</span><strong>{money(s.projectedGross)}</strong><span className="muted">{labels[2]}</span></div>
    </div>
  );
}
