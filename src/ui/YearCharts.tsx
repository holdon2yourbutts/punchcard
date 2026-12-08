import { useEffect, useRef, useState } from 'react';
import type { Paycheck } from '../engine/period';
import { rateOn, type RateChange } from '../engine/rates';
import { fmtDate, money } from './format';

/** Pay types, bottom to top, in the reference palette's fixed categorical order (validated adjacent, light and dark). */
const TYPES = [
  { key: 'straight', label: 'Straight time', slot: 'c1' },
  { key: 'ot', label: 'Overtime 1.5x', slot: 'c2' },
  { key: 'dt', label: 'Double time 2x+', slot: 'c3' },
  { key: 'other', label: 'Time off & premiums', slot: 'c4' },
] as const;
type TypeKey = (typeof TYPES)[number]['key'];

/** One paycheck's gross split by pay type. Adds up to the gross exactly ("other" takes paid time off and premiums). */
export function payTypes(c: Paycheck): Record<TypeKey, number> {
  const worked = c.summary.totals.filter((t) => t.kind === 'worked');
  const sum = (pred: (m: number) => boolean) => worked.filter((t) => pred(t.multiplier)).reduce((s, t) => s + t.pay, 0);
  const straight = sum((m) => m <= 1);
  const ot = sum((m) => m > 1 && m < 2);
  const dt = sum((m) => m >= 2);
  return { straight, ot, dt, other: Math.max(0, c.summary.gross - straight - ot - dt) };
}

const isProjected = (c: Paycheck) => c.summary.projectedGross > 0;
const MONTH_LETTER = 'JFMAMJJASOND';

