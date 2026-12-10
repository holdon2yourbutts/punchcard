import type { BankAccount } from '../engine/bank';
import type { BillsCoverage, TransferPlan } from '../engine/accounts';
import { fmtDate, money } from './format';
import Fold from './Fold';
import { href } from './route';

const names = (xs: BankAccount[], fallback: string) => (xs.length === 1 ? xs[0].name : fallback);

/** Whether the Bills account covers what's due before payday, in a sentence. */
export function CoverageLine({ c, accounts }: { c: BillsCoverage; accounts: BankAccount[] }) {
  const name = names(accounts, 'Your Bills accounts');
  if (!c.due.length) return <p className="small">{name} has {money(c.balance)}. Nothing it pays is due before {fmtDate(c.until)}.</p>;
  return c.short > 0 ? (
    <p className="small down">
      {name} has {money(c.balance)}, but {money(c.dueTotal)} is due before {fmtDate(c.until)}. <strong>Move {money(c.short)} to it now</strong> to cover{' '}
      {c.due.map((b) => b.name).join(', ')}.
    </p>
  ) : (
    <p className="small">
      {name} has {money(c.balance)}: covers the {money(c.dueTotal)} due before {fmtDate(c.until)}, with {money(c.spare)} to spare.
    </p>
  );
}

/**
 * What to move to the Bills and Savings accounts from each paycheck, with whether the Bills account covers what's due
 * before payday. `next` marks the paycheck coming next ('check1' or 'check2').
 */
export default function TransferPlanCard({ plan, coverage, billsAccounts, savingsAccounts, next }: {
  plan: TransferPlan;
  coverage: BillsCoverage | null;
  billsAccounts: BankAccount[];
  savingsAccounts: BankAccount[];
  next?: string;
}) {
  const bills = names(billsAccounts, 'Bills');
  const savings = names(savingsAccounts, 'Savings');
  const shown = plan.transfers.filter((t) => t.total > 0);
  return (
    <section className="card">
      <h2>Payday moves</h2>
      {coverage && <CoverageLine c={coverage} accounts={billsAccounts} />}
      {!shown.length ? (
        <p className="muted small">
          Nothing to move yet. <a href={href({ view: 'bills' })}>Add bills</a>{plan.hasSavings && ' or set-asides'} to see what each paycheck should move.
        </p>
      ) : (
        <ul className="moves">
          {shown.map((t) => (
            <li key={t.source} className={t.source === next ? 'next' : ''}>
              <Fold
                title={`${t.label}${t.source === next ? ' (next)' : ''}`}
                summary={[t.toBills > 0 && `${money(t.toBills)} to ${bills}`, t.toSavings > 0 && `${money(t.toSavings)} to ${savings}`].filter(Boolean).join(' · ')}
                remember={`moves.${t.source}`}
              >
                <table className="breakdown">
                  <tbody>
                    {t.bills.map((b) => <tr key={b.id}><td>{b.name}</td><td className="num">{money(b.amount)}</td></tr>)}
                    {t.savings.map((x) => <tr key={x.id}><td>{x.name} <span className="muted small">(savings, half a month)</span></td><td className="num">{money(x.amount)}</td></tr>)}
                  </tbody>
                  <tfoot><tr className="total"><td>Move</td><td className="num">{money(t.total)}</td></tr></tfoot>
                </table>
              </Fold>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">
        Bills count as a monthly amount (a yearly bill is 1/12 each month), so the money is waiting when one comes due. Set these up as recurring transfers at
        your credit union and they'll happen on their own.
      </p>
    </section>
  );
}
