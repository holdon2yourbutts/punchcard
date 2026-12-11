import { useState } from 'react';
import { useUserData } from '../data/userData';
import { dayDiff } from '../engine/dates';
import { paidWithLabel, WAIT_DAYS } from '../engine/splits';
import { fmtDate, money } from './format';
import ReceiptScan from './ReceiptScan';

/**
 * Saved receipts that aren't on a bank charge: waiting for the charge to post, or paid with cash or another account.
 * Open one to change its categories, attach it to a charge, mark how it was paid, or delete it.
 */
export default function ReceiptsList({ onDone }: { onDone: (message: string) => void }) {
  const { receipts: all, env } = useUserData();
  // This person's own receipts (the other's count in spending but are theirs to edit).
  const receipts = all.filter((r) => !r.partner);
  const [open, setOpen] = useState<string | null>(null);
  if (!receipts.length) return null;
  const waiting = receipts.filter((r) => r.status === 'waiting');
  const paid = receipts.filter((r) => r.status !== 'waiting');
  const editing = receipts.find((r) => r.id === open);

  const row = (r: (typeof receipts)[number]) => {
    const late = r.status === 'waiting' && dayDiff(r.date, env.today) > WAIT_DAYS;
    return (
      <li key={r.id}>
        <button type="button" className="receipt-row" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
          <span className="flow-main">
            <span className="flow-label">{r.store || 'Receipt'}</span>
            <span className={`small${late ? ' warn-text' : ' muted'}`}>
              {fmtDate(r.date)} · {r.status === 'waiting' ? (late ? `no ${money(r.total)} charge yet: attach it, or mark how it was paid` : 'waiting for the charge') : `paid with ${r.status === 'cash' ? 'cash' : paidWithLabel(r)}`}
            </span>
          </span>
          <span className="flow-amount">{money(r.total)}</span>
        </button>
      </li>
    );
  };

  return (
    <div className="receipts-list">
      {waiting.length > 0 && (
        <>
          <h3 className="small">Waiting for a charge</h3>
          <ul className="txnlist">{waiting.map(row)}</ul>
        </>
      )}
      {paid.length > 0 && (
        <details>
          <summary className="small">Paid with cash or another account ({paid.length})</summary>
          <ul className="txnlist">{paid.map(row)}</ul>
        </details>
      )}
      {editing && <ReceiptScan key={editing.id} existing={editing} onDone={(m) => { setOpen(null); onDone(m); }} onClose={() => setOpen(null)} />}
    </div>
  );
}
