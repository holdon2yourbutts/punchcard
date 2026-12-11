import { paycheckArrival, type FlowRow } from '../engine/budget';
import { addDays, parseDate } from '../engine/dates';
import { nextPaycheckPeriod } from '../engine/payPeriod';
import { deductionsToReview, paycheckTaxes, takeHomeSettings } from '../engine/taxes';
import { useMoney } from '../data/useMoney';
import { useMonthFlow } from '../data/useMonthFlow';
import { usePaychecks } from '../data/usePaychecks';
import { useUserData } from '../data/userData';
import BillMarks from '../ui/BillMarks';
import { fmtDate, money } from '../ui/format';
import { href } from '../ui/route';
import { rememberQuoteThemes } from '../ui/quoteStore';
import { onPaceOver } from '../engine/spendPlan';
import { useEffect } from 'react';
import InboxCard from '../ui/InboxCard';

/** Days of bills and deposits listed on Home. */
const SOON_DAYS = 14;
const SOON_MAX = 6;

/** A glance: four numbers that each open their page, what's due in the next two weeks, and anything needing attention. */
export default function HomeView() {
  const { env, tax, budget, bank, readOnly } = useUserData();
  const mp = useMoney();
  const { today, safe, status, checking, repeating, coverage } = mp;
  const billsShort = !!coverage && coverage.short > 0;
  const bankOn = !!bank && !bank.revoked;

  // What tomorrow's opening quote should be about.
  const signals = {
    owed: mp.owed,
    overBudget: !!status?.rows.some((r) => (r.left !== null && r.left < 0) || onPaceOver(r)),
    safeNegative: !!safe && safe.amount < 0,
    billsShort,
    hasKids: (budget.household?.kids.length ?? 0) > 0,
    saving: (budget.setAsides ?? []).some((s) => s.amount > 0) || mp.savingsAccounts.length > 0,
  };
  const signalKey = JSON.stringify(signals);
  useEffect(() => rememberQuoteThemes(JSON.parse(signalKey)), [signalKey]);

  const period = nextPaycheckPeriod(today);
  const { paychecks } = usePaychecks(period.start, 1);
  const check = paychecks?.[0];
  const t = takeHomeSettings(tax);
  const checkAmount = check ? (t ? paycheckTaxes(check.summary.gross, t, { year: parseDate(check.payDate)[0], date: check.payDate }).net : check.summary.gross) : null;
  const lands = check ? paycheckArrival(check.period, budget.paycheckDayEarly) : null;

  const thisMonth = useMonthFlow(mp, 0);
  const nextMonth = useMonthFlow(mp, 1);
  const end = addDays(today, SOON_DAYS);
  const open = (r: FlowRow) => !thisMonth.isPaid(r) && !nextMonth.isPaid(r);
  const soon = [...thisMonth.rows, ...nextMonth.rows]
    .filter((r, i, all) => all.findIndex((x) => x.key === r.key) === i)
    .filter((r) => r.date >= today && r.date <= end && open(r))
    .sort((a, b) => a.date.localeCompare(b.date));
  const soonBills = soon.filter((r) => r.kind === 'bill');
  const billTotal = soonBills.reduce((s, r) => s + r.amount, 0);
  const balance = thisMonth.balance;

  const overdue = thisMonth.rows.filter((r) => r.bill && r.date < today && !thisMonth.isPaid(r));
  const over = status?.rows.filter((r) => r.left !== null && r.left < 0) ?? [];
  const priceUp = repeating.some((r) => r.change && r.change.to > r.change.from);
  const toReview = t ? deductionsToReview(t.deductions, today) : [];
  const headsUp = toReview.length > 0 || billsShort || overdue.length > 0 || over.length > 0 || repeating.length > 0 || (balance && balance.low.balance < 0);

  return (
    <>
      {!readOnly && <InboxCard />}
      <div className="tiles">
        {safe ? (
          <a className="tile" href={href({ view: 'budget' })}>
            <span className="tile-label">Free until payday</span>
            {safe.amount < 0 ? (
              <>
                <strong className="down">{money(safe.amount)}</strong>
                <span className="tile-sub">Short before {fmtDate(safe.payday)}</span>
              </>
            ) : (
              <>
                <strong>≈ {money(safe.perDay)}<span className="tile-unit">/day</span></strong>
                <span className="tile-sub">{money(safe.amount)} for extras to {fmtDate(safe.payday)}</span>
              </>
            )}
          </a>
        ) : (
          <a className="tile" href={href({ view: 'settings', section: 'bank' })}>
            <span className="tile-label">Free until payday</span>
            <strong className="muted">–</strong>
            <span className="tile-sub">{readOnly ? 'Not shared with you' : bankOn ? 'Set your Everyday account' : 'Connect your bank'}</span>
          </a>
        )}

        <a className="tile" href={href({ view: 'pay', period: period.start })}>
          <span className="tile-label">Next paycheck</span>
          <strong>{checkAmount !== null ? money(checkAmount) : '…'}</strong>
          <span className="tile-sub">{lands ? `${fmtDate(lands)}${t ? ' · take-home' : ' · gross'}` : ' '}</span>
        </a>

        <a className="tile" href={href({ view: 'flow' })}>
          <span className="tile-label">Bills, next {SOON_DAYS} days</span>
          <strong>{money(billTotal)}</strong>
          <span className="tile-sub">{soonBills.length ? `${soonBills[0].label} · ${fmtDate(soonBills[0].date)}` : 'Nothing due'}</span>
        </a>

        <a className="tile" href={href({ view: 'flow' })}>
          <span className="tile-label">{checking ? 'Lowest this month' : 'Everyday'}</span>
          <strong className={balance && balance.low.balance < 0 ? 'down' : ''}>{balance ? money(balance.low.balance) : '–'}</strong>
          <span className="tile-sub">{balance ? (balance.low.key ? fmtDate(balance.low.date) : 'Stays at today’s balance') : 'Needs a bank connection'}</span>
        </a>
      </div>

      {headsUp && (
        <section className="card heads-up">
          <h2>Heads up</h2>
          <ul>
            {toReview.length > 0 && (
              <li className="down">
                {toReview.map((d) => d.name).join(', ')} {toReview.length === 1 ? 'is' : 'are'} past {toReview.length === 1 ? 'its' : 'their'} good-through date, so take-home may be off. Check a recent payslip.{' '}
                <a href={href({ view: 'settings', section: 'taxes' })}>Update deductions</a>
              </li>
            )}
            {billsShort && (
              <li className="down">
                Bills account is {money(coverage!.short)} short for what's due before {fmtDate(coverage!.until)}. Move it in now. <a href={href({ view: 'budget' })}>Payday moves</a>
              </li>
            )}
            {balance && balance.low.balance < 0 && (
              <li className="down">{checking?.name ?? 'Checking'} goes to {money(balance.low.balance)} on {fmtDate(balance.low.date)}. <a href={href({ view: 'flow' })}>See the month</a></li>
            )}
            {overdue.map((r) => (
              <li key={r.key} className="down">
                {thisMonth.missed(r) ? (
                  <>{r.label} ({money(r.amount)}, due {fmtDate(r.date)}) is on autopay, but no charge for it has shown up at the bank. Did it go through?</>
                ) : r.bill!.unpaid ? (
                  <>{r.label} ({money(r.amount)}, due {fmtDate(r.date)}) isn&rsquo;t paid yet. It&rsquo;s still counted as owed.</>
                ) : (
                  <>{r.label} ({money(r.amount)}) was due {fmtDate(r.date)} and isn&rsquo;t marked paid.</>
                )}{' '}
                <BillMarks b={r.bill!} missed={thisMonth.missed(r)} overdue />
              </li>
            ))}
            {over.length > 0 && (
              <li>
                Over budget: {over.map((r) => r.category).join(', ')}. <a href={href({ view: 'budget' })}>Budget</a>
              </li>
            )}
            {repeating.length > 0 && (
              <li>
                <a href={href({ view: 'budget' })}>
                  {repeating.length} repeating charge{repeating.length === 1 ? '' : 's'} to review{priceUp ? ' (a price went up)' : ''}
                </a>
              </li>
            )}
          </ul>
        </section>
      )}

      <section className="card">
        <h2>Next {SOON_DAYS} days</h2>
        {!thisMonth.group ? (
          <p className="muted">Loading…</p>
        ) : !soon.length ? (
          <p className="muted">
            {budget.bills.length || budget.incomes.length ? 'Nothing due or coming in.' : <><a href={href({ view: 'bills' })}>Add your bills</a> to see what's coming.</>}
          </p>
        ) : (
          <ul className="soon">
            {soon.slice(0, SOON_MAX).map((r) => (
              <li key={r.key} className={r.kind}>
                <span className="soon-date">{fmtDate(r.date)}</span>
                <span className="soon-label">{r.label}</span>
                <span className={`soon-amount${r.kind === 'bill' || r.kind === 'transfer' ? '' : ' up'}`}>{r.kind === 'bill' || r.kind === 'transfer' ? '−' : '+'}{money(r.amount)}</span>
              </li>
            ))}
          </ul>
        )}
        <a className="see-all" href={href({ view: 'flow' })}>
          {soon.length > SOON_MAX ? `${soon.length - SOON_MAX} more · ` : ''}Whole month ›
        </a>
      </section>

      {!env.schedules.length && (
        <p className="muted small">
          <a href={href({ view: 'schedules' })}>Set up your schedule</a> to project paychecks.
        </p>
      )}
    </>
  );
}
