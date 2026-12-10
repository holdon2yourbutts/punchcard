// What the app sends Claude: merchant groups to categorize, and checks on what comes back.
import { categoryOf, descWords, hasKeyword, suggestKeyword, type BankTxn, type CategoryChoices } from './bank';
import type { Split } from './splits';

export interface MerchantGroup {
  keyword: string;
  samples: string[];
  count: number;
  total: number;
  current: string;
  source: string;
}

/** Most merchant groups sent in one request. */
export const MAX_GROUPS = 150;

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Transactions grouped by merchant keyword, with up to three sample descriptions, the current category and where it
 * came from. Automatic guesses go first (they're the ones worth a second look), then by how often the merchant shows up.
 */
export function merchantGroups(txns: BankTxn[], choices: CategoryChoices): MerchantGroup[] {
  const groups = new Map<string, { samples: Set<string>; count: number; total: number; cats: Map<string, number>; guess: number }>();
  for (const t of txns) {
    if (t.pending) continue;
    const keyword = suggestKeyword(t.description);
    if (!keyword) continue;
    const g = groups.get(keyword) ?? { samples: new Set(), count: 0, total: 0, cats: new Map(), guess: 0 };
    if (g.samples.size < 3) g.samples.add(scrubNumbers(t.description));
    g.count++;
    g.total += t.amount;
    const c = categoryOf(t, choices);
    g.cats.set(`${c.category}|${c.source}`, (g.cats.get(`${c.category}|${c.source}`) ?? 0) + 1);
    if (c.source === 'guess') g.guess++;
    groups.set(keyword, g);
  }
  return [...groups.entries()]
    .map(([keyword, g]) => {
      const [top] = [...g.cats.entries()].sort((a, b) => b[1] - a[1]);
      const [current, source] = top[0].split('|');
      return { keyword, samples: [...g.samples], count: g.count, total: r2(g.total), current, source, guesses: g.guess };
    })
    .sort((a, b) => Number(b.guesses > 0) - Number(a.guesses > 0) || b.count - a.count)
    .slice(0, MAX_GROUPS)
    .map(({ guesses: _guesses, ...g }) => g);
}

/**
 * Text with anything that could be an account, card or reference number blanked out: masked numbers like XXXX1234,
 * *1234 or x1234, and any run of 4 or more digits (spaces and dashes inside count, so "4111 1111 1111 1111" goes too).
 * Short numbers stay, so dates like 12/03 and small store numbers still read.
 */
export function scrubNumbers(text: string): string {
  return text
    .replace(/(?:\b[xX]+|\*+)\d{2,}/g, '••••')
    // A space or dash joins digit groups only when the next group has 3+ digits (card and phone style), so a
    // store number next to a date ("#123 12/03") stays two short numbers.
    .replace(/\d+(?:[ -]\d{3,})*/g, (m) => (m.replace(/\D/g, '').length >= 4 ? '••••' : m))
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** How far back the advisor sees transactions, and at most how many. */
export const TXN_DAYS = 90;
export const MAX_TXNS = 600;

/**
 * Recent transactions as compact lines for the advisor, newest first:
 * "2026-12-03 -45.20 Groceries | SAFEWAY •••• | Checking" (with "pending" when not posted yet).
 * Descriptions and account names go through scrubNumbers; no transaction or account ids.
 */
export function transactionLines(
  txns: BankTxn[],
  accounts: { id: string; name: string }[],
  choices: CategoryChoices,
  from: string,
  splits?: Map<string, Split>,
): string[] {
  const names = new Map(accounts.map((a) => [a.id, scrubNumbers(a.name)]));
  return txns
    .filter((t) => t.date >= from)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, MAX_TXNS)
    .map((t) => {
      const amount = (t.amount > 0 ? '+' : '') + t.amount.toFixed(2);
      const account = names.get(t.account);
      const split = splits?.get(t.id);
      const category = split ? `split (${split.parts.map((p) => `${p.category} ${p.amount.toFixed(2)}`).join(', ')})` : categoryOf(t, choices).category;
      return `${t.date}${t.pending ? ' pending' : ''} ${amount} ${category} | ${scrubNumbers(t.description)}${account ? ` | ${account}` : ''}`;
    });
}

/** A keyword Claude suggested, cleaned to what the app's rules match on; null when it matches nothing. */
export function usableKeyword(keyword: string, txns: BankTxn[]): string | null {
  const k = descWords(keyword).join(' ');
  return k && txns.some((t) => hasKeyword(t.description, k)) ? k : null;
}
