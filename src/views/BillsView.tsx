import { useState } from 'react';
import { FREQUENCIES, monthlyAmount, nextOccurrence, type Bill, type Budget, type Frequency, type Income, type Recurrence, type DateShift } from '../engine/budget';
import { isDate } from '../engine/dates';
import { trackWrite } from '../data/store';
import { useUserData } from '../data/userData';
import { fmtDate, money } from '../ui/format';
import Fold from '../ui/Fold';

const newId = () => (crypto.randomUUID?.() ?? String(Date.now() + Math.random())).slice(0, 8);
const n = (v: string) => (v === '' ? 0 : Number(v));
/**
 * For "unsaved changes": the same fields in the same order, with blanks filled in the way they load back from the
 * server (a missing dayEarly loads as false), so a saved page doesn't still look unsaved. Paid marks are left out:
 * they're ticked on Home and saved right away.
 */
const rec = (r: Recurrence) => ({ frequency: r.frequency, start: r.start, end: r.end ?? null, monthDay: r.monthDay ?? null });
const shape = (b: Budget) =>
  JSON.stringify({
    bills: b.bills.map((x) => ({ id: x.id, name: x.name, amount: x.amount, recurrence: rec(x.recurrence), added: x.added ?? null, autopay: !!x.autopay })),
    incomes: b.incomes.map((x) => ({ id: x.id, name: x.name, amount: x.amount, recurrence: rec(x.recurrence), earlyOnHolidays: x.earlyOnHolidays, dayEarly: !!x.dayEarly })),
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

export default function BillsView() {
  const { budget, saveBudget, env } = useUserData();
  const [draft, setDraft] = useState<Budget>(budget);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  /** Bills and income added since the page opened: they start open, ready to fill in. */
  const [fresh, setFresh] = useState<string[]>([]);
  const today = env.today;
  const dirty = shape(draft) !== shape(budget);
  const failed = message.startsWith("Couldn't");
  const invalid =
    draft.bills.some((b) => !b.name.trim() || !isDate(b.recurrence.start)) || draft.incomes.some((i) => !i.name.trim() || !isDate(i.recurrence.start));

  const setBill = (id: string, patch: Partial<Bill>) => setDraft({ ...draft, bills: draft.bills.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const setIncome = (id: string, patch: Partial<Income>) => setDraft({ ...draft, incomes: draft.incomes.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  const blank = (): Recurrence => ({ frequency: 'monthly', start: today, end: null });

  const save = async () => {
    // Keep paid marks ticked on Home since this page opened.
    // The paycheck deposit option lives in Settings: keep whatever is saved there.
    const next: Budget = { ...draft, paycheckDayEarly: budget.paycheckDayEarly, bills: draft.bills.map((b) => ({ ...b, paid: budget.bills.find((x) => x.id === b.id)?.paid ?? b.paid })) };
    setSaving(true);
    setMessage('');
    try {
      const outcome = await trackWrite(saveBudget(next), (ok) => setMessage(ok ? 'Saved.' : "Couldn't save. Check your connection and try again."));
      setDraft(next);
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
    setDraft({ ...draft, incomes: [...draft.incomes, { id, name: '', amount: 0, recurrence: blank(), earlyOnHolidays: true, dayEarly: false }] });
  };
  const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;

  return (
    <>
      <Fold card title="Bills" summary={`${plural(draft.bills.length, 'bill')} · ≈ ${money(perMonth(draft.bills))} a month`}>
        <p className="muted small">≈ {money(perMonth(draft.bills))} a month. Tick bills off as paid on Home.</p>
        {draft.bills.map((b) => (
          <Fold key={b.id} title={b.name || 'New bill'} summary={`${itemSummary(b.amount, b.recurrence)}${b.autopay ? ' · autopay' : ''}`} open={fresh.includes(b.id)}>
            <div className="row item-fields">
              <RecurrenceFields name={b.name} amount={b.amount} recurrence={b.recurrence} firstLabel="First due" onChange={(p) => setBill(b.id, p)} />
            </div>
            <label className="check">
              <input type="checkbox" checked={!!b.autopay} onChange={(e) => setBill(b.id, { autopay: e.target.checked })} />
              Autopay (counts as paid on its due date)
            </label>
            <div className="item-foot">
              <span className="muted small">{nextLabel(b.recurrence)}</span>
              <button className="ghost" onClick={() => setDraft({ ...draft, bills: draft.bills.filter((x) => x.id !== b.id) })}>Remove</button>
            </div>
          </Fold>
        ))}
        <button className="ghost" onClick={addBill}>+ Add bill</button>
      </Fold>

      <Fold card title="Other income" summary={`${plural(draft.incomes.length, 'income')} · ≈ ${money(perMonth(draft.incomes))} a month`}>
        <p className="muted small">
          Money besides your paychecks, such as VA disability. Enter the amount that arrives. ≈ {money(perMonth(draft.incomes))} a month.
        </p>
        {draft.incomes.map((i) => (
          <Fold key={i.id} title={i.name || 'New income'} summary={itemSummary(i.amount, i.recurrence, i)} open={fresh.includes(i.id)}>
            <div className="row item-fields">
              <RecurrenceFields name={i.name} amount={i.amount} recurrence={i.recurrence} firstLabel="First payment" monthDays onChange={(p) => setIncome(i.id, p)} />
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

      <section className="card">
        {invalid && <p className="warn">Every bill and income needs a name and a date.</p>}
        <div className="row-buttons">
          <button onClick={save} disabled={!dirty || invalid || saving}>{saving ? 'Saving…' : 'Save'}</button>
          {dirty && !saving && <button className="ghost" onClick={() => setDraft(budget)}>Undo changes</button>}
        </div>
        {failed && <p className="warn">{message}</p>}
        {dirty && !saving && !failed && <p className="muted status">Unsaved changes.</p>}
        {message && !failed && !dirty && <p className="status saved">✓ {message}</p>}
      </section>
    </>
  );
}
