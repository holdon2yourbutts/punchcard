import { useState } from 'react';
import { addDays, parseDate } from '../engine/dates';
import { caAllowanceCredit, DEFAULT_TAX_SETTINGS, deductionsOn, dependentCredits, paycheckTaxes, type DeductionType, type PaycheckDeduction, type TaxSettings } from '../engine/taxes';
import { trackWrite } from '../data/store';
import { useUserData } from '../data/userData';
import TaxBreakdown from '../ui/TaxBreakdown';
import Fold from '../ui/Fold';
import { fmtDate, money } from '../ui/format';

const newId = () => (crypto.randomUUID?.() ?? String(Date.now())).slice(0, 8);
const n = (v: string) => (v === '' ? 0 : Number(v));
const FEDERAL_STATUS = { single: 'Single', mfj: 'Married filing jointly', hoh: 'Head of household' } as const;
const CA_STATUS = { single: 'Single', married: 'Married (one income)', hoh: 'Head of household' } as const;
const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;
/** A year from a date, less a day: "good through" for a new amount (benefits usually renew yearly). */
const yearAfter = (date: string) => addDays(`${Number(date.slice(0, 4)) + 1}${date.slice(4)}`, -1);
/** Default good-through for a new deduction: the end of this year (next year's, in December). */
const yearEnd = (today: string) => `${Number(today.slice(0, 4)) + (today.slice(5, 7) === '12' ? 1 : 0)}-12-31`;

