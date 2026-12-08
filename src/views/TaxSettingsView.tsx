import { useState } from 'react';
import { parseDate } from '../engine/dates';
import { caAllowanceCredit, DEFAULT_TAX_SETTINGS, dependentCredits, paycheckTaxes, type DeductionType, type PaycheckDeduction, type TaxSettings } from '../engine/taxes';
import { trackWrite } from '../data/store';
import { useUserData } from '../data/userData';
import TaxBreakdown from '../ui/TaxBreakdown';
import Fold from '../ui/Fold';
import { money } from '../ui/format';

const newId = () => (crypto.randomUUID?.() ?? String(Date.now())).slice(0, 8);
const n = (v: string) => (v === '' ? 0 : Number(v));
const FEDERAL_STATUS = { single: 'Single', mfj: 'Married filing jointly', hoh: 'Head of household' } as const;
const CA_STATUS = { single: 'Single', married: 'Married (one income)', hoh: 'Head of household' } as const;
const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;

/** W-4, DE 4 and per-paycheck deductions, used to work out take-home pay. */
export default function TaxSettingsView() {
  const { tax, saveTax, env } = useUserData();
  const [draft, setDraft] = useState<TaxSettings>(tax ?? DEFAULT_TAX_SETTINGS);
  const [message, setMessage] = useState('');
  const [testGross, setTestGross] = useState('');
  const [kids, setKids] = useState(0);
  const [others, setOthers] = useState(0);
  const year = parseDate(env.today)[0];
  const suggested = dependentCredits(kids, others, year);
  const dirty = JSON.stringify(draft) !== JSON.stringify(tax);
  const invalid = draft.deductions.some((d) => !d.name.trim() || !(d.amount >= 0));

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
  const dedTotal = draft.deductions.reduce((s, d) => s + d.amount, 0);
  const dedSummary = draft.deductions.length ? `${plural(draft.deductions.length, 'deduction')} · ${money(dedTotal)}/check` : 'None entered';

  const test = Number(testGross) > 0 ? paycheckTaxes(Number(testGross), draft, { year }) : null;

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
      {draft.deductions.map((d) => (
        <div className="row deduction" key={d.id}>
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
          <button className="ghost" onClick={() => setDraft({ ...draft, deductions: draft.deductions.filter((x) => x.id !== d.id) })} aria-label={`Remove ${d.name || 'deduction'}`}>✕</button>
        </div>
      ))}
      <button className="ghost" onClick={() => setDraft({ ...draft, deductions: [...draft.deductions, { id: newId(), name: '', amount: 0, type: 'pretax' }] })}>+ Add deduction</button>
      <div className="row">
        <label>
          Imputed income per check
          <input type="number" inputMode="decimal" min="0" step="0.01" value={draft.imputedIncome || ''} placeholder="0" onChange={(e) => setDraft({ ...draft, imputedIncome: n(e.target.value) })} />
        </label>
      </div>
      <p className="muted small">Imputed income is taxable pay you don't receive, such as group-term life insurance. It's on your payslip.</p>
      </Fold>

      {invalid && <p className="warn">Every deduction needs a name.</p>}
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
