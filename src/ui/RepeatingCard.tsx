import type { Recurring } from '../engine/recurring';
import { fmtDate, money } from './format';
import Fold from './Fold';

/** Monthly charges at the bank that aren't bills yet, to add as bills or wave off. */
export default function RepeatingCard({ items, dismissed, onAdd, onIgnore, onRestore }: {
  items: Recurring[];
  /** How many you marked not a bill. */
  dismissed: number;
  onAdd: (r: Recurring) => void;
  onIgnore: (r: Recurring) => void;
  onRestore: () => void;
}) {
  if (!items.length && !dismissed) return null;
  return (
    <Fold card title="Repeating charges" summary={items.length ? `${items.length} to review` : 'None new'} open remember="budget.repeating">
      {items.length > 0 ? (
        <>
          <p className="muted small">Charges that come every month at your bank but aren't bills yet. Add one and it's tracked like your other bills: on Coming up, held back from Free until payday, ticked off as it clears.</p>
          <ul className="repeating">
            {items.map((r) => {
              const up = r.change && r.change.to > r.change.from;
              return (
                <li key={r.key}>
                  <div className="repeating-main">
                    <strong>{r.name}</strong> {money(r.amount)}<span className="muted small"> a month</span>
                    <div className="muted small">{r.charges[0].description} · last {fmtDate(r.last)} · next ≈ {fmtDate(r.next)}</div>
                    {r.change && (
                      <div className={`small${up ? ' down' : ''}`}>
                        {up ? 'Went up' : 'Went down'} {money(Math.abs(r.change.to - r.change.from))} from {money(r.change.from)}
                      </div>
                    )}
                  </div>
                  <div className="row-buttons">
                    <button onClick={() => onAdd(r)}>Add as bill</button>
                    <button className="ghost" onClick={() => onIgnore(r)}>Not a bill</button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="muted small">No new repeating charges.</p>
      )}
      {dismissed > 0 && (
        <p className="muted small">
          {dismissed} marked not a bill · <button type="button" className="link" onClick={onRestore}>Show again</button>
        </p>
      )}
    </Fold>
  );
}
