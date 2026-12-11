import { useState } from 'react';
import { useUserData } from '../data/userData';
import { settled } from '../data/store';
import { categoryList, NOT_SPENDING, type BankTxn } from '../engine/bank';
import { partsValid, RECEIPT_EXTRA_CATEGORIES, type Split } from '../engine/splits';
import { fmtDate, money } from './format';

const NEW = '__new__';
const cents = (n: number) => Math.round(n * 100);

/** Split one charge across categories by hand: amounts must add up to the charge. */
export default function SplitEditor({ txn, split, category, onDone, onCancel }: {
  txn: BankTxn;
  /** Its current split, if any. */
  split?: Split;
  /** Its category now (the first part's starting point). */
  category: string;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const { bankPrefs, saveBankPrefs, saveSplit, deleteSplit } = useUserData();
  const total = -txn.amount;
  const [rows, setRows] = useState<{ category: string; amount: string }[]>(
    split ? split.parts.map((p) => ({ category: p.category, amount: p.amount.toFixed(2) })) : [{ category, amount: total.toFixed(2) }, { category: '', amount: '' }],
  );
  const [extra, setExtra] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** A save that was queued offline and then turned down once back online. */
  const failLater = () => setError("That didn’t save once you were back online. Check it and try again.");

  const categories = [...new Set([...categoryList(bankPrefs).filter((c) => c !== NOT_SPENDING), ...RECEIPT_EXTRA_CATEGORIES, ...extra, ...rows.map((r) => r.category).filter(Boolean)])];
  const parts = rows.filter((r) => r.category || Number(r.amount)).map((r) => ({ category: r.category, amount: Math.round(Number(r.amount) * 100) / 100 }));
  const left = (cents(total) - parts.reduce((s, p) => s + cents(p.amount || 0), 0)) / 100;
  const valid = parts.length >= 2 && partsValid(parts, total);

  const set = (i: number, patch: Partial<{ category: string; amount: string }>) => {
    if (patch.category === NEW) {
      const name = prompt('New category name')?.trim();
      if (!name) return;
      setExtra([...extra, name]);
      patch = { category: name };
    }
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };

  // Typing a part's amount takes it out of the first part, so the total stays put.
  const setAmount = (i: number, amount: string) => {
    if (i === 0 || rows.length < 2) return set(i, { amount });
    const next = rows.map((r, j) => (j === i ? { ...r, amount } : r));
    const rest = next.slice(1).reduce((s, r) => s + cents(Number(r.amount) || 0), 0);
    const first = (cents(total) - rest) / 100;
    if (first >= 0) next[0] = { ...next[0], amount: first.toFixed(2) };
    setRows(next);
  };

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    setError('');
    try {
      await settled(saveSplit({ ...(split ?? {}), txnId: txn.id, date: txn.date, total, description: txn.description, parts, source: split?.source ?? 'manual' }), failLater);
      const known = categoryList(bankPrefs);
      const added = [...new Set(parts.map((p) => p.category))].filter((c) => !known.includes(c));
      if (added.length) await settled(saveBankPrefs({ custom: [...bankPrefs.custom, ...added] }), failLater);
      onDone(`Split ${money(total)}: ${parts.map((p) => `${p.category} ${money(p.amount)}`).join(', ')}.`);
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!split || !confirm('Remove the split? The charge goes back to one category.')) return;
    setBusy(true);
    try {
      await deleteSplit(split.txnId);
      onDone('Split removed.');
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="split-editor">
      <strong>Split {money(total)}</strong>
      <span className="muted small"> · {txn.description.slice(0, 40)} · {fmtDate(txn.date)}</span>
      {split?.items && <p className="muted small">From a receipt ({split.items.length} items). Changing amounts here keeps the item list as it was.</p>}
      {rows.map((r, i) => (
        <div className="row split-row" key={i}>
          <select value={r.category} aria-label={`Part ${i + 1} category`} onChange={(e) => set(i, { category: e.target.value })}>
            <option value="" disabled>Category…</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            <option value={NEW}>New category…</option>
          </select>
          <input type="number" inputMode="decimal" step="0.01" min="0" value={r.amount} placeholder="$" aria-label={`Part ${i + 1} amount`} onChange={(e) => setAmount(i, e.target.value)} />
          {rows.length > 2 && <button type="button" className="ghost" aria-label="Remove part" onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button>}
        </div>
      ))}
      <div className="row-buttons">
        <button type="button" className="ghost" onClick={() => setRows([...rows, { category: '', amount: left > 0 ? left.toFixed(2) : '' }])}>+ Add a part</button>
      </div>
      <p className={`small${left !== 0 ? ' warn' : ' muted'}`}>
        {left === 0 ? 'Adds up to the charge.' : left > 0 ? `${money(left)} left to assign.` : `${money(-left)} over the charge.`}
      </p>
      {error && <p className="warn">{error}</p>}
      <div className="row-buttons">
        <button onClick={save} disabled={busy || !valid}>Save split</button>
        {split && <button className="ghost" onClick={remove} disabled={busy}>Remove split</button>}
        <button className="ghost" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
}
