import { useState } from 'react';
import { trackWrite } from '../data/store';
import { useUserData } from '../data/userData';
import { DATE_KINDS, HOLIDAYS, nextOccurrence, type DateKind, type HolidayId, type ImportantDate } from '../engine/importantDates';
import { fmtDate } from '../ui/format';
import Fold from '../ui/Fold';

const newId = () => (crypto.randomUUID?.() ?? String(Date.now() + Math.random())).slice(0, 8);
const EMPTY = { name: '', kind: 'birthday' as DateKind, date: '', yearly: true, amount: '' };

/** Birthdays, anniversaries and holidays: Claude suggests saving for them in time, and the chat knows about them. */
export default function ImportantDatesView() {
  const { budget, saveBudget, env } = useUserData();
  const saved = budget.dates ?? [];
  const [draft, setDraft] = useState<ImportantDate[]>(saved);
  const [adding, setAdding] = useState(EMPTY);
  const [message, setMessage] = useState('');
  const today = env.today;

  const sorted = [...draft].sort((a, b) => (nextOccurrence(a, today) ?? '9999').localeCompare(nextOccurrence(b, today) ?? '9999'));
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const unnamed = draft.some((d) => !d.name.trim());
  const missingHolidays = HOLIDAYS.filter((h) => !draft.some((d) => d.holiday === h.id));

  const save = async () => {
    const dates = draft.map((d) => ({ ...d, name: d.name.trim() }));
    try {
      const outcome = await trackWrite(saveBudget({ ...budget, dates }), (ok) => setMessage(ok ? 'Saved.' : "Couldn't save. Check your connection and try again."));
      setMessage(outcome === 'queued' ? 'Saved on this device — will sync when you are back online.' : 'Saved.');
    } catch (e) {
      console.error(e);
      setMessage("Couldn't save. Check your connection and try again.");
    }
  };

  const change = (id: string, patch: Partial<ImportantDate>) => setDraft(draft.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const amountOf = (v: string) => (Number(v) > 0 ? Math.round(Number(v) * 100) / 100 : undefined);

  const add = () => {
    if (!adding.name.trim() || !adding.date) return;
    setDraft([...draft, { id: newId(), name: adding.name.trim(), kind: adding.kind, date: adding.date, yearly: adding.yearly, amount: amountOf(adding.amount) }]);
    setAdding(EMPTY);
  };

  const addHoliday = (id: HolidayId) => {
    const h = HOLIDAYS.find((x) => x.id === id)!;
    setDraft([...draft, { id: newId(), name: h.name, kind: 'holiday', holiday: id, yearly: true }]);
  };

  const next = sorted.map((d) => nextOccurrence(d, today)).find(Boolean);
  return (
    <Fold card title="Important dates" summary={draft.length ? `${draft.length} date${draft.length === 1 ? '' : 's'}${next ? ` · next ${fmtDate(next)}` : ''}${dirty ? ' · unsaved changes' : ''}` : 'Birthdays, anniversaries, holidays'}>
      <p className="muted">
        Birthdays, anniversaries and holidays you spend money on. Ask Claude uses them to suggest saving up early enough to be ready, and can plan around
        them when you chat. Add what you usually spend for better suggestions.
      </p>

      {sorted.length > 0 && (
        <table>
          <thead><tr><th>Name</th><th>Date</th><th>Usually spend</th><th></th></tr></thead>
          <tbody>
            {sorted.map((d) => {
              const on = nextOccurrence(d, today);
              return (
                <tr key={d.id}>
                  <td>
                    <input value={d.name} aria-label="Name" onChange={(e) => change(d.id, { name: e.target.value })} />
                    <div className="muted small">{DATE_KINDS.find((k) => k.value === d.kind)?.label}{d.holiday ? '' : d.yearly ? ' · every year' : ' · once'}</div>
                  </td>
                  <td>
                    {d.holiday ? (
                      <span>{on ? fmtDate(on, true) : '–'}</span>
                    ) : (
                      <>
                        <input type="date" value={d.date ?? ''} aria-label={`Date of ${d.name}`} onChange={(e) => change(d.id, { date: e.target.value })} />
                        {d.yearly && on && on !== d.date && <div className="muted small">Next {fmtDate(on, true)}</div>}
                        {!on && <div className="muted small">Passed</div>}
                      </>
                    )}
                  </td>
                  <td>
                    <input type="number" min="0" step="1" value={d.amount ?? ''} placeholder="$" aria-label={`Usually spend on ${d.name}`} onChange={(e) => change(d.id, { amount: amountOf(e.target.value) })} />
                  </td>
                  <td><button className="ghost" onClick={() => setDraft(draft.filter((x) => x.id !== d.id))} aria-label={`Remove ${d.name}`}>✕</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <h3>Add a date</h3>
      <div className="row">
        <label>Name<input value={adding.name} placeholder="Mom's birthday" onChange={(e) => setAdding({ ...adding, name: e.target.value })} /></label>
        <label>
          Kind
          <select value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value as DateKind, yearly: e.target.value !== 'other' })}>
            {DATE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </label>
        <label>Date<input type="date" value={adding.date} onChange={(e) => setAdding({ ...adding, date: e.target.value })} /></label>
        <label>Usually spend<input type="number" min="0" step="1" value={adding.amount} placeholder="$" onChange={(e) => setAdding({ ...adding, amount: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={adding.yearly} onChange={(e) => setAdding({ ...adding, yearly: e.target.checked })} />Every year</label>
        <button className="ghost" onClick={add} disabled={!adding.name.trim() || !adding.date}>Add</button>
      </div>

      {missingHolidays.length > 0 && (
        <>
          <p className="muted small">Holidays (dates that move, like Thanksgiving, are worked out each year):</p>
          <div className="chips">
            {missingHolidays.map((h) => (
              <button key={h.id} type="button" className="chip" onClick={() => addHoliday(h.id)}>+ {h.name}</button>
            ))}
          </div>
        </>
      )}

      {unnamed && <p className="warn">Every date needs a name.</p>}
      <div className="row-buttons">
        <button onClick={save} disabled={!dirty || unnamed}>Save</button>
        {dirty && <button className="ghost" onClick={() => setDraft(saved)}>Undo changes</button>}
      </div>
      {message && !dirty && <p className="muted status">{message}</p>}
    </Fold>
  );
}
