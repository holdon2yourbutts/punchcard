import { useState } from 'react';
import { addDays, weekdayName } from '../engine/dates';
import { CYCLE_LENGTHS, defaultPattern, resizePattern, validatePattern, type Schedule, type ScheduleDay, type ScheduleSet } from '../engine/schedule';
import { trackWrite } from '../data/store';
import { useUserData } from '../data/userData';
import { fmtDate } from '../ui/format';

interface Draft {
  index: number;
  isNew: boolean;
  name: string;
  /** Only used for the first schedule. */
  firstStart: string;
  /** Last day of the previous schedule, when adding after one with no end date. */
  prevEnd: string;
  endDate: string;
  cycleLength: number;
  pattern: ScheduleDay[];
}

const newId = () => (crypto.randomUUID?.() ?? String(Date.now())).slice(0, 8);
const workdays = (p: ScheduleDay[]) => p.filter((d) => !d.off).length;

export default function SchedulesView() {
  const { scheduleSet, schedules, env, saveScheduleSet, partner: readOnly } = useUserData();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState('');
  // Schedules after one with no end date can never start; leave them out.
  const list = scheduleSet.schedules.slice(0, schedules.length);

  const save = async (set: ScheduleSet) => {
    try {
      const outcome = await trackWrite(saveScheduleSet(set), (ok) => setMessage(ok ? 'Saved.' : "Couldn't save. Check your connection and try again."));
      setMessage(outcome === 'queued' ? 'Saved on this device — will sync when you are back online.' : 'Saved.');
      return true;
    } catch (e) {
      console.error(e);
      setMessage("Couldn't save. Check your connection and try again.");
      return false;
    }
  };

  const startNew = () => {
    const last = list.at(-1);
    setMessage('');
    setDraft({
      index: list.length,
      isNew: true,
      name: `Schedule ${list.length + 1}`,
      firstStart: list.length ? '' : env.today,
      prevEnd: '',
      endDate: '',
      cycleLength: last?.cycleLength ?? 28,
      pattern: last ? last.pattern.map((d) => ({ ...d })) : defaultPattern(),
    });
  };

  const startEdit = (i: number) => {
    const s = list[i];
    setMessage('');
    setDraft({ index: i, isNew: false, name: s.name, firstStart: i === 0 ? scheduleSet.firstStart ?? '' : '', prevEnd: '', endDate: s.endDate ?? '', cycleLength: s.cycleLength, pattern: s.pattern.map((d) => ({ ...d })) });
  };

  const removeLast = async () => {
    const last = list.at(-1);
    if (!last) return;
    const prev = list.at(-2);
    const note = prev ? `\n\n${prev.name} will continue with no end date.` : '';
    if (!window.confirm(`Delete ${last.name}?${note}`)) return;
    const rest = list.slice(0, -1).map((s) => ({ ...s }));
    if (rest.length) rest[rest.length - 1].endDate = null;
    await save({ firstStart: rest.length ? scheduleSet.firstStart : null, schedules: rest });
  };

  if (draft) {
    return (
      <ScheduleEditor
        draft={draft}
        setDraft={setDraft}
        list={list}
        scheduleSet={scheduleSet}
        startOf={(i) => schedules[i]?.startDate ?? null}
        onCancel={() => setDraft(null)}
        onSave={async (set) => { if (await save(set)) setDraft(null); }}
      />
    );
  }

  return (
    <section className="card">
      <h2>Schedules</h2>
      <p className="muted">Each schedule repeats its cycle from its first day. A new schedule starts the day after the previous one ends.</p>
      {message && <p className="muted status">{message}</p>}
      {!schedules.length && <p>No schedules yet. Add one to fill in day types and shifts and to project pay.</p>}
      {schedules.map((s, i) => {
        const current = env.today >= s.startDate && (!s.endDate || env.today <= s.endDate);
        const ended = !!s.endDate && s.endDate < env.today;
        return (
          <div className="sched-row" key={s.id}>
            <div>
              <strong>{s.name}</strong>
              {current && <span className="badge">current</span>}
              {ended && <span className="badge">ended</span>}
              {s.startDate > env.today && <span className="badge">upcoming</span>}
              <div className="muted">
                {fmtDate(s.startDate, true)} – {s.endDate ? fmtDate(s.endDate, true) : 'no end date'} · {s.cycleLength}-day cycle, {workdays(s.pattern)} workdays
              </div>
            </div>
            <div className="row-buttons">
              {!readOnly && <button className="ghost" onClick={() => startEdit(i)}>Edit</button>}
              {!readOnly && i === schedules.length - 1 && <button className="ghost" onClick={removeLast}>Delete</button>}
            </div>
          </div>
        );
      })}
      {!readOnly && <button onClick={startNew}>+ Add schedule</button>}
    </section>
  );
}

