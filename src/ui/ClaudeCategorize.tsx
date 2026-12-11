import { useState } from 'react';
import { categorizeWithClaude, NeedsConfirm, type CategorySuggestion } from '../data/aiApi';
import CostConfirm from './CostConfirm';
import { useUserData } from '../data/userData';
import { settled } from '../data/store';
import { assignCategory, categoryList, categoryOf, hasKeyword, type BankTxn } from '../engine/bank';
import { merchantGroups, usableKeyword } from '../engine/claudeData';

interface Row extends CategorySuggestion {
  /** How many transactions it changes. */
  changes: number;
  matches: number;
  isNew: boolean;
  on: boolean;
}

/** "Sort with Claude": Claude suggests a keyword rule per merchant (and maybe new categories); you pick which to keep. */
export default function ClaudeCategorize({ txns, onDone }: { txns: BankTxn[]; onDone: (message: string) => void }) {
  const { bankPrefs, saveBankPrefs } = useUserData();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<NeedsConfirm | null>(null);

  const run = async (confirmed = false) => {
    setBusy(true);
    setError('');
    setConfirm(null);
    try {
      const known = categoryList(bankPrefs);
      const res = await categorizeWithClaude(known, merchantGroups(txns, bankPrefs), confirmed);
      const seen = new Set<string>();
      const out: Row[] = [];
      for (const s of res.suggestions) {
        const keyword = usableKeyword(s.keyword, txns);
        const category = s.category.trim();
        if (!keyword || !category || seen.has(keyword)) continue;
        seen.add(keyword);
        const hits = txns.filter((t) => hasKeyword(t.description, keyword));
        const changes = hits.filter((t) => categoryOf(t, bankPrefs).category !== category).length;
        if (!changes) continue;
        out.push({ ...s, keyword, category, changes, matches: hits.length, isNew: !known.includes(category), on: true });
      }
      setRows(out);
    } catch (e) {
      if (e instanceof NeedsConfirm) setConfirm(e);
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!rows) return;
    const picked = rows.filter((r) => r.on);
    let choices = { byTxn: bankPrefs.byTxn, rules: bankPrefs.rules, custom: bankPrefs.custom };
    for (const r of picked) choices = assignCategory(choices, [], r.category, r.keyword, txns);
    setBusy(true);
    try {
      await settled(saveBankPrefs(choices), () => setError("Those rules didn't save. Check your connection and try again."));
      const n = picked.reduce((s, r) => s + r.changes, 0);
      onDone(`Saved ${picked.length} rule${picked.length === 1 ? '' : 's'} from Claude · ${n} transaction${n === 1 ? '' : 's'} recategorized.`);
      setRows(null);
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!rows) {
    return (
      <div className="claude-sort">
        <button type="button" className="ghost" disabled={busy || !txns.length || !!confirm} onClick={() => run()}>
          {busy ? 'Claude is sorting…' : '✦ Sort with Claude'}
        </button>
        {!busy && <span className="muted small"> Suggests a category per merchant, and new categories where none fit. You choose what to keep.</span>}
        {confirm && <CostConfirm need={confirm} onContinue={() => run(true)} onCancel={() => setConfirm(null)} />}
        {error && <p className="warn">{error}</p>}
      </div>
    );
  }

  const on = rows.filter((r) => r.on);
  return (
    <div className="claude-review">
      <h3>Claude's suggestions</h3>
      {!rows.length ? (
        <p className="muted small">Nothing to change: your categories look right.</p>
      ) : (
        <ul className="suggestions">
          {rows.map((r, i) => (
            <li key={r.keyword}>
              <label className="check">
                <input type="checkbox" checked={r.on} onChange={() => setRows(rows.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} />
                <span>
                  <strong>{r.merchant || r.keyword}</strong> → {r.category}
                  {r.isNew && <span className="chip-tag">new</span>}
                  <span className="muted small">
                    {' '}· "{r.keyword}" · {r.changes} of {r.matches} change{r.why ? ` · ${r.why}` : ''}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="warn">{error}</p>}
      <div className="row-buttons">
        {rows.length > 0 && <button type="button" disabled={busy || !on.length} onClick={apply}>Apply {on.length}</button>}
        <button type="button" className="ghost" disabled={busy} onClick={() => setRows(null)}>{rows.length ? 'Cancel' : 'Close'}</button>
      </div>
    </div>
  );
}
