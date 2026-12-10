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

  // Benjamin Franklin: Poor Richard's Almanack and The Way to Wealth
  { text: 'Lost time is never found again.', by: 'Benjamin Franklin', themes: ['discipline'] },
  { text: 'Diligence is the mother of good luck.', by: 'Benjamin Franklin', themes: ['discipline'] },
  { text: 'He that goes a borrowing goes a sorrowing.', by: 'Benjamin Franklin', themes: ['debt'] },
  { text: 'Many a little makes a mickle.', by: 'Benjamin Franklin', themes: ['saving', 'patience'] },
  { text: 'Buy what thou hast no need of, and ere long thou shalt sell thy necessaries.', by: 'Benjamin Franklin', themes: ['spending'] },
  { text: 'Fools make feasts, and wise men eat them.', by: 'Benjamin Franklin', themes: ['spending'] },
  { text: 'If you would know the value of money, go and try to borrow some.', by: 'Benjamin Franklin', themes: ['debt'] },
  { text: 'What maintains one vice would bring up two children.', by: 'Benjamin Franklin', themes: ['family', 'spending'] },
  { text: 'Industry pays debts, while despair increaseth them.', by: 'Benjamin Franklin', themes: ['debt', 'discipline'] },
  { text: 'Pride is as loud a beggar as want, and a great deal more saucy.', by: 'Benjamin Franklin', themes: ['spending'] },
  { text: 'The second vice is lying, the first is running in debt.', by: 'Benjamin Franklin', themes: ['debt'] },
  { text: 'Well done is better than well said.', by: 'Benjamin Franklin', themes: ['discipline'] },
  { text: 'Haste makes waste.', by: 'Benjamin Franklin', themes: ['patience', 'spending'] },
  { text: 'Little strokes fell great oaks.', by: 'Benjamin Franklin', themes: ['patience', 'debt'] },
  { text: 'Necessity never made a good bargain.', by: 'Benjamin Franklin', themes: ['planning', 'spending'] },
  { text: 'Content makes poor men rich; discontent makes rich men poor.', by: 'Benjamin Franklin', themes: ['spending'] },
  { text: 'There are no gains without pains.', by: 'Benjamin Franklin', themes: ['discipline'] },
  { text: 'Plough deep while sluggards sleep, and you shall have corn to sell and to keep.', by: 'Benjamin Franklin', themes: ['discipline', 'saving'] },

  // Scripture
  { text: 'The plans of the diligent lead to profit as surely as haste leads to poverty.', by: 'Proverbs 21:5', themes: ['planning', 'patience'] },
  { text: 'Whoever gathers money little by little makes it grow.', by: 'Proverbs 13:11', themes: ['saving', 'patience'] },
  { text: 'Go to the ant, thou sluggard; consider her ways, and be wise.', by: 'Proverbs 6:6', themes: ['planning', 'saving'] },
  { text: 'A good man leaveth an inheritance to his children’s children.', by: 'Proverbs 13:22', themes: ['family', 'saving'] },
  { text: 'Be thou diligent to know the state of thy flocks, and look well to thy herds.', by: 'Proverbs 27:23', themes: ['planning'] },
  { text: 'Train up a child in the way he should go: and when he is old, he will not depart from it.', by: 'Proverbs 22:6', themes: ['family'] },
  { text: 'For which of you, intending to build a tower, sitteth not down first, and counteth the cost?', by: 'Luke 14:28', themes: ['planning'] },

  // Stoics and other classics
  { text: 'First say to yourself what you would be; and then do what you have to do.', by: 'Epictetus', themes: ['planning', 'discipline'] },
  { text: 'No man is free who is not master of himself.', by: 'Epictetus', themes: ['discipline'] },
  { text: 'Very little is needed to make a happy life.', by: 'Marcus Aurelius', themes: ['spending'] },
  { text: 'While we are postponing, life speeds by.', by: 'Seneca', themes: ['discipline', 'planning'] },
  { text: 'A journey of a thousand miles begins with a single step.', by: 'Lao Tzu', themes: ['patience', 'saving'] },
  { text: 'He who knows he has enough is rich.', by: 'Lao Tzu', themes: ['spending'] },
  { text: 'Our life is frittered away by detail. Simplify, simplify.', by: 'Henry David Thoreau', themes: ['spending'] },
  { text: 'A man is rich in proportion to the number of things which he can afford to let alone.', by: 'Henry David Thoreau', themes: ['spending'] },
  {
    text: 'The cost of a thing is the amount of what I will call life which is required to be exchanged for it, immediately or in the long run.',
    by: 'Henry David Thoreau',
    themes: ['spending'],
  },
  { text: 'Do not accustom yourself to consider debt only as an inconvenience; you will find it a calamity.', by: 'Samuel Johnson', themes: ['debt'] },
  { text: 'Whatever you have, spend less.', by: 'Samuel Johnson', themes: ['spending', 'saving'] },
  { text: 'The chains of habit are generally too small to be felt till they are too strong to be broken.', by: 'Samuel Johnson', themes: ['discipline', 'debt'] },
  { text: 'Do what you can, with what you have, where you are.', by: 'Theodore Roosevelt', themes: ['discipline'] },

  // Aesop's fables
  { text: 'It is best to prepare for the days of necessity.', by: 'Aesop, The Ant and the Grasshopper', themes: ['saving', 'planning'] },
  { text: 'Slow and steady wins the race.', by: 'Aesop, The Tortoise and the Hare', themes: ['patience'] },
  { text: 'Do not count your chickens before they are hatched.', by: 'Aesop', themes: ['planning', 'spending'] },
  { text: 'Little by little does the trick.', by: 'Aesop, The Crow and the Pitcher', themes: ['patience', 'saving'] },

  // Investors
  { text: 'Someone’s sitting in the shade today because someone planted a tree a long time ago.', by: 'Warren Buffett', themes: ['patience', 'family'] },
  { text: 'Only when the tide goes out do you discover who’s been swimming naked.', by: 'Warren Buffett', themes: ['saving', 'planning'] },
  { text: 'You only have to do a very few things right in your life so long as you don’t do too many things wrong.', by: 'Warren Buffett', themes: ['discipline'] },
  { text: 'The most important investment you can make is in yourself.', by: 'Warren Buffett', themes: ['discipline', 'planning'] },
  { text: 'The first rule of compounding: Never interrupt it unnecessarily.', by: 'Charlie Munger', themes: ['patience', 'saving'] },
  { text: 'Spend each day trying to be a little wiser than you were when you woke up.', by: 'Charlie Munger', themes: ['discipline'] },
  { text: 'The big money is not in the buying and selling, but in the waiting.', by: 'Charlie Munger', themes: ['patience'] },
  { text: 'Time is your friend; impulse is your enemy.', by: 'John C. Bogle', themes: ['patience', 'discipline'] },
  { text: 'The miracle of compounding returns is overwhelmed by the tyranny of compounding costs.', by: 'John C. Bogle', themes: ['debt', 'spending'] },
  { text: 'Don’t look for the needle in the haystack. Just buy the haystack!', by: 'John C. Bogle', themes: ['patience'] },
  { text: 'The investor’s chief problem—and even his worst enemy—is likely to be himself.', by: 'Benjamin Graham', themes: ['discipline'] },

  // Morgan Housel, The Psychology of Money
  { text: 'Saving money is the gap between your ego and your income.', by: 'Morgan Housel', themes: ['saving', 'spending'] },
  { text: 'Controlling your time is the highest dividend money pays.', by: 'Morgan Housel', themes: ['saving'] },
  { text: 'Wealth is the nice cars not purchased.', by: 'Morgan Housel', themes: ['saving', 'spending'] },
  { text: 'Less ego, more wealth.', by: 'Morgan Housel', themes: ['spending'] },
  { text: 'The most important part of every plan is planning on your plan not going according to plan.', by: 'Morgan Housel', themes: ['planning', 'saving'] },

  // Personal finance writers
  { text: 'If you will live like no one else, later you can live like no one else.', by: 'Dave Ramsey', themes: ['discipline', 'patience'] },
  { text: 'You must gain control over your money or the lack of it will forever control you.', by: 'Dave Ramsey', themes: ['discipline', 'debt'] },
  { text: 'Act your wage.', by: 'Dave Ramsey', themes: ['spending'] },
  { text: 'People first, then money, then things.', by: 'Suze Orman', themes: ['family', 'spending'] },
  { text: 'Money is something we choose to trade our life energy for.', by: 'Vicki Robin and Joe Dominguez, Your Money or Your Life', themes: ['spending'] },
  {
    text: 'Wealth is more often the result of a lifestyle of hard work, perseverance, planning, and, most of all, self-discipline.',
    by: 'Thomas J. Stanley, The Millionaire Next Door',
    themes: ['discipline', 'planning'],
  },
  { text: 'A part of all you earn is yours to keep.', by: 'George S. Clason, The Richest Man in Babylon', themes: ['saving'] },
  { text: 'Where the determination is, the way can be found.', by: 'George S. Clason, The Richest Man in Babylon', themes: ['discipline'] },
  { text: 'Better a little caution than a great regret.', by: 'George S. Clason, The Richest Man in Babylon', themes: ['planning', 'debt'] },
  { text: 'Don’t wish it were easier; wish you were better.', by: 'Jim Rohn', themes: ['discipline'] },
  { text: 'Success is nothing more than a few simple disciplines, practiced every day.', by: 'Jim Rohn', themes: ['discipline'] },
  { text: 'Either you run the day, or the day runs you.', by: 'Jim Rohn', themes: ['planning', 'discipline'] },
  { text: 'Formal education will make you a living; self-education will make you a fortune.', by: 'Jim Rohn', themes: ['discipline'] },

  // Family
  { text: 'Children are the living messages we send to a time we will not see.', by: 'Neil Postman', themes: ['family'] },
  { text: 'Don’t handicap your children by making their lives easy.', by: 'Robert A. Heinlein', themes: ['family'] },

  // Proverbs
  { text: 'Cut your coat according to your cloth.', by: 'Proverb', themes: ['spending'] },
  { text: 'Save for a rainy day.', by: 'Proverb', themes: ['saving', 'family'] },
  { text: 'Waste not, want not.', by: 'Proverb', themes: ['spending', 'saving'] },
  { text: 'Rome wasn’t built in a day.', by: 'Proverb', themes: ['patience'] },
  { text: 'Make hay while the sun shines.', by: 'Proverb', themes: ['saving', 'discipline'] },
  { text: 'A fool and his money are soon parted.', by: 'Proverb', themes: ['spending'] },
  { text: 'Buy cheap, buy twice.', by: 'Proverb', themes: ['spending'] },
  { text: 'Take care of the pennies and the pounds will take care of themselves.', by: 'Proverb', themes: ['saving', 'spending'] },
  { text: 'Don’t put all your eggs in one basket.', by: 'Proverb', themes: ['planning', 'family'] },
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

