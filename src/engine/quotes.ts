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
  { text: 'Sweat on your skin is better than regret on your heart.', by: 'Dylan Gossett, “No Better Time”', themes: ['discipline'] },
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
  // Wit and comedy
  { text: 'Money is better than poverty, if only for financial reasons.', by: 'Woody Allen', themes: ['saving'] },
  { text: 'It costs a lot of money to look this cheap.', by: 'Dolly Parton', themes: ['spending'] },
  { text: 'That’s all your house is: a place to keep your stuff while you go out and get more stuff.', by: 'George Carlin', themes: ['spending'] },
  { text: 'Trying to be happy by accumulating possessions is like trying to satisfy hunger by taping sandwiches all over your body.', by: 'George Carlin', themes: ['spending'] },
  { text: 'People say that money is not the key to happiness, but I always figured if you have enough money, you can have a key made.', by: 'Joan Rivers', themes: ['saving'] },
  { text: 'Wealth is not about having a lot of money; it’s about having a lot of options.', by: 'Chris Rock', themes: ['saving', 'planning'] },
  { text: 'I think everybody should get rich and famous and do everything they ever dreamed of so they can see that it’s not the answer.', by: 'Jim Carrey', themes: ['spending'] },
  { text: 'What’s the use of happiness? It can’t buy you money.', by: 'Henny Youngman', themes: ['saving'] },
  { text: 'Money can’t buy you happiness, but it does bring you a more pleasant form of misery.', by: 'Spike Milligan', themes: ['spending'] },
  { text: 'A nickel ain’t worth a dime anymore.', by: 'Yogi Berra', themes: ['saving'] },
  { text: 'If you don’t know where you are going, you’ll end up someplace else.', by: 'Yogi Berra', themes: ['planning'] },
  {
    text: 'October. This is one of the peculiarly dangerous months to speculate in stocks. The others are July, January, September, April, November, May, March, June, December, August, and February.',
    by: 'Mark Twain, Pudd’nhead Wilson',
    themes: ['patience'],
  },
  { text: 'Let us all be happy and live within our means, even if we have to borrow the money to do it.', by: 'Artemus Ward', themes: ['debt'] },
  { text: 'Debt is like any other trap, easy enough to get into, but hard enough to get out of.', by: 'Josh Billings', themes: ['debt'] },
  { text: 'The safest way to double your money is to fold it over once and put it in your pocket.', by: 'Kin Hubbard', themes: ['saving', 'spending'] },
  { text: 'Some debts are fun when you are acquiring them, but none are fun when you set about retiring them.', by: 'Ogden Nash', themes: ['debt'] },
  { text: 'Never invest your money in anything that eats or needs repainting.', by: 'Billy Rose', themes: ['spending', 'planning'] },
  { text: 'I don’t like money, actually, but it quiets my nerves.', by: 'Joe Louis', themes: ['saving'] },
  { text: 'Money won’t buy happiness, but it will pay the salaries of a large research staff to study the problem.', by: 'Bill Vaughan', themes: ['spending'] },
  { text: 'I’m living so far beyond my income that we may almost be said to be living apart.', by: 'E. E. Cummings', themes: ['spending', 'debt'] },
  { text: 'Today there are three kinds of people: the haves, the have-nots, and the have-not-paid-for-what-they-haves.', by: 'Earl Wilson', themes: ['debt'] },
  { text: 'A bank is a place where they lend you an umbrella in fair weather and ask for it back when it begins to rain.', by: 'Robert Frost', themes: ['saving', 'debt'] },
  { text: 'The three most harmful addictions are heroin, carbohydrates, and a monthly salary.', by: 'Nassim Nicholas Taleb', themes: ['planning'] },
  { text: 'Having children is like living in a frat house: nobody sleeps, everything’s broken, and there’s a lot of throwing up.', by: 'Ray Romano', themes: ['family'] },

  // Ambrose Bierce, The Devil's Dictionary
  { text: 'Debt, n. An ingenious substitute for the chain and whip of the slave-driver.', by: 'Ambrose Bierce, The Devil’s Dictionary', themes: ['debt'] },
  { text: 'Money, n. A blessing that is of no advantage to us excepting when we part with it.', by: 'Ambrose Bierce, The Devil’s Dictionary', themes: ['spending'] },
  { text: 'Plan, v.t. To bother about the best method of accomplishing an accidental result.', by: 'Ambrose Bierce, The Devil’s Dictionary', themes: ['planning'] },

  // Novels and plays
  { text: '“How did you go bankrupt?” “Two ways. Gradually, then suddenly.”', by: 'Ernest Hemingway, The Sun Also Rises', themes: ['debt', 'spending'] },
  { text: 'A large income is the best recipe for happiness I ever heard of.', by: 'Mary Crawford, in Jane Austen’s Mansfield Park', themes: ['saving'] },
  { text: 'Neither a borrower nor a lender be; for loan oft loses both itself and friend.', by: 'Polonius, in Shakespeare’s Hamlet', themes: ['debt', 'family'] },
  {
    text: 'I can get no remedy against this consumption of the purse: borrowing only lingers and lingers it out, but the disease is incurable.',
    by: 'Falstaff, in Shakespeare’s Henry IV, Part 2',
    themes: ['debt'],
  },
  { text: 'The reason that the rich were so rich, Vimes reasoned, was because they managed to spend less money.', by: 'Terry Pratchett, Men at Arms', themes: ['spending', 'planning'] },
  {
    text: 'Many solutions were suggested for this problem, but most of these were largely concerned with the movement of small green pieces of paper, which was odd because on the whole it wasn’t the small green pieces of paper that were unhappy.',
    by: 'Douglas Adams, The Hitchhiker’s Guide to the Galaxy',
    themes: ['spending'],
  },
  { text: 'Lack of money is the root of all evil.', by: 'George Bernard Shaw, Man and Superman', themes: ['saving'] },
  { text: 'Procrastination is the thief of time.', by: 'Edward Young', themes: ['discipline', 'planning'] },
  { text: 'Money often costs too much.', by: 'Ralph Waldo Emerson', themes: ['spending', 'debt'] },
  { text: 'Men do not realize how great an income thrift is.', by: 'Cicero', themes: ['saving', 'spending'] },
  { text: 'There is no dignity quite so impressive, and no independence quite so important, as living within your means.', by: 'Calvin Coolidge', themes: ['spending', 'discipline'] },

  // Modern money and habits
  { text: 'You can afford anything, but not everything.', by: 'Paula Pant', themes: ['spending', 'planning'] },
  { text: 'Spend extravagantly on the things you love, and cut costs mercilessly on the things you don’t.', by: 'Ramit Sethi', themes: ['spending', 'planning'] },
  { text: 'It’s not how much money you make, but how much money you keep.', by: 'Robert Kiyosaki, Rich Dad Poor Dad', themes: ['saving'] },
  { text: 'Know what you own, and know why you own it.', by: 'Peter Lynch', themes: ['planning'] },
  { text: 'You do not rise to the level of your goals. You fall to the level of your systems.', by: 'James Clear, Atomic Habits', themes: ['discipline', 'planning'] },
  { text: 'Every action you take is a vote for the type of person you wish to become.', by: 'James Clear, Atomic Habits', themes: ['discipline'] },

  // Family
  { text: 'Making the decision to have a child is momentous. It is to decide forever to have your heart go walking around outside your body.', by: 'Elizabeth Stone', themes: ['family'] },
  { text: 'Children need your presence more than your presents.', by: 'Jesse Jackson', themes: ['family', 'spending'] },

  // Proverbs from around the world
  { text: 'Dig the well before you are thirsty.', by: 'Chinese proverb', themes: ['planning', 'saving'] },
  { text: 'Fall seven times, stand up eight.', by: 'Japanese proverb', themes: ['discipline', 'debt'] },
  { text: 'Man plans, God laughs.', by: 'Yiddish proverb', themes: ['planning'] },
  { text: 'Poco a poco se va lejos. (Little by little, one goes far.)', by: 'Spanish proverb', themes: ['patience', 'saving'] },
  { text: 'If you want to go fast, go alone. If you want to go far, go together.', by: 'African proverb', themes: ['family', 'patience'] },
  { text: 'Give a portion to seven, and also to eight; for thou knowest not what evil shall be upon the earth.', by: 'Ecclesiastes 11:2', themes: ['planning', 'saving'] },
  // Revolutionaries and civil rights
  { text: 'Earth provides enough to satisfy every man’s needs, but not every man’s greed.', by: 'Mahatma Gandhi, as quoted by Pyarelal', themes: ['spending'] },
  { text: 'Wealth without work. Pleasure without conscience. Knowledge without character. Commerce without morality.', by: 'Mahatma Gandhi, listing social sins in Young India (1925)', themes: ['discipline'] },
  { text: 'Education is our passport to the future, for tomorrow belongs to the people who prepare for it today.', by: 'Malcolm X', themes: ['planning', 'family'] },
  { text: 'The economic philosophy of black nationalism only means that we should own and operate and control the economy of our community.', by: 'Malcolm X, The Ballot or the Bullet (1964)', themes: ['planning', 'saving'] },
  { text: 'We say you don’t fight capitalism with no black capitalism; you fight capitalism with socialism.', by: 'Fred Hampton (1969)', themes: ['planning'] },
  {
    text: 'We are prone to judge success by the index of our salaries or the size of our automobiles rather than by the quality of our service and relationship to mankind.',
    by: 'Martin Luther King Jr., Strength to Love',
    themes: ['spending'],
  },
  { text: 'If there is no struggle, there is no progress.', by: 'Frederick Douglass (1857)', themes: ['discipline', 'debt'] },
  { text: 'Overcoming poverty is not a task of charity, it is an act of justice.', by: 'Nelson Mandela (2005)', themes: ['family'] },
  { text: 'What we obtain too cheap, we esteem too lightly.', by: 'Thomas Paine, The American Crisis', themes: ['spending'] },
  { text: 'Sí, se puede. (Yes, we can.)', by: 'Dolores Huerta', themes: ['discipline', 'debt'] },
  { text: 'La tierra es de quien la trabaja. (The land belongs to those who work it.)', by: 'Emiliano Zapata', themes: ['discipline'] },
  { text: 'Anyone who has ever struggled with poverty knows how extremely expensive it is to be poor.', by: 'James Baldwin, Nobody Knows My Name', themes: ['debt', 'spending'] },
  { text: 'To be a poor man is hard, but to be a poor race in a land of dollars is the very bottom of hardships.', by: 'W. E. B. Du Bois, The Souls of Black Folk', themes: ['saving'] },
  { text: 'No race can prosper till it learns that there is as much dignity in tilling a field as in writing a poem.', by: 'Booker T. Washington (1895)', themes: ['discipline'] },

  // US presidents
  { text: 'Let your heart feel for the affliction and distress of everyone, and let your hand give in proportion to your purse.', by: 'George Washington, letter to his nephew (1783)', themes: ['family', 'spending'] },
  { text: 'All the perplexities, confusion and distress in America arise… from downright ignorance of the nature of coin, credit and circulation.', by: 'John Adams, letter to Thomas Jefferson (1787)', themes: ['planning', 'debt'] },
  { text: 'I place economy among the first and most important republican virtues, and public debt as the greatest of the dangers to be feared.', by: 'Thomas Jefferson (1816)', themes: ['debt', 'saving'] },
  { text: 'Labor is prior to, and independent of, capital. Capital is only the fruit of labor.', by: 'Abraham Lincoln, Annual Message to Congress (1861)', themes: ['discipline'] },
  {
    text: 'Let not him who is houseless pull down the house of another; but let him labor diligently and build one for himself.',
    by: 'Abraham Lincoln (1864)',
    themes: ['saving', 'discipline'],
  },
  { text: 'Nine-tenths of wisdom is being wise in time.', by: 'Theodore Roosevelt', themes: ['planning'] },
  { text: 'The first requisite of a good citizen in this republic of ours is that he shall be able and willing to pull his weight.', by: 'Theodore Roosevelt (1902)', themes: ['discipline'] },
  { text: 'Economy is idealism in its most practical form.', by: 'Calvin Coolidge, Inaugural Address (1925)', themes: ['saving', 'spending'] },
  { text: 'Happiness lies not in the mere possession of money; it lies in the joy of achievement, in the thrill of creative effort.', by: 'Franklin D. Roosevelt, First Inaugural Address', themes: ['spending'] },
  {
    text: 'The test of our progress is not whether we add more to the abundance of those who have much; it is whether we provide enough for those who have too little.',
    by: 'Franklin D. Roosevelt, Second Inaugural Address',
    themes: ['family'],
  },
  { text: 'It’s a recession when your neighbor loses his job; it’s a depression when you lose your own.', by: 'Harry S. Truman', themes: ['saving'] },
  { text: 'The buck stops here.', by: 'Sign on Harry S. Truman’s desk', themes: ['discipline'] },
  { text: 'What is important is seldom urgent and what is urgent is seldom important.', by: 'Dwight D. Eisenhower', themes: ['planning'] },
  { text: 'The time to repair the roof is when the sun is shining.', by: 'John F. Kennedy, State of the Union (1962)', themes: ['saving', 'planning'] },
  { text: 'We must adjust to changing times and still hold to unchanging principles.', by: 'Jimmy Carter, Inaugural Address', themes: ['planning', 'discipline'] },
  { text: 'Inflation is as violent as a mugger, as frightening as an armed robber and as deadly as a hit man.', by: 'Ronald Reagan (1978)', themes: ['saving'] },
  { text: 'Blessed are the young, for they shall inherit the national debt.', by: 'Herbert Hoover (1936)', themes: ['debt', 'family'] },

  // More Franklin
  { text: 'Time is money.', by: 'Benjamin Franklin, Advice to a Young Tradesman', themes: ['discipline'] },
  { text: 'An ounce of prevention is worth a pound of cure.', by: 'Benjamin Franklin', themes: ['planning', 'saving'] },
  { text: 'Early to bed and early to rise, makes a man healthy, wealthy, and wise.', by: 'Benjamin Franklin', themes: ['discipline'] },
  { text: 'Wealth is not his that has it, but his that enjoys it.', by: 'Benjamin Franklin', themes: ['spending'] },
  { text: 'It is hard for an empty bag to stand upright.', by: 'Benjamin Franklin', themes: ['saving'] },
  { text: 'Experience keeps a dear school, but fools will learn in no other.', by: 'Benjamin Franklin', themes: ['debt', 'discipline'] },
  { text: 'Industry, perseverance, and frugality make fortune yield.', by: 'Benjamin Franklin', themes: ['discipline', 'saving'] },

  // More wit
  { text: 'Few things are harder to put up with than the annoyance of a good example.', by: 'Mark Twain, Pudd’nhead Wilson', themes: ['discipline'] },
  { text: 'Put all your eggs in the one basket and—WATCH THAT BASKET.', by: 'Mark Twain, Pudd’nhead Wilson', themes: ['planning'] },
  { text: 'I can resist everything except temptation.', by: 'Oscar Wilde, Lady Windermere’s Fan', themes: ['spending', 'discipline'] },
  { text: 'Nowadays people know the price of everything and the value of nothing.', by: 'Oscar Wilde, The Picture of Dorian Gray', themes: ['spending'] },
  { text: 'It is better to have a permanent income than to be fascinating.', by: 'Oscar Wilde, The Model Millionaire', themes: ['saving', 'planning'] },
  { text: 'Who is rich? One who is happy with his portion.', by: 'Pirkei Avot 4:1', themes: ['spending'] },
  { text: 'Festina lente. (Make haste slowly.)', by: 'Augustus, as told by Suetonius', themes: ['patience'] },

  // Proverbs: English
  { text: 'Don’t dig your grave with your own knife and fork.', by: 'English proverb', themes: ['spending'] },
  { text: 'Many hands make light work.', by: 'English proverb', themes: ['family'] },
  { text: 'Necessity is the mother of invention.', by: 'English proverb', themes: ['planning'] },
  { text: 'Penny wise and pound foolish.', by: 'English proverb', themes: ['spending'] },
  { text: 'Money doesn’t grow on trees.', by: 'English proverb', themes: ['spending', 'family'] },
  { text: 'The early bird catches the worm.', by: 'English proverb', themes: ['discipline'] },
  { text: 'Look before you leap.', by: 'English proverb', themes: ['planning', 'debt'] },
  { text: 'A stitch in time saves nine.', by: 'English proverb', themes: ['planning'] },
  { text: 'Don’t bite off more than you can chew.', by: 'English proverb', themes: ['debt'] },
  { text: 'Better safe than sorry.', by: 'English proverb', themes: ['saving', 'planning'] },
  { text: 'Easy come, easy go.', by: 'English proverb', themes: ['spending'] },
  { text: 'There’s no such thing as a free lunch.', by: 'American saying', themes: ['spending', 'debt'] },

  // Proverbs: Europe
  { text: 'Petit à petit, l’oiseau fait son nid. (Little by little, the bird builds its nest.)', by: 'French proverb', themes: ['saving', 'patience'] },
  { text: 'Wer den Pfennig nicht ehrt, ist des Talers nicht wert. (Who doesn’t respect the penny isn’t worthy of the dollar.)', by: 'German proverb', themes: ['saving'] },
  { text: 'Chi va piano va sano e va lontano. (Who goes slowly goes safely and goes far.)', by: 'Italian proverb', themes: ['patience'] },
  { text: 'Grão a grão, enche a galinha o papo. (Grain by grain, the hen fills her belly.)', by: 'Portuguese proverb', themes: ['saving', 'patience'] },
  { text: 'Más vale prevenir que lamentar. (Better to prevent than to regret.)', by: 'Spanish proverb', themes: ['planning', 'saving'] },
  { text: 'El que guarda, siempre tiene. (Whoever saves always has.)', by: 'Spanish proverb', themes: ['saving'] },
  { text: 'Dime con quién andas y te diré quién eres. (Tell me who you walk with, and I’ll tell you who you are.)', by: 'Spanish proverb', themes: ['family', 'discipline'] },
  { text: 'Free cheese is only in a mousetrap.', by: 'Russian proverb', themes: ['debt', 'spending'] },
  { text: 'Measure seven times, cut once.', by: 'Russian proverb', themes: ['planning'] },
  { text: 'Trust, but verify.', by: 'Russian proverb', themes: ['planning'] },
  { text: 'If you chase two rabbits, you will catch neither.', by: 'Russian proverb', themes: ['planning', 'discipline'] },
  { text: 'Shared joy is a double joy; shared sorrow is half a sorrow.', by: 'Swedish proverb', themes: ['family'] },
  { text: 'It is in the shelter of each other that the people live.', by: 'Irish proverb', themes: ['family'] },
  { text: 'A society grows great when old men plant trees whose shade they know they shall never sit in.', by: 'Greek proverb', themes: ['family', 'patience'] },
  { text: 'No matter how far you have gone on the wrong road, turn back.', by: 'Turkish proverb', themes: ['debt', 'discipline'] },

  // Proverbs: Yiddish and Hebrew
  { text: 'With money in your pocket, you are wise and you are handsome and you sing well too.', by: 'Yiddish proverb', themes: ['saving'] },
  { text: 'Shrouds have no pockets.', by: 'Yiddish proverb', themes: ['spending', 'family'] },

  // Proverbs: Asia and the Middle East
  { text: 'Talk does not cook rice.', by: 'Chinese proverb', themes: ['discipline'] },
  { text: 'Pearls don’t lie on the seashore. If you want one, you must dive for it.', by: 'Chinese proverb', themes: ['discipline'] },
  { text: 'The man who moves a mountain begins by carrying away small stones.', by: 'Chinese proverb', themes: ['patience', 'debt'] },
  { text: 'Be not afraid of growing slowly; be afraid only of standing still.', by: 'Chinese proverb', themes: ['patience', 'saving'] },
  { text: 'When you have money, think of the time when you had none.', by: 'Japanese proverb', themes: ['saving'] },
  { text: 'Vision without action is a daydream. Action without vision is a nightmare.', by: 'Japanese proverb', themes: ['planning'] },
  { text: 'Even monkeys fall from trees.', by: 'Japanese proverb', themes: ['debt', 'patience'] },
  { text: 'Dust gathered becomes a mountain.', by: 'Korean proverb', themes: ['saving', 'patience'] },
  { text: 'Even if the sky falls, there is a hole to escape through.', by: 'Korean proverb', themes: ['debt'] },
  { text: 'Stretch your legs only as far as your blanket reaches.', by: 'Hindi proverb', themes: ['spending', 'debt'] },
  { text: 'Boond boond se sagar banta hai. (Drop by drop, an ocean forms.)', by: 'Hindi proverb', themes: ['saving', 'patience'] },
  { text: 'Trust in God, but tie your camel.', by: 'Arab proverb', themes: ['planning', 'saving'] },

  // Proverbs: Africa and the Caribbean
  { text: 'A single bracelet does not jingle.', by: 'Congolese proverb', themes: ['family'] },
  { text: 'However long the night, the dawn will break.', by: 'African proverb', themes: ['debt', 'patience'] },
  { text: 'Rain does not fall on one roof alone.', by: 'Cameroonian proverb', themes: ['family'] },
  { text: 'Do not look where you fell, but where you slipped.', by: 'Liberian proverb', themes: ['debt', 'planning'] },
  { text: 'When you pray, move your feet.', by: 'African proverb', themes: ['discipline'] },
  { text: 'Smooth seas do not make skillful sailors.', by: 'African proverb', themes: ['debt', 'discipline'] },
  { text: 'When spider webs unite, they can tie up a lion.', by: 'Ethiopian proverb', themes: ['family'] },
  { text: 'One one coco full basket. (Little by little, the basket fills.)', by: 'Jamaican proverb', themes: ['saving', 'patience'] },
  { text: 'Dèyè mòn, gen mòn. (Beyond mountains, more mountains.)', by: 'Haitian proverb', themes: ['patience', 'planning'] },
  // Scripture and wisdom traditions
  { text: 'There is treasure to be desired and oil in the dwelling of the wise; but a foolish man spendeth it up.', by: 'Proverbs 21:20', themes: ['saving', 'spending'] },
  { text: 'The ants are a people not strong, yet they prepare their meat in the summer.', by: 'Proverbs 30:25', themes: ['planning', 'saving'] },
  { text: 'For the love of money is the root of all evil.', by: '1 Timothy 6:10', themes: ['spending'] },
  { text: 'He that loveth silver shall not be satisfied with silver.', by: 'Ecclesiastes 5:10', themes: ['spending'] },
  { text: 'Do not make your hand chained to your neck, nor extend it completely and thereby become blamed and insolvent.', by: 'Quran 17:29', themes: ['spending', 'debt'] },
  { text: 'Health is the greatest gift, contentment the greatest wealth.', by: 'The Dhammapada', themes: ['spending', 'family'] },
  { text: 'Even if income is small, there is no harm, so long as spending does not exceed it.', by: 'Thirukkural 478', themes: ['spending', 'saving'] },
  { text: 'The mind of the superior man is conversant with righteousness; the mind of the mean man is conversant with gain.', by: 'Confucius, Analects', themes: ['discipline'] },

  // Writers
  { text: 'Hunger is the best sauce in the world.', by: 'Miguel de Cervantes, Don Quixote', themes: ['spending'] },
  { text: 'Diligence is the mother of good fortune.', by: 'Miguel de Cervantes, Don Quixote', themes: ['discipline'] },
  { text: 'If we have our own why of life, we shall get along with almost any how.', by: 'Friedrich Nietzsche, Twilight of the Idols', themes: ['discipline', 'planning'] },
  { text: 'If you don’t like something, change it. If you can’t change it, change your attitude.', by: 'Maya Angelou', themes: ['discipline'] },
  { text: 'There are years that ask questions and years that answer.', by: 'Zora Neale Hurston, Their Eyes Were Watching God', themes: ['patience'] },
  { text: 'Chance favors only the prepared mind.', by: 'Louis Pasteur', themes: ['planning', 'saving'] },
  { text: 'Better beans and bacon in peace than cakes and ale in fear.', by: 'Aesop, The Town Mouse and the Country Mouse', themes: ['spending', 'debt'] },
  { text: 'I love deadlines. I love the whooshing noise they make as they go by.', by: 'Douglas Adams, The Salmon of Doubt', themes: ['planning'] },
  { text: 'If you want the rainbow, you gotta put up with the rain.', by: 'Dolly Parton', themes: ['patience', 'debt'] },

  // Investors and money writers
  { text: 'Rule No. 1: Never lose money. Rule No. 2: Never forget rule No. 1.', by: 'Warren Buffett', themes: ['saving'] },
  { text: 'Risk comes from not knowing what you’re doing.', by: 'Warren Buffett', themes: ['planning'] },
  { text: 'Be fearful when others are greedy and greedy when others are fearful.', by: 'Warren Buffett', themes: ['patience'] },
  { text: 'Show me the incentive and I will show you the outcome.', by: 'Charlie Munger', themes: ['planning'] },
  { text: 'Don’t do something, just stand there!', by: 'John C. Bogle', themes: ['patience'] },
  { text: 'The individual investor should act consistently as an investor and not as a speculator.', by: 'Benjamin Graham, The Intelligent Investor', themes: ['patience', 'discipline'] },
  {
    text: 'Your personal experiences with money make up maybe 0.00000001% of what’s happened in the world, but maybe 80% of how you think the world works.',
    by: 'Morgan Housel',
    themes: ['planning'],
  },
  { text: 'Save. Just save. You don’t need a specific reason to save.', by: 'Morgan Housel', themes: ['saving'] },
  { text: 'Personal finance is 80 percent behavior and only 20 percent head knowledge.', by: 'Dave Ramsey, The Total Money Makeover', themes: ['discipline'] },
  { text: 'A big part of financial freedom is having your heart and mind free from worry about the what-ifs of life.', by: 'Suze Orman', themes: ['saving', 'family'] },

  // More proverbs
  { text: 'Out of debt, out of danger.', by: 'English proverb', themes: ['debt'] },
  { text: 'Lend your money and lose your friend.', by: 'English proverb', themes: ['debt', 'family'] },
  { text: 'A bird in the hand is worth two in the bush.', by: 'English proverb', themes: ['saving', 'planning'] },
  { text: 'You can’t have your cake and eat it too.', by: 'English proverb', themes: ['spending'] },
  { text: 'Don’t throw good money after bad.', by: 'English proverb', themes: ['debt', 'spending'] },
  { text: 'Charity begins at home.', by: 'English proverb', themes: ['family'] },
  { text: 'Every cloud has a silver lining.', by: 'English proverb', themes: ['debt', 'patience'] },
  { text: 'Better late than never.', by: 'English proverb', themes: ['saving', 'discipline'] },
  { text: 'Cheap things are not good; good things are not cheap.', by: 'Chinese proverb', themes: ['spending'] },
  { text: 'To know the road ahead, ask those coming back.', by: 'Chinese proverb', themes: ['planning'] },
  { text: 'A bit of fragrance clings to the hand that gives flowers.', by: 'Chinese proverb', themes: ['family'] },
  { text: 'Kapag may isinuksok, may madudukot. (If you tuck something away, you’ll have something to pull out.)', by: 'Filipino proverb', themes: ['saving'] },
  { text: 'Ăn quả nhớ kẻ trồng cây. (When eating fruit, remember the one who planted the tree.)', by: 'Vietnamese proverb', themes: ['family', 'patience'] },
  { text: 'Camarón que se duerme se lo lleva la corriente. (The shrimp that falls asleep is swept away by the current.)', by: 'Mexican proverb', themes: ['discipline'] },
  { text: 'Penye nia pana njia. (Where there is a will, there is a way.)', by: 'Swahili proverb', themes: ['discipline', 'debt'] },
  { text: 'Umuntu ngumuntu ngabantu. (A person is a person through other people.)', by: 'Zulu proverb', themes: ['family'] },
  { text: 'Sankofa: it is not wrong to go back for that which you have forgotten.', by: 'Akan proverb', themes: ['debt', 'planning'] },
  { text: 'The one who asks questions does not lose the way.', by: 'African proverb', themes: ['planning'] },
  { text: 'Sticks in a bundle are unbreakable.', by: 'Kenyan proverb', themes: ['family'] },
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
