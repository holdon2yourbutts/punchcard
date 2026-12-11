import { useState } from 'react';
import { trackWrite } from '../data/store';
import { useUserData } from '../data/userData';
import { ageText, EMPTY_HOUSEHOLD, NOTES_MAX, RELATIONSHIPS, type Household, type Relationship } from '../engine/household';
import Fold from '../ui/Fold';
import { parseDate } from '../engine/dates';

const newId = () => (crypto.randomUUID?.() ?? String(Date.now() + Math.random())).slice(0, 8);

/** Who's in the household: Ask Claude plans around it (emergency fund size, kids' costs as they grow, insurance). */
export default function PersonalInfoView() {
  const { budget, saveBudget, env } = useUserData();
  const saved = budget.household ?? EMPTY_HOUSEHOLD;
  const [draft, setDraft] = useState<Household>(saved);
  const [kid, setKid] = useState({ name: '', birthday: '' });
  const [message, setMessage] = useState('');
  const today = env.today;
  const year = parseDate(today)[0];

  const clean = (h: Household): Household => ({
    ...h,
    notes: h.notes?.trim() ? h.notes.slice(0, NOTES_MAX) : undefined,
    partnerIncome: h.relationship && h.relationship !== 'single' ? h.partnerIncome : undefined,
    partnerMonthly: h.relationship && h.relationship !== 'single' && h.partnerIncome && h.partnerMonthly ? h.partnerMonthly : undefined,
    kids: h.kids.map((k) => ({ ...k, name: k.name.trim() })),
  });
  const dirty = JSON.stringify(clean(saved)) !== JSON.stringify(clean(draft));
  const badYear = draft.birthYear !== undefined && (draft.birthYear < year - 100 || draft.birthYear > year - 14);

  const save = async () => {
    try {
      const outcome = await trackWrite(saveBudget({ ...budget, household: clean(draft) }), (ok) => setMessage(ok ? 'Saved.' : "Couldn't save. Check your connection and try again."));
      setMessage(outcome === 'queued' ? 'Saved on this device — will sync when you are back online.' : 'Saved.');
    } catch (e) {
      console.error(e);
      setMessage("Couldn't save. Check your connection and try again.");
    }
  };

  const addKid = () => {
    if (!kid.birthday) return;
    setDraft({ ...draft, kids: [...draft.kids, { id: newId(), name: kid.name.trim(), birthday: kid.birthday }] });
    setKid({ name: '', birthday: '' });
  };

  const kids = [...draft.kids].sort((a, b) => a.birthday.localeCompare(b.birthday));
  const summary = [
    draft.relationship ? RELATIONSHIPS.find((r) => r.value === draft.relationship)?.label : '',
    draft.kids.length ? `${draft.kids.length} child${draft.kids.length === 1 ? '' : 'ren'}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <Fold card title="Personal info" summary={`${summary || 'Household, kids, ages'}${dirty ? ' · unsaved changes' : ''}`}>
      <p className="muted">
        Ask Claude uses this to give advice that fits your life: a bigger safety net with kids, what costs change as they grow, and when insurance
        matters. All of it is optional, it stays in your account, and you can change it any time.
      </p>

      <div className="row">
        <label>
          Your birth year
          <input type="number" inputMode="numeric" min={year - 100} max={year - 14} value={draft.birthYear ?? ''} placeholder="e.g. 1992"
            onChange={(e) => setDraft({ ...draft, birthYear: e.target.value ? Number(e.target.value) : undefined })} />
        </label>
        <label>
          Relationship
          <select value={draft.relationship ?? ''} onChange={(e) => setDraft({ ...draft, relationship: (e.target.value || undefined) as Relationship | undefined })}>
            <option value="">Prefer not to say</option>
            {RELATIONSHIPS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </label>
      </div>
      {draft.relationship && draft.relationship !== 'single' && (
        <label className="check">
          <input type="checkbox" checked={!!draft.partnerIncome} onChange={(e) => setDraft({ ...draft, partnerIncome: e.target.checked })} />
          My partner has income that isn't in this app
        </label>
      )}
      {draft.relationship && draft.relationship !== 'single' && draft.partnerIncome && (
        <div className="row">
          <label>
            About how much a month (take-home)
            <input type="number" inputMode="decimal" min="0" step="1" value={draft.partnerMonthly ?? ''} placeholder="$ optional"
              onChange={(e) => setDraft({ ...draft, partnerMonthly: Number(e.target.value) > 0 ? Math.round(Number(e.target.value) * 100) / 100 : undefined })} />
          </label>
        </div>
      )}
      {draft.relationship && draft.relationship !== 'single' && draft.partnerIncome && (
        <p className="muted small">
          Claude uses this for household questions (like how much the family can save). The app's own numbers, like Free until payday and the forecast, still
          count only your accounts and pay.
        </p>
      )}

      <h3>Children</h3>
      {kids.length > 0 && (
        <table>
          <thead><tr><th>Name (optional)</th><th>Birthday</th><th></th></tr></thead>
          <tbody>
            {kids.map((k) => (
              <tr key={k.id}>
                <td><input value={k.name} aria-label="Child's name" onChange={(e) => setDraft({ ...draft, kids: draft.kids.map((x) => (x.id === k.id ? { ...x, name: e.target.value } : x)) })} /></td>
                <td>
                  <input type="date" value={k.birthday} aria-label="Birthday" onChange={(e) => e.target.value && setDraft({ ...draft, kids: draft.kids.map((x) => (x.id === k.id ? { ...x, birthday: e.target.value } : x)) })} />
                  <div className="muted small">{ageText(k.birthday, today)}</div>
                </td>
                <td><button className="ghost" aria-label="Remove child" onClick={() => setDraft({ ...draft, kids: draft.kids.filter((x) => x.id !== k.id) })}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="row">
        <label>Name<input value={kid.name} placeholder="Optional" onChange={(e) => setKid({ ...kid, name: e.target.value })} /></label>
        <label>Birthday or due date<input type="date" value={kid.birthday} onChange={(e) => setKid({ ...kid, birthday: e.target.value })} /></label>
        <button className="ghost" onClick={addKid} disabled={!kid.birthday}>Add child</button>
      </div>
      <p className="muted small">Ages update on their own. A due date works for a baby on the way.</p>

      <div className="row">
        <label>
          Others who depend on your income
          <input type="number" inputMode="numeric" min="0" max="20" value={draft.otherDependents ?? ''} placeholder="0"
            onChange={(e) => setDraft({ ...draft, otherDependents: Number(e.target.value) > 0 ? Math.round(Number(e.target.value)) : undefined })} />
        </label>
      </div>

      <label className="block">
        Anything else Claude should know
        <textarea rows={3} maxLength={NOTES_MAX} value={draft.notes ?? ''} placeholder="e.g. Partner works part-time. Saving for a bigger place next year. Daycare starts in August."
          onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
      </label>

      {badYear && <p className="warn">Check the birth year.</p>}
      <div className="row-buttons">
        <button onClick={save} disabled={!dirty || badYear}>Save</button>
        {dirty && <button className="ghost" onClick={() => setDraft(saved)}>Undo changes</button>}
      </div>
      {message && !dirty && <p className="muted status">{message}</p>}
    </Fold>
  );
}
