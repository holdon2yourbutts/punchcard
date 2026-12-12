// Repeating charges at the bank that aren't bills yet: subscriptions, memberships, a rent paid by Zelle. Found by
// grouping charges by merchant and looking for a monthly rhythm at a steady amount.
import { billKey, hasKeyword, matchBillPayments, merchantCore, nameMatches, suggestKeyword, type BankTxn, type BillLink, type Expected } from './bank';
import { occurrences, type Bill } from './budget';
import { addDays, dayDiff } from './dates';

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Gaps between charges that count as monthly (a charge can slide a few days for weekends and short months). */
const MONTHLY_GAP: [number, number] = [25, 35];
/** A charge older than this means it has probably stopped. */
const STALE_DAYS = 40;

export interface Recurring {
  /** The merchant keyword (stable across syncs): how a dismissal is remembered. */
  key: string;
  /** For a new bill: the keyword in title case ("Netflix"). */
  name: string;
  /** The latest charge. */
  amount: number;
  last: string;
  /** When the next one should come. */
  next: string;
  charges: BankTxn[];
  /** When the latest charge differs from the one before. */
  change?: { from: number; to: number };
}

const titleCase = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** Charges with steady amounts (within 25% of the latest) a month apart, oldest first; null when they aren't. */
function monthly(charges: BankTxn[]): BankTxn[] | null {
  if (charges.length < 2) return null;
  const sorted = [...charges].sort((a, b) => a.date.localeCompare(b.date));
  const latest = -sorted[sorted.length - 1].amount;
  for (let i = 1; i < sorted.length; i++) {
    const gap = dayDiff(sorted[i - 1].date, sorted[i].date);
    if (gap < MONTHLY_GAP[0] || gap > MONTHLY_GAP[1]) return null;
  }
  return sorted.every((t) => Math.abs(-t.amount - latest) <= Math.max(1, latest * 0.25)) ? sorted : null;
}

/** Charges bunched by amount (each within 10% or $1 of the first in its bunch), for merchants with other buys mixed in. */
function byAmount(charges: BankTxn[]): BankTxn[][] {
  const out: BankTxn[][] = [];
  for (const t of [...charges].sort((a, b) => a.amount - b.amount)) {
    const g = out.find((x) => Math.abs(x[0].amount - t.amount) <= Math.max(1, -x[0].amount * 0.1));
    if (g) g.push(t);
    else out.push([t]);
  }
  return out;
}

/**
 * Monthly charges in `txns` that no bill covers yet: not matched or linked to a bill, and not from a merchant a
 * bill is named after. `ignored` holds keys you dismissed. Newest first.
 */
export function findRecurring(txns: BankTxn[], bills: Bill[], links: Record<string, BillLink>, today: string, ignored: string[] = []): Recurring[] {
  const from = addDays(today, -75);
  const items = bills.flatMap((b) =>
    occurrences(b.recurrence, from, addDays(today, 7)).map((o): Expected => ({ key: billKey(b.id, o.due), name: b.name, date: o.due, amount: b.amount })),
  );
  const paid = matchBillPayments(items, txns, links, bills);
  const covered = new Set([...Object.keys(links), ...[...paid.matches.values(), ...paid.partial.values()].flatMap((m) => m.txns.map((t) => t.id))]);
  // A dismissal covers the merchant however the bank words it ("SPOTIFY USA" and "RECURRING PAYMENT SPOTIFY"):
  // by its merchant words, or the exact key when it has none ("zelle").
  const skip = new Set(ignored);
  const cores = ignored.map(merchantCore).filter(Boolean);
  const dismissed = (key: string, description: string) => skip.has(key) || cores.some((c) => hasKeyword(description, c));

  const groups = new Map<string, BankTxn[]>();
  for (const t of txns) {
    if (t.amount >= 0 || t.pending || t.date < from || covered.has(t.id)) continue;
    if (bills.some((b) => b.name.trim() && nameMatches(b.name, t.description))) continue;
    const key = suggestKeyword(t.description);
    if (!key || dismissed(key, t.description)) continue;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }

  const out: Recurring[] = [];
  for (const [key, charges] of groups) {
    // The whole group first (it shows a price change); else a steady bunch among other buys at the same place.
    const run = monthly(charges) ?? byAmount(charges).map(monthly).find((x) => x !== null) ?? null;
    if (!run) continue;
    const latest = run[run.length - 1];
    if (dayDiff(latest.date, today) > STALE_DAYS) continue;
    const prev = run[run.length - 2];
    const next = occurrences({ frequency: 'monthly', start: latest.date, end: null }, addDays(latest.date, 1), addDays(latest.date, 40))[0]?.due ?? addDays(latest.date, 30);
    out.push({
      key,
      name: titleCase(key),
      amount: r2(-latest.amount),
      last: latest.date,
      next,
      charges: [...run].reverse(),
      ...(Math.abs(latest.amount - prev.amount) >= 0.5 ? { change: { from: r2(-prev.amount), to: r2(-latest.amount) } } : {}),
    });
  }
  return out.sort((a, b) => b.last.localeCompare(a.last));
}

/** A new monthly autopay bill for a repeating charge, due on the day it last came (so past charges match it). */
export const billFromRecurring = (r: Recurring, id: string, today: string): Bill => ({
  id,
  name: r.name,
  amount: r.amount,
  recurrence: { frequency: 'monthly', start: r.last, end: null },
  paid: [],
  added: today,
  autopay: true,
  // Every charge from this merchant pays it, whatever the amount.
  payees: [r.key],
});
