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
import { mergeBanks, watchSharedBank, watchSharing, type SharingSettings } from './sharing';
import { UserDataContext, type UserData } from './userData';

/** The days kept live: the day before the previous pay period through the end of the next one. */
function dayWindow(today: string) {
  const current = getPayPeriod(today);
  return { start: addDays(shiftPayPeriod(current, -1).start, -1), end: shiftPayPeriod(current, 1).end };
}

const WORK_ONLY = () => Promise.reject(new Error('Hours, schedules, pay rate and taxes are changed from the account owner\'s phone.'));

/**
 * Keeps the household's data live (from the device copy first, then the server). `uid` is the household: the owner's
 * budget, bank settings, pay and schedule. `selfUid` is the signed-in person, whose own bank, receipts, splits, chats
 * and sharing settings are theirs. With a `partner` signed in, she edits the shared budget but not the owner's work
 * (hours, schedules, pay rate, taxes), and each sees the other's bank only through their shared copy.
 */
export function UserDataProvider({ uid, selfUid = uid, partner = false, ownerName = '', selfName = '', children }: { uid: string; selfUid?: string; partner?: boolean; ownerName?: string; selfName?: string; children: ReactNode }) {
  const [rates, setRates] = useState<RateChange[] | null>(null);
  const [tax, setTax] = useState<TaxSettings | null>(null);
  const [scheduleSet, setScheduleSet] = useState<ScheduleSet | null>(null);
  const [budget, setBudget] = useState<Budget | null>(null);
  const [payslips, setPayslips] = useState<Payslips>({});
  /** This person's own bank. */
  const [ownBank, setOwnBank] = useState<BankSnapshot | null>(null);
  /** The other person's shared copy (with the splits of what's in it) and cash receipts, tagged with whose they are. */
  const [peerData, setPeerData] = useState<{ uid: string; bank: BankSnapshot | null; splits: Splits; receipts: LooseReceipt[] } | null>(null);
  const [bankPrefs, setBankPrefs] = useState<BankPrefs>({ checkingAccount: null, ...NO_CHOICES, billLinks: {}, budgets: {}, ignoredRecurring: [], autoSort: true, claudeChecked: [], autoSorted: null });
  const [ownSplits, setOwnSplits] = useState<Splits>({});
  const [ownReceipts, setOwnReceipts] = useState<LooseReceipt[]>([]);
  const [sharing, setSharing] = useState<SharingSettings | null>(null);
  const [error, setError] = useState('');
  const today = localToday();
  const range = useMemo(() => dayWindow(today), [today]);
  const live = useLiveDays(uid, range.start, range.end);
  /** The other person: the owner, for a partner; for the owner, their partner once her app has opened. */
  const peerUid = partner ? uid : (sharing?.partnerUid ?? null);
  const peerName = partner ? ownerName : (sharing?.partnerName.split(/\s+/)[0] || sharing?.partnerEmail?.split('@')[0] || '');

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
    const stopBankPrefs = watchBankPrefs(uid, setBankPrefs, (e) => console.error(e));
    // This person's own things. Bank data is extra: if it can't load, the rest of the app still works.
    const stopBank = watchBank(selfUid, setOwnBank, (e) => console.error(e));
    const stopSplits = watchSplits(selfUid, setOwnSplits, (e) => console.error(e));
    const stopReceipts = watchReceipts(selfUid, setOwnReceipts, (e) => console.error(e));
    const stopSharing = watchSharing(selfUid, setSharing, (e) => console.error(e));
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
  }, [uid, selfUid]);

  // The other person's shared copy and cash receipts.
  useEffect(() => {
    if (!peerUid) return;
    const update = (patch: Partial<{ bank: BankSnapshot | null; splits: Splits; receipts: LooseReceipt[] }>) =>
      setPeerData((d) => ({ ...(d?.uid === peerUid ? d : { bank: null, splits: {}, receipts: [] }), ...patch, uid: peerUid }));
    const stopPeer = watchSharedBank(peerUid, (b, sp) => update({ bank: b, splits: sp }), (e) => console.error('shared bank', e));
    const stopPeerReceipts = watchReceipts(peerUid, (r) => update({ receipts: r.map((x) => ({ ...x, partner: true })) }), (e) => console.error('shared receipts', e));
    return () => {
      stopPeer();
      stopPeerReceipts();
    };
  }, [peerUid]);

  // Only the current other person's data counts (none until someone has joined).
  const peer = peerData && peerData.uid === peerUid ? peerData : null;
  const bank = useMemo(() => mergeBanks(ownBank, peer?.bank ?? null), [ownBank, peer?.bank]);
  const splits = useMemo(() => ({ ...(peer?.splits ?? {}), ...ownSplits }), [peer?.splits, ownSplits]);
  const receipts = useMemo(() => [...ownReceipts, ...(peer?.receipts ?? [])].sort((a, b) => b.date.localeCompare(a.date)), [ownReceipts, peer?.receipts]);

  // Accounts set to Ignore are left out everywhere but Bank connection settings.
  const shownBank = useMemo((): BankSnapshot | null => {
    const roles = bankPrefs.accountRoles ?? {};
    if (!bank || !Object.values(roles).includes('ignore')) return bank;
    const keep = (id: string) => roles[id] !== 'ignore';
    return { ...bank, accounts: bank.accounts.filter((a) => keep(a.id)), transactions: bank.transactions.filter((t) => keep(t.account)) };
  }, [bank, bankPrefs.accountRoles]);

  // A receipt waiting for its charge is attached once a charge with the same total posts: it becomes that charge's
  // split. Each person's own receipts, to their own charges.
  const attaching = useRef(new Set<string>());
  useEffect(() => {
    if (!ownBank || ownBank.revoked) return;
    const mine = ownBank.transactions;
    const taken = new Set(resolveSplits(mine, ownSplits).keys());
    for (const r of ownReceipts) {
      if (r.status !== 'waiting' || attaching.current.has(r.id)) continue;
      const t = chargeFor(r, mine, taken);
      if (!t) continue;
      taken.add(t.id);
      attaching.current.add(r.id);
      saveSplit(selfUid, { txnId: t.id, date: t.date, total: -t.amount, description: t.description, parts: partsFromItems(r.items, -t.amount), source: 'receipt', store: r.store || undefined, items: r.items })
        .then(() => deleteReceipt(selfUid, r.id))
        .catch((e) => {
          console.error('attaching a receipt failed', e);
          attaching.current.delete(r.id);
        });
    }
  }, [selfUid, ownBank, ownSplits, ownReceipts]);

  const value = useMemo((): UserData | null => {
    if (!rates || !scheduleSet || !budget) return null;
    const schedules = resolveSchedules(scheduleSet);
    // A partner doesn't change the owner's work: hours, schedules, pay rate, taxes (firestore.rules enforces it).
    const w = <T,>(save: T): T => (partner ? (WORK_ONLY as T) : save);
    return {
      uid,
      selfUid,
      partner,
      peerUid,
      peerName,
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
      saveBudget: (b) => saveBudget(uid, b, budget),
      payslips,
      savePayslip: w((start, slip) => savePayslip(uid, start, slip)),
      bank: shownBank,
      bankAll: ownBank,
      bankPrefs,
      // Diffed against the copy on screen, so only what this save changed is written.
      saveBankPrefs: (p) => saveBankPrefs(uid, p, bankPrefs),
      splits,
      saveSplit: (sp) => saveSplit(selfUid, sp),
      deleteSplit: (id) => deleteSplit(selfUid, id),
      receipts,
      saveReceipt: (r) => saveReceipt(selfUid, r),
      deleteReceipt: (id) => deleteReceipt(selfUid, id),
    };
  }, [uid, selfUid, partner, peerUid, peerName, ownBank, sharing, ownerName, selfName, rates, tax, scheduleSet, budget, payslips, shownBank, bankPrefs, splits, receipts, today, live, range]);

  if (!value) return error ? <p className="warn">{error}</p> : <p className="muted">Loading…</p>;
  return <UserDataContext.Provider value={value}>{children}</UserDataContext.Provider>;
}
