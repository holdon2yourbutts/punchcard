// Splitting one bank charge across categories: from a receipt Claude read (with its items), or by hand.
// A $142.67 Target charge becomes Baby & kids $48.10, Groceries $71.20, Household $23.37, and spending, budgets and
// Ask Claude count those parts instead of one "Shopping" charge.
import { dayDiff } from './dates';
import { descWords, NOT_SPENDING, type BankTxn } from './bank';

export interface SplitPart {
  category: string;
  /** Positive dollars. */
  amount: number;
}

export interface ReceiptItem {
  name: string;
  /** What the line cost; positive (discount, coupon and credit lines are left out). */
  amount: number;
  category: string;
}

/** Saved in users/{uid}/splits/{txnId}. */
export interface Split {
  txnId: string;
  /** The charge as it was when split, to find it again if the bank gives it a new id (pending → posted). */
  date: string;
  /** Positive. */
  total: number;
  description: string;
  parts: SplitPart[];
  source: 'receipt' | 'manual';
  /** From a receipt. */
  store?: string;
  items?: ReceiptItem[];
  /** Epoch ms. */
  saved: number;
}

export type Splits = Record<string, Split>;

/** Categories a receipt may add beyond the person's own, for things a bank charge never shows. */
export const RECEIPT_EXTRA_CATEGORIES = ['Baby & kids', 'Household', 'Personal care', 'Health', 'Pets', 'Clothing'];

const cents = (n: number) => Math.round(n * 100);
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Each split matched to a current transaction: by id, else (the bank re-issued it, as when a pending charge posts) a
 * charge of the same amount within 5 days that shares a word of the description and isn't split itself.
 */
export function resolveSplits(txns: BankTxn[], splits: Splits): Map<string, Split> {
  const out = new Map<string, Split>();
  const byId = new Map(txns.map((t) => [t.id, t]));
  const orphans: Split[] = [];
  for (const s of Object.values(splits)) {
    const t = byId.get(s.txnId);
    if (t && cents(-t.amount) === cents(s.total)) out.set(t.id, s);
    else if (!t) orphans.push(s);
  }
  for (const s of orphans) {
    const words = new Set(descWords(s.description));
    const hit = txns
      .filter((t) => !out.has(t.id) && !splits[t.id] && cents(-t.amount) === cents(s.total) && Math.abs(dayDiff(s.date, t.date)) <= 5 && descWords(t.description).some((w) => words.has(w)))
      .sort((a, b) => Math.abs(dayDiff(s.date, a.date)) - Math.abs(dayDiff(s.date, b.date)))[0];
    if (hit) out.set(hit.id, s);
  }
  return out;
}

/** The parts add up to the charge (to the cent) and each is a positive amount with a category. */
export function partsValid(parts: SplitPart[], total: number): boolean {
  return parts.length > 0 && parts.every((p) => p.category && cents(p.amount) > 0) && parts.reduce((s, p) => s + cents(p.amount), 0) === cents(total);
}

/**
 * Receipt items grouped by category and scaled to the charge, so tax, fees, a tip or a small misread spread across
 * the parts in proportion. Rounding is settled on the largest part so the parts add up to the cent.
 */
export function partsFromItems(items: ReceiptItem[], total: number): SplitPart[] {
  const sums = new Map<string, number>();
  for (const it of items.filter((i) => i.amount > 0)) sums.set(it.category, (sums.get(it.category) ?? 0) + it.amount);
  const raw = [...sums.entries()].filter(([, a]) => a > 0);
  const sum = raw.reduce((s, [, a]) => s + a, 0);
  if (!(sum > 0) || !(total > 0)) return [];
  const parts = raw.map(([category, a]) => ({ category, amount: round2((a / sum) * total) })).filter((p) => p.amount > 0);
  const off = cents(total) - parts.reduce((s, p) => s + cents(p.amount), 0);
  if (off && parts.length) {
    const big = parts.reduce((m, p) => (p.amount > m.amount ? p : m), parts[0]);
    big.amount = round2(big.amount + off / 100);
  }
  return parts.sort((a, b) => b.amount - a.amount);
}

/** What a receipt line is remembered by: lowercase letters and digits ("PAMPERS SWDLR SZ3 84CT" → "pampers swdlr sz3 84ct"). */
export const itemKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Applies the categories you chose for items before. */
export function applyItemRules(items: ReceiptItem[], rules: Record<string, string>): ReceiptItem[] {
  return items.map((it) => {
    const c = rules[itemKey(it.name)];
    return c ? { ...it, category: c } : it;
  });
}

/** The charge exactly matches the receipt total (to the cent). */
export const sameTotal = (t: BankTxn, total: number) => cents(-t.amount) === cents(total);

/**
 * Charges a receipt could be for, best first: money out within 7 days of its date (any date when it has none), close
 * in amount. A store name in the description allows more difference (a tip, cash back); without it, within $1.
 */