/** W-4, DE 4 and per-paycheck deductions, used to work out take-home pay. */
export default function TaxSettingsView() {
  const { tax, saveTax, env } = useUserData();
  const [draft, setDraft] = useState<TaxSettings>(tax ?? DEFAULT_TAX_SETTINGS);
  const [message, setMessage] = useState('');
  const [testGross, setTestGross] = useState('');
  const [kids, setKids] = useState(0);
  const [others, setOthers] = useState(0);
  /** The deduction getting a new amount, and the new amount and its start. */
  const [changing, setChanging] = useState<{ id: string; amount: string; from: string } | null>(null);
  const today = env.today;
  const year = parseDate(env.today)[0];
  const suggested = dependentCredits(kids, others, year);
  const dirty = JSON.stringify(draft) !== JSON.stringify(tax);
  const invalid = draft.deductions.some((d) => !d.name.trim() || !(d.amount >= 0) || (!!d.from && !!d.until && d.until < d.from));

  const setFed = (patch: Partial<TaxSettings['federal']>) => setDraft({ ...draft, federal: { ...draft.federal, ...patch } });
  const setCa = (patch: Partial<TaxSettings['california']>) => setDraft({ ...draft, california: { ...draft.california, ...patch } });
  const setDed = (id: string, patch: Partial<PaycheckDeduction>) => setDraft({ ...draft, deductions: draft.deductions.map((d) => (d.id === id ? { ...d, ...patch } : d)) });

  const on = draft.showTakeHome !== false;

  const save = async (settings = draft) => {
    try {
      const outcome = await trackWrite(saveTax(settings), (ok) => setMessage(ok ? 'Saved.' : "Couldn't save. Check your connection and try again."));
      setMessage(outcome === 'queued' ? 'Saved on this device — will sync when you are back online.' : 'Saved.');
    } catch (e) {
      console.error(e);
      setMessage("Couldn't save. Check your connection and try again.");
    }
  };

  // The switch saves right away, on top of the saved settings, so unsaved edits below aren't saved with it.
  const toggle = (showTakeHome: boolean) => {
    setDraft({ ...draft, showTakeHome });
    void save({ ...(tax ?? DEFAULT_TAX_SETTINGS), showTakeHome });
  };

  const fed = draft.federal;
  const fedSummary = [FEDERAL_STATUS[fed.filingStatus], fed.multipleJobs && 'Step 2', fed.credits > 0 && `${money(fed.credits)} credits`, fed.extra > 0 && `+${money(fed.extra)}/check`]
    .filter(Boolean)
    .join(' · ');
  const ca = draft.california;
  const caSummary = [CA_STATUS[ca.filingStatus], plural(ca.allowances, 'allowance'), ca.extra > 0 && `+${money(ca.extra)}/check`].filter(Boolean).join(' · ');
  // Current (and starting later) vs past amounts: past ones stay saved so the paychecks they were taken from still use them.
  const current = draft.deductions.filter((d) => !d.until || d.until >= today);
  const past = draft.deductions.filter((d) => d.until && d.until < today).sort((a, b) => b.until!.localeCompare(a.until!));
  const inUse = deductionsOn(draft.deductions, today);
  const stale = inUse.filter((d) => d.reviewBy && d.reviewBy < today);
  const dedTotal = inUse.reduce((s, d) => s + d.amount, 0);
  const dedSummary = inUse.length ? `${plural(inUse.length, 'deduction')} · ${money(dedTotal)}/check${stale.length ? ` · ${stale.length} to update` : ''}` : 'None entered';

  /** Close the old amount the day before the new one starts, and add the new one (good through a year). */
  const applyChange = () => {
    if (!changing) return;
    const old = draft.deductions.find((d) => d.id === changing.id);
    const amount = n(changing.amount);
    if (!old || !(amount >= 0) || !changing.from) return;
    const next: PaycheckDeduction = { ...old, id: newId(), amount, from: changing.from, until: old.until && old.until >= changing.from ? old.until : undefined, reviewBy: yearAfter(changing.from) };
    const closed = old.from && old.from >= changing.from ? null : { ...old, until: addDays(changing.from, -1) };
    setDraft({ ...draft, deductions: [...draft.deductions.filter((d) => d.id !== old.id), ...(closed ? [closed] : []), next] });
    setChanging(null);
  };

  const test = Number(testGross) > 0 ? paycheckTaxes(Number(testGross), draft, { year, date: today }) : null;

  return (
    <Fold card title="Taxes & deductions" summary={on ? `Take-home shown · ${dedSummary}${dirty ? ' · unsaved changes' : ''}` : 'Take-home off: gross pay only'}>
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} />
        Show take-home pay (estimate taxes and deductions)
      </label>
      {!on && <p className="muted">Only gross pay is shown. Turn this on to see take-home pay after taxes and deductions.</p>}
      {!on && message && <p className="muted status">{message}</p>}
      {on && (
      <>
      <p className="muted">Used to show take-home pay. Copy these from your W-4, DE 4 and a recent payslip.</p>

      <Fold title="Federal (W-4)" summary={fedSummary}>
      <div className="row">
        <label>
          Filing status (Step 1c)
          <select value={draft.federal.filingStatus} onChange={(e) => setFed({ filingStatus: e.target.value as TaxSettings['federal']['filingStatus'] })}>
            <option value="single">Single or married filing separately</option>
            <option value="mfj">Married filing jointly</option>
            <option value="hoh">Head of household</option>
          </select>
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={draft.federal.multipleJobs} onChange={(e) => setFed({ multipleJobs: e.target.checked })} />
        Step 2 box checked (multiple jobs or spouse works)
      </label>
      <h4>Step 3: dependents (children and other dependents)</h4>
      <p className="muted small">
        ${dependentCredits(1, 0, year).toLocaleString()} per child under 17, ${dependentCredits(0, 1, year).toLocaleString()} per other dependent. Enter the amount on the
        W-4 your employer has: that's what payroll uses. To claim kids for real, give payroll a new W-4.
      </p>
      <div className="row">
        <label>Children under 17<input type="number" inputMode="numeric" min="0" step="1" value={kids || ''} placeholder="0" onChange={(e) => setKids(Math.max(0, Math.floor(n(e.target.value))))} /></label>
        <label>Other dependents<input type="number" inputMode="numeric" min="0" step="1" value={others || ''} placeholder="0" onChange={(e) => setOthers(Math.max(0, Math.floor(n(e.target.value))))} /></label>
        <button className="ghost" disabled={!suggested || suggested === draft.federal.credits} onClick={() => setFed({ credits: suggested })}>
          Use ${suggested.toLocaleString()}
        </button>
      </div>
      <div className="row">
        <label>Step 3 amount ($/yr)<input type="number" inputMode="decimal" min="0" value={draft.federal.credits || ''} placeholder="0" onChange={(e) => setFed({ credits: n(e.target.value) })} /></label>
        <label>4(a) other income ($/yr)<input type="number" inputMode="decimal" min="0" value={draft.federal.otherIncome || ''} placeholder="0" onChange={(e) => setFed({ otherIncome: n(e.target.value) })} /></label>
      </div>
      <div className="row">
        <label>4(b) deductions ($/yr)<input type="number" inputMode="decimal" min="0" value={draft.federal.deductions || ''} placeholder="0" onChange={(e) => setFed({ deductions: n(e.target.value) })} /></label>
        <label>4(c) extra per check<input type="number" inputMode="decimal" min="0" value={draft.federal.extra || ''} placeholder="0" onChange={(e) => setFed({ extra: n(e.target.value) })} /></label>
      </div>
      </Fold>

      <Fold title="California (DE 4)" summary={caSummary}>
      <div className="row">
        <label>
          Filing status
          <select value={draft.california.filingStatus} onChange={(e) => setCa({ filingStatus: e.target.value as TaxSettings['california']['filingStatus'] })}>
            <option value="single">Single, or married with two or more incomes</option>
            <option value="married">Married (one income)</option>
            <option value="hoh">Head of household</option>
          </select>
        </label>
      </div>
      <p className="muted small">
        Allowances usually count 1 for you, 1 for a spouse (married, one income) and 1 for each dependent. Each lowers California withholding
        by ${caAllowanceCredit(year).toFixed(2)} a year. Enter what's on the DE 4 your employer has.
      </p>
      <div className="row">
        <label>Allowances (line 1)<input type="number" inputMode="numeric" min="0" step="1" value={draft.california.allowances || ''} placeholder="0" onChange={(e) => setCa({ allowances: Math.max(0, Math.floor(n(e.target.value))) })} /></label>
        <label>Estimated deduction allowances<input type="number" inputMode="numeric" min="0" step="1" value={draft.california.estimatedDeductionAllowances || ''} placeholder="0" onChange={(e) => setCa({ estimatedDeductionAllowances: Math.max(0, Math.floor(n(e.target.value))) })} /></label>
      </div>
      <div className="row">
        <label>Extra per check (line 2)<input type="number" inputMode="decimal" min="0" value={draft.california.extra || ''} placeholder="0" onChange={(e) => setCa({ extra: n(e.target.value) })} /></label>
      </div>
      </Fold>

      <Fold title="Deductions per paycheck" summary={dedSummary}>
      <p className="muted small">Pre-tax: medical, dental, vision, FSA. Retirement: traditional 401(k). After-tax: life, disability, legal plans.</p>
      <p className="muted small">
        Insurance and benefit costs usually change once a year. Set <strong>Good through</strong> to when the amount may change; after that you'll be
        reminded to update it (it keeps applying until you do). Use <strong>New amount</strong> when it changes: the old amount is kept for the
        paychecks it was taken from.
      </p>
      {current.map((d) => {
        const late = !!d.reviewBy && d.reviewBy < today && (!d.from || d.from <= today);
        return (
          <div className={`deduction-item${late ? ' late' : ''}`} key={d.id}>
            <div className="row deduction">
              <label>Name<input value={d.name} onChange={(e) => setDed(d.id, { name: e.target.value })} /></label>
              <label>Amount<input type="number" inputMode="decimal" min="0" step="0.01" value={d.amount || ''} placeholder="0.00" onChange={(e) => setDed(d.id, { amount: n(e.target.value) })} /></label>
              <label>
                Type
                <select value={d.type} onChange={(e) => setDed(d.id, { type: e.target.value as DeductionType })}>
                  <option value="pretax">Pre-tax</option>
                  <option value="retirement">Retirement</option>
                  <option value="aftertax">After-tax</option>
                </select>
              </label>
              <label>Good through<input type="date" value={d.reviewBy ?? ''} onChange={(e) => setDed(d.id, { reviewBy: e.target.value || undefined })} /></label>
              <label>Ends (optional)<input type="date" value={d.until ?? ''} min={d.from} onChange={(e) => setDed(d.id, { until: e.target.value || undefined })} /></label>
            </div>
            <p className="small deduction-meta">
              {d.from && <span className="muted">{d.from > today ? 'Starts' : 'Since'} {fmtDate(d.from, true)}. </span>}
              {late && <span className="warn-text">Past its good-through date ({fmtDate(d.reviewBy!, true)}): check your payslip and update the amount, or move the date. </span>}
              {!d.reviewBy && <span className="muted">No good-through date: you won't be reminded to check it. </span>}
              <button type="button" className="code-link" onClick={() => setChanging({ id: d.id, amount: String(d.amount || ''), from: today })}>New amount…</button>
              {' · '}
              <button type="button" className="code-link" onClick={() => {
                if (confirm(`Delete ${d.name || 'this deduction'}? Past paychecks lose it too. To stop it from now on, set Ends instead.`)) setDraft({ ...draft, deductions: draft.deductions.filter((x) => x.id !== d.id) });
              }}>Delete</button>
            </p>
            {changing?.id === d.id && (
              <div className="row deduction-change">
                <label>New amount<input type="number" inputMode="decimal" min="0" step="0.01" value={changing.amount} onChange={(e) => setChanging({ ...changing, amount: e.target.value })} /></label>
                <label>Starting with paychecks on<input type="date" value={changing.from} onChange={(e) => setChanging({ ...changing, from: e.target.value })} /></label>
                <button className="ghost" onClick={applyChange} disabled={!changing.from || changing.amount === ''}>Use it</button>
                <button className="ghost" onClick={() => setChanging(null)}>Cancel</button>
              </div>
            )}
          </div>
        );
      })}
      <button className="ghost" onClick={() => setDraft({ ...draft, deductions: [...draft.deductions, { id: newId(), name: '', amount: 0, type: 'pretax', reviewBy: yearEnd(today) }] })}>+ Add deduction</button>
      {past.length > 0 && (
        <Fold title="Past amounts" summary={plural(past.length, 'amount')}>
          <p className="muted small">Kept so paychecks from those dates still work out the same. They don't apply to new paychecks.</p>
          <table>
            <thead><tr><th>Deduction</th><th className="num">Per check</th><th>Dates</th><th></th></tr></thead>
            <tbody>
              {past.map((d) => (
                <tr key={d.id}>
                  <td>{d.name}<div className="muted small">{d.type === 'pretax' ? 'Pre-tax' : d.type === 'retirement' ? 'Retirement' : 'After-tax'}</div></td>
                  <td className="num">{money(d.amount)}</td>
                  <td className="small">{d.from ? fmtDate(d.from, true) : 'Start'} – {fmtDate(d.until!, true)}</td>
                  <td><button className="ghost" aria-label={`Delete ${d.name}`} onClick={() => confirm('Delete this past amount? Paychecks from those dates will be worked out without it.') && setDraft({ ...draft, deductions: draft.deductions.filter((x) => x.id !== d.id) })}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Fold>
      )}
      <div className="row">
        <label>
          Imputed income per check
          <input type="number" inputMode="decimal" min="0" step="0.01" value={draft.imputedIncome || ''} placeholder="0" onChange={(e) => setDraft({ ...draft, imputedIncome: n(e.target.value) })} />
        </label>
      </div>
      <p className="muted small">Imputed income is taxable pay you don't receive, such as group-term life insurance. It's on your payslip.</p>
      </Fold>

      {invalid && <p className="warn">Every deduction needs a name, and an end date after its start.</p>}
      <div className="row-buttons">
        <button onClick={() => save()} disabled={!dirty || invalid}>Save</button>
        {dirty && tax && <button className="ghost" onClick={() => setDraft(tax)}>Undo changes</button>}
      </div>
      {dirty && <p className="muted small">Unsaved changes.</p>}
      {message && !dirty && <p className="muted status">{message}</p>}

      <Fold title="Check against a payslip">
      <p className="muted small">Enter a payslip's gross pay to compare its taxes and net pay with these settings.</p>
      <div className="row">
        <label>Gross pay<input type="number" inputMode="decimal" min="0" step="0.01" value={testGross} placeholder="e.g. 3000.00" onChange={(e) => setTestGross(e.target.value)} /></label>
      </div>
      {test && <TaxBreakdown r={test} />}
      </Fold>
      </>
      )}
    </Fold>
  );
}
