import { useCallback, useEffect, useRef, useState } from 'react';
import { addDays } from '../engine/dates';
import { DEFAULT_LUNCH } from '../engine/defaults';
import { parseLog } from '../engine/parseLog';
import { PAY_CODES } from '../engine/payCodes';
import { getPayPeriod } from '../engine/payPeriod';
import { calculateDates, carryInto } from '../engine/period';
import { DEFAULT_NONWORKED_HOURS, hasTimes } from '../engine/entries';
import { cycleDayLabel } from '../engine/schedule';
import type { DayOverride, DayRecord, DayType, LogEntry, Punch } from '../engine/types';
import { saveDay, trackWrite } from '../data/store';
import { useDays } from '../data/useDays';
import { useUserData } from '../data/userData';
import { fmtDate, hrs, money } from '../ui/format';
import { href, navigate } from '../ui/route';
import TotalsTable from '../ui/TotalsTable';

const blankDay = (): DayRecord => ({ punches: [{ in: '', out: '' }], entries: [] });
const NONWORKED = new Set(PAY_CODES.filter((c) => c.kind === 'nonworked').map((c) => c.code.toUpperCase()));
const isNonworked = (code: string) => NONWORKED.has(code.toUpperCase());

type SaveStatus = 'idle' | 'unsaved' | 'saving' | 'saved' | 'queued' | 'error';
const STATUS_TEXT: Record<SaveStatus, string> = {
  idle: '',
  unsaved: 'Unsaved changes',
  saving: 'Saving…',
  saved: 'Saved',
  queued: 'Saved on this device — will sync when you are back online',
  error: "Couldn't save. Check your connection and try again.",
};
const SAVE_DELAY_MS = 800;
const DAY_TYPE_LABEL: Record<DayType, string> = { workday: 'Workday', dayOff1: '1st day off', dayOff2: '2nd day off' };