/** The theme and quote in turn for the nth open, before the no-repeat check. */
function choose(n: number, themes: QuoteTheme[]): { quote: Quote; theme: QuoteTheme; pool: Quote[]; turn: number } {
  const list = themes.length ? themes : (['discipline'] as QuoteTheme[]);
  // Two opens in three: the lead theme. Otherwise: the next theme in turn.
  const theme = n % 3 !== 2 || list.length === 1 ? list[0] : list[1 + (Math.floor(n / 3) % (list.length - 1))];
  const pool = QUOTES.filter((q) => q.themes.includes(theme));
  // Count only this theme's turns, so its quotes come up in order.
  const turn = list.length === 1 ? n : theme === list[0] ? n - Math.floor((n + 1) / 3) : Math.floor(Math.floor(n / 3) / (list.length - 1));
  return { quote: pool[turn % pool.length], theme, pool, turn };
}

/**
 * The quote for the nth open: the lead theme two opens in three, the others in rotation, and a different quote from
 * each theme's list each time, so it fits without repeating. The theme it was picked for comes back too, for the line
 * under it.
 */
export function pickQuote(n: number, themes: QuoteTheme[]): { quote: Quote; theme: QuoteTheme } {
  const { quote, theme, pool, turn } = choose(n, themes);
  // A quote can fit two themes: skip it if the last open just showed it.
  const last = n > 0 ? choose(n - 1, themes).quote : null;
  return { quote: quote === last && pool.length > 1 ? pool[(turn + 1) % pool.length] : quote, theme };
}