export function receiptCandidates(txns: BankTxn[], receipt: { store: string; date: string; total: number }, taken: Set<string> = new Set()): BankTxn[] {
  const storeWords = descWords(receipt.store).filter((w) => w.length > 2);
  const scored = txns.flatMap((t) => {
    if (t.amount >= 0 || taken.has(t.id)) return [];
    const gap = receipt.date ? Math.abs(dayDiff(receipt.date, t.date)) : 0;
    if (gap > 7) return [];
    const named = storeWords.some((w) => t.description.toLowerCase().includes(w));
    const off = Math.abs(-t.amount - receipt.total);
    if (off > (named ? Math.max(1, receipt.total * 0.3) : 1)) return [];
    return [{ t, score: off / Math.max(receipt.total, 1) * 10 + gap / 7 - (named ? 1 : 0) }];
  });
  return scored.sort((a, b) => a.score - b.score).map((x) => x.t);
}

/** A transaction's spending parts: its split, else the whole charge in one category. */
export function partsOf(t: BankTxn, category: string, split: Split | undefined): SplitPart[] {
  return split ? split.parts : [{ category, amount: round2(-t.amount) }];
}

/** The receipts in a period for Ask Claude, one line each; `clean` scrubs the store and item names. */
export function receiptLines(splits: Map<string, Split>, txns: BankTxn[], from: string, clean: (s: string) => string = (s) => s): string[] {
  const date = new Map(txns.map((t) => [t.id, t.date]));
  return [...splits.entries()]
    .filter(([id, s]) => s.items?.length && (date.get(id) ?? s.date) >= from)
    .sort((a, b) => (date.get(b[0]) ?? b[1].date).localeCompare(date.get(a[0]) ?? a[1].date))
    .map(([id, s]) => `${date.get(id) ?? s.date} ${clean(s.store || 'Receipt')} $${s.total.toFixed(2)}: ${s.items!.map((i) => `${clean(i.name)} $${i.amount.toFixed(2)} ${i.category}`).join('; ')}`);
}

export const isSpendingPart = (p: SplitPart) => p.category !== NOT_SPENDING;

// ---- Receipts without a bank charge ----

/**
 * A receipt not attached to a bank charge: waiting for its charge to post, or paid outside the tracked accounts (cash,
 * or a card or account the app doesn't see). Saved in users/{uid}/receipts/{id}. Paid-another-way receipts count in
 * spending categories only; they never touch a balance.
 */
export interface LooseReceipt {
  id: string;
  status: 'waiting' | 'cash' | 'other';
  store: string;
  /** The purchase date (the day it was scanned when the receipt doesn't show one). */
  date: string;
  /** Positive. */
  total: number;
  items: ReceiptItem[];
  /** For 'other': what paid, in their words ("Partner's Visa"). */
  paidWith?: string;
  /** Epoch ms. */
  saved: number;
  /** The other person's receipt: counted in spending, theirs to edit. */
  partner?: boolean;
}

/** How long after the receipt's date a waiting receipt can still find its charge. */
export const WAIT_DAYS = 10;

/** The charge a waiting receipt is for: same total, from the day before its date to WAIT_DAYS after, closest first. */
export function chargeFor(receipt: Pick<LooseReceipt, 'date' | 'total'>, txns: BankTxn[], taken: Set<string>): BankTxn | undefined {
  return txns
    .filter((t) => t.amount < 0 && !taken.has(t.id) && sameTotal(t, receipt.total) && dayDiff(receipt.date, t.date) >= -1 && dayDiff(receipt.date, t.date) <= WAIT_DAYS)
    .sort((a, b) => Math.abs(dayDiff(receipt.date, a.date)) - Math.abs(dayDiff(receipt.date, b.date)))[0];
}

/** "Cash", "Partner's Visa", or "Another account". */
export const paidWithLabel = (r: Pick<LooseReceipt, 'status' | 'paidWith'>) => (r.status === 'cash' ? 'Cash' : r.paidWith?.trim() || 'Another account');

/**
 * Paid-another-way receipts as transactions and splits, so spending, Transactions and Ask Claude count them like
 * split charges. Only for those: never for balances, matching or the running balance.
 */
export function offBankEntries(receipts: LooseReceipt[]): { txns: BankTxn[]; splits: Map<string, Split> } {
  const paid = receipts.filter((r) => r.status !== 'waiting' && r.total > 0);
  const txns = paid.map((r): BankTxn => ({ id: `r:${r.id}`, account: '', date: r.date, amount: -r.total, description: `${r.store || 'Receipt'} · paid with ${r.status === 'cash' ? 'cash' : paidWithLabel(r)}`, pending: false }));
  const splits = new Map(
    paid.map((r): [string, Split] => [
      `r:${r.id}`,
      { txnId: `r:${r.id}`, date: r.date, total: r.total, description: r.store, parts: partsFromItems(r.items, r.total), source: 'receipt', store: `${r.store || 'Receipt'} · paid with ${r.status === 'cash' ? 'cash' : paidWithLabel(r)}`, items: r.items, saved: r.saved },
    ]),
  );
  return { txns, splits };
}

/** A transaction made from a paid-another-way receipt (not from the bank). */
export const isOffBank = (t: Pick<BankTxn, 'id'>) => t.id.startsWith('r:');
