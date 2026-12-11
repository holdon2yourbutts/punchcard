import { useMemo } from 'react';
import { parseDate } from '../engine/dates';
import { payPeriodsPaidIn } from '../engine/payPeriod';
import { summarize } from '../engine/period';
import { paychecksTaxes, takeHomeSettings, type TaxResult } from '../engine/taxes';
import { usePaychecks } from '../data/usePaychecks';
import { useUserData } from '../data/userData';
import { fmtDate, fmtPeriod, money } from '../ui/format';
import { PayBreakdown, VsScheduled } from '../ui/PaySummary';
import { href, navigate } from '../ui/route';
import YearPicker from '../ui/YearPicker';
import Fold from '../ui/Fold';
import { checkSlip } from '../engine/payslips';
import { EffectiveRate, PaycheckColumns } from '../ui/YearCharts';
import TotalsTable from '../ui/TotalsTable';
import { MissingTablesWarning } from '../ui/TaxBreakdown';

/** Year-to-date totals, grouped by pay date (how payroll and the W-2 count them). */
export default function YearView({ year: yearParam }: { year?: number }) {
  const { env, tax, rates, payslips } = useUserData();
  const year = yearParam ?? parseDate(env.today)[0];
  const periods = useMemo(() => payPeriodsPaidIn(year), [year]);
  const { paychecks, error } = usePaychecks(periods[0].start, periods.length);

  const paid = useMemo(() => paychecks?.filter((c) => c.payDate <= env.today) ?? [], [paychecks, env.today]);
  const ytd = useMemo(() => summarize(paid.flatMap((c) => c.days), paid.flatMap((c) => c.premiums)), [paid]);
  const whole = useMemo(() => summarize(paychecks?.flatMap((c) => c.days) ?? [], paychecks?.flatMap((c) => c.premiums) ?? []), [paychecks]);

  // Take-home per paycheck, in pay-date order so Social Security stops at the wage base.
  const takeHome = useMemo(() => {
    const t = takeHomeSettings(tax);
    return t && paychecks ? paychecksTaxes(paychecks.map((c) => c.summary.gross), t, year, 24, paychecks.map((c) => c.payDate)) : null;
  }, [tax, paychecks, year]);
  const paidTakeHome = takeHome?.slice(0, paid.length) ?? [];
  const sum = (xs: TaxResult[], key: 'net' | 'totalTaxes') => xs.reduce((s, r) => s + r[key], 0);

  return (
    <section className="card">
      <div className="pager">
        <a className="btn ghost" href={href({ view: 'year', year: year - 1 })}>‹ {year - 1}</a>
        <div className="pager-title">
          <YearPicker year={year} current={parseDate(env.today)[0]} onPick={(y) => navigate({ view: 'year', year: y })} />
          <span className="muted small">by pay date</span>
        </div>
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
          {takeHome?.some((r) => r.tablesYear !== r.year) && <MissingTablesWarning year={year} using={takeHome[0].tablesYear} />}
          {takeHome && (
            <p className="small">
              <strong>{money(sum(paidTakeHome, 'net'))}</strong> take-home · <span className="muted">{money(sum(paidTakeHome, 'totalTaxes'))} taxes</span>
              <span className="muted"> · whole year ≈ {money(sum(takeHome, 'net'))} take-home</span>
            </p>
          )}

          <h3>Whole year</h3>
          <p className="muted small"><strong className="fg">{money(whole.gross)}</strong> actual + projected · <VsScheduled s={whole} /></p>
          <PayBreakdown s={whole} labels={['working your schedule', 'days done', 'days ahead']} />

          <Fold title="Paychecks by pay type" remember="year.columns" summary={`${money(whole.gross)} across ${paychecks.length} paychecks`}>
            <PaycheckColumns paychecks={paychecks} />
          </Fold>
          <Fold title="Effective hourly rate" remember="year.rate" summary="Gross ÷ paid hours, against your base rate">
            <EffectiveRate paychecks={paychecks} rates={rates} />
          </Fold>

          <h3>Paychecks</h3>
          <ul className="daylist">
            {paychecks.map((c, i) => (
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
                    <span>
                      {money(c.summary.gross)}
                      {payslips[c.period.start] && (() => {
                        const k = checkSlip(c.summary.gross, takeHome ? takeHome[i].net : null, payslips[c.period.start]);
                        return k.matches
                          ? <span className="badge" title="Matches your payslip">✓ payslip</span>
                          : Math.abs(k.gross) >= 1 || k.net === null
                            ? <span className="badge warn-badge" title="App gross vs your payslip">{k.gross > 0 ? '+' : '−'}{money(Math.abs(k.gross))}</span>
                            : <span className="badge warn-badge" title="App take-home vs your payslip">net {k.net > 0 ? '+' : '−'}{money(Math.abs(k.net))}</span>;
                      })()}
                    </span>
                    <span className="muted small">
                      {takeHome ? `${money(takeHome[i].net)} net` : `${c.summary.paidHours.toFixed(1)} h`}
                      {c.summary.scheduledGross > 0 && ` · sched ${money(c.summary.scheduledGross)}`}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>

          <h3>Year to date by pay code</h3>
          <TotalsTable totals={ytd.totals} premiums={ytd.premiums} />
        </>
      )}
    </section>
  );
}
