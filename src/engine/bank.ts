// Bank data (from SimpleFIN, via Cloud Functions) lined up against the budget: which bills have cleared, which
// paychecks and income landed, what's being spent outside bills, and where the checking balance is headed.
import { addDays, dayDiff } from './dates';
import { occurrences, type Bill, type FlowRow } from './budget';
import type { Split } from './splits';

export interface BankAccount {
  id: string;
  name: string;
  institution: string;
  currency: string;
  balance: number;
  /** Available balance, when the bank reports one that differs. */
  available: number | null;
  /** When the bank last reported the balance (epoch seconds). */
  balanceDate: number;
  /** The other person's account (from their shared copy): shown and counted, but theirs to manage. */
  partner?: boolean;
}

export interface BankTxn {
  id: string;
  account: string;
  /** Posted date, local, YYYY-MM-DD. */
  date: string;
  /** Positive = money in. */
  amount: number;
  description: string;
  pending: boolean;
}

export interface BankSnapshot {
  /** Epoch milliseconds of the last refresh. */
  syncedAt: number;
  accounts: BankAccount[];
  /** Newest first. */
  transactions: BankTxn[];
  /** Messages from SimpleFIN to show (reconnect a bank, etc.). */
  errors: string[];
  /** SimpleFIN turned the connection down: reconnect needed. */
  revoked: boolean;
}

/** What each account is for, and your category picks. Saved in users/{uid}/config/bank. */
export interface BankPrefs extends CategoryChoices {
  /** The account used before roles: counts as Everyday until roles are set. */
  checkingAccount: string | null;
  /** What each account is for, by account id (src/engine/accounts.ts). */
  accountRoles?: Record<string, 'everyday' | 'bills' | 'savings' | 'card' | 'ignore'>;
  /** Charges you linked to bills, by transaction id. */
  billLinks: Record<string, BillLink>;
  /** Monthly limits by spending category. */
  budgets: Record<string, number>;
  /** Repeating charges you said aren't bills, by merchant keyword. */
  ignoredRecurring: string[];
  /** Let Claude sort new merchants each morning (functions/ai.js autoSort). */
  autoSort: boolean;
  /** Merchant keywords Claude has already been shown, so each is sent once. Written by the server. */
  claudeChecked: string[];
  /** What the last morning sort saved, to show and undo. */
  autoSorted: AutoSorted | null;
  /** Receipt items you put in a category, by item name (src/engine/splits.ts itemKey): used for the next receipt. */
  itemRules?: Record<string, string>;
  /** Each credit card's payment due day and what they pay, by account id (src/engine/accounts.ts CardPlan). */
  cardPlans?: Record<string, { dueDay?: number; pays?: 'statement' | 'full' | 'fixed'; amount?: number }>;
}

