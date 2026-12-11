import { useMemo, useRef, useState } from 'react';
import { NeedsConfirm, readReceipt, shrinkPhoto, type ReceiptRead } from '../data/aiApi';
import { useUserData } from '../data/userData';
import { settled } from '../data/store';
import { categoryList, NOT_SPENDING, type BankTxn } from '../engine/bank';
import { dayDiff } from '../engine/dates';
import { monthsOld } from '../engine/household';
import {
  applyItemRules, itemKey, partsFromItems, receiptCandidates, resolveSplits, RECEIPT_EXTRA_CATEGORIES, sameTotal, WAIT_DAYS,
  type LooseReceipt, type ReceiptItem,
} from '../engine/splits';
import CostConfirm from './CostConfirm';
import { fmtDate, money } from './format';
import { ownTransactions } from '../data/sharing';

/** Children under 6 (or on the way): Claude leans toward "Baby & kids" for kids' items. */
const YOUNG_MONTHS = 72;

/** Where the receipt goes: onto a bank charge, waiting for its charge, or paid outside the tracked accounts. */
type How = 'charge' | 'wait' | 'cash' | 'other';

const newId = () => (crypto.randomUUID?.() ?? String(Date.now() + Math.random())).replace(/-/g, '').slice(0, 16);

/**
 * "Scan a receipt": a photo (or a screenshot of an online order) goes to Claude, which lists the items with
 * categories. You check them, then put the receipt on its bank charge (picked for you when the total matches), keep it
 * waiting for the charge to post, or save it as paid with cash or another account. Items you move to another category
 * are remembered for next time. The photo isn't kept.
 *
 * With `existing`, it opens a saved receipt (waiting or paid another way) to change instead of scanning.
 */
