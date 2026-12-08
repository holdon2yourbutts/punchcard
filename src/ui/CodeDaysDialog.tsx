import { useEffect, useRef } from 'react';
import type { CalculatedDay } from '../engine/period';
import type { CodeTotal } from '../engine/types';
import { fmtDate, money } from './format';
import { href } from './route';

const sameLine = (a: CodeTotal, b: CodeTotal) => a.code === b.code && a.multiplier === b.multiplier && a.kind === b.kind;

/** The days behind one "Totals by pay code" line: date, hours and pay. Closes with ✕, Escape or a tap outside. */
export default function CodeDaysDialog({ line, days, onClose }: { line: CodeTotal | null; days: CalculatedDay[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (line && !d.open) d.showModal();
    if (!line && d.open) d.close();
  }, [line]);

  const rows = line
    ? days.flatMap((d) => d.result.totals.filter((t) => sameLine(t, line)).map((t) => ({ date: d.date, hours: t.hours, pay: t.pay, projected: d.projected })))
    : [];
  const hours = rows.reduce((s, r) => s + r.hours, 0);
  const pay = rows.reduce((s, r) => s + r.pay, 0);
  const unpaid = line?.kind === 'unpaid';

  return (
    <dialog
      ref={ref}
      className="modal"
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) ref.current.close(); }} // a tap on the backdrop
      aria-labelledby="code-days-title"
    >
      {line && (
        <div className="modal-body">
          <div className="modal-head">
            <h2 id="code-days-title">{line.code}{!unpaid && <span className="muted"> · {line.multiplier}x</span>}</h2>
            <button className="ghost" onClick={() => ref.current?.close()} aria-label="Close">✕</button>
          </div>
          <table>
            <thead><tr><th>Date</th><th>Hrs</th><th>{unpaid ? '' : 'Pay'}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.date}>
                  <td>
                    <a href={href({ view: 'day', date: r.date })} onClick={() => ref.current?.close()}>{fmtDate(r.date)}</a>
                    {r.projected && <span className="badge">projected</span>}
                  </td>
                  <td>{r.hours.toFixed(2)}</td>
                  <td>{unpaid ? 'unpaid' : money(r.pay)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="strong"><td>{rows.length} day{rows.length === 1 ? '' : 's'}</td><td>{hours.toFixed(2)}</td><td>{unpaid ? '' : money(pay)}</td></tr>
            </tfoot>
          </table>
        </div>
      )}
    </dialog>
  );
}
