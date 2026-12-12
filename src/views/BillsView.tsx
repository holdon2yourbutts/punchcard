import { useState } from 'react';
import { CHECK_SOURCES, FREQUENCIES, monthlyAmount, nextOccurrence, rebaseBills, type Bill, type Budget, type Frequency, type Income, type Recurrence, type DateShift, type SetAside } from '../engine/budget';
import { isDate } from '../engine/dates';
import { trackWrite } from '../data/store';
import { useUserData } from '../data/userData';
import { fmtDate, money } from '../ui/format';
import BillScan from '../ui/BillScan';
import Fold from '../ui/Fold';
import SaveBar from '../ui/SaveBar';
import { recentActuals } from '../engine/bank';
import { accountRoles, billAccount, setAsideAccount, withRole } from '../engine/accounts';

const newId = () => (crypto.randomUUID?.() ?? String(Date.now() + Math.random())).slice(0, 8);
const n = (v: string) => (v === '' ? 0 : Number(v));
/**
 * For "unsaved changes": the same fields in the same order, with blanks filled in the way they load back from the
 * server (a missing dayEarly loads as false), so a saved page doesn't still look unsaved. Paid marks are left out:
 * they're ticked on Home and saved right away.
 */
const rec = (r: Recurrence) => ({ frequency: r.frequency, start: r.start, end: r.end ?? null, monthDay: r.monthDay ?? null });
const billShape = (x: Bill) => ({ id: x.id, name: x.name, amount: x.amount, recurrence: rec(x.recurrence), added: x.added ?? null, autopay: !!x.autopay, from: x.from ?? null, account: x.account ?? null, paidOff: x.paidOff ?? null, note: x.note ?? null, payees: x.payees ?? [] });

/**
 * Who a bill is paid to: merchant words from the bank charge ("bilt", "flex", "geico"). Any charge with all of one's
 * words pays the bill, whatever the amount, and several add up (rent paid back in installments).
 */
function PayeesField({ payees, onChange }: { payees: string[]; onChange: (payees: string[]) => void }) {
  const [adding, setAdding] = useState('');
  const add = () => {
    const k = adding.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/s+/g, ' ').trim();
    if (k && !payees.includes(k)) onChange([...payees, k]);
    setAdding('');
  };
  return (
    <div className="payees">
      <span className="muted small">Paid to {payees.length ? '' : '(not set: matched by name and amount)'}</span>
      <div className="chips">
        {payees.map((p) => (
          <button key={p} type="button" className="chip on" onClick={() => onChange(payees.filter((x) => x !== p))} aria-label={`Remove ${p}`}>
            {p} ✕
          </button>
        ))}
        <input
          className="payee-input"
          value={adding}
          placeholder="Add: words from the charge"
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())}
          onBlur={add}
        />
      </div>
      <span className="muted small">Any charge with these words pays this bill. Add more than one when it's paid different ways (your account, a rent service).</span>
    </div>
  );
}
const sameBill = (a: Bill, b: Bill) => JSON.stringify(billShape(a)) === JSON.stringify(billShape(b));
const shape = (b: Budget) =>
  JSON.stringify({
    bills: b.bills.map(billShape),
    incomes: b.incomes.map((x) => ({ id: x.id, name: x.name, amount: x.amount, recurrence: rec(x.recurrence), earlyOnHolidays: x.earlyOnHolidays, dayEarly: !!x.dayEarly, person: x.person ?? null })),
    setAsides: (b.setAsides ?? []).map((x) => ({ id: x.id, name: x.name, amount: x.amount, account: x.account ?? null })),
  });

