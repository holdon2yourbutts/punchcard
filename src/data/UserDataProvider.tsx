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
import { watchSharedBank, watchSharing, type SharingSettings } from './sharing';
import { UserDataContext, type UserData } from './userData';

/** The days kept live: the day before the previous pay period through the end of the next one. */
function dayWindow(today: string) {
  const current = getPayPeriod(today);
  return { start: addDays(shiftPayPeriod(current, -1).start, -1), end: shiftPayPeriod(current, 1).end };
}

const READ_ONLY = () => Promise.reject(new Error("You're viewing shared finances: they can't be changed here."));

/**
 * Keeps the user's rates, schedules and nearby days live (from the device copy first, then the server).
 * `uid` is whose finances are shown; a partner (`readOnly`) sees the owner's, with the bank limited to what's shared,
 * and has her own Ask Claude chats under `selfUid`.
 */
export function UserDataProvider({ uid, selfUid = uid, readOnly = false, ownerName = '', selfName = '', children }: { uid: string; selfUid?: string; readOnly?: boolean; ownerName?: string; selfName?: string; children: ReactNode }) {
  const [rates, setRates] = useState<RateChange[] | null>(null);
  const [tax, setTax] = useState<TaxSettings | null>(null);
  const [scheduleSet, setScheduleSet] = useState<ScheduleSet | null>(null);
  const [budget, setBudget] = useState<Budget | null>(null);
  const [payslips, setPayslips] = useState<Payslips>({});
  const [bank, setBank] = useState<BankSnapshot | null>(null);
  const [bankPrefs, setBankPrefs] = useState<BankPrefs>({ checkingAccount: null, ...NO_CHOICES, billLinks: {}, budgets: {}, ignoredRecurring: [], autoSort: true, claudeChecked: [], autoSorted: null });
  const [splits, setSplits] = useState<Splits>({});
  const [receipts, setReceipts] = useState<LooseReceipt[]>([]);
  const [sharing, setSharing] = useState<SharingSettings | null>(null);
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
    // A partner reads only the shared copy (shared accounts, hidden transactions left out), splits included.
    const stopBank = readOnly
      ? watchSharedBank(uid, (b, s) => { setBank(b); setSplits(s); }, (e) => console.error(e))
      : watchBank(uid, setBank, (e) => console.error(e));
    const stopBankPrefs = watchBankPrefs(uid, setBankPrefs, (e) => console.error(e));
    const stopSplits = readOnly ? () => {} : watchSplits(uid, setSplits, (e) => console.error(e));
    const stopSharing = readOnly ? () => {} : watchSharing(uid, setSharing, (e) => console.error(e));
    const stopReceipts = watchReceipts(uid, setReceipts, (e) => console.error(e));
    return () => {
      stopBank();
      stopSharing();
      stopBankPrefs();
      stopSplits();
      stopReceipts();
      stopRates();
      stopSchedules();
      stopBudget();
    };
  }, [uid, readOnly]);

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
    if (readOnly || !shownBank || shownBank.revoked) return;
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
  }, [uid, readOnly, shownBank, splits, receipts]);

  const value = useMemo((): UserData | null => {
    if (!rates || !scheduleSet || !budget) return null;
    const schedules = resolveSchedules(scheduleSet);
    // A partner can't change anything (firestore.rules enforces it; this keeps the app from trying).
    const w = <T,>(save: T): T => (readOnly ? (READ_ONLY as T) : save);
    return {
      uid,
      selfUid,
      readOnly,
      sharing,
      ownerName,
      selfName,
      rates,
      scheduleSet,
      schedules,
      env: { schedules, rates, today, ctx: { codes: PAY_CODES, rules: DEFAULT_RULES, lunch: DEFAULT_LUNCH } },
      window: { ...live, ...range },
      tax,
      saveRates: w((r) => saveRates(uid, r)),
      saveTax: w((t) => saveTax(uid, t)),
      saveScheduleSet: w((s) => saveSchedules(uid, s)),
      budget,
      // Bills are diffed against the copy on screen, so only what this save changed is written.
      saveBudget: w((b) => saveBudget(uid, b, budget)),
      payslips,
      savePayslip: w((start, slip) => savePayslip(uid, start, slip)),
      bank: shownBank,
      bankAll: bank,
      bankPrefs,
      // Diffed against the copy on screen, so only what this save changed is written.
      saveBankPrefs: w((p) => saveBankPrefs(uid, p, bankPrefs)),
      splits,
      saveSplit: w((s) => saveSplit(uid, s)),
      deleteSplit: w((id) => deleteSplit(uid, id)),
      receipts,
      saveReceipt: w((r) => saveReceipt(uid, r)),
      deleteReceipt: w((id) => deleteReceipt(uid, id)),
    };
  }, [uid, selfUid, readOnly, sharing, ownerName, selfName, rates, tax, scheduleSet, budget, payslips, bank, shownBank, bankPrefs, splits, receipts, today, live, range]);

  if (!value) return error ? <p className="warn">{error}</p> : <p className="muted">Loading…</p>;
  return <UserDataContext.Provider value={value}>{children}</UserDataContext.Provider>;
}