/** Round a top value up to a clean axis maximum (1/2/2.5/5 × a power of ten). */
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((n) => n >= v)!;
}
const compact = (v: number) => (v >= 1000 ? `$${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}K` : `$${Math.round(v)}`);

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(340);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** A column per paycheck, stacked by pay type; projected paychecks lighter. Tap a column to read it. */
export function PaycheckColumns({ paychecks }: { paychecks: Paycheck[] }) {
  const [active, setActive] = useState<number | null>(null);
  const rows = paychecks.map((c) => ({ c, types: payTypes(c) }));
  const top = niceMax(Math.max(...paychecks.map((c) => c.summary.gross), 1));
  const gridlines = [0, top / 2, top];
  const shown = active !== null ? rows[active] : null;

  return (
    <div className="colchart">
      <div className="colchart-plot" onPointerLeave={() => setActive(null)}>
        <div className="colchart-grid" aria-hidden>
          {gridlines.map((g) => (
            <span key={g} style={{ bottom: `${(g / top) * 100}%` }}><em>{compact(g)}</em></span>
          ))}
        </div>
        <div className="colchart-cols">
          {rows.map(({ c, types }, i) => (
            <button
              key={c.period.start}
              className={`colchart-col${isProjected(c) ? ' projected' : ''}${active === i ? ' active' : ''}`}
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onClick={() => setActive(active === i ? null : i)}
              aria-label={`${fmtDate(c.payDate)}: ${money(c.summary.gross)}${isProjected(c) ? ' (projected)' : ''}`}
            >
              <span className="colchart-stack" style={{ height: `${(c.summary.gross / top) * 100}%` }}>
                {TYPES.map((t) => types[t.key] > 0 && (
                  <i key={t.key} className={`seg ${t.slot}`} style={{ flexGrow: types[t.key] }} />
                ))}
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="colchart-x" aria-hidden>
        {rows.map(({ c }, i) => {
          const m = Number(c.payDate.slice(5, 7));
          const first = i === 0 || Number(rows[i - 1].c.payDate.slice(5, 7)) !== m;
          return <span key={c.period.start}>{first ? MONTH_LETTER[m - 1] : ''}</span>;
        })}
      </div>
      <p className="timeline-readout small" aria-live="polite">
        {shown
          ? `${fmtDate(shown.c.payDate)}${isProjected(shown.c) ? ' (projected)' : ''} · ${money(shown.c.summary.gross)} — ` +
            TYPES.filter((t) => shown.types[t.key] > 0).map((t) => `${t.label.toLowerCase()} ${money(shown.types[t.key])}`).join(' · ')
          : 'Tap a paycheck to see how it splits. Lighter columns are projected.'}
      </p>
      <div className="viz-legend small">
        {TYPES.map((t) => <span key={t.key}><i className={`swatch ${t.slot}`} aria-hidden />{t.label}</span>)}
      </div>
      <details className="viz-table">
        <summary className="small">Show the numbers</summary>
        <table>
          <thead><tr><th>Pay date</th>{TYPES.map((t) => <th key={t.key}>{t.label}</th>)}<th>Gross</th></tr></thead>
          <tbody>
            {rows.map(({ c, types }) => (
              <tr key={c.period.start}>
                <td>{fmtDate(c.payDate)}{isProjected(c) && <span className="badge">projected</span>}</td>
                {TYPES.map((t) => <td key={t.key}>{money(types[t.key])}</td>)}
                <td>{money(c.summary.gross)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/**
 * Effective hourly rate per paycheck (gross ÷ paid hours) as a line, against your base rate (dashed: a reference,
 * not data). One axis, dollars per hour.
 */
export function EffectiveRate({ paychecks, rates }: { paychecks: Paycheck[]; rates: RateChange[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const pts = paychecks.map((c) => ({
    c,
    eff: c.summary.paidHours > 0 ? c.summary.gross / c.summary.paidHours : null,
    base: rateOn(rates, c.period.end),
  }));
  const vals = pts.flatMap((p) => (p.eff === null ? [p.base] : [p.eff, p.base]));
  const lo = Math.floor(Math.min(...vals) * 0.95);
  const hi = Math.ceil(Math.max(...vals) * 1.05);
  const H = 150, padL = 40, padR = 8, padT = 8, padB = 18;
  const x = (i: number) => padL + (pts.length <= 1 ? 0 : (i / (pts.length - 1)) * (width - padL - padR));
  const y = (v: number) => padT + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - padT - padB);
  const line = (get: (p: (typeof pts)[number]) => number | null) => {
    let d = '';
    let pen = false;
    pts.forEach((p, i) => {
      const v = get(p);
      if (v === null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const ticks = [lo, Math.round((lo + hi) / 2), hi];
  const shown = active !== null ? pts[active] : null;
  const last = [...pts].reverse().find((p) => p.eff !== null && !isProjected(p.c));
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - padL) / Math.max(1, width - padL - padR)) * (pts.length - 1));
    setActive(Math.max(0, Math.min(pts.length - 1, i)));
  };

  return (
    <div className="ratechart" ref={ref}>
      <svg width={width} height={H} onPointerMove={onMove} onPointerLeave={() => setActive(null)} role="img"
        aria-label={`Effective hourly rate by paycheck${last ? `; latest ${money(last.eff!)} an hour against a base of ${money(last.base)}` : ''}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} className="grid" />
            <text x={padL - 6} y={y(t)} className="tick" textAnchor="end" dominantBaseline="middle">${t}</text>
          </g>
        ))}
        <path d={line((p) => p.base)} className="base" />
        {/* Projected paychecks: the same line, lighter, under the solid line of paychecks already worked. */}
        <path d={line((p) => p.eff)} className="eff projected" />
        <path d={line((p) => (isProjected(p.c) ? null : p.eff))} className="eff" />
        {shown && <line x1={x(active!)} x2={x(active!)} y1={padT} y2={H - padB} className="cross" />}
        {shown?.eff != null && <circle cx={x(active!)} cy={y(shown.eff)} r={4} className="dot" />}
        {!shown && last && <circle cx={x(pts.indexOf(last))} cy={y(last.eff!)} r={4} className="dot" />}
      </svg>
      <p className="timeline-readout small" aria-live="polite">
        {shown
          ? `${fmtDate(shown.c.payDate)}${isProjected(shown.c) ? ' (projected)' : ''} · ${shown.eff === null ? 'no hours' : `${money(shown.eff)}/hr effective`} · base ${money(shown.base)}/hr`
          : last
            ? `Latest: ${money(last.eff!)}/hr effective against a ${money(last.base)}/hr base (${Math.round((last.eff! / last.base - 1) * 100)}% above).`
            : 'No paid hours yet this year.'}
      </p>
      <div className="viz-legend small">
        <span><i className="swatch line-eff" aria-hidden />Effective rate (gross ÷ paid hours)</span>
        <span><i className="swatch line-base" aria-hidden />Base rate</span>
      </div>
    </div>
  );
}
