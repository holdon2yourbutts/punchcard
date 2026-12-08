import { useEffect, useRef, useState } from 'react';
import { toMinutes } from '../engine/time';
import type { DayResult, Segment } from '../engine/types';

/** Rate classes, an ordinal blue ramp (validated light and dark); unpaid time is neutral. */
export type RateClass = 'r1' | 'r15' | 'r2' | 'unpaid';
export const rateClass = (s: { multiplier: number; kind: string }): RateClass =>
  s.kind === 'unpaid' ? 'unpaid' : s.multiplier >= 2 ? 'r2' : s.multiplier > 1 ? 'r15' : 'r1';
const CLASS_LABEL: Record<RateClass, string> = { r1: '1x', r15: '1.5x', r2: '2x+', unpaid: 'Unpaid' };

const hrs = (m: number) => (m / 60).toFixed(2);
const clock = (m: number) => `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

interface Placed {
  seg: Segment;
  start: number;
  end: number;
}

/** Segments on one continuous minute line (past midnight keeps counting up). */
function place(segments: Segment[]): Placed[] {
  const out: Placed[] = [];
  let prev = -Infinity;
  for (const seg of segments) {
    if (!seg.start) continue;
    let start = toMinutes(seg.start);
    if (Number.isNaN(start)) continue;
    while (start < prev) start += 1440;
    out.push({ seg, start, end: start + seg.minutes });
    prev = start + seg.minutes;
  }
  return out;
}

/** Clock-hour ticks: every 2, 4 or 6 hours so there are at most ~6. */
function ticks(from: number, to: number): number[] {
  const span = (to - from) / 60;
  const step = (span <= 8 ? 2 : span <= 16 ? 4 : 6) * 60;
  const out: number[] = [];
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) out.push(t);
  return out;
}

const segText = (p: Placed) =>
  `${clock(p.start)}–${clock(p.end)} · ${p.seg.source} · ${p.seg.kind === 'unpaid' ? 'unpaid' : `${p.seg.multiplier}x`} · ${hrs(p.seg.minutes)} h`;

/**
 * The day as one horizontal bar: each stretch of time in its pay code, shaded by rate (1x → 1.5x → 2x+), unpaid time
 * grey, gaps where you were off the clock. Tap or hover a stretch to read it; the table below lists every one.
 */
export default function DayTimeline({ result }: { result: DayResult }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const placed = place(result.segments);
  const flat = result.segments.filter((s) => !s.start);
  if (!placed.length && !flat.length) return null;

  const from = placed.length ? Math.min(...placed.map((p) => p.start)) : 0;
  const to = placed.length ? Math.max(...placed.map((p) => p.end)) : 0;
  const span = Math.max(1, to - from);
  const pct = (m: number) => ((m - from) / span) * 100;
  const classes = [...new Set(result.segments.map(rateClass))].sort((a, b) => ['r1', 'r15', 'r2', 'unpaid'].indexOf(a) - ['r1', 'r15', 'r2', 'unpaid'].indexOf(b));
  const lunches = result.lunches.reduce((n, l) => n + l.count, 0);
  const readout = active !== null && placed[active]
    ? segText(placed[active])
    : `${hrs(result.workedMinutes)} h worked · ${result.paidHours.toFixed(2)} h paid${lunches ? ` after ${lunches} lunch${lunches === 1 ? '' : 'es'}` : ''}`;

  return (
    <div className="timeline">
      {placed.length > 0 && (
        <>
          <div className="timeline-track" ref={trackRef} onPointerLeave={() => setActive(null)}>
            {placed.map((p, i) => {
              const w = ((p.end - p.start) / span) * width;
              const cls = rateClass(p.seg);
              return (
                <button
                  key={i}
                  className={`timeline-seg ${cls}${active === i ? ' active' : ''}`}
                  style={{ left: `${pct(p.start)}%`, width: `max(2px, calc(${((p.end - p.start) / span) * 100}% - 2px))` }}
                  onPointerEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  onClick={() => setActive(active === i ? null : i)}
                  aria-label={segText(p)}
                >
                  {/* Only when it fits with padding; otherwise the readout and table carry it. */}
                  {w >= p.seg.source.length * 8 + 14 && <span>{p.seg.source}</span>}
                </button>
              );
            })}
          </div>
          <div className="timeline-axis" aria-hidden>
            {ticks(from, to).map((t) => (
              // Labels near either end hang inward so they aren't cut off.
              <span key={t} className={pct(t) < 8 ? 'edge-start' : pct(t) > 92 ? 'edge-end' : undefined} style={{ left: `${pct(t)}%` }}>{clock(t)}</span>
            ))}
          </div>
        </>
      )}
      <p className="timeline-readout small" aria-live="polite">{readout}</p>
      {flat.length > 0 && (
        <p className="muted small">
          Plus {flat.map((s) => `${s.source} ${hrs(s.minutes)} h`).join(', ')} logged as hours, with no clock times.
        </p>
      )}
      <div className="viz-legend small" aria-label="Legend">
        {classes.map((c) => (
          <span key={c}><i className={`swatch ${c}`} aria-hidden />{CLASS_LABEL[c]}</span>
        ))}
      </div>
    </div>
  );
}
