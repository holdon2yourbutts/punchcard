import { useRef, useState } from 'react';
import { addDays, daysInMonth, parseDate, weekday, ymd } from '../engine/dates';
import { PAY_CODES } from '../engine/payCodes';
import { calculateDates, type CalculatedDay } from '../engine/period';
import { useDays } from '../data/useDays';
import { useUserData } from '../data/userData';
import { fmtDate, money } from './format';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TRADES = new Set(PAY_CODES.filter((c) => c.trade).map((c) => c.code));
/** Shade steps: one blue, light → dark with pay (dark mode reverses toward light). */
const STEPS = 5;

type Tag = { text: string; title: string };

/** One short tag per day, most important first, so the calendar never relies on color alone. */
function tagFor(d: CalculatedDay): Tag | null {
  if (d.unlogged) return { text: '!', title: 'nothing logged' };
  const t = d.result.totals;
  if (t.some((x) => x.kind === 'worked' && x.multiplier > 1)) return { text: 'OT', title: 'overtime' };
  if (d.input.entries.some((e) => TRADES.has(e.code.toUpperCase()))) return { text: 'TR', title: 'shift trade' };
  if (t.some((x) => x.kind === 'nonworked')) return { text: 'PTO', title: 'paid time off' };
  return null;
}

const describe = (d: CalculatedDay) => {
  const pay = d.result.grossPay + d.premiumPay;
  const tag = tagFor(d);
  return [
    fmtDate(d.date, true),
    pay ? money(pay) : d.input.dayType === 'workday' ? 'no pay' : 'day off',
    d.result.paidHours ? `${d.result.paidHours.toFixed(1)} h` : '',
    tag?.title ?? '',
    d.projected ? 'projected' : '',
  ].filter(Boolean).join(' · ');
};

/** The month's days, calculated, shaded by pay. Only mounted while the calendar is open (it listens to that month). */
function MonthGrid({ y, m, selected, today, onPick }: { y: number; m: number; selected: string; today: string; onPick: (d: string) => void }) {
  const { env } = useUserData();
  const first = ymd(y, m, 1);
  const last = ymd(y, m, daysInMonth(y, m));
  const { records } = useDays(addDays(first, -1), last); // the day before, for the 2nd-day-off rule
  const [hover, setHover] = useState<CalculatedDay | null>(null);
  if (!records) return <p className="muted">Loading…</p>;

  const dates = Array.from({ length: daysInMonth(y, m) }, (_, i) => ymd(y, m, i + 1));
  const days = calculateDates(dates, records, env);
  const max = Math.max(...days.map((d) => d.result.grossPay + d.premiumPay), 1);
  const step = (d: CalculatedDay) => {
    const pay = d.result.grossPay + d.premiumPay;
    return pay > 0 ? Math.min(STEPS, Math.max(1, Math.ceil((pay / max) * STEPS))) : 0;
  };
  const lead = weekday(first);
  const total = days.reduce((s, d) => s + d.result.grossPay + d.premiumPay, 0);

  return (
    <>
      <div className="cal-grid" role="grid" aria-label={`${MONTHS[m - 1]} ${y}`} onPointerLeave={() => setHover(null)}>
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w, i) => <span key={i} className="cal-head" aria-hidden>{w}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`pad${i}`} aria-hidden />)}
        {days.map((d) => {
          const tag = tagFor(d);
          const cls = ['cal-day', `s${step(d)}`, d.projected && 'projected', d.date === today && 'today', d.date === selected && 'selected', d.input.dayType !== 'workday' && 'off']
            .filter(Boolean).join(' ');
          return (
            <button key={d.date} className={cls} onClick={() => onPick(d.date)} onPointerEnter={() => setHover(d)} onFocus={() => setHover(d)} aria-label={describe(d)}>
              <span className="cal-num">{parseDate(d.date)[2]}</span>
              {tag && <span className="cal-tag" aria-hidden>{tag.text}</span>}
            </button>
          );
        })}
      </div>
      <p className="timeline-readout small" aria-live="polite">{hover ? describe(hover) : `${MONTHS[m - 1]}: ${money(total)} actual + projected`}</p>
      <div className="viz-legend small">
        <span className="cal-scale" aria-hidden>Less {[1, 2, 3, 4, 5].map((s) => <i key={s} className={`swatch s${s}`} />)} More pay</span>
        <span>OT overtime · TR trade · PTO time off · ! not logged</span>
        <span><i className="swatch cal-projected" aria-hidden />projected</span>
      </div>
    </>
  );
}

/**
 * The Day view's date as a button; tapping it opens a month calendar shaded by what each day paid, with a tag for
 * overtime, trades, time off and days with nothing logged. Tap a day to open it.
 */
export default function DayCalendar({ date, today, onPick }: { date: string; today: string; onPick: (d: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [[y, m], setMonth] = useState(() => parseDate(date).slice(0, 2) as [number, number]);
  const shift = (n: number) => setMonth(([yy, mm]) => (mm + n > 12 ? [yy + 1, 1] : mm + n < 1 ? [yy - 1, 12] : [yy, mm + n]));
  const show = () => {
    setMonth(parseDate(date).slice(0, 2) as [number, number]);
    setOpen(true);
    ref.current?.showModal();
  };
  const pick = (d: string) => {
    ref.current?.close();
    onPick(d);
  };

  return (
    <>
      <button className="picker-button" onClick={show} aria-haspopup="dialog">{fmtDate(date, true)}</button>
      <dialog ref={ref} className="modal" onClose={() => setOpen(false)} onClick={(e) => { if (e.target === ref.current) ref.current.close(); }} aria-label="Choose a day">
        <div className="modal-body">
          <div className="modal-head">
            <button className="ghost year-arrow" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
            <h2>{MONTHS[m - 1]} {y}</h2>
            <button className="ghost year-arrow" onClick={() => shift(1)} aria-label="Next month">›</button>
          </div>
          {open && <MonthGrid y={y} m={m} selected={date} today={today} onPick={pick} />}
          <div className="modal-foot">
            <button className="ghost" onClick={() => pick(today)}>Today</button>
            <button className="ghost" onClick={() => ref.current?.close()}>Close</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
