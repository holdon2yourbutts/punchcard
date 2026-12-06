import { useMemo } from 'react';
import { parseDate } from '../engine/dates';
import { payPeriodsPaidIn } from '../engine/payPeriod';
import { summarize } from '../engine/period';
import { usePaychecks } from '../data/usePaychecks';
import { useUserData } from '../data/userData';
import { fmtDate, fmtPeriod, money } from '../ui/format';
import { PayBreakdown, VsScheduled } from '../ui/PaySummary';
import { href } from '../ui/route';
import TotalsTable from '../ui/TotalsTable';

/** Year-to-date totals, grouped by pay date (how payroll and the W-2 count them). */
export default function YearView({ year: yearParam }: { year?: number }) {
  const { env } = useUserData();
  const year = yearParam ?? parseDate(env.today)[0];
  const periods = useMemo(() => payPeriodsPaidIn(year), [year]);
  const { paychecks, error } = usePaychecks(periods[0].start, periods.length);

  const paid = useMemo(() => paychecks?.filter((c) => c.payDate <= env.today) ?? [], [paychecks, env.today]);
  const ytd = useMemo(() => summarize(paid.flatMap((c) => c.days)), [paid]);
  const whole = useMemo(() => summarize(paychecks?.flatMap((c) => c.days) ?? []), [paychecks]);

  return (
    <section className="card">
      <div className="pager">
        <a className="btn ghost" href={href({ view: 'year', year: year - 1 })}>‹ {year - 1}</a>
        <div className="pager-title"><strong>{year}</strong><span className="muted small">by pay date</span></div>
        <a className="btn ghost" href={href({ view: 'year', year: year + 1 })}>{year + 1} ›</a>
      </div>

      {error && <p className="warn">Couldn't load this year. Check your connection.</p>}
      {!paychecks && !error && <p className="muted">Loading…</p>}
      {paychecks && (
        <>
          <h3>Paid so far</h3>
          <p className="gross">{money(ytd.gross)}</p>
          <p className="muted small">
            {paid.length} paycheck{paid.length === 1 ? '' : 's'} · {ytd.paidHours.toFixed(1)} paid hrs · {ytd.otHours.toFixed(1)} OT hrs
          </p>

          <h3>Whole year</h3>
          <p className="muted small"><strong className="fg">{money(whole.gross)}</strong> actual + projected · <VsScheduled s={whole} /></p>
          <PayBreakdown s={whole} labels={['working your schedule', 'days done', 'days ahead']} />

          <h3>Paychecks</h3>
          <ul className="daylist">
            {paychecks.map((c) => (
              <li key={c.period.start} className={c.payDate > env.today ? 'off' : ''}>
                <a href={href({ view: 'pay', period: c.period.start })}>
                  <span className="dl-main">
                    <span className="dl-date">{fmtDate(c.payDate)}</span>
                    <span className="dl-shift">
                      {fmtPeriod(c.period)}
                      {c.summary.projectedGross > 0 && <span className="badge">projected</span>}
                    </span>
                  </span>
                  <span className="dl-pay">
                    <span>{money(c.summary.gross)}</span>
                    <span className="muted small">
                      {c.summary.paidHours.toFixed(1)} h{c.summary.scheduledGross > 0 && ` · sched ${money(c.summary.scheduledGross)}`}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>

          <h3>Year to date by pay code</h3>
          <TotalsTable totals={ytd.totals} />
        </>
      )}
    </section>
  );
}
