import { createContext, useContext } from 'react';
import type { DayEnv } from '../engine/period';
import type { RateChange } from '../engine/rates';
import type { ResolvedSchedule, ScheduleSet } from '../engine/schedule';
import type { LiveDays } from './useLiveDays';
import type { TaxSettings } from '../engine/taxes';
import type { Budget } from '../engine/budget';
import type { Payslip, Payslips } from '../engine/payslips';
import type { BankPrefs, BankSnapshot } from '../engine/bank';
import type { LooseReceipt, Split, Splits } from '../engine/splits';
import type { SharingSettings } from './sharing';

export interface UserData {
  /** The household: the owner's budget, bank settings, pay and schedule. */
  uid: string;
  /** The signed-in person: their own bank, receipts, splits, chats and sharing settings are kept under it. */
  selfUid: string;
  /** The owner's partner is signed in: she edits the shared budget, not the owner's hours, schedules, pay or taxes. */
  partner: boolean;
  /** The other person in the household (null when nobody else has joined yet), and their first name. */
  peerUid: string | null;
  peerName: string;
  /** This person's sharing settings: what of their own the other sees. */
  sharing: SharingSettings | null;
  /** First names for sharing ("Send to Jordan"): the owner's, and the signed-in person's. */
  ownerName: string;
  selfName: string;
  rates: RateChange[];
  scheduleSet: ScheduleSet;
  /** Schedules with their start dates worked out. */
  schedules: ResolvedSchedule[];
  /** Everything the pay calculations need besides the saved days. */
  env: DayEnv;
  /** Saved days from the previous pay period through the next, kept live so those screens open instantly. */
  window: LiveDays & { start: string; end: string };
  /** null until set up in Settings; take-home pay is shown only once it is. */
  tax: TaxSettings | null;
  saveRates: (rates: RateChange[]) => Promise<void>;
  saveTax: (tax: TaxSettings) => Promise<void>;
  saveScheduleSet: (set: ScheduleSet) => Promise<void>;
  /** Bills and other income. */
  budget: Budget;
  /** Saves only the fields given; pass just what changed (e.g. `{ bills }`) so other devices' edits are kept. */
  saveBudget: (patch: Partial<Budget>) => Promise<void>;
  /** Actual payslip amounts, by pay period start. */
  payslips: Payslips;
  savePayslip: (periodStart: string, slip: Payslip | null) => Promise<void>;
  /** Balances and transactions from the connected bank, without accounts set to Ignore; null when none is connected (or not loaded yet). */
  bank: BankSnapshot | null;
  /** This person's own bank connection, every account (for Bank connection settings). */
  bankAll: BankSnapshot | null;
  bankPrefs: BankPrefs;
  /** Saves only the fields given; pass just what changed, never `{ ...bankPrefs }` (the server writes here too). */
  saveBankPrefs: (patch: Partial<BankPrefs>) => Promise<void>;
  /** Charges split across categories, by transaction id. */
  splits: Splits;
  /** Stamps when it was saved. */
  saveSplit: (split: Omit<Split, 'saved'>) => Promise<void>;
  deleteSplit: (txnId: string) => Promise<void>;
  /** Receipts waiting for their charge, or paid with cash or another account. Newest first. */
  receipts: LooseReceipt[];
  saveReceipt: (r: Omit<LooseReceipt, 'saved'>) => Promise<void>;
  deleteReceipt: (id: string) => Promise<void>;
}

export const UserDataContext = createContext<UserData | null>(null);

export function useUserData(): UserData {
  const ctx = useContext(UserDataContext);
  if (!ctx) throw new Error('useUserData must be used inside <UserDataProvider>');
  return ctx;
}
