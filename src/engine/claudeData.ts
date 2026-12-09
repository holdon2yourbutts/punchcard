// What the app sends Claude: merchant groups to categorize, and checks on what comes back.
import { categoryOf, descWords, hasKeyword, suggestKeyword, type BankTxn, type CategoryChoices } from './bank';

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
    if (g.samples.size < 3) g.samples.add(t.description);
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

/** A keyword Claude suggested, cleaned to what the app's rules match on; null when it matches nothing. */
export function usableKeyword(keyword: string, txns: BankTxn[]): string | null {
  const k = descWords(keyword).join(' ');
  return k && txns.some((t) => hasKeyword(t.description, k)) ? k : null;
}