function ScheduleEditor({ draft, setDraft, list, scheduleSet, startOf, onCancel, onSave }: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  list: Schedule[];
  scheduleSet: ScheduleSet;
  startOf: (index: number) => string | null;
  onCancel: () => void;
  onSave: (set: ScheduleSet) => Promise<void>;
}) {
  const firstWork = draft.pattern.find((d): d is Extract<ScheduleDay, { off: false }> => !d.off);
  const [bulk, setBulk] = useState({ start: firstWork?.start ?? '08:00', end: firstWork?.end ?? '16:30' });
  const [saving, setSaving] = useState(false);
  const update = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });

  const i = draft.index;
  const prev = i > 0 ? list[i - 1] : null;
  const next = !draft.isNew ? list[i + 1] : undefined;
  const isLast = i >= list.length - 1;
  const needsPrevEnd = draft.isNew && !!prev && !prev.endDate;
  const startDate =
    i === 0 ? draft.firstStart || null
    : needsPrevEnd ? (draft.prevEnd ? addDays(draft.prevEnd, 1) : null)
    : prev?.endDate ? addDays(prev.endDate, 1) : null;

  const errors: string[] = [];
  if (!draft.name.trim()) errors.push('Give the schedule a name.');
  if (i === 0 && !draft.firstStart) errors.push('Pick the first day of this schedule.');
  if (needsPrevEnd && !draft.prevEnd) errors.push(`Pick the last day of ${prev!.name}.`);
  const prevStart = i > 0 ? startOf(i - 1) : null;
  if (needsPrevEnd && draft.prevEnd && prevStart && draft.prevEnd < prevStart) errors.push(`${prev!.name} can't end before it starts (${fmtDate(prevStart, true)}).`);
  if (!isLast && !draft.endDate) errors.push('Only the last schedule can have no end date.');
  if (draft.endDate && startDate && draft.endDate < startDate) errors.push('The end date is before the start date.');
  if (next?.endDate && draft.endDate && addDays(draft.endDate, 1) > next.endDate) errors.push(`That end date would leave ${next.name} with no days.`);
  errors.push(...validatePattern(draft.pattern, startDate));

  const setDay = (idx: number, d: ScheduleDay) => update({ pattern: draft.pattern.map((p, j) => (j === idx ? d : p)) });
  const toggle = (idx: number) => setDay(idx, draft.pattern[idx].off ? { off: false, ...bulk } : { off: true });
  const setTime = (idx: number, field: 'start' | 'end', value: string) => {
    const d = draft.pattern[idx];
    if (!d.off) setDay(idx, { ...d, [field]: value });
  };

  const submit = () => {
    const original = list[i];
    const laterCount = list.length - 1 - i;
    const startMoved = !draft.isNew && laterCount > 0 && ((original.endDate ?? '') !== draft.endDate || (i === 0 && draft.firstStart !== scheduleSet.firstStart));
    if (startMoved && !window.confirm(`This changes when the ${laterCount === 1 ? 'next schedule starts' : `next ${laterCount} schedules start`}, which changes which days they schedule. Continue?`)) return;

    const schedule: Schedule = { id: draft.isNew ? newId() : original.id, name: draft.name.trim(), endDate: draft.endDate || null, cycleLength: draft.cycleLength, pattern: draft.pattern };
    const schedules = list.map((s) => ({ ...s }));
    if (draft.isNew) {
      if (needsPrevEnd) schedules[i - 1].endDate = draft.prevEnd;
      schedules.push(schedule);
    } else schedules[i] = schedule;
    setSaving(true);
    void onSave({ firstStart: i === 0 ? draft.firstStart : scheduleSet.firstStart, schedules }).finally(() => setSaving(false));
  };

  const weeks = Array.from({ length: draft.cycleLength / 7 }, (_, w) => w);

  return (
    <section className="card">
      <h2>{draft.isNew ? 'New schedule' : `Edit ${list[i].name}`}</h2>
      <div className="row">
        <label>Name<input value={draft.name} onChange={(e) => update({ name: e.target.value })} /></label>
        <label>
          Cycle
          <select value={draft.cycleLength} onChange={(e) => { const n = Number(e.target.value); update({ cycleLength: n, pattern: resizePattern(draft.pattern, n) }); }}>
            {CYCLE_LENGTHS.map((n) => <option key={n} value={n}>{n / 7} week{n === 7 ? '' : 's'} ({n} days)</option>)}
          </select>
        </label>
      </div>
      <div className="row">
        {needsPrevEnd && (
          <label>Last day of {prev!.name}<input type="date" value={draft.prevEnd} min={prevStart ?? undefined} onChange={(e) => update({ prevEnd: e.target.value })} /></label>
        )}
        {i === 0 ? (
          <label>First day<input type="date" value={draft.firstStart} onChange={(e) => update({ firstStart: e.target.value })} /></label>
        ) : (
          <label>First day<input type="date" value={startDate ?? ''} disabled title="Starts the day after the previous schedule ends" /></label>
        )}
        <label>
          Last day {isLast && <span className="muted">(optional)</span>}
          <input type="date" value={draft.endDate} min={startDate ?? undefined} onChange={(e) => update({ endDate: e.target.value })} />
        </label>
      </div>

      <div className="bulk">
        <span className="muted">Set every shift to</span>
        <input type="time" value={bulk.start} onChange={(e) => setBulk({ ...bulk, start: e.target.value })} aria-label="Shift start" />
        <input type="time" value={bulk.end} onChange={(e) => setBulk({ ...bulk, end: e.target.value })} aria-label="Shift end" />
        <button className="ghost" onClick={() => update({ pattern: draft.pattern.map((d) => (d.off ? d : { off: false, ...bulk })) })}>Apply</button>
        {draft.cycleLength > 7 && (
          <button className="ghost" onClick={() => update({ pattern: draft.pattern.map((_, idx) => ({ ...draft.pattern[idx % 7] })) })}>Copy week 1 to every week</button>
        )}
      </div>

      {weeks.map((w) => (
        <div className="week" key={w}>
          <h3>Week {w + 1}</h3>
          {draft.pattern.slice(w * 7, w * 7 + 7).map((d, k) => {
            const idx = w * 7 + k;
            const date = startDate ? addDays(startDate, idx) : null;
            return (
              <div className="pday" key={idx}>
                <span className="pday-label">
                  {date ? weekdayName(date) : `Day ${idx + 1}`}
                  {date && <small className="muted">{fmtDate(date).replace(/^\w+, /, '')}</small>}
                </span>
                <button className={d.off ? 'toggle off' : 'toggle'} onClick={() => toggle(idx)} aria-pressed={!d.off}>{d.off ? 'Off' : 'Work'}</button>
                {!d.off && (
                  <>
                    <input type="time" value={d.start} onChange={(e) => setTime(idx, 'start', e.target.value)} aria-label="Start" />
                    <input type="time" value={d.end} onChange={(e) => setTime(idx, 'end', e.target.value)} aria-label="End" />
                  </>
                )}
              </div>
            );
          })}
        </div>
      ))}

      {errors.map((e) => <p className="warn" key={e}>{e}</p>)}
      <div className="row-buttons">
        <button onClick={submit} disabled={errors.length > 0 || saving}>{saving ? 'Saving…' : 'Save schedule'}</button>
        <button className="ghost" onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}
