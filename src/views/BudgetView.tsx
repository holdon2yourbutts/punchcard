import { useState } from 'react';
import { useMoney } from '../data/useMoney';
import { useUserData } from '../data/userData';
import { NOT_SPENDING } from '../engine/bank';
import { daysInMonth } from '../engine/dates';
import { billFromRecurring, type Recurring } from '../engine/recurring';
import MonthPlanCard from '../ui/MonthPlanCard';
import RepeatingCard from '../ui/RepeatingCard';
import SafeToSpendCard from '../ui/SafeToSpendCard';
import TransferPlanCard from '../ui/TransferPlanCard';
import SpendingCard from '../ui/SpendingCard';
import { href } from '../ui/route';
import { sendToOwner } from '../data/inbox';
import { settled } from '../data/store';
import SentPlans from '../ui/SentPlans';

const newId = () => (crypto.randomUUID?.() ?? String(Date.now() + Math.random())).slice(0, 8);

/** Budgeting in one place: safe to spend, spending against budgets, the monthly plan, repeating charges. */
export default function BudgetView() {
  const { budget, saveBudget, bank, bankPrefs, saveBankPrefs, readOnly, uid, selfUid, ownerName, selfName } = useUserData();
  /** A partner plans budgets and sends them for review (src/data/inbox.ts). */
  const proposeBudgets = async (budgets: Record<string, number>) => {
    await settled(sendToOwner(uid, selfUid, selfName, { kind: 'budget', text: '', budgets }).then(() => undefined), () => setMessage("Couldn't save. Check your connection and try again."));
    setMessage(`Sent to ${ownerName} to review. You'll see here when it's applied.`);
  };
  const mp = useMoney();
  const { today, y, m, safe, checking, status, plan, repeating } = mp;
  const [message, setMessage] = useState('');
  const fail = (e: unknown) => {
    console.error(e);
    setMessage("Couldn't save. Check your connection and try again.");
  };

  const addBill = (r: Recurring) => {
    setMessage('');
    saveBudget({ bills: [...budget.bills, billFromRecurring(r, newId(), today)] })
      .then(() => setMessage(`Added ${r.name} as a monthly autopay bill. Change it in Bills & Income.`), fail);
  };
  const setIgnored = (ignoredRecurring: string[]) => saveBankPrefs({ ignoredRecurring }).catch(fail);

  const bankOn = !!bank && !bank.revoked;
  return (
    <>
      {!bankOn && (
        <section className="card">
          <h2>Budget</h2>
          {readOnly ? (
            <p className="muted">No bank accounts are shared with you yet.</p>
          ) : (
            <p className="muted">
              <a href={href({ view: 'settings', section: 'bank' })}>Connect your bank</a> to see what's free until payday, track spending against budgets, and find repeating charges.
            </p>
          )}
        </section>
      )}
      {bankOn && !checking && !readOnly && (
        <p className="muted small">Set which account is Everyday in <a href={href({ view: 'settings', section: 'bank' })}>Settings → Bank connection</a> to see what's free until payday.</p>
      )}
      {safe && checking && <SafeToSpendCard s={safe} accountName={checking.name} hasBudgets={!!status?.budgeted} hasBillsAccount={mp.billsAccounts.length > 0} cards={mp.cardDue} />}
      {mp.transfers && (
        <TransferPlanCard
          plan={mp.transfers}
          coverage={mp.coverage}
          billsAccounts={mp.billsAccounts}
          savingsAccounts={mp.savingsAccounts}
          next={Number(mp.payday.slice(8)) < 12 ? 'check1' : 'check2'}
        />
      )}
      {status && (
        <SpendingCard
          status={status}
          monthName={mp.monthName}
          monthDone={Number(today.slice(8)) / daysInMonth(y, m)}
          categories={mp.categories.filter((c) => c !== NOT_SPENDING)}
          budgets={bankPrefs.budgets}
          lastMonth={mp.lastMonth}
          onSave={readOnly ? proposeBudgets : (budgets) => saveBankPrefs({ budgets })}
          proposeTo={readOnly ? ownerName : undefined}
        />
      )}
      {message && <p className={message.startsWith("Couldn't") ? 'warn' : 'muted small'}>{message}</p>}
      {bankOn && !readOnly && (
        <RepeatingCard
          items={repeating}
          dismissed={bankPrefs.ignoredRecurring.length}
          onAdd={addBill}
          onIgnore={(r) => setIgnored([...bankPrefs.ignoredRecurring, r.key])}
          onRestore={() => setIgnored([])}
        />
      )}
      {readOnly && <SentPlans />}
      {plan && <MonthPlanCard plan={plan} extra={mp.extraPay} takeHome={mp.takeHome} />}
    </>
  );
}
