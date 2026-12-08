import { useRef, useState } from 'react';

const SPAN = 12;

/** The year as a button; tapping it opens a popup of 12 years at a time, with arrows for earlier and later ones. */
export default function YearPicker({ year, current, onPick }: { year: number; current: number; onPick: (y: number) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  // First year shown: the selected year sits in the middle of the grid.
  const [first, setFirst] = useState(year - SPAN / 2 + 1);

  const open = () => {
    setFirst(year - SPAN / 2 + 1);
    ref.current?.showModal();
  };
  const pick = (y: number) => {
    ref.current?.close();
    onPick(y);
  };

  return (
    <>
      <button className="picker-button" onClick={open} aria-haspopup="dialog">{year}</button>
      <dialog ref={ref} className="modal" onClick={(e) => { if (e.target === ref.current) ref.current.close(); }} aria-label="Choose a year">
        <div className="modal-body">
          <div className="modal-head">
            <button className="ghost year-arrow" onClick={() => setFirst(first - SPAN)} aria-label="Earlier years">‹</button>
            <h2>{first} – {first + SPAN - 1}</h2>
            <button className="ghost year-arrow" onClick={() => setFirst(first + SPAN)} aria-label="Later years">›</button>
          </div>
          <div className="year-grid">
            {Array.from({ length: SPAN }, (_, i) => first + i).map((y) => (
              <button
                key={y}
                className={['period-option', y === year && 'selected', y === current && 'current'].filter(Boolean).join(' ')}
                onClick={() => pick(y)}
                aria-current={y === year ? 'true' : undefined}
                aria-label={`${y}${y === current ? ' (this year)' : ''}`}
              >
                {y}
              </button>
            ))}
          </div>
          <div className="modal-foot">
            <button className="ghost" onClick={() => pick(current)}>This year</button>
            <button className="ghost" onClick={() => ref.current?.close()}>Close</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
