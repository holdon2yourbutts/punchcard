import { useRef, useState } from 'react';
import { NeedsConfirm, readBill, shrinkPhoto, type BillRead } from '../data/aiApi';
import type { Bill } from '../engine/budget';
import { billFromRead } from './billRead';
import CostConfirm from './CostConfirm';
import { fmtDate, money } from './format';

/**
 * Take a picture of a bill that came in the mail: Claude reads who to pay, how much and when, and it's added to the
 * bills on this page (open, to check before saving). The photo itself isn't kept.
 */
export default function BillScan({ today, onRead }: { today: string; onRead: (bill: Bill) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<NeedsConfirm | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [done, setDone] = useState<BillRead | null>(null);

  const send = async (image: string, confirmed = false) => {
    setBusy(true);
    setError('');
    setConfirm(null);
    try {
      const res = await readBill(image, confirmed);
      setPhoto(null);
      if (!res.readable) {
        setError(res.note || "Claude couldn't find an amount due on that photo. Try again with the whole bill flat, in good light.");
        return;
      }
      onRead(billFromRead(res, today));
      setDone(res);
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

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setDone(null);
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

  return (
    <div className="claude-sort bill-scan">
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
      <button type="button" className="ghost" disabled={busy || !!confirm} onClick={() => input.current?.click()}>
        {busy ? 'Claude is reading the bill…' : '📷 Scan a bill from the mail'}
      </button>
      {!busy && !done && <span className="muted small"> A medical bill, registration, a one-off invoice: it's added below for you to check and save.</span>}
      {confirm && photo && <CostConfirm need={confirm} onContinue={() => send(photo, true)} onCancel={() => { setConfirm(null); setPhoto(null); }} />}
      {error && <p className="warn">{error}</p>}
      {done && (
        <p className="small bill-scan-done">
          Added <strong>{done.payee || 'the bill'}</strong>: {money(done.amountDue)}
          {done.dueDate ? `, due ${fmtDate(done.dueDate)}` : ', no due date shown, so it counts as due today. Set the date if you know it'}
          {done.recurring ? '. It looks like a regular bill, so it was set to monthly' : ''}. Check it below, then <strong>Save</strong>.
          {done.minimumDue > 0 && done.minimumDue < done.amountDue && <> A minimum payment of {money(done.minimumDue)} is offered.</>}
          {done.note && <span className="muted"> {done.note}</span>}
        </p>
      )}
    </div>
  );
}
