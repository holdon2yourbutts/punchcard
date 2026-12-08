import { useRef } from 'react';

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A month as clickable text; tapping it opens a popup of the months to choose from,
 * `months` of them starting with this one.
 */
export default function MonthPicker({ label, offset, months, start, onPick }: {
  /** What the button says, e.g. "Rest of December". */
  label: string;
  /** The month shown, as months after this one. */
  offset: number;
  months: number;
  /** This month, as [year, month]. */
  start: [number, number];
  onPick: (offset: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pick = (k: number) => {
    ref.current?.close();
    onPick(k);
  };
  const [sy, sm] = start;

  return (
    <>
      <button className="picker-text" onClick={() => ref.current?.showModal()} aria-haspopup="dialog" aria-label={`${label}: choose a month`}>{label}</button>
      <dialog ref={ref} className="modal" onClick={(e) => { if (e.target === ref.current) ref.current.close(); }} aria-label="Choose a month">
        <div className="modal-body">
          <div className="modal-head"><h2>Coming up</h2></div>
          <div className="year-grid">
            {Array.from({ length: months }, (_, k) => {
              const y = sy + Math.floor((sm - 1 + k) / 12);
              const m = ((sm - 1 + k) % 12) + 1;
              const name = `${SHORT[m - 1]}${y !== sy || (m === 1 && k > 0) ? ` ${y}` : ''}`;
              return (
                <button
                  key={k}
                  className={['period-option', k === offset && 'selected', k === 0 && 'current'].filter(Boolean).join(' ')}
                  onClick={() => pick(k)}
                  aria-current={k === offset ? 'true' : undefined}
                >
                  {name}
                </button>
              );
            })}
          </div>
          <div className="modal-foot">
            <button className="ghost" onClick={() => pick(0)}>This month</button>
            <button className="ghost" onClick={() => ref.current?.close()}>Close</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