/** Name, amount, how often, first date, end date: shared by bills and income. */
function RecurrenceFields({ name, amount, recurrence, firstLabel, monthDays = false, onChange }: {
  name: string;
  amount: number;
  recurrence: Recurrence;
  firstLabel: string;
  /** Offer "1st of the month" / "last day of the month" for monthly. */
  monthDays?: boolean;
  onChange: (patch: { name?: string; amount?: number; recurrence?: Recurrence }) => void;
}) {
  const setRec = (patch: Partial<Recurrence>) => onChange({ recurrence: { ...recurrence, ...patch } });
  return (
    <>
      <label>Name<input value={name} placeholder="e.g. Rent" onChange={(e) => onChange({ name: e.target.value })} /></label>
      <label>Amount<input type="number" inputMode="decimal" min="0" step="0.01" value={amount || ''} placeholder="0.00" onChange={(e) => onChange({ amount: n(e.target.value) })} /></label>
      <label>
        How often
        <select value={recurrence.frequency} onChange={(e) => setRec({ frequency: e.target.value as Frequency })}>
          {FREQUENCIES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </select>
      </label>
      {monthDays && recurrence.frequency === 'monthly' && (
        <label>
          Day of the month
          <select value={recurrence.monthDay ?? ''} onChange={(e) => setRec({ monthDay: (e.target.value || undefined) as Recurrence['monthDay'] })}>
            <option value="">Same day as the first payment</option>
            <option value="first">1st of every month</option>
            <option value="last">Last day of every month</option>
          </select>
        </label>
      )}
      <label>{recurrence.frequency === 'once' ? 'Date' : recurrence.monthDay && recurrence.frequency === 'monthly' ? 'Starting' : firstLabel}<input type="date" value={recurrence.start} onChange={(e) => setRec({ start: e.target.value })} /></label>
      {recurrence.frequency !== 'once' && (
        <label>Ends (optional)<input type="date" value={recurrence.end ?? ''} min={recurrence.start} onChange={(e) => setRec({ end: e.target.value || null })} /></label>
      )}
    </>
  );
}

/** What the bill actually came to lately (charges that cleared or that you linked), with its average to use as the estimate. */
function Actuals({ bill, onUse }: { bill: Bill; onUse: (amount: number) => void }) {
  const { bank, bankPrefs, env } = useUserData();
  if (!bank) return null;
  const actuals = recentActuals(bill, bank.transactions, bankPrefs.billLinks, env.today);
  if (!actuals.length) {
    return <p className="muted small">No charges found for it in the last 60 days. Link one from Transactions.</p>;
  }
  const avg = Math.round((actuals.reduce((s, a) => s + a.paid, 0) / actuals.length) * 100) / 100;
  return (
    <p className="muted small">
      Actual: {actuals.map((a) => `${money(a.paid)} (${fmtDate(a.due)})`).join(' · ')}
      {Math.abs(avg - bill.amount) >= 0.01 && (
        <>
          {' · '}
          <button className="code-link" onClick={() => onUse(avg)}>Use {actuals.length > 1 ? 'the average, ' : ''}{money(avg)}</button>
        </>
      )}
    </p>
  );
}

export default function BillsView() {
  const { budget, saveBudget, env, bank, bankPrefs, selfUid, peerUid, peerName, uid } = useUserData();
  const accounts = bank && !bank.revoked ? bank.accounts : [];
  const roles = accountRoles(bankPrefs, accounts);
  const hasBills = withRole(roles, accounts, 'bills').length > 0;
  const hasCard = withRole(roles, accounts, 'card').length > 0;
  const hasSavings = withRole(roles, accounts, 'savings').length > 0;
  const [draft, setDraft] = useState<Budget>(budget);
  /** What the draft started from, to tell which bills were edited on this page. */
  const [base, setBase] = useState<Budget>(budget);
  const reset = (b: Budget) => {
    setDraft(b);
    setBase(b);
  };
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  /** Bills and income added since the page opened: they start open, ready to fill in. */
  const [fresh, setFresh] = useState<string[]>([]);
  const today = env.today;
  const dirty = shape(draft) !== shape(base);
  const invalid =
    draft.bills.some((b) => !b.name.trim() || !isDate(b.recurrence.start)) ||
    draft.incomes.some((i) => !i.name.trim() || !isDate(i.recurrence.start)) ||
    (draft.setAsides ?? []).some((x) => !x.name.trim());

  const setBill = (id: string, patch: Partial<Bill>) => setDraft({ ...draft, bills: draft.bills.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const setAsides = draft.setAsides ?? [];
  const setSetAside = (id: string, patch: Partial<SetAside>) => setDraft({ ...draft, setAsides: setAsides.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  const setIncome = (id: string, patch: Partial<Income>) => setDraft({ ...draft, incomes: draft.incomes.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  const blank = (): Recurrence => ({ frequency: 'monthly', start: today, end: null });

  const save = async () => {
    // Only the bills edited here are saved from this page: paid marks made on Home and bills changed on another
    // device since it opened are kept. The paycheck deposit option lives in Settings: keep whatever is saved there.
    const next: Budget = { ...draft, paycheckDayEarly: budget.paycheckDayEarly, bills: rebaseBills(base.bills, draft.bills, budget.bills, sameBill) };
    setSaving(true);
    setMessage('');
    try {
      const outcome = await trackWrite(saveBudget({ bills: next.bills, incomes: next.incomes, setAsides: next.setAsides }),(ok) => setMessage(ok ? 'Saved.' : "Couldn't save. Check your connection and try again."));
      reset(next);
      setMessage(outcome === 'queued' ? 'Saved on this device — will sync when you are back online.' : 'Saved.');
    } catch (e) {
      console.error(e);
      setMessage("Couldn't save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const nextLabel = (r: Recurrence, shift: DateShift = {}) => {
    const o = nextOccurrence(r, today, shift);
    if (!o) return 'No more dates';
    return `Next: ${fmtDate(o.date)}${o.date !== o.due ? ` (for ${fmtDate(o.due)})` : ''}`;
  };
  const perMonth = (xs: { amount: number; recurrence: Recurrence }[]) => xs.reduce((s, x) => s + monthlyAmount(x.amount, x.recurrence.frequency), 0);
  const often = (r: Recurrence) =>
    r.frequency === 'monthly' && r.monthDay ? (r.monthDay === 'first' ? 'Monthly on the 1st' : 'Monthly on the last day') : FREQUENCIES.find((f) => f.value === r.frequency)?.label ?? '';
  const itemSummary = (amount: number, r: Recurrence, shift: DateShift = {}) => `${money(amount)} · ${often(r)} · ${nextLabel(r, shift)}`;
  const addBill = () => {
    const id = newId();
    setFresh([...fresh, id]);
    setDraft({ ...draft, bills: [...draft.bills, { id, name: '', amount: 0, recurrence: blank(), paid: [], added: today }] });
  };
  const addIncome = () => {
    const id = newId();
    setFresh([...fresh, id]);
    setDraft({ ...draft, incomes: [...draft.incomes, { id, name: '', amount: 0, recurrence: blank(), earlyOnHolidays: true, dayEarly: false, person: peerUid ? selfUid : undefined }] });
  };
  /** Whose an income is, when two people share the budget (unset = the household owner's). */
  const people = peerUid ? [{ id: selfUid, label: 'You' }, { id: peerUid, label: peerName || 'Partner' }] : [];
  const whose = (i: Income) => people.find((p) => p.id === (i.person ?? uid))?.label ?? '';
  const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;
  // Paid-off bills stay saved (for history and Ask Claude) but leave the list and the monthly costs.
  const running = draft.bills.filter((b) => !b.paidOff);
  const paidOff = draft.bills.filter((b) => b.paidOff).sort((a, b) => b.paidOff!.localeCompare(a.paidOff!));
  const markPaidOff = (b: Bill) => setBill(b.id, { paidOff: today, recurrence: { ...b.recurrence, end: today } });

  return (
    <>
      <Fold card title="Bills" summary={`${plural(running.length, 'bill')} · ≈ ${money(perMonth(running))} a month`}>
        <p className="muted small">≈ {money(perMonth(running))} a month. Tick bills off as paid on Home.</p>
        {<BillScan
          today={today}
          onRead={(bill) => {
            setFresh([...fresh, bill.id]);
            setDraft({ ...draft, bills: [...draft.bills, bill] });
            setMessage('');
          }}
        />}
        {running.map((b) => (
          <Fold key={b.id} title={b.name || 'New bill'} summary={`${itemSummary(b.amount, b.recurrence)}${b.autopay ? ' · autopay' : ''}`} open={fresh.includes(b.id)}>
            <div className="row item-fields">
              <RecurrenceFields name={b.name} amount={b.amount} recurrence={b.recurrence} firstLabel="First due" onChange={(p) => setBill(b.id, p)} />
            </div>
            <div className="row item-fields">
              <label>
                Paid from
                <select value={b.from ?? ''} onChange={(e) => setBill(b.id, { from: e.target.value || undefined })}>
                  <option value="">Not assigned</option>
                  {CHECK_SOURCES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  {draft.incomes.map((i) => <option key={i.id} value={i.id}>{i.name || 'New income'}{people.length ? ` (${whose(i)})` : ''}</option>)}
                </select>
              </label>
              {(hasBills || hasCard) && (
                <label>
                  Comes out of
                  <select value={billAccount(b, hasBills)} onChange={(e) => setBill(b.id, { account: e.target.value as Bill['account'] })}>
                    {hasBills && <option value="bills">Bills account</option>}
                    <option value="everyday">Everyday account</option>
                    {hasCard && <option value="card">Credit card</option>}
                  </select>
                </label>
              )}
            </div>
            <PayeesField payees={b.payees ?? []} onChange={(payees) => setBill(b.id, { payees: payees.length ? payees : undefined })} />
            <label className="bill-note">
              Note
              <input value={b.note ?? ''} placeholder="What it's for (optional)" maxLength={200} onChange={(e) => setBill(b.id, { note: e.target.value || undefined })} />
            </label>
            <label className="check">
              <input type="checkbox" checked={!!b.autopay} onChange={(e) => setBill(b.id, { autopay: e.target.checked })} />
              Autopay (counts as paid on its due date)
            </label>
            {bank && !bank.revoked && <Actuals bill={b} onUse={(amount) => setBill(b.id, { amount })} />}
            <div className="item-foot">
              <span className="muted small">{nextLabel(b.recurrence)}</span>
              <span className="row-buttons">
                <button className="ghost" onClick={() => markPaidOff(b)} title="No more payments: it leaves your monthly costs but stays in your history">Paid off</button>
                <button className="ghost" onClick={() => setDraft({ ...draft, bills: draft.bills.filter((x) => x.id !== b.id) })}>Remove</button>
              </span>
            </div>
          </Fold>
        ))}
        <button className="ghost" onClick={addBill}>+ Add bill</button>
        {paidOff.length > 0 && (
          <Fold title="Paid off" summary={`${plural(paidOff.length, 'bill')} · ≈ ${money(perMonth(paidOff))} a month freed up`}>
            <p className="muted small">No longer in your monthly costs. The date is the last payment; nothing comes due after it.</p>
            {paidOff.map((b) => (
              <div className="row item-fields" key={b.id}>
                <span className="paid-off-name">
                  {b.name || 'Unnamed bill'}
                  <span className="muted small"> · {money(b.amount)} {often(b.recurrence).toLowerCase()}</span>
                </span>
                <label>
                  Paid off
                  <input type="date" value={b.paidOff} min={b.recurrence.start}
                    onChange={(e) => e.target.value && setBill(b.id, { paidOff: e.target.value, recurrence: { ...b.recurrence, end: e.target.value } })} />
                </label>
                <button className="ghost" onClick={() => setBill(b.id, { paidOff: undefined, recurrence: { ...b.recurrence, end: null } })}>Undo</button>
                <button className="ghost" aria-label={`Remove ${b.name || 'bill'}`} onClick={() => setDraft({ ...draft, bills: draft.bills.filter((x) => x.id !== b.id) })}>✕</button>
              </div>
            ))}
          </Fold>
        )}
      </Fold>

      <Fold card title="Other income" summary={`${plural(draft.incomes.length, 'income')} · ≈ ${money(perMonth(draft.incomes))} a month`}>
        <p className="muted small">
          Money besides your paychecks, such as VA disability. Enter the amount that arrives. ≈ {money(perMonth(draft.incomes))} a month.
        </p>
        {draft.incomes.map((i) => (
          <Fold key={i.id} title={i.name || 'New income'} summary={`${people.length ? `${whose(i)} · ` : ''}${itemSummary(i.amount, i.recurrence, i)}`} open={fresh.includes(i.id)}>
            <div className="row item-fields">
              <RecurrenceFields name={i.name} amount={i.amount} recurrence={i.recurrence} firstLabel="First payment" monthDays onChange={(p) => setIncome(i.id, p)} />
              {people.length > 0 && (
                <label>
                  Whose
                  <select value={i.person ?? uid} onChange={(e) => setIncome(i.id, { person: e.target.value })}>
                    {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </label>
              )}
            </div>
            <label className="check">
              <input type="checkbox" checked={i.earlyOnHolidays} onChange={(e) => setIncome(i.id, { earlyOnHolidays: e.target.checked })} />
              Paid the business day before when it falls on a weekend or holiday
            </label>
            <label className="check">
              <input type="checkbox" checked={!!i.dayEarly} onChange={(e) => setIncome(i.id, { dayEarly: e.target.checked })} />
              My bank deposits it a business day early (not on top of a weekend or holiday move)
            </label>
            <div className="item-foot">
              <span className="muted small">{nextLabel(i.recurrence, i)}</span>
              <button className="ghost" onClick={() => setDraft({ ...draft, incomes: draft.incomes.filter((x) => x.id !== i.id) })}>Remove</button>
            </div>
          </Fold>
        ))}
        <button className="ghost" onClick={addIncome}>+ Add income</button>
      </Fold>

      <Fold card title="Set-asides" summary={`${plural(setAsides.length, 'set-aside')} · ${money(setAsides.reduce((s, x) => s + x.amount, 0))} a month`}>
        <p className="muted small">
          Money you put aside every month before the rest is free: savings, a custodial account, groceries. Home's plan subtracts these
          after bills to show what's left to spend or invest.
        </p>
        {setAsides.map((x) => (
          <div className="row item-fields" key={x.id}>
            <label>Name<input value={x.name} placeholder="e.g. Custodial account" onChange={(e) => setSetAside(x.id, { name: e.target.value })} /></label>
            <label>Per month<input type="number" inputMode="decimal" min="0" step="0.01" value={x.amount || ''} placeholder="0.00" onChange={(e) => setSetAside(x.id, { amount: n(e.target.value) })} /></label>
            {hasSavings && (
              <label>
                Kept in
                <select value={setAsideAccount(x, true)} onChange={(e) => setSetAside(x.id, { account: e.target.value as SetAside['account'] })}>
                  <option value="savings">Savings (moved each payday)</option>
                  <option value="everyday">Everyday</option>
                </select>
              </label>
            )}
            <button className="ghost" onClick={() => setDraft({ ...draft, setAsides: setAsides.filter((s) => s.id !== x.id) })} aria-label={`Remove ${x.name || 'set-aside'}`}>✕</button>
          </div>
        ))}
        <button className="ghost" onClick={() => setDraft({ ...draft, setAsides: [...setAsides, { id: newId(), name: '', amount: 0 }] })}>+ Add set-aside</button>
      </Fold>

      <SaveBar
        dirty={dirty}
        saving={saving}
        message={message}
        problem={invalid && 'Every bill and income needs a name and a date, and every set-aside a name.'}
        onSave={save}
        onUndo={() => reset(budget)}
      />
    </>
  );
}
