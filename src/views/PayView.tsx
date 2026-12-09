import { parseDate } from '../engine/dates';
import { useState } from 'react';
import { getPayPeriod, nextPaycheckPeriod, shiftPayPeriod } from '../engine/payPeriod';
import type { CodeTotal } from '../engine/types';
import CodeDaysDialog from '../ui/CodeDaysDialog';
import PeriodPicker from '../ui/PeriodPicker';
import Fold from '../ui/Fold';
import PayslipCheck from '../ui/PayslipCheck';
import { paycheckTaxes, takeHomeSettings } from '../engine/taxes';
import { paycheckArrival } from '../engine/budget';
import TaxBreakdown from '../ui/TaxBreakdown';
import { usePaychecks } from '../data/usePaychecks';
import { useUserData } from '../data/userData';
import { dayLabel, fmtDate, money } from '../ui/format';
import { VsScheduled } from '../ui/PaySummary';
import { PacingBar, PayWaterfall } from '../ui/PayCharts';
import { href, navigate } from '../ui/route';
import TotalsTable from '../ui/TotalsTable';
import { DepositCheck, WithholdingDragNote } from '../ui/PayExtras';

/** The next paycheck's date and amount; links to its period. Also shown on Home. */
export function NextPaycheck() {
  const { env, tax, budget } = useUserData();
  const period = nextPaycheckPeriod(env.today);
  const { paychecks } = usePaychecks(period.start, 1);
  const check = paychecks?.[0];
  const t = takeHomeSettings(tax);
  const net = check && t ? paycheckTaxes(check.summary.gross, t, { year: parseDate(check.payDate)[0] }).net : null;
  return (
    <a className="card next" href={href({ view: 'pay', period: period.start })}>
      <span className="muted">
        Next paycheck · {check ? fmtDate(paycheckArrival(check.period, budget.paycheckDayEarly)) : '…'}
        {check && paycheckArrival(check.period, budget.paycheckDayEarly) !== check.payDate && ` (payday ${fmtDate(check.payDate)})`}
      </span>
      <span className="next-amount">{check ? money(check.summary.gross) : '…'}</span>
      {net !== null && <span className="small">≈ <strong>{money(net)}</strong> take-home</span>}
      {check && (
        <span className="small">
          <VsScheduled s={check.summary} />
          {check.summary.projectedGross > 0 && <span className="muted"> · {money(check.summary.projectedGross)} projected</span>}
        </span>
      )}
      {check && check.summary.gross > 0 && <PacingBar s={check.summary} />}
    </a>
  );
}