export default function ReceiptScan({ onDone, existing, onClose }: { onDone: (message: string) => void; existing?: LooseReceipt; onClose?: () => void }) {
  const { bank, bankPrefs, saveBankPrefs, splits, saveSplit, receipts, saveReceipt, deleteReceipt, budget, env } = useUserData();
  const input = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<NeedsConfirm | null>(null);
  const [read, setRead] = useState<ReceiptRead | null>(
    existing ? { readable: true, store: existing.store, date: existing.date, total: existing.total, items: existing.items, note: '' } : null,
  );
  /** Claude's categories, to tell which ones you changed. */
  const [original, setOriginal] = useState<ReceiptItem[]>(existing?.items ?? []);
  const [items, setItems] = useState<ReceiptItem[]>(existing?.items ?? []);
  const [txnId, setTxnId] = useState('');
  const [how, setHow] = useState<How>(existing ? (existing.status === 'waiting' ? 'wait' : existing.status) : 'charge');
  const [paidWith, setPaidWith] = useState(existing?.paidWith ?? '');

  // Only this person's own charges: the other's are theirs to split.
  const txns = useMemo(() => ownTransactions(bank), [bank]);
  const resolved = useMemo(() => resolveSplits(txns, splits), [txns, splits]);
  const youngKids = (budget.household?.kids ?? []).some((k) => monthsOld(k.birthday, env.today) < YOUNG_MONTHS);
  const categories = [...new Set([...categoryList(bankPrefs).filter((c) => c !== NOT_SPENDING), ...RECEIPT_EXTRA_CATEGORIES, ...items.map((i) => i.category)])];
  const otherNames = [...new Set(receipts.filter((r) => r.status === 'other' && r.paidWith).map((r) => r.paidWith!))];

  const reset = () => {
    setRead(null);
    setItems([]);
    setOriginal([]);
    setTxnId('');
    setHow('charge');
    setPaidWith('');
    setPhoto(null);
    setConfirm(null);
    onClose?.();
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
      // Only purchases: discount, coupon and credit lines aren't categorized.
      const its = applyItemRules(res.items.filter((i) => i.amount > 0), bankPrefs.itemRules ?? {});
      setRead(res);
      setOriginal(its);
      setItems(its);
      // Picked for you only when the total matches exactly; otherwise it waits for the charge unless you choose.
      const match = receiptCandidates(txns, res, new Set(resolved.keys())).find((t) => sameTotal(t, res.total));
      setTxnId(match?.id ?? '');
      setHow(match ? 'charge' : 'wait');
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
  const exact = likely.filter((t) => sameTotal(t, read.total));
  const close = likely.filter((t) => !sameTotal(t, read.total));
  const near = (t: BankTxn) => (read.date ? Math.abs(dayDiff(read.date, t.date)) <= 14 : dayDiff(t.date, env.today) <= 30);
  const others = txns
    .filter((t) => t.amount < 0 && !likelyIds.has(t.id) && near(t))
    .sort((a, b) => Math.abs(-a.amount - read.total) - Math.abs(-b.amount - read.total))
    .slice(0, 40);
  const txn = how === 'charge' ? txns.find((t) => t.id === txnId) : undefined;
  /** What the split adds up to: the bank charge, or the receipt total when there's no charge. */
  const total = txn ? -txn.amount : read.total;
  const parts = partsFromItems(items, total);
  const replacing = txn ? resolved.get(txn.id) : undefined;
  const label = (t: BankTxn) => `${fmtDate(t.date)} · ${t.description.slice(0, 32)} · ${money(-t.amount)}${resolved.has(t.id) ? ' (split)' : ''}`;
  const canSave = parts.length > 0 && (how !== 'charge' || !!txn) && (how === 'charge' || read.total > 0);

  /** A save that was queued offline and then turned down once back online. */
  const failLater = () => setError("A save from this receipt didn't go through. Check it and save again.");

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setError('');
    try {
      let message: string;
      if (how === 'charge' && txn) {
        await settled(saveSplit({ txnId: txn.id, date: txn.date, total, description: txn.description, parts, source: 'receipt', store: read.store || undefined, items }), failLater);
        if (existing) await settled(deleteReceipt(existing.id), failLater);
        message = `${read.store || 'Receipt'} ${money(total)} split: ${parts.map((p) => `${p.category} ${money(p.amount)}`).join(', ')}.`;
      } else {
        const status: LooseReceipt['status'] = how === 'wait' ? 'waiting' : how === 'cash' ? 'cash' : 'other';
        await settled(saveReceipt({ id: existing?.id ?? newId(), status, store: read.store, date: read.date || env.today, total: read.total, items, paidWith: how === 'other' ? paidWith.trim() || undefined : undefined }), failLater);
        message =
          how === 'wait'
            ? `${read.store || 'Receipt'} ${money(read.total)} is waiting for its charge. It's attached and split as soon as a ${money(read.total)} charge posts.`
            : `${read.store || 'Receipt'} ${money(read.total)} saved as paid with ${how === 'cash' ? 'cash' : paidWith.trim() || 'another account'}: it counts in spending, not in any balance.`;
      }
      // Remember the items you moved, and keep any new category in your list.
      const changed = items.filter((it, i) => it.category !== original[i]?.category);
      const known = categoryList(bankPrefs);
      const added = [...new Set(parts.map((p) => p.category))].filter((c) => !known.includes(c));
      if (changed.length || added.length) {
        await settled(
          saveBankPrefs({
            itemRules: { ...bankPrefs.itemRules, ...Object.fromEntries(changed.map((it) => [itemKey(it.name), it.category])) },
            custom: [...bankPrefs.custom, ...added],
          }),
          failLater,
        );
      }
      onDone(message);
      reset();
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!existing || !confirm_(`Delete the ${existing.store || 'receipt'} receipt? Its items stop counting in spending.`)) return;
    setBusy(true);
    try {
      await deleteReceipt(existing.id);
      onDone('Receipt deleted.');
      reset();
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const choice = (value: How, text: string, hint: string) => (
    <label className="check receipt-how">
      <input type="radio" name="receipt-how" checked={how === value} onChange={() => setHow(value)} />
      <span>
        {text}
        <span className="muted small"> {hint}</span>
      </span>
    </label>
  );

  return (
    <div className="receipt card-inset">
      <h3>{read.store || 'Receipt'}{read.date && ` · ${fmtDate(read.date)}`} · {money(read.total)}</h3>
      {read.note && <p className="warn small">{read.note}</p>}

      {!exact.length && !existing && (
        <p className="warn" role="alert">
          <strong>No matching transaction.</strong> None of your bank charges {read.date ? `from around ${fmtDate(read.date)}` : 'from the last few weeks'} is {money(read.total)}.
          It may not have posted yet, or it was paid another way: choose below.
        </p>
      )}

      <fieldset className="receipt-choices">
        <legend className="small">How was it paid?</legend>
        {choice('charge', 'A charge at my bank', exact.length ? '' : '(pick it: a tip or cash back can change the total)')}
        {how === 'charge' && (
          <select value={txnId} onChange={(e) => setTxnId(e.target.value)} aria-label="Bank charge">
            <option value="">Pick the charge…</option>
            {exact.length > 0 && <optgroup label="Same total">{exact.map((t) => <option key={t.id} value={t.id}>{label(t)}</option>)}</optgroup>}
            {close.length > 0 && <optgroup label="Close, different total">{close.map((t) => <option key={t.id} value={t.id}>{label(t)}</option>)}</optgroup>}
            {others.length > 0 && <optgroup label="Other charges">{others.map((t) => <option key={t.id} value={t.id}>{label(t)}</option>)}</optgroup>}
          </select>
        )}
        {choice('wait', 'Wait for the charge', `(attached automatically when a ${money(read.total)} charge posts within ${WAIT_DAYS} days)`)}
        {choice('cash', 'Paid with cash', '(counts in spending, not in any balance)')}
        {choice('other', 'Paid with another account', '(a card or account the app doesn’t track)')}
        {how === 'other' && (
          <>
            <input list="receipt-paid-with" value={paidWith} placeholder="Which one? e.g. Partner's Visa (optional)" aria-label="Paid with" onChange={(e) => setPaidWith(e.target.value)} />
            <datalist id="receipt-paid-with">{otherNames.map((n) => <option key={n} value={n} />)}</datalist>
            <p className="muted small">
              If that account's bill is paid from an account the app tracks, make sure the payment shows as Not spending on Transactions so it isn't counted twice.
            </p>
          </>
        )}
      </fieldset>

      {txn && Math.abs(total - read.total) >= 0.01 && (
        <p className="muted small">The charge is {money(total)} and the receipt says {money(read.total)}: the parts are scaled to the charge.</p>
      )}
      {replacing && <p className="muted small">This replaces the charge's current split.</p>}

      <table className="receipt-items">
        <thead><tr><th>Item</th><th>Amount</th><th>Category</th></tr></thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i}>
              <td>{it.name}</td>
              <td>{money(it.amount)}</td>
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
        <button onClick={save} disabled={busy || !canSave}>{how === 'charge' ? 'Save split' : how === 'wait' ? 'Save and wait' : 'Save'}</button>
        {existing && <button className="ghost" onClick={remove} disabled={busy}>Delete receipt</button>}
        <button className="ghost" onClick={reset} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
}

const confirm_ = (message: string) => window.confirm(message);
