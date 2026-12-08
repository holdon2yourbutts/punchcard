import { otShare, tradeNetHours } from '../engine/kpis';
import type { Paycheck } from '../engine/period';
import { fmtDate } from './format';

/** A tiny trend line with no axes: earlier paychecks in the de-emphasis grey, the latest marked in the accent. */
function Sparkline({ values, label }: { values: number[]; label: string }) {
  const W = 96, H = 28, pad = 5;
  const lo = Math.min(...values, 0);
  const hi = Math.max(...values, lo + 1e-9);
  const x = (i: number) => pad + (values.length <= 1 ? 0 : (i / (values.length - 1)) * (W - 2 * pad));
  const y = (v: number) => pad + (1 - (v - lo) / (hi - lo || 1)) * (H - 2 * pad);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const last = values.length - 1;
  return (
    <svg className="spark" width={W} height={H} role="img" aria-label={label}>
      {lo < 0 && hi > 0 && <line x1={pad} x2={W - pad} y1={y(0)} y2={y(0)} className="spark-zero" />}
      <path d={d} className="spark-line" />
      {last >= 0 && <circle cx={x(last)} cy={y(values[last])} r={4} className="spark-dot" />}
    </svg>
  );
}

interface Tile {
  label: string;
  value: string;
  delta: string | null;
  values: number[];
  spoken: string;
}

/**
 * Stat tiles for the last paychecks already paid: overtime share of hours and trade net hours, each with its change
 * since the paycheck before and a trend line. Changes are left uncolored: more overtime is more money and more strain.
 */
export default function TrendTiles({ paychecks }: { paychecks: Paycheck[] }) {
  if (paychecks.length < 2) return <p className="muted small">Trends show once a couple of paychecks are logged.</p>;
  const dates = paychecks.map((c) => fmtDate(c.payDate));
  const ot = paychecks.map((c) => otShare(c.summary) * 100);
  const trade = paychecks.map((c) => tradeNetHours(c.summary));
  const n = paychecks.length - 1;
  const pts = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(0)} pts`;
  const hrs = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(1)} h`;

  const tiles: Tile[] = [
    {
      label: 'Overtime share of hours',
      value: `${ot[n].toFixed(0)}%`,
      delta: `${pts(ot[n] - ot[n - 1])} vs last check`,
      values: ot,
      spoken: dates.map((d, i) => `${d}: ${ot[i].toFixed(0)}%`).join(', '),
    },
    {
      label: 'Trade net hours',
      value: hrs(trade[n]).replace('±', ''),
      delta: `${hrs(trade[n] - trade[n - 1])} vs last check`,
      values: trade,
      spoken: dates.map((d, i) => `${d}: ${hrs(trade[i])}`).join(', '),
    },
  ];

  return (
    <div className="tiles">
      {tiles.map((t) => (
        <div className="tile" key={t.label}>
          <span className="tile-label">{t.label}</span>
          <span className="tile-value">{t.value}</span>
          {t.delta && <span className="tile-delta">{t.delta}</span>}
          <Sparkline values={t.values} label={`${t.label}, last ${t.values.length} paychecks: ${t.spoken}`} />
        </div>
      ))}
    </div>
  );
}