export interface AutoSorted {
  /** YYYY-MM-DD (Pacific). */
  day: string;
  items: { keyword: string; category: string; merchant: string; count: number }[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Words in a name worth matching on ("PG&E Electric" → pge, electric). */
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[&'.]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !STOP.has(w));
const STOP = new Set(['the', 'and', 'bill', 'payment', 'pmt', 'autopay', 'auto', 'pay', 'online', 'ach', 'debit', 'credit', 'card', 'loan', 'inc', 'llc', 'com', 'www']);

/**
 * True when a meaningful word of the budget item's name shows up in the bank's description. Two-letter words (VA,
 * GM…) must stand alone; longer ones can be part of a word (PGE in PGEWEBPAY).
 */
export const nameMatches = (name: string, description: string) => {
  const desc = description.toLowerCase().replace(/[&'.]/g, '');
  return words(name).some((w) => (w.length > 2 ? desc.includes(w) : new RegExp(`(^|[^a-z0-9])${w}([^a-z0-9]|$)`).test(desc)));
};

export interface Expected {
  /** Caller's key for the item (a bill due date, a paycheck…). */
  key: string;
  name: string;
  /** When it's due or expected to arrive. */
  date: string;
  /** Expected amount, positive. */
  amount: number;
}

export interface Match {
  /** The transaction (the latest, when several pay one bill). */
  txn: BankTxn;
  /** Every transaction counted: one, or several when you linked a split payment. */
  txns: BankTxn[];
  /** What actually went out (or came in), as a positive amount. */
  paid: number;
  /** Actual minus expected (as positive amounts): a bill that came in higher is positive. */
  diff: number;
  /** You linked it, rather than it being matched automatically. */
  manual?: boolean;
}

/**
 * Pairs expected items with transactions, each transaction used at most once. `sign` is −1 for bills (money out) and
 * +1 for income. A transaction counts when it's within `days` of the date and close in amount: within `tolerance`
 * (a share of the amount) when the name matches, or within `bareTolerance` (default: within a dollar) when it doesn't.
 * The closest pairs (amount first, then date) are taken first.
 */
export function matchExpected(
  items: Expected[],
  txns: BankTxn[],
  opts: { sign: 1 | -1; days: number; tolerance: number; bareTolerance?: number },
): Map<string, Match> {
  const candidates: { item: Expected; txn: BankTxn; score: number }[] = [];
  for (const item of items) {
    if (!(item.amount > 0)) continue;
    for (const txn of txns) {
      if (Math.sign(txn.amount) !== opts.sign) continue;
      const gap = Math.abs(dayDiff(item.date, txn.date));
      if (gap > opts.days) continue;
      const off = Math.abs(Math.abs(txn.amount) - item.amount) / item.amount;
      const named = nameMatches(item.name, txn.description);
      const limit = named ? opts.tolerance : (opts.bareTolerance ?? 1 / item.amount);
      if (off > limit + 1e-9) continue;
      candidates.push({ item, txn, score: off * 10 + gap / 30 - (named ? 0.5 : 0) });
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  const out = new Map<string, Match>();
  const used = new Set<string>();
  for (const c of candidates) {
    if (out.has(c.item.key) || used.has(c.txn.id)) continue;
    out.set(c.item.key, { txn: c.txn, txns: [c.txn], paid: Math.abs(c.txn.amount), diff: round2(Math.abs(c.txn.amount) - c.item.amount) });
    used.add(c.txn.id);
  }
  return out;
}

/** Bills: posted up to a week either side of the due date; up to 35% off when the name matches (utility bills vary). */
export const matchBills = (items: Expected[], txns: BankTxn[]) => matchExpected(items, txns, { sign: -1, days: 7, tolerance: 0.35 });

/**
 * Deposits: within 4 days of the expected date. Paychecks vary with hours and withholding, so up to 25% off; and
 * since payroll deposits rarely carry a name you'd type, a close amount alone (within 10%) counts too.
 */
export const matchDeposits = (items: Expected[], txns: BankTxn[]) => matchExpected(items, txns, { sign: 1, days: 4, tolerance: 0.25, bareTolerance: 0.1 });

// ---- Charges you linked to a bill ----

/** A transaction you said pays a bill's due date. Saved with BankPrefs, by transaction id. */
export interface BillLink {
  bill: string;
  /** The due date (as scheduled) it pays. */
  due: string;
}

/** The key Coming up uses for one due date of a bill. */
export const billKey = (billId: string, due: string) => `b${billId}${due}`;

/** The bill's due date closest to a charge's date (within about six weeks), for linking it. Ties go to the later one. */
export function nearestDue(bill: Bill, date: string): string | null {
  const dues = occurrences(bill.recurrence, addDays(date, -45), addDays(date, 45)).map((o) => o.due);
  let best: string | null = null;
  for (const due of dues) {
    if (best === null || Math.abs(dayDiff(due, date)) <= Math.abs(dayDiff(best, date))) best = due;
  }
  return best;
}

/**
 * matchBills, with your links first: a due date you linked charges to is paid by them (summed, for a split
 * payment), and linked charges are never matched to anything else automatically.
 */
export function matchBillsWithLinks(items: Expected[], txns: BankTxn[], links: Record<string, BillLink>, bills: Bill[] = []): Map<string, Match> {
  return matchBillPayments(items, txns, links, bills).matches;
}

/** How far ahead of a due date a payment can come and still count for it. */
const PAY_EARLY_DAYS = 10;
/** How far back a payment can reach for an unpaid due date (a late payment, or one covering two months). */
const CATCH_UP_DAYS = 45;
/** Payments this close to the bill's amount (or more) pay a due date in full. */
const PAID_SHARE = 0.95;

/**
 * Charges to a bill's payees (its keywords: "bilt", "flex", the landlord) allocated to its due dates. Each charge goes
 * to its nearest due date (up to PAY_EARLY_DAYS early), or the next unpaid one when that's already paid; charges add
 * up, so rent paid back to a service in two installments pays one month. A charge of 1.5× the bill or more fills the
 * oldest unpaid due dates first (a late double payment pays both months). Charges in `skip` (linked by hand) are left
 * out. Returns what each due date got.
 */
export function payeeAllocations(bills: Bill[], items: Expected[], txns: BankTxn[], skip: Set<string> = new Set()): Map<string, { txns: BankTxn[]; paid: number }> {
  const out = new Map<string, { txns: BankTxn[]; paid: number }>();
  for (const bill of bills) {
    const payees = (bill.payees ?? []).filter(Boolean);
    if (!payees.length) continue;
    const prefix = billKey(bill.id, '');
    const dues = items.filter((i) => i.key.startsWith(prefix) && i.key.length === prefix.length + 10).sort((a, b) => a.date.localeCompare(b.date));
    if (!dues.length) continue;
    const charges = txns
      .filter((t) => t.amount < 0 && !skip.has(t.id) && payees.some((p) => hasKeyword(t.description, p)))
      .sort((a, b) => a.date.localeCompare(b.date));
    const paidOf = (d: Expected) => out.get(d.key)?.paid ?? 0;
    const open = (d: Expected) => paidOf(d) < d.amount * PAID_SHARE;
    const add = (d: Expected, t: BankTxn, amount: number) => {
      const cur = out.get(d.key) ?? { txns: [], paid: 0 };
      out.set(d.key, { txns: cur.txns.includes(t) ? cur.txns : [...cur.txns, t], paid: round2(cur.paid + amount) });
    };
    for (const t of charges) {
      const near = dues.filter((d) => dayDiff(d.date, t.date) >= -PAY_EARLY_DAYS && dayDiff(d.date, t.date) <= CATCH_UP_DAYS);
      if (!near.length) continue;
      let left = -t.amount;
      const amount = near[0].amount || 1;
      if (left >= amount * 1.5) {
        // Several months at once: the oldest unpaid first, then whatever's left on the last.
        const unpaid = near.filter(open);
        for (const [k, d] of unpaid.entries()) {
          const share = k === unpaid.length - 1 ? left : Math.min(left, d.amount - paidOf(d));
          if (share <= 0) break;
          add(d, t, share);
          left = round2(left - share);
        }
        if (left > 0.005) add(unpaid[unpaid.length - 1] ?? near[near.length - 1], t, left);
        continue;
      }
      const nearest = near.reduce((best, d) => (Math.abs(dayDiff(d.date, t.date)) <= Math.abs(dayDiff(best.date, t.date)) ? d : best));
      const later = near.filter((d) => d.date > nearest.date && open(d));
      const earlier = near.filter((d) => d.date < nearest.date && open(d));
      add(open(nearest) ? nearest : (later[0] ?? earlier[0] ?? nearest), t, left);
    }
  }
  return out;
}

/**
 * Charges matched to bills' due dates: your links first, then payments to each bill's payees (payeeAllocations), then
 * matchBills's guess by name and amount for the rest. `matches` holds due dates paid in full; `partial` the ones
 * payees have paid part of so far (an installment), with what's been paid.
 */
export function matchBillPayments(items: Expected[], txns: BankTxn[], links: Record<string, BillLink>, bills: Bill[] = []): { matches: Map<string, Match>; partial: Map<string, Match> } {
  const byId = new Map(txns.map((t) => [t.id, t]));
  const linked = new Map<string, BankTxn[]>();
  for (const [id, link] of Object.entries(links)) {
    const t = byId.get(id);
    if (!t) continue;
    const key = billKey(link.bill, link.due);
    linked.set(key, [...(linked.get(key) ?? []), t]);
  }
  const out = new Map<string, Match>();
  for (const item of items) {
    const ts = linked.get(item.key);
    if (!ts) continue;
    const sorted = [...ts].sort((a, b) => b.date.localeCompare(a.date));
    const paid = round2(-ts.reduce((s, t) => s + t.amount, 0));
    out.set(item.key, { txn: sorted[0], txns: sorted, paid, diff: round2(paid - item.amount), manual: true });
  }
  const partial = new Map<string, Match>();
  const taken = new Set(Object.keys(links));
  const byKey = new Map(items.map((i) => [i.key, i]));
  for (const [key, a] of payeeAllocations(bills, items.filter((i) => !out.has(i.key)), txns, taken)) {
    const item = byKey.get(key)!;
    const sorted = [...a.txns].sort((x, y) => y.date.localeCompare(x.date));
    const m: Match = { txn: sorted[0], txns: sorted, paid: a.paid, diff: round2(a.paid - item.amount) };
    (a.paid >= item.amount * PAID_SHARE ? out : partial).set(key, m);
    for (const t of a.txns) taken.add(t.id);
  }
  const auto = matchBills(items.filter((i) => !out.has(i.key) && !partial.has(i.key)), txns.filter((t) => !taken.has(t.id)));
  for (const [k, m] of auto) out.set(k, m);
  return { matches: out, partial };
}

/** A bill's recent actual amounts (from cleared or linked charges), newest first, for updating its estimate. */
export function recentActuals(bill: Bill, txns: BankTxn[], links: Record<string, BillLink>, today: string, days = 60): { due: string; paid: number }[] {
  const items = occurrences(bill.recurrence, addDays(today, -days), addDays(today, 7)).map((o): Expected => ({ key: billKey(bill.id, o.due), name: bill.name, date: o.due, amount: bill.amount }));
  const matches = matchBillsWithLinks(items, txns, links, [bill]);
  return items.flatMap((i) => {
    const m = matches.get(i.key);
    return m ? [{ due: i.date, paid: m.paid }] : [];
  }).reverse();
}

// ---- Spending outside bills ----

/** Money moving between your own accounts, or paying a card off: not spending (the card's purchases are). */
const TRANSFER = /\b(transfer|xfer|tfr|to savings|from savings|to checking|from checking|payment thank you|thank you for your payment|card ?payment|crd ?pmt|epay|autopay payment|online payment|internet payment|mobile payment|venmo cashout|brokerage|vanguard|fidelity|schwab)\b/i;

/** Built-in spending categories, in display order. You can add your own. */
export const CATEGORIES = ['Groceries', 'Gas & charging', 'Dining', 'Shopping', 'Other'];
/** Transfers, card payments, savings: money that moved, not money spent. Left out of spending. */
export const NOT_SPENDING = 'Not spending';

const CATEGORY_RULES: [string, RegExp][] = [
  ['Groceries', /\b(safeway|vons|ralphs|albertsons|kroger|trader joe|whole foods|sprouts|aldi|costco|sam'?s club|winco|grocery|grocer|market|food ?4 ?less|stater|smart ?& ?final|save ?mart|raley|lucky|h-?e-?b|publix|wegmans|commissary)\b/i],
  ['Gas & charging', /\b(chevron|shell|arco|exxon|mobil|76|valero|circle k|texaco|sinclair|marathon|speedway|gas|fuel|tesla supercharg\w*|supercharg\w*|electrify america|chargepoint|evgo|blink|ev ?charg\w*)\b/i],
  ['Dining', /\b(restaurant|cafe|coffee|starbucks|dutch bros|peet|mcdonald|burger|taco|chipotle|subway|pizza|domino|wendy|in-n-out|chick-fil-a|panda|doordash|uber ?eats|grubhub|postmates|kitchen|grill|diner|bar & grill|sushi|bakery)\b/i],
  ['Shopping', /\b(amazon|amzn|target|walmart|best buy|home depot|lowe'?s|ikea|etsy|ebay|apple\.com|nordstrom|macy|kohl|ross|tj ?maxx|marshalls|old navy|gap|nike|shein|temu)\b/i],
];

/** The automatic guess from the bank's description. */
export const categorize = (description: string): string =>
  TRANSFER.test(description) ? NOT_SPENDING : (CATEGORY_RULES.find(([, re]) => re.test(description))?.[0] ?? 'Other');

/** Categories you picked. Saved with BankPrefs. */
export interface CategoryChoices {
  /** By transaction id. */
  byTxn: Record<string, string>;
  /**
   * Keyword rules: words (space-separated, lowercase) → category. A transaction whose description has all of a rule's
   * words gets its category, past and future.
   */
  rules: Record<string, string>;
  /** Categories you added. */
  custom: string[];
}

export const NO_CHOICES: CategoryChoices = { byTxn: {}, rules: {}, custom: [] };

/** A description's words, for keywords: lowercase letters only ("DOORDASH*THAI #12" → doordash, thai). */
export const descWords = (description: string): string[] =>
  description.toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' ').filter((w) => w.length > 1);

/** True when the description has every word of the keyword phrase. */
export const hasKeyword = (description: string, keyword: string): boolean => {
  const words = new Set(descWords(description));
  const need = keyword.split(' ').filter(Boolean);
  return need.length > 0 && need.every((w) => words.has(w));
};

/** What banks put before the merchant: card-purchase wording, dates, and payment-processor tags (Square, Toast, PayPal…). */
const PREFIX = /^(?:(?:pos|debit|credit|card|check ?card|purchase|recurring|authorized|on|visa|mc|dda|ach|web|ppd|withdrawal|sq|tst|sp|pp|paypal|\d+(?:\/\d+)*)\s+)+/;
/** First words that say how money moved rather than who got it: these keep the words after them ("zelle j smith"). */
const GENERIC = new Set(['zelle', 'venmo', 'cash', 'app', 'online', 'mobile', 'internet', 'transfer', 'xfer', 'payment', 'pmt', 'bill', 'check', 'deposit', 'atm', 'the', 'to', 'from', 'des', 'id', 'indn', 'co']);
const FILLER = new Set(['to', 'from', 'des', 'id', 'indn', 'co', 'the']);

/** The merchant words of a keyword, without the ones that say how money moved ("payment spotify" → "spotify"). */
export const merchantCore = (keyword: string): string => keyword.split(' ').filter((w) => w && !GENERIC.has(w)).join(' ');

/**
 * The keyword to suggest for a description: its merchant word ("SAFEWAY #1234" → "safeway", "DOORDASH*THAI" →
 * "doordash", "SQ *BLUE BOTTLE" → "blue"). When the first word only says how money moved (Zelle, transfer…), the next
 * words are kept so different people stay apart ("zelle smith").
 */
export function suggestKeyword(description: string): string {
  const words = descWords(description.toLowerCase().replace(/[*#]/g, ' ').replace(PREFIX, ''));
  const lead: string[] = [];
  for (const [i, w] of words.entries()) {
    if (GENERIC.has(w)) {
      lead.push(w);
      continue;
    }
    return [...lead.filter((x) => !FILLER.has(x)), ...words.slice(i, i + (lead.length ? 2 : 1))].join(' ');
  }
  return lead.filter((x) => !FILLER.has(x)).join(' ') || words.join(' ');
}

/** Words to offer as keywords for the chosen transactions: the words all of them share, in the first one's order. */
export function keywordChoices(chosen: BankTxn[]): string[] {
  if (!chosen.length) return [];
  const [first, ...rest] = chosen.map((t) => descWords(t.description));
  return [...new Set(first)].filter((w) => rest.every((ws) => ws.includes(w)));
}

/** The suggested keyword words for the chosen transactions, when they all share them; else none. */
export function suggestedWords(chosen: BankTxn[]): string[] {
  if (!chosen.length) return [];
  const words = suggestKeyword(chosen[0].description).split(' ').filter(Boolean);
  const shared = new Set(keywordChoices(chosen));
  return words.every((w) => shared.has(w)) ? words : [];
}

/** Transactions with the keyword, other than the chosen ones. */
export function withKeyword(keyword: string, all: BankTxn[], chosen: BankTxn[] = []): BankTxn[] {
  const ids = new Set(chosen.map((t) => t.id));
  return keyword ? all.filter((t) => !ids.has(t.id) && hasKeyword(t.description, keyword)) : [];
}

export type CategorySource = 'transaction' | 'keyword' | 'guess';

/**
 * A transaction's category: what you picked for it, else a keyword rule it matches (the most specific: most words,
 * then longest), else the guess.
 */
export function categoryOf(t: BankTxn, choices: CategoryChoices = NO_CHOICES): { category: string; source: CategorySource; keyword?: string } {
  const own = choices.byTxn[t.id];
  if (own) return { category: own, source: 'transaction' };
  let best: string | null = null;
  for (const k of Object.keys(choices.rules)) {
    if (!hasKeyword(t.description, k)) continue;
    const n = k.split(' ').length;
    if (best === null || n > best.split(' ').length || (n === best.split(' ').length && k.length > best.length)) best = k;
  }
  if (best !== null) return { category: choices.rules[best], source: 'keyword', keyword: best };
  return { category: categorize(t.description), source: 'guess' };
}

/**
 * Every category to choose from: built-ins, then yours, then Not spending. Categories your rules or single
 * transactions still use count as yours even if they've dropped off the custom list (a save on 2026-12-11 could
 * shorten it), so none goes missing from the pickers.
 */
export const categoryList = (choices: CategoryChoices = NO_CHOICES) =>
  [...new Set([...CATEGORIES, ...choices.custom, ...Object.values(choices.rules), ...Object.values(choices.byTxn)].filter((c) => c && c !== NOT_SPENDING)), NOT_SPENDING];

/**
 * Sets (or with category null, clears back to automatic) the category of the given transactions. With a `keyword`,
 * also saves it as a rule: every transaction with it, past and future, follows, including ones you had set one by
 * one before (those picks in `all` are cleared so the rule shows). Clearing with a keyword removes the rule.
 */
export function assignCategory(choices: CategoryChoices, txns: BankTxn[], category: string | null, keyword: string | null, all: BankTxn[] = []): CategoryChoices {
  const byTxn = { ...choices.byTxn };
  const rules = { ...choices.rules };
  for (const t of txns) {
    if (category) byTxn[t.id] = category;
    else delete byTxn[t.id];
  }
  if (keyword) {
    if (category) rules[keyword] = category;
    else delete rules[keyword];
    for (const t of withKeyword(keyword, all, txns)) delete byTxn[t.id];
  }
  const custom = category && !categoryList(choices).includes(category) ? [...choices.custom, category] : choices.custom;
  return { byTxn, rules, custom };
}

export interface Spending {
  total: number;
  byCategory: { category: string; amount: number; count: number }[];
}

/**
 * Money out from `from` to `to` (inclusive) that isn't a matched bill or Not spending, grouped. A split charge
 * (`splits`, by transaction id) counts as its parts.
 */
export function spending(txns: BankTxn[], from: string, to: string, excludeIds: Set<string>, choices: CategoryChoices = NO_CHOICES, splits?: Map<string, Split>): Spending {
  const out = txns
    .filter((t) => t.amount < 0 && t.date >= from && t.date <= to && !excludeIds.has(t.id))
    .flatMap((t) => splits?.get(t.id)?.parts ?? [{ category: categoryOf(t, choices).category, amount: -t.amount }])
    .filter((x) => x.category !== NOT_SPENDING);
  const byCat = new Map<string, { amount: number; count: number }>();
  for (const { category, amount } of out) {
    const cat = byCat.get(category) ?? { amount: 0, count: 0 };
    cat.amount += amount;
    cat.count++;
    byCat.set(category, cat);
  }
  const order = categoryList(choices);
  return {
    total: round2(out.reduce((s, x) => s + x.amount, 0)),
    byCategory: [...byCat.entries()]
      .map(([category, c]) => ({ category, amount: round2(c.amount), count: c.count }))
      .sort((a, b) => (order.indexOf(a.category) + 1 || 99) - (order.indexOf(b.category) + 1 || 99)),
  };
}

// ---- Running balance ----

export interface BalancePoint {
  key: string;
  /** Balance after this row. */
  balance: number;
}

export interface BalanceProjection {
  start: number;
  points: Map<string, BalancePoint>;
  /** The lowest the balance gets, and the row that takes it there (null when nothing lowers it). */
  low: { balance: number; key: string | null; date: string };
  end: number;
}

/**
 * Starting from today's checking balance, what each upcoming row does to it. Rows already reflected in the balance
 * are skipped: paid bills, and money that has arrived (before today, or matched to a deposit). Unpaid bills from
 * before today (overdue) come off today.
 */
/** Same day: money in first, then the moves out of it, then bills. */
const outOrder = (r: FlowRow) => (r.kind === 'bill' ? 2 : r.kind === 'transfer' ? 1 : 0);

export function projectBalance(start: number, rows: FlowRow[], today: string, arrived: (r: FlowRow) => boolean, cleared: (r: FlowRow) => boolean): BalanceProjection {
  let balance = start;
  const points = new Map<string, BalancePoint>();
  let low: BalanceProjection['low'] = { balance: start, key: null, date: today };
  const pending = rows
    .filter((r) => (r.kind === 'bill' ? !cleared(r) : r.date >= today && !arrived(r)))
    .map((r) => ({ r, date: r.date < today ? today : r.date }))
    .sort((a, b) => a.date.localeCompare(b.date) || outOrder(a.r) - outOrder(b.r));
  for (const { r, date } of pending) {
    balance = round2(balance + (r.kind === 'bill' || r.kind === 'transfer' ? -r.amount : r.amount));
    points.set(r.key, { key: r.key, balance });
    if (balance < low.balance) low = { balance, key: r.key, date };
  }
  return { start, points, low, end: balance };
}

// ---- Duplicates ----

/** Days after a pending charge that its posted copy can land. */
const POST_WINDOW = 7;
/** Days before: some banks date the posted copy by when you bought it, earlier than the pending one. */
const POST_EARLY = 3;
/** Words in many descriptions that say nothing about the merchant. */
const GENERIC_WORDS = new Set(
  'pos debit credit card purchase pending ach payment visa mastercard recurring online the inc llc ltd corp com www sq tst pp paypal withdrawal deposit transfer check checkcard dbt crd pur auth authorization memo trans transaction store'.split(' '),
);
/** An order or reference number in a description: 6 or more letters and digits, mixed. */
const REFERENCE = /\b(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{6,}\b/i;
/** Merchant words: generic ones and short ones (state codes, store numbers) left out. */
const merchantWords = (d: string) => descWords(d).filter((w) => w.length > 2 && !GENERIC_WORDS.has(w));
/**
 * A pending charge for a different amount than what posted: a tip added (posted up to 35% more), or a hold such as
 * a gas pump's $1 or a round $50–$200 that posts for what you actually pumped.
 */
const changedAmount = (pending: number, posted: number) => {
  const p = Math.abs(pending);
  const t = Math.abs(posted);
  if (Math.sign(pending) !== Math.sign(posted)) return false;
  if (t >= p && t <= p * 1.35 + 0.01) return true;
  return p <= 1.01 || (p >= 50 && p % 25 === 0 && t < p);
};

/**
 * Drops copies SimpleFIN can send of one transaction, keeping the order:
 * - the same id twice in an account;
 * - the same account linked twice (same name and institution): its transactions again under the other account's id;
 * - a pending charge that has since posted under a new id: same account, posted from 3 days before to a week after.
 *   First pass: the same amount, sharing a word of the description (or within 3 days). Second pass, for what's left:
 *   a tip or a hold changed the amount, sharing a merchant word. Each posted charge stands in for one pending one.
 */
export function dedupeTxns(txns: BankTxn[], accounts: BankAccount[]): BankTxn[] {
  // The same account linked twice: map each copy to the first one listed. A copy has the same name, and the same
  // institution or (when two connections name the bank differently) the same balance.
  const canonical = new Map<string, string>();
  accounts.forEach((a, i) => {
    const first = accounts
      .slice(0, i)
      .find((b) => b.name.toLowerCase() === a.name.toLowerCase() && (b.institution.toLowerCase() === a.institution.toLowerCase() || Math.abs(b.balance - a.balance) < 0.005));
    canonical.set(a.id, first ? (canonical.get(first.id) ?? first.id) : a.id);
  });
  const home = (t: BankTxn) => canonical.get(t.account) ?? t.account;

  // Same id in the same account.
  const seenId = new Set<string>();
  let out = txns.filter((t) => {
    const k = `${t.account}|${t.id}`;
    if (seenId.has(k)) return false;
    seenId.add(k);
    return true;
  });

  // A linked-twice account: keep its transactions only beyond what the first copy already has (same date, amount and
  // description), so two real $5 coffees on one day in one account both stay.
  const fingerprint = (t: BankTxn) => `${home(t)}|${t.date}|${t.amount}|${t.pending ? 'p' : ''}|${t.description.toLowerCase()}`;
  const have = new Map<string, number>();
  for (const t of out) if (home(t) === t.account) have.set(fingerprint(t), (have.get(fingerprint(t)) ?? 0) + 1);
  out = out.filter((t) => {
    if (home(t) === t.account) return true;
    const k = fingerprint(t);
    const n = have.get(k) ?? 0;
    if (n > 0) {
      have.set(k, n - 1);
      return false;
    }
    return true;
  });

  // One charge sent twice under different ids: the same day, amount and description in one account, where the
  // description carries an order or reference number (letters and digits mixed, like A17KR2QJ3), so it can't be two
  // real charges. Two $5 coffees with no reference number both stay.
  const seenRef = new Set<string>();
  out = out.filter((t) => {
    if (!REFERENCE.test(t.description)) return true;
    const k = `${home(t)}|${t.date}|${t.amount}|${t.pending ? 'p' : ''}|${t.description.toLowerCase()}`;
    if (seenRef.has(k)) return false;
    seenRef.add(k);
    return true;
  });

  // A pending charge whose posted copy has arrived.
  const used = new Set<BankTxn>();
  const drop = new Set<BankTxn>();
  const near = (p: BankTxn, t: BankTxn) => !t.pending && !used.has(t) && home(t) === home(p) && dayDiff(p.date, t.date) >= -POST_EARLY && dayDiff(p.date, t.date) <= POST_WINDOW;
  const pass = (fits: (p: BankTxn, t: BankTxn) => boolean) => {
    for (const p of out) {
      if (!p.pending || drop.has(p)) continue;
      const posted = out.find((t) => near(p, t) && fits(p, t));
      if (posted) {
        used.add(posted);
        drop.add(p);
      }
    }
  };
  pass((p, t) => {
    if (Math.abs(t.amount - p.amount) >= 0.005) return false;
    const words = new Set(descWords(p.description));
    return descWords(t.description).some((w) => words.has(w)) || Math.abs(dayDiff(p.date, t.date)) <= 3;
  });
  pass((p, t) => {
    const words = new Set(merchantWords(p.description));
    return changedAmount(p.amount, t.amount) && merchantWords(t.description).some((w) => words.has(w));
  });
  return drop.size ? out.filter((t) => !drop.has(t)) : out;
}

/**
 * Pairs of posted charges that look like one purchase billed twice: the same account, amount and description, no
 * more than a day apart, at least `min` dollars, posted on or after `since`. (Copies SimpleFIN sends of one charge are
 * already gone: see dedupeTxns.) Each charge is in at most one pair.
 */
export function possibleDoubleCharges(txns: BankTxn[], since: string, min = 20): [BankTxn, BankTxn][] {
  const posted = txns.filter((t) => !t.pending && t.amount <= -min && t.date >= since);
  const used = new Set<BankTxn>();
  const out: [BankTxn, BankTxn][] = [];
  for (const [i, a] of posted.entries()) {
    if (used.has(a)) continue;
    const b = posted.slice(i + 1).find(
      (t) =>
        !used.has(t) && t.id !== a.id && t.account === a.account && Math.abs(t.amount - a.amount) < 0.005 &&
        t.description.trim().toLowerCase() === a.description.trim().toLowerCase() && Math.abs(dayDiff(a.date, t.date)) <= 1,
    );
    if (!b) continue;
    used.add(a).add(b);
    out.push(a.date <= b.date ? [a, b] : [b, a]);
  }
  return out;
}

/**
 * The two people's banks as one: this person's own snapshot (all of it) and the other's shared copy (only what they
 * chose to share), marked `partner`. Null when neither has a bank.
 */
export function mergeBanks(own: BankSnapshot | null, peer: BankSnapshot | null): BankSnapshot | null {
  const mine = own && !own.revoked ? own : null;
  const theirs = peer && !peer.revoked && peer.accounts.length ? peer : null;
  if (!mine && !theirs) return own ?? null;
  return {
    syncedAt: Math.max(mine?.syncedAt ?? 0, theirs?.syncedAt ?? 0),
    accounts: [...(mine?.accounts ?? []), ...(theirs?.accounts ?? []).map((a) => ({ ...a, partner: true }))],
    transactions: [...(mine?.transactions ?? []), ...(theirs?.transactions ?? [])],
    // Their connection's problems are theirs to fix: only this person's own show.
    errors: own?.errors ?? [],
    revoked: false,
  };
}
