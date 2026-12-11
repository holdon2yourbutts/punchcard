import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addDays, localToday } from '../engine/dates';
import { DEFAULT_LUNCH, DEFAULT_RULES } from '../engine/defaults';
import { PAY_CODES } from '../engine/payCodes';
import { getPayPeriod, shiftPayPeriod } from '../engine/payPeriod';
import type { RateChange } from '../engine/rates';
import { resolveSchedules, type ScheduleSet } from '../engine/schedule';
import { deleteReceipt, deleteSplit, saveReceipt, saveSplit, watchReceipts, watchSplits, saveBankPrefs, saveBudget, savePayslip, saveRates, saveSchedules, saveTax, watchBank, watchBankPrefs, watchBudget, watchProfile, watchSchedules } from './store';
import { NO_CHOICES, type BankPrefs, type BankSnapshot } from '../engine/bank';
import type { Budget } from '../engine/budget';
import type { Payslips } from '../engine/payslips';
import { chargeFor, partsFromItems, resolveSplits, type LooseReceipt, type Splits } from '../engine/splits';
import type { TaxSettings } from '../engine/taxes';
import { useLiveDays } from './useLiveDays';
import { UserDataContext, type UserData } from './userData';

/** The days kept live: the day before the previous pay period through the end of the next one. */
function dayWindow(today: string) {
  const current = getPayPeriod(today);
  return { start: addDays(shiftPayPeriod(current, -1).start, -1), end: shiftPayPeriod(current, 1).end };
}

/** Keeps the user's rates, schedules and nearby days live (from the device copy first, then the server). */
export function UserDataProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const [rates, setRates] = useState<RateChange[] | null>(null);
  const [tax, setTax] = useState<TaxSettings | null>(null);
  const [scheduleSet, setScheduleSet] = useState<ScheduleSet | null>(null);
  const [budget, setBudget] = useState<Budget | null>(null);
  const [payslips, setPayslips] = useState<Payslips>({});
  const [bank, setBank] = useState<BankSnapshot | null>(null);
  const [bankPrefs, setBankPrefs] = useState<BankPrefs>({ checkingAccount: null, ...NO_CHOICES, billLinks: {}, budgets: {}, ignoredRecurring: [], autoSort: true, claudeChecked: [], autoSorted: null });
  const [splits, setSplits] = useState<Splits>({});
  const [receipts, setReceipts] = useState<LooseReceipt[]>([]);
  const [error, setError] = useState('');
  const today = localToday();
  const range = useMemo(() => dayWindow(today), [today]);
  const live = useLiveDays(uid, range.start, range.end);

  useEffect(() => {
    const fail = (e: Error) => {
      console.error(e);
      setError("Couldn't load your settings. Check your connection, and that the Firestore rules are published.");
    };
    const stopRates = watchProfile(
      uid,
      (p) => {
        setRates(p.rates);
        setTax(p.tax);
        setPayslips(p.payslips);
      },
      fail,
    );
    const stopSchedules = watchSchedules(uid, setScheduleSet, fail);
    const stopBudget = watchBudget(uid, setBudget, fail);
    // Bank data is extra: if it can't load, the rest of the app still works.
    const stopBank = watchBank(uid, setBank, (e) => console.error(e));
    const stopBankPrefs = watchBankPrefs(uid, setBankPrefs, (e) => console.error(e));
    const stopSplits = watchSplits(uid, setSplits, (e) => console.error(e));
    const stopReceipts = watchReceipts(uid, setReceipts, (e) => console.error(e));
    return () => {
      stopBank();
      stopBankPrefs();
      stopSplits();
      stopReceipts();
      stopRates();
      stopSchedules();
      stopBudget();
    };
  }, [uid]);

  // Accounts set to Ignore are left out everywhere but Bank connection settings.
  const shownBank = useMemo((): BankSnapshot | null => {
    const roles = bankPrefs.accountRoles ?? {};
    if (!bank || !Object.values(roles).includes('ignore')) return bank;
    const keep = (id: string) => roles[id] !== 'ignore';
    return { ...bank, accounts: bank.accounts.filter((a) => keep(a.id)), transactions: bank.transactions.filter((t) => keep(t.account)) };
  }, [bank, bankPrefs.accountRoles]);

  // A receipt waiting for its charge is attached once a charge with the same total posts: it becomes that charge's split.
  const attaching = useRef(new Set<string>());
  useEffect(() => {
    if (!shownBank || shownBank.revoked) return;
    const taken = new Set(resolveSplits(shownBank.transactions, splits).keys());
    for (const r of receipts) {
      if (r.status !== 'waiting' || attaching.current.has(r.id)) continue;
      const t = chargeFor(r, shownBank.transactions, taken);
      if (!t) continue;
      taken.add(t.id);
      attaching.current.add(r.id);
      saveSplit(uid, { txnId: t.id, date: t.date, total: -t.amount, description: t.description, parts: partsFromItems(r.items, -t.amount), source: 'receipt', store: r.store || undefined, items: r.items })
        .then(() => deleteReceipt(uid, r.id))
        .catch((e) => {
          console.error('attaching a receipt failed', e);
          attaching.current.delete(r.id);
        });
    }
  }, [uid, shownBank, splits, receipts]);

  const value = useMemo((): UserData | null => {
    if (!rates || !scheduleSet || !budget) return null;
    const schedules = resolveSchedules(scheduleSet);
    return {
      uid,
      rates,
      scheduleSet,
      schedules,
      env: { schedules, rates, today, ctx: { codes: PAY_CODES, rules: DEFAULT_RULES, lunch: DEFAULT_LUNCH } },
      window: { ...live, ...range },
      tax,
      saveRates: (r) => saveRates(uid, r),
      saveTax: (t) => saveTax(uid, t),
      saveScheduleSet: (s) => saveSchedules(uid, s),
      budget,
      // Bills are diffed against the copy on screen, so only what this save changed is written.
      saveBudget: (b) => saveBudget(uid, b, budget),
      payslips,
      savePayslip: (start, slip) => savePayslip(uid, start, slip),
      bank: shownBank,
      bankAll: bank,
      bankPrefs,
      // Diffed against the copy on screen, so only what this save changed is written.
      saveBankPrefs: (p) => saveBankPrefs(uid, p, bankPrefs),
      splits,
      saveSplit: (s) => saveSplit(uid, s),
      deleteSplit: (id) => deleteSplit(uid, id),
      receipts,
      saveReceipt: (r) => saveReceipt(uid, r),
      deleteReceipt: (id) => deleteReceipt(uid, id),
    };
  }, [uid, rates, tax, scheduleSet, budget, payslips, bank, shownBank, bankPrefs, splits, receipts, today, live, range]);

  if (!value) return error ? <p className="warn">{error}</p> : <p className="muted">Loading…</p>;
  return <UserDataContext.Provider value={value}>{children}</UserDataContext.Provider>;
}