export default function PayView({ period: periodParam }: { period?: string }) {
  const { env, schedules, tax } = useUserData();
  const current = getPayPeriod(env.today);
  const period = getPayPeriod(periodParam ?? env.today);
  const { paychecks, error } = usePaychecks(period.start, 1);
  const check = paychecks?.[0];
  const [picked, setPicked] = useState<CodeTotal | null>(null);
  const taxes = check && tax ? paycheckTaxes(check.summary.gross, tax, { year: parseDate(check.payDate)[0] }) : null;

  const relative =
    period.start === current.start ? 'Current period'
    : period.start === shiftPayPeriod(current, -1).start ? 'Previous period'
    : period.start === shiftPayPeriod(current, 1).start ? 'Next period'
    : '';

  return (
    <>
      <section className="card">
        <div className="pager">
          <a className="btn ghost" href={href({ view: 'pay', period: shiftPayPeriod(period, -1).start })} aria-label="Previous period">‹ Prev</a>
          <div className="pager-title">
            <PeriodPicker period={period} current={current} onPick={(p) => navigate({ view: 'pay', period: p.start })} />
            <span className="muted small">{relative || <a href={href({ view: 'pay' })}>Go to current</a>}</span>
          </div>
          <a className="btn ghost" href={href({ view: 'pay', period: shiftPayPeriod(period, 1).start })} aria-label="Next period">Next ›</a>
        </div>

        {error && <p className="warn">Couldn't load this period. Check your connection.</p>}
        {!check && !error && <p className="muted">Loading…</p>}
        {check && (
          <>
            <p className="muted">{check.payDate < env.today ? 'Paid' : 'Pays'} {fmtDate(check.payDate, true)}</p>
            <p className="gross">{money(check.summary.gross)}</p>
            <p className="muted small">
              <VsScheduled s={check.summary} />
              {check.summary.scheduledGross > 0 && ' · '}
              {check.summary.paidHours.toFixed(2)} paid hrs · {check.summary.otHours.toFixed(2)} OT hrs
            </p>
            <PacingBar s={check.summary} />

            <Fold title="How this check adds up" remember="pay.waterfall" summary={`Scheduled ${money(check.summary.scheduledGross)} → gross ${money(check.summary.gross)}${taxes && tax?.showTakeHome !== false ? ` → take-home ${money(taxes.net)}` : ''}`}>
              <PayWaterfall s={check.summary} taxes={tax?.showTakeHome !== false ? taxes : null} />
            </Fold>

            {tax?.showTakeHome !== false && (
              <Fold title="Take-home" remember="pay.takeHome" summary={taxes ? `${money(taxes.net)} after ${money(taxes.totalTaxes)} taxes and ${money(taxes.totalDeductions)} deductions` : 'Not set up yet'}>
                {taxes && tax ? (
                  <>
                    <TaxBreakdown r={taxes} />
                    <WithholdingDragNote gross={check.summary.gross} payDate={check.payDate} tax={tax} />
                  </>
                ) : (
                  <p className="muted small"><a href={href({ view: 'settings' })}>Set up taxes and deductions</a> to see take-home pay.</p>
                )}
              </Fold>
            )}

            {check.summary.projectedGross === 0 && (
              <DepositCheck
                period={period}
                expected={tax?.showTakeHome !== false && taxes ? taxes.net : check.summary.gross}
                label={tax?.showTakeHome !== false && taxes ? 'take-home estimate' : 'gross'}
              />
            )}

            <PayslipCheck
              key={period.start}
              periodStart={period.start}
              appGross={check.summary.gross}
              appNet={tax?.showTakeHome !== false && taxes ? taxes.net : null}
            />

            {!schedules.length && <p className="warn"><a href={href({ view: 'schedules' })}>Add a schedule</a> to see day types, scheduled pay and projections.</p>}
            {check.summary.unloggedDates.length > 0 && (
              <p className="warn">
                ⚠ Nothing logged for {check.summary.unloggedDates.length} scheduled workday{check.summary.unloggedDates.length === 1 ? '' : 's'}:{' '}
                {check.summary.unloggedDates.map((d, i) => <span key={d}>{i > 0 && ', '}<a href={href({ view: 'day', date: d })}>{fmtDate(d)}</a></span>)}
              </p>
            )}

            <Fold
              title="Days"
              remember="pay.days"
              summary={`${check.days.filter((d) => d.result.paidHours > 0).length} paid days · ${check.summary.paidHours.toFixed(1)} hrs${check.summary.unloggedDates.length ? ` · ${check.summary.unloggedDates.length} not logged` : ''}`}
            >
            <ul className="daylist">
              {check.days.map((d) => (
                <li key={d.date} className={[d.date === env.today && 'today', d.input.dayType !== 'workday' && 'off'].filter(Boolean).join(' ')}>
                  <a href={href({ view: 'day', date: d.date })}>
                    <span className="dl-main">
                      <span className="dl-date">{fmtDate(d.date)}</span>
                      <span className="dl-shift">
                        {dayLabel(d)}
                        {d.overridden && <span className="badge">adjusted</span>}
                        {d.projected && <span className="badge">projected</span>}
                        {d.unlogged && <span className="badge warn-badge">not logged</span>}
                      </span>
                    </span>
                    <span className="dl-pay">
                      <span>{d.result.grossPay ? money(d.result.grossPay + d.premiumPay) : '—'}</span>
                      <span className="muted small">
                        {[
                          d.result.paidHours ? `${d.result.paidHours.toFixed(1)} h` : '',
                          d.scheduledPay > 0 && d.scheduledPay !== d.result.grossPay + d.premiumPay ? `sched ${money(d.scheduledPay)}` : '',
                        ].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            </Fold>

            <Fold
              title="Totals by pay code"
              remember="pay.totals"
              summary={
                check.summary.totals.filter((t) => t.kind !== 'unpaid').map((t) => `${t.code} ${t.hours.toFixed(1)}`).join(' · ') || 'No hours yet'
              }
            >
              <TotalsTable totals={check.summary.totals} premiums={check.summary.premiums} onPick={setPicked} />
            </Fold>
            {/* Outside the fold: a closed <details> hides everything in it, even a modal. */}
            <CodeDaysDialog line={picked} days={check.days} onClose={() => setPicked(null)} />
          </>
        )}
      </section>
    </>
  );
}
