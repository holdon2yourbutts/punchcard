import { useMemo } from 'react';
import { addDays, parseDate } from '../engine/dates';
import { nextPaycheckPeriod, payPeriodsPaidIn } from '../engine/payPeriod';
import { buildDay, workCodes, workTimes } from '../engine/period';
import { paychecksTaxes, takeHomeSettings } from '../engine/taxes';
import { toMinutes } from '../engine/time';
import { useMoney } from '../data/useMoney';
import { usePaychecks } from '../data/usePaychecks';
import { useUserData } from '../data/userData';
import Fold from '../ui/Fold';
import { fmtDate, money } from '../ui/format';

/** Upcoming shifts listed. */
const SHIFT_DAYS = 21;
/** Upcoming paychecks listed. */
const NEXT_CHECKS = 4;

const clock = (hhmm: string) => {
  const m = toMinutes(hhmm);
  const h = Math.floor(m / 60) % 24;
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

/**
 * A partner's Paychecks tab: what's coming in (the next paychecks, projected), the year so far, and the upcoming
 * shifts, without the day-by-day hours, punches and pay codes of the Work tab.
 */
export default function PaychecksView() {
  const { env, tax, window: days } = useUserData();
  const mp = useMoney();
  const today = env.today;
  const year = parseDate(today)[0];
  const { paychecks: next } = usePaychecks(nextPaycheckPeriod(today).start, NEXT_CHECKS);
  const periods = useMemo(() => payPeriodsPaidIn(year), [year]);
  const { paychecks: all } = usePaychecks(periods[0].start, periods.length);

  // This year's take-home per paycheck, in pay-date order (Social Security stops at the wage base).
  const yearly = useMemo(() => {
    if (!all) return null;
    const t = takeHomeSettings(tax);
    const values = t ? paychecksTaxes(all.map((c) => c.summary.gross), t, year, 24, all.map((c) => c.payDate)).map((r) => r.net) : all.map((c) => c.summary.gross);
    const paid = all.map((c, i) => ({ c, v: values[i] })).filter((x) => x.c.payDate <= today);
    return { paid: paid.reduce((s, x) => s + x.v, 0), count: paid.length, whole: values.reduce((s, v) => s + v, 0) };
  }, [all, tax, year, today]);

  const shifts = Array.from({ length: SHIFT_DAYS }, (_, i) => addDays(today, i)).map((date) => {
    const b = buildDay(date, days.records?.get(date), env);
    // As it'll be worked: the shift plus logged trades and overtime (STW, MOT…), minus time off (see workTimes).
    const times = workTimes(b, env.ctx.codes);
    return { date, works: times.length > 0, times, codes: workCodes(b), adjusted: b.overridden };
  });
  const what = mp.takeHome ? 'take-home' : 'before taxes';

  return (
    <>
      <Fold card title="Next paychecks" summary={next?.[0] ? `${money(mp.amountOf(next[0]).amount)} on ${fmtDate(mp.amountOf(next[0]).payDate)}` : 'Loading…'}>
        {!next && <p className="muted">Loading…</p>}
        {next && (
          <ul className="flowlist">
            {next.map((c) => {
              const a = mp.amountOf(c);
              const extra = mp.valueOf(c.summary.gross, c.payDate) - mp.valueOf(c.summary.scheduledGross, c.payDate);
              return (
                <li key={c.period.start}>
                  <span className="flow-main">
                    <span className="flow-label">{fmtDate(a.payDate)}</span>
                    <span className="muted small">
                      Projected {what}
                      {a.label.includes('estimated') ? ', estimated (past the last schedule)' : ''}
                      {extra >= 1 ? ` · includes ${money(extra)} overtime and extra pay` : ''}
                    </span>
                  </span>
                  <span className="flow-amount up">{money(a.amount)}</span>
                </li>
              );
            })}
          </ul>
        )}
        <p className="muted small">Projections assume the scheduled shifts are worked; they update as hours are logged.</p>
      </Fold>

      <Fold card title={`${year} so far`} summary={yearly ? `${money(yearly.paid)} ${what}` : 'Loading…'}>
        {yearly ? (
          <>
            <p className="gross">{money(yearly.paid)}</p>
            <p className="muted small">{what === 'take-home' ? 'Take-home' : 'Gross pay'} from {yearly.count} paycheck{yearly.count === 1 ? '' : 's'} this year.</p>
            <p>About <strong>{money(yearly.whole)}</strong> projected for the whole year.</p>
          </>
        ) : (
          <p className="muted">Loading…</p>
        )}
      </Fold>

      <Fold card title="Upcoming shifts" summary={`Next ${SHIFT_DAYS / 7} weeks`}>
        <ul className="flowlist">
          {shifts.map((d) => (
            <li key={d.date} className={d.works ? undefined : 'muted'}>
              <span className="flow-main">
                <span className="flow-label">{d.date === today ? 'Today' : fmtDate(d.date)}</span>
                {(d.codes.length > 0 || d.adjusted) && (
                  <span className="muted small">{[...d.codes, d.adjusted ? 'adjusted' : ''].filter(Boolean).join(' · ')}</span>
                )}
              </span>
              <span className="flow-amount">{d.works ? d.times.map((t) => `${clock(t.start)} – ${clock(t.end)}`).join(', ') : 'Off'}</span>
            </li>
          ))}
        </ul>
      </Fold>
    </>
  );
}
