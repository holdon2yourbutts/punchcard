import { useRef, useState } from 'react';
import { daysInMonth, parseDate, ymd } from '../engine/dates';
import { getPayPeriod, type PayPeriod } from '../engine/payPeriod';
import { fmtPeriod } from './format';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The pay period as a button; tapping it opens a popup with a whole year of periods at once (each month's 1st–15th
 * and 16th–end side by side), with arrows to change the year. No scrolling list.
 */
export default function PeriodPicker({ period, current, onPick }: { period: PayPeriod; current: PayPeriod; onPick: (p: PayPeriod) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [year, setYear] = useState(parseDate(period.start)[0]);

  const open = () => {
    setYear(parseDate(period.start)[0]);
    ref.current?.showModal();
  };
  const pick = (p: PayPeriod) => {
    ref.current?.close();
    onPick(p);
  };

  return (
    <>
      <button className="picker-button" onClick={open} aria-haspopup="dialog">
        {fmtPeriod(period)}
      </button>
      <dialog
        ref={ref}
        className="modal"
        onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}
        aria-label="Choose a pay period"
      >
        <div className="modal-body">
          <div className="modal-head">
            <button className="ghost year-arrow" onClick={() => setYear(year - 1)} aria-label="Previous year">‹</button>
            <h2>{year}</h2>
            <button className="ghost year-arrow" onClick={() => setYear(year + 1)} aria-label="Next year">›</button>
          </div>
          <div className="period-grid">
            {MONTHS.map((name, i) => {
              const halves = [getPayPeriod(ymd(year, i + 1, 1)), getPayPeriod(ymd(year, i + 1, 16))];
              return (
                <div className="period-row" key={name}>
                  <span className="period-month">{name}</span>
                  {halves.map((p, h) => (
                    <button
                      key={p.start}
                      className={['period-option', p.start === period.start && 'selected', p.start === current.start && 'current'].filter(Boolean).join(' ')}
                      onClick={() => pick(p)}
                      aria-current={p.start === period.start ? 'true' : undefined}
                      aria-label={`${fmtPeriod(p)}${p.start === current.start ? ' (current period)' : ''}`}
                    >
                      {h === 0 ? '1–15' : `16–${daysInMonth(year, i + 1)}`}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
          <div className="modal-foot">
            <button className="ghost" onClick={() => pick(current)}>Current period</button>
            <button className="ghost" onClick={() => ref.current?.close()}>Close</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
