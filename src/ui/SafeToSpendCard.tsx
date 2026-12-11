import type { CardDue } from '../engine/accounts';
import type { SafeToSpend } from '../engine/spendPlan';
import { href } from './route';
import { fmtDate, money } from './format';

const names = (xs: { name: string }[]) => xs.map((x) => x.name || 'Unnamed').join(', ');

/** When it's below zero: the biggest piece taking it there, and what would help. */
function shortBy(s: SafeToSpend, accountName: string, cardsSet: boolean): string {
  const pieces = [
    { amount: s.owed, text: cardsSet
        ? `credit card payments due before payday (${money(s.owed)}). Paying less than the statement balance leaves more now, but the rest carries interest.`
        : `what you owe on credit cards (${money(s.owed)}), counted as due now. Set each card's due day in Settings → Bank connection so only payments due before payday count.` },
    { amount: s.billTotal, text: `bills due before payday (${money(s.billTotal)}). See whether any can wait until ${fmtDate(s.payday)} without a late fee.` },
    { amount: s.held, text: `what your everyday budgets still need (${money(s.held)}). Spending less in those categories frees it up.` },
  ].filter((p) => p.amount > 0);
  const top = pieces.sort((a, b) => b.amount - a.amount)[0];
  return `You're ${money(-s.amount)} short before payday. ${accountName} has ${money(s.balance)}; the biggest piece is ${top ? top.text : 'what comes out before payday.'}`;
}

/** What's left for extras before the next paycheck, as a daily amount, with how it's figured always in view. */
export default function SafeToSpendCard({ s, accountName, hasBudgets, hasBillsAccount = false, cards = [] }: { s: SafeToSpend; accountName: string; hasBudgets: boolean; hasBillsAccount?: boolean; cards?: CardDue[] }) {
  const negative = s.amount < 0;
  const counted = cards.filter((c) => c.beforePayday && c.amount > 0);
  const later = cards.filter((c) => !c.beforePayday && c.amount > 0);
  const unset = cards.some((c) => !c.due && c.owed > 0);
  const cardLine = (c: CardDue) => `${c.name} ${money(c.amount)}${c.due ? ` due ${fmtDate(c.due)}` : ''}`;
  const dayWord = `${s.days} day${s.days === 1 ? '' : 's'}`;
  return (
    <section className="card">
      <h2>Free until payday</h2>
      {negative ? (
        <>
          <p className="gross down">{money(s.amount)}</p>
          <p className="small">{shortBy(s, accountName, !unset)}</p>
        </>
      ) : (
        <>
          <p className="gross">
            ≈ {money(s.perDay)} <span className="gross-unit">a day for {dayWord}</span>
          </p>
          <p className="muted small">
            {money(s.amount)} left for extras until {fmtDate(s.payday)}, after bills, card payments and your everyday budgets.
          </p>
        </>
      )}
      <table className="breakdown">
        <caption className="sr-only">How it's figured</caption>
        <tbody>
          <tr><td>{accountName} now</td><td className="num">{money(s.balance)}</td></tr>
          {(s.owed > 0 || later.length > 0) && (
            <tr>
              <td>
                Credit card payments before payday
                {counted.length > 0 && <div className="muted small">{counted.map(cardLine).join(', ')}</div>}
                {later.length > 0 && <div className="muted small">Due after payday, not counted: {later.map(cardLine).join(', ')}</div>}
                {unset && <div className="muted small">Whole balance counted where no due day is set. <a href={href({ view: 'settings', section: 'bank' })}>Set due days</a></div>}
              </td>
              <td className="num">{s.owed ? `−${money(s.owed)}` : '–'}</td>
            </tr>
          )}
          <tr>
            <td>{hasBillsAccount ? `Bills ${accountName} pays before payday` : 'Bills before payday'}{s.bills.length > 0 && <div className="muted small">{names(s.bills)}</div>}</td>
            <td className="num">{s.billTotal ? `−${money(s.billTotal)}` : '–'}</td>
          </tr>
          {s.incomeTotal > 0 && (
            <tr><td>Other money coming in<div className="muted small">{names(s.income)}</div></td><td className="num">+{money(s.incomeTotal)}</td></tr>
          )}
          <tr>
            <td>
              Everyday budgets
              <div className="muted small">{hasBudgets ? `What groceries, gas and the like still need for ${dayWord}` : 'Set budgets on the spending card to hold back groceries, gas and the like'}</div>
            </td>
            <td className="num">{s.held ? `−${money(s.held)}` : '–'}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr className="total"><td>Free until payday</td><td className={`num${negative ? ' down' : ''}`}>{money(s.amount)}</td></tr>
        </tfoot>
      </table>
    </section>
  );
}