export default function DayView({ date: dateParam }: { date?: string }) {
  const { uid, env, rates } = useUserData();
  const date = dateParam ?? env.today;
  const prevDate = addDays(date, -1);

  // Live saved data (on-device copy first, then the server). Your edits live in `edited` and win over it.
  const live = useDays(prevDate, date);
  const [edited, setEdited] = useState<{ date: string; day: DayRecord } | null>(null);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [logText, setLogText] = useState('');
  const [parseErrors, setParseErrors] = useState<string[]>([]);

  const pending = useRef<{ date: string; day: DayRecord } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Write any queued edit now: after the debounce, when leaving the date, and when the page is hidden.
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    setStatus('saving');
    try {
      const outcome = await trackWrite(saveDay(uid, p.date, p.day), (ok) => { if (!pending.current) setStatus(ok ? 'saved' : 'error'); });
      if (!pending.current) setStatus(outcome);
    } catch (e) {
      console.error('saveDay failed', e);
      setStatus('error');
    }
  }, [uid]);

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') void flush(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
      void flush(); // leaving this date (the view is keyed by date) or signing out: save what's pending
    };
  }, [flush]);

  // Show the day as soon as it's known: it's in the on-device copy, or the server has confirmed nothing is saved.
  // Never show a day as blank just because this phone hasn't seen it — typing into that and saving would overwrite
  // what's really saved. After a few seconds with no signal, show the on-device copy anyway and say so.
  const saved = live.records?.get(date) ?? null;
  const ready = !!live.records && (!!saved || live.synced || live.slow);
  const offlineBlank = ready && !saved && !live.synced;
  const day: DayRecord | null = edited?.date === date ? edited.day : ready ? saved ?? blankDay() : null;
  const prevRecord = live.records?.get(prevDate) ?? null;

  const goTo = (d: string) => {
    if (!d || d === date) return;
    setStatus('idle');
    navigate({ view: 'day', date: d });
  };

  const dateBar = (
    <section className="card">
      <div className="pager">
        <button className="ghost" onClick={() => goTo(prevDate)} aria-label="Previous day">‹</button>
        <div className="pager-title">
          {/* Looks like the Pay view's period button; the real date input sits invisibly on top so a tap opens the
              phone's own date picker (showPicker covers desktop browsers, where clicking the text alone wouldn't). */}
          <span className="date-picker">
            <span className="picker-button" aria-hidden>{fmtDate(date, true)}</span>
            <input
              type="date"
              value={date}
              onChange={(e) => e.target.value && goTo(e.target.value)}
              onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* already open, or not allowed */ } }}
              aria-label={`Date: ${fmtDate(date, true)}`}
            />
          </span>
        </div>
        <button className="ghost" onClick={() => goTo(addDays(date, 1))} aria-label="Next day">›</button>
      </div>
      <p className="muted center-text">
        {date === env.today ? 'Today' : <button className="link" onClick={() => goTo(env.today)}>Go to today</button>}
        {' · '}<a href={href({ view: 'pay', period: getPayPeriod(date).start })}>Pay period</a>
      </p>
      {status !== 'idle' && <p className={status === 'error' ? 'warn' : 'muted status'}>{STATUS_TEXT[status]}</p>}
    </section>
  );

  if (!day) {
    return (
      <>
        {dateBar}
        {live.error ? <p className="warn">Couldn't load this day. Check your connection.</p> : <p className="muted">Loading…</p>}
      </>
    );
  }

  const records = new Map<string, DayRecord>([[date, day]]);
  if (prevRecord) records.set(prevDate, prevRecord);
  const calc = calculateDates([date], records, env)[0];
  const { result, scheduled } = calc;
  const dayGross = Math.round((result.grossPay + calc.premiumPay) * 100) / 100;
  const carryMin = calc.input.dayType === 'dayOff2' ? carryInto(date, records, env) : 0;
  const shift = calc.input.schedule;

  const edit = (patch: Partial<DayRecord>) => {
    const next = { ...day, ...patch };
    setEdited({ date, day: next });
    pending.current = { date, day: next };
    setStatus('unsaved');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY_MS);
  };

  const o = day.override;
  const setOverride = (patch: Partial<DayOverride>) => edit({ override: { ...o, ...patch } });
  const setOverrideTime = (field: 'start' | 'end', value: string) => {
    const s = { start: o?.schedule?.start ?? '', end: o?.schedule?.end ?? '', [field]: value };
    setOverride({ schedule: s.start || s.end ? s : null });
  };

  const { punches, entries } = day;
  const lunchTotal = result.lunches.reduce((n, l) => n + l.count, 0);
  const hasPunches = punches.some((p) => p.in && p.out);

  const importLog = () => {
    const { entries: parsed, errors } = parseLog(logText, PAY_CODES);
    setParseErrors(errors);
    if (parsed.length) {
      edit({ entries: [...entries.filter((e) => e.code || e.start || e.end || e.hours), ...parsed] });
      setLogText('');
    }
  };
  const updateEntry = (i: number, patch: Partial<LogEntry>) => edit({ entries: entries.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const updatePunch = (i: number, patch: Partial<Punch>) => edit({ punches: punches.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  return (
    <>
      {dateBar}
      {offlineBlank && !edited && (
        <p className="warn">No signal: nothing for this day is saved on this phone yet. If you logged it on another device, wait until you're back online before editing.</p>
      )}

      <section className="card">
        <h2>Schedule</h2>
        {scheduled ? (
          <p>
            <strong>{scheduled.day.off ? DAY_TYPE_LABEL[scheduled.dayType] : `${scheduled.day.start}–${scheduled.day.end}`}</strong>
            <span className="muted"> · {scheduled.schedule.name}, {cycleDayLabel(scheduled.cycleDay, scheduled.schedule.startDate)}</span>
          </p>
        ) : (
          <p className="muted">No schedule covers this date. <a href={href({ view: 'schedules' })}>Add one</a> to fill in day types and shifts.</p>
        )}
        <label className="check">
          <input type="checkbox" checked={!!o} onChange={(e) => edit({ override: e.target.checked ? { dayType: calc.input.dayType, schedule: shift ?? null } : undefined })} />
          Adjusted schedule today
        </label>
        {o && (
          <>
            <div className="row">
              <label>
                Adjusted day type
                <select value={o.dayType ?? calc.input.dayType} onChange={(e) => setOverride({ dayType: e.target.value as DayType })}>
                  <option value="workday">Workday</option>
                  <option value="dayOff1">1st day off</option>
                  <option value="dayOff2">2nd day off</option>
                </select>
              </label>
            </div>
            <div className="row punch">
              <label>Adjusted start<input type="time" value={o.schedule?.start ?? ''} onChange={(e) => setOverrideTime('start', e.target.value)} /></label>
              <label>Adjusted end<input type="time" value={o.schedule?.end ?? ''} onChange={(e) => setOverrideTime('end', e.target.value)} /></label>
            </div>
            <p className="muted small">Paid at the regular rate. Time outside the adjusted shift needs its own code (VOT, etc.).</p>
          </>
        )}
        {calc.input.dayType === 'dayOff2' && (
          <p className="muted">OT on the 1st day off ({fmtDate(prevDate)}): {hrs(carryMin)} hrs{prevRecord ? '' : ' (nothing logged)'}</p>
        )}
        <p className="muted">Base rate {money(calc.baseRate)}/hr · <a href={href({ view: 'settings' })}>change</a>{rates.length > 1 ? ' (rate history in Settings)' : ''}</p>
      </section>

      <section className="card">
        <h2>Punches</h2>
        {calc.projected && (
          <p className="muted small">
            No punches yet, so pay is projected{entries.some((e) => e.code) ? ' from your schedule and log' : ' from your schedule'}
            {calc.input.punches.length > 0 && <> as if you work {calc.input.punches.map((p) => `${p.in}–${p.out}`).join(', ')}</>}.
            Add your punches afterwards and fix the log to make it actual.
          </p>
        )}
        {calc.unlogged && <p className="warn">⚠ Nothing logged for this scheduled workday.</p>}
        {punches.map((p, i) => (
          <div className="row punch" key={i}>
            <label>In<input type="time" value={p.in} onChange={(e) => updatePunch(i, { in: e.target.value })} /></label>
            <label>Out<input type="time" value={p.out} onChange={(e) => updatePunch(i, { out: e.target.value })} /></label>
            <button className="ghost" onClick={() => edit({ punches: punches.filter((_, j) => j !== i) })} aria-label="Remove punch">✕</button>
          </div>
        ))}
        <div className="row-buttons">
          <button className="ghost" onClick={() => edit({ punches: [...punches, { in: '', out: '' }] })}>+ Add punch</button>
          {shift && !hasPunches && (
            <button className="ghost" onClick={() => edit({ punches: [{ in: shift.start, out: shift.end }] })}>Worked my shift ({shift.start}–{shift.end})</button>
          )}
        </div>
      </section>

      <section className="card">
        <h2>Log</h2>
        <div className="paste">
          <input placeholder="Paste a log: TRO 07B-14 / TRO 2 / HOL" value={logText} onChange={(e) => setLogText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && importLog()} />
          <button onClick={importLog} disabled={!logText.trim()}>Add</button>
        </div>
        {parseErrors.map((e) => <p className="warn" key={e}>{e}</p>)}
        {entries.map((e, i) => (
          <div className="row entry" key={i}>
            <label>
              Code
              <select value={e.code} onChange={(ev) => updateEntry(i, { code: ev.target.value })}>
                <option value="">—</option>
                {PAY_CODES.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.description}</option>)}
              </select>
            </label>
            <label>Start<input type="time" value={e.start} onChange={(ev) => updateEntry(i, { start: ev.target.value, hours: undefined })} /></label>
            <label>End<input type="time" value={e.end} onChange={(ev) => updateEntry(i, { end: ev.target.value, hours: undefined })} /></label>
            <label>
              Hours
              <input
                type="number"
                inputMode="decimal"
                step="0.25"
                min="0"
                max="24"
                value={e.hours ?? ''}
                placeholder={!hasTimes(e) && isNonworked(e.code) ? String(DEFAULT_NONWORKED_HOURS) : ''}
                onChange={(ev) => {
                  const n = ev.target.value === '' ? undefined : Number(ev.target.value);
                  updateEntry(i, n ? { hours: n, start: '', end: '' } : { hours: undefined });
                }}
              />
            </label>
            <label>Note<input value={e.note ?? ''} onChange={(ev) => updateEntry(i, { note: ev.target.value })} /></label>
            <button className="ghost" onClick={() => edit({ entries: entries.filter((_, j) => j !== i) })} aria-label="Remove entry">✕</button>
          </div>
        ))}
        <button className="ghost" onClick={() => edit({ entries: [...entries, { code: '', start: '', end: '' }] })}>+ Add entry</button>
      </section>

      <section className="card result">
        <h2>Pay{calc.projected ? ' (projected)' : ''}</h2>
        <p className="gross">{money(dayGross)}</p>
        {calc.scheduledPay > 0 && (
          <p className="small">
            <span className="muted">Scheduled {money(calc.scheduledPay)}</span>
            {calc.scheduledPay !== dayGross && (
              <span className={dayGross > calc.scheduledPay ? 'up' : 'down'}>
                {' · '}{dayGross > calc.scheduledPay ? '+' : '−'}{money(Math.abs(dayGross - calc.scheduledPay))}
              </span>
            )}
          </p>
        )}
        <p className="muted">
          {result.paidHours.toFixed(2)} paid hrs · {hrs(result.workedMinutes)} worked · {hrs(result.otMinutes)} OT ·{' '}
          {lunchTotal} lunch{lunchTotal === 1 ? '' : 'es'}{result.lunchWaivers ? ` (${result.lunchWaivers} waived)` : ''}
        </p>

        <h3>Totals by pay code</h3>
        <TotalsTable totals={result.totals} premiums={calc.premiumPay > 0 ? [{ label: 'Early start 1–5am (extra half time)', amount: calc.premiumPay }] : []} />

        <h3>Timeline</h3>
        <table>
          <thead><tr><th>Time</th><th>Hrs</th><th>Rate</th><th>Code</th></tr></thead>
          <tbody>
            {result.segments.map((s, i) => (
              <tr key={i} className={s.kind}>
                <td>{s.start ? `${s.start}–${s.end}` : 'Hours logged'}</td>
                <td>{hrs(s.minutes)}</td>
                <td>{s.multiplier}x</td>
                <td>{s.source}</td>
              </tr>
            ))}
            {result.lunches.map((l) => (
              <tr key={`lunch-${l.code}`} className="unpaid">
                <td>Lunch ×{l.count}</td><td>−{(l.count * DEFAULT_LUNCH.lengthHours).toFixed(2)}</td><td></td><td>from {l.code}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {result.warnings.map((w) => <p className="warn" key={w}>⚠ {w}</p>)}
      </section>
    </>
  );
}
