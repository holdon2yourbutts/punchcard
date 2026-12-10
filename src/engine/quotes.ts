// The daily money quote shown when the app opens. Quotes come from a fixed list with well-established sources
// (nothing commonly misattributed), tagged by theme; the day's pick leans toward what fits their money right now.

export type QuoteTheme = 'discipline' | 'spending' | 'saving' | 'debt' | 'planning' | 'patience' | 'family';

export interface Quote {
  text: string;
  by: string;
  themes: QuoteTheme[];
}

export const QUOTES: Quote[] = [
  { text: 'Beware of little expenses; a small leak will sink a great ship.', by: 'Benjamin Franklin', themes: ['spending', 'discipline'] },
  { text: 'If you would be wealthy, think of saving as well as getting.', by: 'Benjamin Franklin', themes: ['saving'] },
  { text: 'Rather go to bed supperless than rise in debt.', by: 'Benjamin Franklin', themes: ['debt'] },
  { text: 'Creditors have better memories than debtors.', by: 'Benjamin Franklin', themes: ['debt'] },
  { text: 'Never spend your money before you have it.', by: 'Thomas Jefferson', themes: ['debt', 'discipline'] },
  { text: 'The borrower is servant to the lender.', by: 'Proverbs 22:7', themes: ['debt'] },
  {
    text: 'Annual income twenty pounds, annual expenditure nineteen nineteen and six, result happiness. Annual income twenty pounds, annual expenditure twenty pounds ought and six, result misery.',
    by: 'Mr. Micawber, in Charles Dickens’s David Copperfield',
    themes: ['spending', 'planning'],
  },
  { text: 'Price is what you pay. Value is what you get.', by: 'Warren Buffett', themes: ['spending'] },
  { text: 'The stock market is a device for transferring money from the impatient to the patient.', by: 'Warren Buffett', themes: ['patience'] },
  { text: 'It is not the man who has too little, but the man who craves more, that is poor.', by: 'Seneca', themes: ['spending', 'discipline'] },
  { text: 'We must all suffer from one of two pains: the pain of discipline or the pain of regret.', by: 'Jim Rohn', themes: ['discipline'] },
  { text: 'Discipline is the bridge between goals and accomplishment.', by: 'Jim Rohn', themes: ['discipline', 'planning'] },
  { text: 'Money is a terrible master but an excellent servant.', by: 'P. T. Barnum', themes: ['debt', 'discipline'] },
  { text: 'Don’t tell me what you value. Show me your budget, and I’ll tell you what you value.', by: 'Joe Biden', themes: ['planning', 'family'] },
  { text: 'Spending money to show people how much money you have is the fastest way to have less money.', by: 'Morgan Housel', themes: ['spending'] },
  { text: 'Wealth is what you don’t see.', by: 'Morgan Housel', themes: ['saving', 'patience'] },
  { text: 'Plans are worthless, but planning is everything.', by: 'Dwight D. Eisenhower', themes: ['planning', 'family'] },
  { text: 'A budget is telling your money where to go instead of wondering where it went.', by: 'John C. Maxwell', themes: ['planning', 'spending'] },
  { text: 'The best time to plant a tree was 20 years ago. The second best time is now.', by: 'Proverb', themes: ['saving', 'patience', 'family'] },
  { text: 'Little by little, a little becomes a lot.', by: 'Tanzanian proverb', themes: ['saving', 'patience'] },
  { text: 'He who buys what he does not need steals from himself.', by: 'Swedish proverb', themes: ['spending'] },
  { text: 'Do the difficult things while they are easy and do the great things while they are small.', by: 'Lao Tzu', themes: ['debt', 'planning'] },
  {
    text: 'The habit of saving is itself an education; it fosters every virtue, teaches self-denial, cultivates the sense of order, trains to forethought.',
    by: 'T. T. Munger',
    themes: ['saving', 'discipline'],
  },
  { text: 'A penny saved is a penny earned.', by: 'Proverb', themes: ['saving'] },
  { text: 'Hope for the best, prepare for the worst.', by: 'Proverb', themes: ['saving', 'planning', 'family'] },
];

/** A line under the quote that ties it to today, with no figures (they may be a day old). */
export const THEME_LINES: Record<QuoteTheme, string> = {
  debt: 'Paying cards in full each month keeps interest from taking a cut of every paycheck.',
  spending: 'Check a category before you spend today. Small leaks are easiest to patch early.',
  planning: 'Give each paycheck its job when it lands: bills first, then savings, then spending.',
  saving: 'Every dollar set aside now is a bill that can’t surprise you later.',
  discipline: 'You don’t need a perfect month, just the next right choice.',
  patience: 'Steady beats fast. Small amounts, kept up, add up.',
  family: 'Planning for the kids’ costs ahead of time turns surprises into line items.',
};

export interface MoneySignals {
  /** Owed on credit cards. */
  owed: number;
  /** A budget category is over, or on pace to go over. */
  overBudget: boolean;
  /** Safe to spend is below zero. */
  safeNegative: boolean;
  /** The Bills account is short of what's due before payday. */
  billsShort: boolean;
  hasKids: boolean;
  /** Has set-asides or a Savings account. */
  saving: boolean;
}

/** What today's quote should be about, most pressing first; always ends with discipline as a fallback. */
export function quoteThemes(s: MoneySignals): QuoteTheme[] {
  const out: QuoteTheme[] = [];
  if (s.safeNegative || s.overBudget) out.push('spending');
  if (s.owed > 0) out.push('debt');
  if (s.billsShort) out.push('planning');
  if (s.hasKids) out.push('family');
  if (s.saving) out.push('saving');
  if (!out.length) out.push('patience', 'saving');
  return [...new Set([...out, 'discipline' as const])];
}

/** A number from the day, so the pick is the same all day and changes each day. */
const dayNumber = (day: string) => Math.floor(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 86400000);

/**
 * The day's quote: the lead theme on most days, the others in rotation, so it fits without repeating the same few
 * lines. The theme it was picked for comes back too, for the line under it.
 */
export function pickQuote(day: string, themes: QuoteTheme[]): { quote: Quote; theme: QuoteTheme } {
  const n = dayNumber(day);
  const list = themes.length ? themes : (['discipline'] as QuoteTheme[]);
  // Two days in three: the lead theme. Otherwise: the next theme in turn.
  const theme = n % 3 !== 2 || list.length === 1 ? list[0] : list[1 + (Math.floor(n / 3) % (list.length - 1))];
  const pool = QUOTES.filter((q) => q.themes.includes(theme));
  return { quote: pool[n % pool.length], theme };
}
