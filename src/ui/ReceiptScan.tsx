import { useMemo, useRef, useState } from 'react';
import { NeedsConfirm, readReceipt, shrinkPhoto, type ReceiptRead } from '../data/aiApi';
import { useUserData } from '../data/userData';
import { categoryList, NOT_SPENDING, type BankTxn } from '../engine/bank';
import { dayDiff } from '../engine/dates';
import { monthsOld } from '../engine/household';
import { applyItemRules, itemKey, partsFromItems, receiptCandidates, resolveSplits, RECEIPT_EXTRA_CATEGORIES, type ReceiptItem } from '../engine/splits';
import CostConfirm from './CostConfirm';
import { fmtDate, money } from './format';

/** Children under 6 (or on the way): Claude leans toward "Baby & kids" for kids' items. */
const YOUNG_MONTHS = 72;

/**
 * "Scan a receipt": a photo (or a screenshot of an online order) goes to Claude, which lists the items with
 * categories. You check them, pick the bank charge it was (the closest match is picked for you), and the charge is
 * split across those categories. Items you move to another category are remembered for next time. The photo isn't kept.
 */
export default function ReceiptScan({ onDone }: { onDone: (message: string) => void }) {
  const { bank, bankPrefs, saveBankPrefs, splits, saveSplit, budget, env } = useUserData();
  const input = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<NeedsConfirm | null>(null);
  const [read, setRead] = useState<ReceiptRead | null>(null);
  /** Claude's categories, to tell which ones you changed. */
  const [original, setOriginal] = useState<ReceiptItem[]>([]);
  const [items, setItems] = useState<ReceiptItem[]>([]);
  const [txnId, setTxnId] = useState('');

  const txns = useMemo(() => bank?.transactions ?? [], [bank]);
  const resolved = useMemo(() => resolveSplits(txns, splits), [txns, splits]);
  const youngKids = (budget.household?.kids ?? []).some((k) => monthsOld(k.birthday, env.today) < YOUNG_MONTHS);
  const categories = [...new Set([...categoryList(bankPrefs).filter((c) => c !== NOT_SPENDING), ...RECEIPT_EXTRA_CATEGORIES, ...items.map((i) => i.category)])];

  const reset = () => {
    setRead(null);
    setItems([]);
    setOriginal([]);
    setTxnId('');
    setPhoto(null);
    setConfirm(null);
  };

  const send = async (image: string, confirmed = false) => {
    setBusy(true);
    setError('');
    setConfirm(null);
    try {
      const res = await readReceipt(image, { categories: categoryList(bankPrefs).filter((c) => c !== NOT_SPENDING), remembered: bankPrefs.itemRules ?? {}, youngKids }, confirmed);
      if (!res.readable) {
        setError(res.note || "Claude couldn't read items on that photo. Try again with the whole receipt flat, in good light.");
        setPhoto(null);
        return;
      }
      const its = applyItemRules(res.items, bankPrefs.itemRules ?? {});
      setRead(res);
      setOriginal(its);
      setItems(its);
      setTxnId(receiptCandidates(txns, res, new Set(resolved.keys()))[0]?.id ?? '');
      setPhoto(null);
    } catch (e) {
      if (e instanceof NeedsConfirm) setConfirm(e);
      else {
        setError(e instanceof Error ? e.message : String(e));
        setPhoto(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const image = await shrinkPhoto(file);
      setPhoto(image);
      await send(image);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    } finally {
      if (input.current) input.current.value = '';
    }
  };

  if (!bank) return null;

  if (!read) {
    return (
      <div className="claude-sort">
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} />
        <button type="button" className="ghost" disabled={busy || !!confirm} onClick={() => input.current?.click()}>
          {busy ? 'Claude is reading the receipt…' : '📷 Scan a receipt'}
        </button>
        {!busy && <span className="muted small"> Splits a store charge by what you bought (baby items, groceries, household…). Works with screenshots of online orders too.</span>}
        {confirm && photo && <CostConfirm need={confirm} onContinue={() => send(photo, true)} onCancel={reset} />}
        {error && <p className="warn">{error}</p>}
      </div>
    );
  }

  const likely = receiptCandidates(txns, read, new Set([...resolved.keys()].filter((id) => id !== txnId)));
  const likelyIds = new Set(likely.map((t) => t.id));
  const near = (t: BankTxn) => (read.date ? Math.abs(dayDiff(read.date, t.date)) <= 14 : dayDiff(t.date, env.today) <= 30);
  const others = txns
    .filter((t) => t.amount < 0 && !likelyIds.has(t.id) && near(t))
    .sort((a, b) => Math.abs(-a.amount - read.total) - Math.abs(-b.amount - read.total))
    .slice(0, 40);
  const txn = txns.find((t) => t.id === txnId);
  const charge = txn ? -txn.amount : 0;
  const parts = txn ? partsFromItems(items, charge) : [];
  const replacing = txn ? resolved.get(txn.id) : undefined;
  const label = (t: BankTxn) => `${fmtDate(t.date)} · ${t.description.slice(0, 32)} · ${money(-t.amount)}${resolved.has(t.id) ? ' (split)' : ''}`;

  const save = async () => {
    if (!txn || !parts.length) return;
    setBusy(true);
    setError('');
    try {
      await saveSplit({ txnId: txn.id, date: txn.date, total: charge, description: txn.description, parts, source: 'receipt', store: read.store || undefined, items });
      // Remember the items you moved, and keep any new category in your list.
      const changed = items.filter((it, i) => it.category !== original[i]?.category);
      const known = categoryList(bankPrefs);
      const added = [...new Set(parts.map((p) => p.category))].filter((c) => !known.includes(c));
      if (changed.length || added.length) {
        await saveBankPrefs({
          ...bankPrefs,
          itemRules: { ...bankPrefs.itemRules, ...Object.fromEntries(changed.map((it) => [itemKey(it.name), it.category])) },
          custom: [...bankPrefs.custom, ...added],
        });
      }
      onDone(`${read.store || 'Receipt'} ${money(charge)} split: ${parts.map((p) => `${p.category} ${money(p.amount)}`).join(', ')}.`);
      reset();
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="receipt card-inset">
      <h3>{read.store || 'Receipt'}{read.date && ` · ${fmtDate(read.date)}`} · {money(read.total)}</h3>
      {read.note && <p className="warn small">{read.note}</p>}

      <label>
        Bank charge
        <select value={txnId} onChange={(e) => setTxnId(e.target.value)}>
          <option value="">Pick the charge…</option>
          {likely.length > 0 && <optgroup label="Likely">{likely.map((t) => <option key={t.id} value={t.id}>{label(t)}</option>)}</optgroup>}
          {others.length > 0 && <optgroup label="Other charges">{others.map((t) => <option key={t.id} value={t.id}>{label(t)}</option>)}</optgroup>}
        </select>
      </label>
      {!likely.length && <p className="muted small">No charge matches this receipt yet. If it hasn't shown up at the bank, scan it again in a day or two.</p>}
      {txn && Math.abs(charge - read.total) >= 0.01 && (
        <p className="muted small">The charge is {money(charge)} and the receipt says {money(read.total)}: the parts are scaled to the charge.</p>
      )}
      {replacing && <p className="muted small">This replaces the charge's current split.</p>}

      <table className="receipt-items">
        <thead><tr><th>Item</th><th>Amount</th><th>Category</th></tr></thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i}>
              <td>{it.name}</td>
              <td className={it.amount < 0 ? 'up' : ''}>{it.amount < 0 ? '−' : ''}{money(Math.abs(it.amount))}</td>
              <td>
                <select value={it.category} aria-label={`Category for ${it.name}`} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)))}>
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {parts.length > 0 && (
        <p className="small">
          <strong>Split:</strong> {parts.map((p) => `${p.category} ${money(p.amount)}`).join(' · ')}
        </p>
      )}
      <p className="muted small">Items you move to another category are remembered for your next receipt.</p>
      {error && <p className="warn">{error}</p>}
      <div className="row-buttons">
        <button onClick={save} disabled={busy || !txn || !parts.length}>Save split</button>
        <button className="ghost" onClick={reset} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
}
