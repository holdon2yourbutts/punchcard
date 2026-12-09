import type { AutoSorted } from '../engine/bank';
import { fmtDate } from './format';

/** What Claude's morning sort saved, with an undo for each rule. */
export default function AutoSortedNote({ sorted, onUndo, onDismiss }: { sorted: AutoSorted; onUndo: (keyword: string) => void; onDismiss: () => void }) {
  return (
    <div className="claude-review">
      <h3>✦ Claude sorted {sorted.items.length} new merchant{sorted.items.length === 1 ? '' : 's'} · {fmtDate(sorted.day)}</h3>
      <ul className="suggestions">
        {sorted.items.map((x) => (
          <li key={x.keyword} className="autosorted">
            <span>
              <strong>{x.merchant || x.keyword}</strong> → {x.category}
              <span className="muted small"> · "{x.keyword}" · {x.count} transaction{x.count === 1 ? '' : 's'}</span>
            </span>
            <button type="button" className="link" onClick={() => onUndo(x.keyword)}>Undo</button>
          </li>
        ))}
      </ul>
      <button type="button" className="ghost" onClick={onDismiss}>Looks good</button>
    </div>
  );
}
