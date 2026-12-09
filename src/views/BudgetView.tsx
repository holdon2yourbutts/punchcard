import { useState } from 'react';
import { useMoney } from '../data/useMoney';
import { useUserData } from '../data/userData';
import { NOT_SPENDING } from '../engine/bank';
import { daysInMonth } from '../engine/dates';
import { billFromRecurring, type Recurring } from '../engine/recurring';
import MonthPlanCard from '../ui/MonthPlanCard';
import AdvisorCard from '../ui/AdvisorCard';
import ErrorBoundary from '../ui/ErrorBoundary';
import RepeatingCard from '../ui/RepeatingCard';
import SafeToSpendCard from '../ui/SafeToSpendCard';
import SpendingCard from '../ui/SpendingCard';
import { href } from '../ui/route';

const newId = () => (crypto.randomUUID?.() ?? String(Date.now() + Math.random())).slice(0, 8);

/** Budgeting in one place: safe to spend, spending against budgets, the monthly plan, repeating charges. */
export default function BudgetView() {
  const { uid, budget, saveBudget, bank, bankPrefs, saveBankPrefs } = useUserData();
  const mp = useMoney();
  const { today, y, m, safe, checking, status, plan, repeating } = mp;
  const [message, setMessage] = useState('');
  const fail = (e: unknown) => {
    console.error(e);
    setMessage("Couldn't save. Check your connection and try again.");
  };

  const addBill = (r: Recurring) => {
    setMessage('');
    saveBudget({ ...budget, bills: [...budget.bills, billFromRecurring(r, newId(), today)] })
      .then(() => setMessage(`Added ${r.name} as a monthly autopay bill. Change it in Bills & Income.`), fail);
  };
  const setIgnored = (ignoredRecurring: string[]) => saveBankPrefs({ ...bankPrefs, ignoredRecurring }).catch(fail);

  const bankOn = !!bank && !bank.revoked;
  return (
    <>
      {!bankOn && (
        <section className="card">
          <h2>Budget</h2>
          <p className="muted">
            <a href={href({ view: 'settings' })}>Connect your bank</a> to see what's safe to spend, track spending against budgets, and find repeating charges.
          </p>
        </section>
      )}
      {bankOn && !checking && (
        <p className="muted small">Pick your checking account in <a href={href({ view: 'settings' })}>Settings</a> to see what's safe to spend.</p>
      )}
      {bankOn && (
        <ErrorBoundary
          name="Ask Claude"
          resetLabel="Clear the conversation"
          onReset={() => {
            try {
              localStorage.removeItem(`punchcard.advisor.${uid}`);
            } catch {
              /* nothing saved */
            }
          }}
        >
          <AdvisorCard mp={mp} />
        </ErrorBoundary>
      )}
      {safe && checking && <SafeToSpendCard s={safe} accountName={checking.name} hasBudgets={!!status?.budgeted} />}
      {status && (
        <SpendingCard
          status={status}
          monthName={mp.monthName}
          monthDone={Number(today.slice(8)) / daysInMonth(y, m)}
          categories={mp.categories.filter((c) => c !== NOT_SPENDING)}
          budgets={bankPrefs.budgets}
          lastMonth={mp.lastMonth}
          onSave={(budgets) => saveBankPrefs({ ...bankPrefs, budgets })}
        />
      )}
      {message && <p className={message.startsWith("Couldn't") ? 'warn' : 'muted small'}>{message}</p>}
      {bankOn && (
        <RepeatingCard
          items={repeating}
          dismissed={bankPrefs.ignoredRecurring.length}
          onAdd={addBill}
          onIgnore={(r) => setIgnored([...bankPrefs.ignoredRecurring, r.key])}
          onRestore={() => setIgnored([])}
        />
      )}
      {plan && <MonthPlanCard plan={plan} extra={mp.extraPay} takeHome={mp.takeHome} />}
    </>
  );
}
