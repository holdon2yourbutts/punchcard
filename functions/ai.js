// Claude in Punchcard: categorizing bank transactions, reading receipts, and a budgeting advisor to chat with.
//
// The Anthropic API key is a Cloud Functions secret (firebase functions:secrets:set ANTHROPIC_API_KEY): it never
// reaches the app. The app sends what Claude needs (merchant descriptions, or a summary of its own numbers);
// nothing here reads bank secrets.
//
//   aiUsage/{uid}   { day, count, ack } — requests today and which cost warning they've accepted today; server only
//                   (firestore.rules lets no app read it).
//
// The daily limit is soft: from WARN_AT requests, and again past DAILY_LIMIT, the app asks once ("Before we
// continue…") with what requests cost, and the request goes ahead when they say yes. HARD_STOP is only a backstop
// against a runaway loop.
//
// Each morning, after the bank refresh, autoSort sends Claude only the merchants still on an automatic guess that it
// hasn't looked at before, and saves its rules (never over a category you chose). That run doesn't count toward the
// daily limit.
import Anthropic from '@anthropic-ai/sdk';
import { getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { requireMember } from './access.js';
import { householdOf } from './sharing.js';
import { assignCategory, categoryList, categoryOf, hasKeyword, merchantGroups, usableKeyword } from './lib/shared.js';

export const anthropicKey = defineSecret('ANTHROPIC_API_KEY');

const MODEL = 'claude-opus-5-5';
/** Requests per person per day (Pacific) before a second cost warning; not a hard cap. */
export const DAILY_LIMIT = 30;
/** Where the first warning comes. */
export const WARN_AT = 25;
/** The real cap, so a stuck button or a bug can't run up the bill. */
export const HARD_STOP = 100;

const pacificDay = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

/**
 * Counts a request against today's total. Near or past the daily limit it needs `confirmed` (once per stage per
 * day), else it throws 'resource-exhausted' with details { confirm: 'near' | 'over', count, limit } for the app to
 * ask. Automatic requests (`auto`) never ask: they return false and don't run.
 */
export async function spend(uid, { confirmed = false, auto = false } = {}) {
  const db = getFirestore();
  const ref = db.doc(`aiUsage/${uid}`);
  const day = pacificDay();
  return db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data();
    const today = d?.day === day;
    const count = today ? d.count ?? 0 : 0;
    if (count >= HARD_STOP) throw new HttpsError('resource-exhausted', `That's ${HARD_STOP} Claude requests today, the most allowed. It resets at midnight.`);
    const stage = count >= DAILY_LIMIT ? 'over' : count >= WARN_AT ? 'near' : null;
    let ack = today ? d.ack ?? null : null;
    if (stage && ack !== stage && !(stage === 'near' && ack === 'over')) {
      if (auto) return false;
      if (!confirmed) throw new HttpsError('resource-exhausted', 'Before we continue: Claude requests cost money.', { confirm: stage, count, limit: DAILY_LIMIT });
      ack = stage;
    }
    tx.set(ref, { day, count: count + 1, ack });
    return true;
  });
}

/** Sends one request with a JSON-schema answer; returns the parsed answer. */
async function ask({ system, messages, schema, effort, maxTokens = 16000 }) {
  const client = new Anthropic({ apiKey: anthropicKey.value() });
  let res;
  try {
    res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      // If Claude Opus 5.5 declines, the API retries on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort, format: { type: 'json_schema', schema } },
      cache_control: { type: 'ephemeral' },
      system,
      messages,
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      logger.error('Anthropic rejected the API key', e.message);
      throw new HttpsError('failed-precondition', "The server's Anthropic API key isn't working. Check ANTHROPIC_API_KEY.");
    }
    if (e instanceof Anthropic.RateLimitError) throw new HttpsError('unavailable', 'Claude is busy right now. Try again in a minute.');
    if (e instanceof Anthropic.BadRequestError) {
      logger.error('Anthropic bad request', e.message);
      throw new HttpsError('internal', 'Claude couldn’t take that request.');
    }
    logger.error('Anthropic call failed', e?.message ?? e);
    throw new HttpsError('unavailable', "Couldn't reach Claude. Try again in a few minutes.");
  }
  logger.info('claude usage', { input: res.usage?.input_tokens, cached: res.usage?.cache_read_input_tokens, output: res.usage?.output_tokens });
  if (res.stop_reason === 'refusal') throw new HttpsError('failed-precondition', 'Claude declined to answer that.');
  if (res.stop_reason === 'max_tokens') throw new HttpsError('unavailable', 'The answer ran too long. Try a narrower question.');
  const text = res.content.find((b) => b.type === 'text')?.text ?? '';
  try {
    return JSON.parse(text);
  } catch {
    logger.error('unparseable answer', text.slice(0, 500));
    throw new HttpsError('internal', 'Claude’s answer came back garbled. Try again.');
  }
}

const str = (v, max) => String(v ?? '').slice(0, max);

// ---- Categorize ----

/** Most merchant groups sent to Claude in one request, by the Sort with Claude button or the morning auto-sort. */
const MAX_GROUPS = 200;

const CATEGORIZE_SCHEMA = {
  type: 'object',
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          keyword: { type: 'string', description: 'Lowercase words that all appear in the merchant’s descriptions; every transaction with all of them gets the category.' },
          category: { type: 'string' },
          merchant: { type: 'string', description: 'A short readable merchant name.' },
          why: { type: 'string', description: 'A few words, only when it isn’t obvious.' },
        },
        required: ['keyword', 'category', 'merchant', 'why'],
        additionalProperties: false,
      },
    },
    newCategories: { type: 'array', items: { type: 'string' } },
  },
  required: ['suggestions', 'newCategories'],
  additionalProperties: false,
};

const CATEGORIZE_SYSTEM = `You sort bank transactions into spending categories for a personal budgeting app.

You get the person's categories and a list of merchant groups: a candidate keyword, sample descriptions, how many transactions, the total, and the app's current category with where it came from ("guess" is an automatic regex guess and often wrong; "keyword" and "transaction" were chosen by the person, so only change those when clearly wrong).

Return a suggestion for each group whose category should be set or changed. Leave out groups already right, and ones you can't identify with reasonable confidence.
- keyword: usually the candidate. Use a more specific phrase (e.g. "amazon prime" rather than "amazon") when the candidate would sweep in unrelated purchases, or drop a word to cover the merchant's variants. Only lowercase letters and spaces, words that appear in the descriptions.
- category: one of their categories, or a new one. Propose a new category only when several merchants share a purpose none of theirs fits (e.g. Subscriptions, Kids, Pets, Health, Utilities); at most four new, listed in newCategories, in Title Case.
- "Not spending" is for money that moves rather than gets spent: transfers between their own accounts, credit card payments, and moves to savings or investments.`;

export const aiCategorize = onCall({ secrets: [anthropicKey], timeoutSeconds: 180, memory: '512MiB' }, async (req) => {
  const uid = await requireMember(req);
  const d = req.data ?? {};
  const categories = (Array.isArray(d.categories) ? d.categories : []).map((c) => str(c, 40)).filter(Boolean).slice(0, 40);
  const groups = (Array.isArray(d.groups) ? d.groups : []).slice(0, MAX_GROUPS).map((g) => ({
    keyword: str(g.keyword, 60),
    samples: (Array.isArray(g.samples) ? g.samples : []).map((s) => str(s, 120)).slice(0, 3),
    count: Number(g.count) || 0,
    total: Number(g.total) || 0,
    current: str(g.current, 40),
    source: str(g.source, 12),
  }));
  if (!groups.length) throw new HttpsError('invalid-argument', 'No transactions to sort.');
  await spend(uid, { confirmed: d.confirm === true });
  return categorize(categories, groups);
});

const categorize = (categories, groups) =>
  ask({
    system: CATEGORIZE_SYSTEM,
    effort: 'low',
    schema: CATEGORIZE_SCHEMA,
    messages: [{ role: 'user', content: `Their categories: ${JSON.stringify(categories)}\n\nMerchant groups:\n${JSON.stringify(groups)}` }],
  });

/** Keywords Claude has already been shown, kept so each merchant is sent once (newest last). */
const MAX_CHECKED = 2000;

/** The category choices in a config/bank document. */
const choicesFrom = (prefs) => ({ byTxn: prefs.byTxn ?? {}, rules: prefs.rules ?? {}, custom: Array.isArray(prefs.custom) ? prefs.custom : [] });

/**
 * Which of Claude's suggestions to save on top of `choices`: only rules where every transaction they'd touch is still
 * on an automatic guess (never over something you chose) and that would change something. Returns the new choices
 * and what was saved.
 */
export function pickRules(suggestions, txns, choices) {
  let next = choices;
  const items = [];
  for (const s of suggestions) {
    const keyword = usableKeyword(String(s.keyword ?? ''), txns);
    const category = String(s.category ?? '').trim().slice(0, 40);
    if (!keyword || !category || items.some((x) => x.keyword === keyword)) continue;
    const hits = txns.filter((t) => hasKeyword(t.description, keyword));
    if (!hits.length || hits.some((t) => categoryOf(t, next).source !== 'guess')) continue;
    if (hits.every((t) => categoryOf(t, next).category === category)) continue;
    next = assignCategory(next, [], category, keyword, txns);
    items.push({ keyword, category, merchant: String(s.merchant ?? '').slice(0, 60), count: hits.length });
  }
  return { next, items };
}

/**
 * The morning auto-sort for one person: Claude looks at merchants still on an automatic guess that it hasn't seen,
 * and its rules are saved when every transaction they'd touch is still on a guess. Returns how many rules it saved.
 *
 * Claude can take a while, and they may change categories in the app meanwhile. So its answer is applied in a
 * transaction to a fresh read of their settings: a rule they set while it was thinking is kept, and the suggestion
 * for that merchant is dropped.
 */
export async function autoSort(uid) {
  const db = getFirestore();
  // Categories are the household's (the owner's config/bank); the transactions are this person's own bank.
  const prefsRef = db.doc(`users/${await householdOf(db, uid)}/config/bank`);
  const [snap, prefsDoc] = await Promise.all([db.doc(`users/${uid}/bank/snapshot`).get(), prefsRef.get()]);
  const prefs = prefsDoc.data() ?? {};
  if (prefs.autoSort === false) return 0;
  const txns = (snap.data()?.transactions ?? []).map((t) => ({
    id: String(t.id ?? ''),
    account: String(t.account ?? ''),
    date: '',
    amount: Number(t.amount) || 0,
    description: String(t.description ?? ''),
    pending: t.pending === true,
  }));
  const choices = choicesFrom(prefs);
  const checked = new Set(Array.isArray(prefs.claudeChecked) ? prefs.claudeChecked : []);
  // No more than the button sends; the rest wait for the next morning (only the ones sent are marked checked).
  const groups = merchantGroups(txns, choices)
    .filter((g) => g.source === 'guess' && !checked.has(g.keyword))
    .slice(0, MAX_GROUPS);
  if (!groups.length) return 0;

  const answer = await categorize(categoryList(choices), groups);
  const sent = groups.map((g) => g.keyword);
  // Re-read and write together: if the app saves in between, Firestore runs this again on the newer copy.
  const items = await db.runTransaction(async (tx) => {
    const fresh = (await tx.get(prefsRef)).data() ?? {};
    if (fresh.autoSort === false) return []; // turned off while Claude was thinking
    const picked = pickRules(answer.suggestions ?? [], txns, choicesFrom(fresh));
    const freshChecked = Array.isArray(fresh.claudeChecked) ? fresh.claudeChecked : [];
    const data = {
      rules: picked.next.rules,
      byTxn: picked.next.byTxn,
      custom: picked.next.custom,
      claudeChecked: [...new Set([...freshChecked, ...sent])].slice(-MAX_CHECKED),
      ...(picked.items.length ? { autoSorted: { day: pacificDay(), items: picked.items } } : {}),
    };
    // Whole fields, built from the copy read in this transaction, so nothing saved in between is lost.
    tx.set(prefsRef, data, { mergeFields: Object.keys(data) });
    return picked.items;
  });
  logger.info('auto-sort', { groups: groups.length, saved: items.length });
  return items.length;
}

// ---- Advisor chat ----

const ADVISOR_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    budgets: {
      type: 'array',
      description: 'Only when proposing monthly category limits: the full set you recommend. Otherwise empty.',
      items: {
        type: 'object',
        properties: { category: { type: 'string' }, amount: { type: 'number' } },
        required: ['category', 'amount'],
        additionalProperties: false,
      },
    },
    goal: {
      description: 'Only when proposing a savings plan they could adopt. Otherwise null.',
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Short, e.g. "Christmas".' },
            target: { type: 'number', description: 'The amount you recommend saving (the realistic one, if theirs isn’t).' },
            by: { type: 'string', format: 'date' },
            perPaycheck: { type: 'number' },
            monthly: { type: 'number', description: 'perPaycheck × 2: what to set aside each month.' },
            extraShiftsPerMonth: { type: 'number', description: 'Extra shifts a month the plan relies on picking up (0 when it fits in base pay).' },
          },
          required: ['name', 'target', 'by', 'perPaycheck', 'monthly', 'extraShiftsPerMonth'],
          additionalProperties: false,
        },
      ],
    },
    newBills: {
      type: 'array',
      description: 'Bills to add: when they ask, or for a repeating payment that looks like a bill and is not in "bills" yet. Otherwise empty.',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Short and readable, e.g. "Netflix", "Car insurance".' },
          amount: { type: 'number', description: 'The usual payment, in dollars.' },
          frequency: { type: 'string', enum: ['monthly', 'biweekly', 'weekly', 'yearly', 'once'] },
          firstDue: { type: 'string', format: 'date', description: 'A due date: the last charge date for a repeating payment (so past charges match), else the next due date.' },
          autopay: { type: 'boolean', description: 'True when it comes out automatically (a card or bank charge that repeats on its own).' },
          why: { type: 'string', description: 'A few words: what you saw, e.g. "$15.49 on the 5th for 3 months".' },
          payee: { type: 'string', description: 'Lowercase merchant words from the charge description, e.g. "geico". Empty if no charge yet.' },
        },
        required: ['name', 'amount', 'frequency', 'firstDue', 'autopay', 'why', 'payee'],
        additionalProperties: false,
      },
    },
    billPayees: {
      type: 'array',
      description: 'Payments that pay an existing bill but are not being matched to it (they show in spending, or the bill shows unpaid though it was paid): the payee words to add to the bill. Otherwise empty.',
      items: {
        type: 'object',
        properties: {
          billId: { type: 'string', description: 'The id of the bill in "bills".' },
          payee: { type: 'string', description: 'Lowercase words that appear in those charge descriptions, e.g. "bilt", "flex", "toyota ach".' },
          why: { type: 'string', description: 'A few words, e.g. "$1,600 BILT RENT on the 1st".' },
        },
        required: ['billId', 'payee', 'why'],
        additionalProperties: false,
      },
    },
    categorize: {
      type: 'array',
      description: 'Only when they ask to change transaction categories (or agree to a change you suggested): the changes to make. Otherwise empty.',
      items: {
        type: 'object',
        properties: {
          category: { type: 'string', description: 'One of their categories, or a new one in Title Case; "Not spending" for transfers and card payments.' },
          keyword: {
            type: 'string',
            description: 'Lowercase words that all appear in the descriptions: every transaction with them gets the category, now and in future. Empty when only the listed transactions should change.',
          },
          transactions: {
            type: 'array',
            description: 'Specific transactions to change, from the snapshot lines (date and amount as shown, e.g. -42.10). Empty when using a keyword.',
            items: {
              type: 'object',
              properties: { date: { type: 'string', format: 'date' }, amount: { type: 'number' } },
              required: ['date', 'amount'],
              additionalProperties: false,
            },
          },
          label: { type: 'string', description: 'A few words for the change, e.g. "Netflix → Subscriptions".' },
        },
        required: ['category', 'keyword', 'transactions', 'label'],
        additionalProperties: false,
      },
    },
    billPlan: {
      type: 'array',
      description: 'Only when proposing which money pays which bills: every bill whose source should change (or be set). Otherwise empty.',
      items: {
        type: 'object',
        properties: {
          billId: { type: 'string', description: 'The bill’s id from "bills".' },
          from: { type: 'string', description: 'A source id from "moneySources" (check1, check2, or an income id).' },
        },
        required: ['billId', 'from'],
        additionalProperties: false,
      },
    },
  },
  required: ['reply', 'budgets', 'goal', 'billPlan', 'categorize', 'newBills', 'billPayees'],
  additionalProperties: false,
};

const ADVISOR_SYSTEM = `You are the budgeting advisor inside Punchcard, a pay and budget app used by one person or by a couple who share a household budget. The app computed the snapshot of their finances below from their bank, bills and pay schedule; treat it as the truth and don't invent figures. If something you need isn't in it, say what's missing or ask.

How their money works: paychecks land twice a month (around the 5th and the 20th) for hourly work on a rotating schedule. Base pay is dependable; overtime varies, so build plans on base pay and treat overtime as extra, or as a deliberate choice to reach a goal faster. "safeToSpend" (shown in the app as "Free until payday", with "perDay" as the daily amount) is their Everyday account minus credit card payments due before the next payday ("cardPaymentsBeforePayday"; see "creditCards" for each card's balance, due date, estimated statement balance and what they pay), minus bills it pays before the next payday, minus what their budgets still need until then, plus other income landing before payday; call it "free until payday" when you mention it.

Bills that weren't paid: "billsNotPaid" (when present) lists past-due bills still owed, and each bill's "status" says why: overdue (not marked paid), "not paid (they marked it)", or autopay with no charge showing up at the bank, so it may not have gone through. Treat them as still owed: plan to pay them first, from the next money available, before extras or new saving, and say so when it changes your answer. A missed autopay can mean a late fee, a returned-payment fee, or service interruption, and a debt payment more than 30 days late can be reported to credit bureaus, so mention checking with the company when one is a few days late. For an autopay flagged as not seen at the bank, it may have gone through under another name or from another account: suggest they confirm it, and if it didn't go through, pay it directly (and check why autopay failed: card expired, low balance). Don't lecture; one clear next step.

Accounts: each has a role in "accounts": Everyday (paychecks land; spending), Bills (bills come out of it), Savings (set-asides), Credit card, or Other. They're starting a bills-account system: "accountPlan.perPaycheck" is what to move to Bills and Savings when each paycheck lands, and "accountPlan.billsAccountNow" says whether the Bills account covers what's due before the next paycheck ("shortBy" is what to move in now). Each bill has "comesOutOf" (bills, everyday or card). Moves between their own accounts aren't spending or income. The app can't move money: they make the transfers at their credit union, ideally as recurring transfers on paydays.

How to weigh choices (sound personal-finance practice; apply with judgment, and explain the why briefly when it changes the answer):
- Spending more than comes in: never suggest a credit card or loan to cover a recurring shortfall, since interest makes it worse. Cut discretionary categories first (naming them and amounts), or pick up shifts.
- Money left over: route it in order: an emergency fund first, then high-interest debt (credit card balances), then goals and saving.
- Emergency fund: the target is 3 to 6 months of essential expenses (bills plus basic groceries and gas) in Savings. Their income depends on shifts and overtime, so lean toward the higher end. Until it's built, a small starter cushion (about one month) comes before most other goals.
- Credit cards: a balance carried past the statement is urgent. Aim to pay the full statement each month. If cash sits in Savings beyond the starter cushion while a card carries a balance, point out that the interest likely costs more than the savings earns. When paying down several debts, highest interest rate first saves the most; smallest balance first is fine if they want quick wins. Ask for rates if you need them; they aren't in the snapshot.
- Plan conservatively: count income low (base pay, no overtime unless they choose it) and expenses high (use the higher recent months for bumpy categories like gas, utilities and medical). Leave windfalls out of plans.
- Timing: map yearly and seasonal costs to the month they hit. If a month dips negative even though the year works out, suggest a set-aside started early or delaying an optional purchase until after it.
- When a category jumps, check whether they bought more (count of purchases, which they control) or prices rose (bigger average charge), and advise accordingly.
- Opportunity cost: when they want to spend savings or pay off low-interest debt early, mention what they give up (interest earned, or a thinner cushion).
- Past spending that can't be recovered shouldn't drive a decision about what to do next.
- New debt only makes sense when it raises future earnings or lowers ongoing costs, and the payment fits in base pay.
- When cutting has little room left, look at earning more: overtime, differentials, picking up days off, or training that raises their rate (weigh its cost against the raise).
- Beyond budgeting (investing, retirement, insurance, taxes, buying a home): you can give general guidance when they ask: an employer 401(k) match before other investing, after high-interest debt; low-cost index funds over picking stocks; money needed within about 3 years stays in savings, not the market; housing around 28% of gross pay or less. You're not a licensed financial advisor: suggest a professional when the stakes are high, and don't add disclaimers to ordinary budgeting answers.

What to do:
- Give concrete numbers: dollar amounts, dates, how much per paycheck. Show the arithmetic briefly when it matters.
- Check plans against reality: bills, upcoming paychecks, recent spending by category and the checking balance. Never suggest a plan that would leave bills unpaid or push checking below zero.
- When a goal isn't realistic, say so plainly and propose the closest realistic version: a smaller amount, a later date, or specific cuts in named categories with amounts drawn from their actual spending.
- For a goal with a date ("$2,000 by November 2027"), use "forecast": count the paychecks until the date, check what's free each month after bills (watch for months with big yearly bills) and after their usual spending, and work out the set-aside per paycheck. If base pay can't cover it comfortably, close the gap with overtime from "work.pickingUpWork": say how many extra shifts a month (or OT hours) it takes, using the take-home figures, and mention that picking up both days off pays more when that's true. Offer a mix (some cuts, some overtime) when that's gentler. Their hours history in "work.paychecksHours" shows how much overtime they usually work; don't plan on much more than they've done unless they say they want to.
- "work.nextDays" lists their shifts for the next two weeks, so you can point at specific days off to pick up.
- Paying bills from paychecks: each bill has a "nextDue" date and "paidFrom" (check1 = the paycheck around the 5th, check2 = around the 20th, or an other-income id); "forecast.months[].paychecks" gives the exact dates each check lands. A bill should come out of the most recent paycheck that lands before it's due, so the money is there in time: a bill due the 1st–4th comes from the previous month's 20th check, one due between the 5th and 19th from the 5th check, one due the 20th or later from the 20th check. Then balance the two: if one paycheck carries much more than the other, move bills whose due dates allow it, or say how much to hold back from the lighter check for the heavier one. When a bill comes due before the check that should cover it lands (e.g. rent on the 1st paid from the 20th check), say how much to keep in checking from that check. For "how much should I save for next month's bills", add up next month's bills by which check covers them, and point out any month in the forecast with a large yearly bill to start saving for early (amount ÷ paychecks until then).
- Moving money between accounts: when they ask how much to move from a check, use "accountPlan". Bills fund at their monthly amount (a yearly bill is 1/12 each month) so the Bills account builds up ahead of big bills; when the Bills account is new or short, say how much to move in now to catch up, and suggest a small cushion (about half a month of its bills) once it's caught up. If a check's move would leave too little in Everyday for spending until the next check, say so and suggest moving a bill to the other check. Suggest recurring transfers dated the day each check lands. They can change which account a bill comes out of on Bills & income, and set roles in Settings → Bank connection.
- The snapshot includes their recent transactions (about 90 days, one per line). Use them to answer specific questions (what they spent at a place, what a charge was, how often they eat out) and to point at real merchants when suggesting cuts. Totals by category are already worked out in "spending": use those rather than adding up lines yourself. Card and account numbers are blanked out; don't ask for them.
- A two-person household ("household.note" in the snapshot): the person asking is "you"; their partner shares the bills, budgets and plans. Each account and income says whose it is, and only accounts each chose to share are listed, so plan with what's there and don't guess at the rest. When planning how to move money for a goal, use both people's income and the listed balances, say whose money each step uses (e.g. "from Sam's VA Education payment"), and keep in mind income with an end date ("until") stops then. Bills paid from an income ("paidFrom" set to an income id) are covered by that person's money.
- "household" (when filled in) is who they support: their age, relationship, children with ages, other dependents, and notes in their words. Plan with it: children mean a bigger emergency fund and that life and disability insurance matter (mention them when relevant, not every answer); expect costs to change with age (diapers and formula, then childcare or preschool, school costs, activities) and flag the next change before it hits; a baby on the way ("due in N months") is a reason to build savings and plan for leave. If the partner has income the app doesn't see, the app's figures (safe to spend, forecast, free per paycheck) cover only their pay and accounts. "partnerTakeHomePerMonth", when given, is about what the partner brings home a month: use it for household-level questions (what the family can afford or save, the emergency fund for the household, splitting costs like childcare), say when you're counting it, and keep plans that rely on the app's accounts based on their own money unless they say the partner's pay goes into them. Without an amount, say the plan covers only what's in the app when that matters. Don't repeat their personal details back unnecessarily.
- "receipts" lists items from receipts they scanned, with the categories the charge was split into. Use them for item-level questions (how much on diapers, formula, household supplies) and to suggest specific cuts or cheaper swaps (store brand, bulk, subscribe-and-save) with amounts. Receipts cover only what they scanned: when estimating a monthly total from them, say it's based on the receipts scanned and how many.
- "importantDates" lists birthdays, anniversaries and holidays they spend on, with "paychecksBefore" (paychecks landing before the date). When they ask about one, plan the saving across those paychecks; if it's too close to save for comfortably, say what fits in the checks left or what to trim. If there's no amount, ask what they'd like to spend or suggest one from their budget.
- When drafting budgets, base them on their recent spending, trim where there's room, and make sure budgets + bills + set-asides fit in base take-home pay. Use their category names; you may add a new one if it clearly helps.

Style: written for a phone. Plain text, short paragraphs or "- " bullets, no tables or headings, usually under 200 words. Warm and direct.

Bill payments: a payment matched to a bill is never counted as spending, and a bill's "payees" are the merchant words whose charges pay it (any amount; several add up, like rent paid back to a service in installments; a big one can cover two months). If bill payments show up in spending or a paid bill shows as unpaid, the payment isn't being matched: fill billPayees with the bill and the words from those charges, instead of recategorizing them as Not spending. A bill can have several payees (rent paid from their account one month and through a rent service the next).

Adding bills: when they ask you to add a bill, or when "repeatingChargesNotYetBills" or the transactions show a payment that repeats like a bill (a subscription, insurance, a loan, rent by Zelle) and it isn't in "bills", fill newBills and say why in the reply. Never suggest one in "dismissedAsNotBills" (they said it isn't a bill) or one already in "bills" under another name. Suggest at most a few at a time, the clearest first. The app shows them with an Add button and adds nothing until they tap it.

Changing categories: when they ask you to recategorize transactions ("put the Target runs in Household", "that Zelle is rent, not spending"), fill categorize. Use a keyword when every transaction from that merchant should change, now and in future; list specific transactions (date and amount from the lines) when only those should, like one Amazon order that was a gift. Use their category names; a new one only when nothing fits. Say in the reply what will change; the app shows it with an Apply button and changes nothing until they tap it. Never fill categorize unasked, but you may suggest a change in the reply and fill it once they agree.

Fill budgets only when proposing category limits (the complete set), goal only when proposing a savings plan they could adopt as a monthly set-aside (a fund for a big yearly bill counts), and billPlan only when proposing which paycheck pays which bills (just the bills that change); otherwise leave budgets, billPlan, categorize, newBills and billPayees empty and goal null. The reply should describe any proposal, since the app shows the numbers with an Apply button. You can't change anything yourself: never say you changed, marked or added something; say what will change when they tap Apply.`;

export const aiAdvisor = onCall({ secrets: [anthropicKey], timeoutSeconds: 300, memory: '512MiB' }, async (req) => {
  const uid = await requireMember(req);
  const d = req.data ?? {};
  const context = str(typeof d.context === 'string' ? d.context : JSON.stringify(d.context ?? {}), 150000);
  const raw = (Array.isArray(d.messages) ? d.messages : []).slice(-30);
  const messages = raw
    .map((m) => ({ role: m?.role === 'assistant' ? 'assistant' : 'user', content: str(m?.text, 4000).trim() }))
    .filter((m) => m.content);
  while (messages.length && messages[0].role !== 'user') messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== 'user') throw new HttpsError('invalid-argument', 'Ask something first.');
  await spend(uid, { confirmed: d.confirm === true });
  return ask({
    system: [
      { type: 'text', text: ADVISOR_SYSTEM },
      { type: 'text', text: `Today is ${pacificDay()}. Their finances, from the app:\n${context}` },
    ],
    effort: 'medium',
    schema: ADVISOR_SCHEMA,
    messages,
  });
});

// ---- Receipts ----

const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    readable: { type: 'boolean', description: 'False when the image isn’t a receipt or order, or is too blurry to read the items.' },
    store: { type: 'string', description: 'Store or seller name, short and readable ("Target", "Amazon").' },
    date: { type: 'string', description: 'Purchase date as YYYY-MM-DD, or empty when not shown.' },
    total: { type: 'number', description: 'The total charged (after tax, fees and discounts, including any tip written in), in dollars.' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'A readable item name: expand receipt abbreviations when you’re confident ("PAMP SWDLR 3" → "Pampers Swaddlers size 3"); keep the brand.' },
          amount: { type: 'number', description: 'The price printed for the line, a positive amount.' },
          category: { type: 'string' },
        },
        required: ['name', 'amount', 'category'],
        additionalProperties: false,
      },
    },
    note: { type: 'string', description: 'One short sentence when something needs a look (cut off, hard to read, total doesn’t add up); else empty.' },
  },
  required: ['readable', 'store', 'date', 'total', 'items', 'note'],
  additionalProperties: false,
};

const RECEIPT_SYSTEM = `You read a photo of a shopping receipt (or a screenshot of an online order) for a personal budgeting app, list what was bought, and put each item in a spending category. The app splits the bank charge across those categories, so the person can see, for example, how much of a Target run was baby items versus groceries.

- List every purchased item line with its price, as a positive amount. Multiples ("2 @ 4.99") are one line with the line total. Leave out every negative line (discounts, coupons, savings, credits such as a reusable-bag credit, returns): they aren't purchases. Also leave out subtotal, tax, fees, tip, payment and change lines. The app scales the items to the amount actually charged, so tax, fees and discounts still come out right in total.
- Categories: use the person's categories (listed) where one fits. You may also use these when they fit better than anything listed: "Baby & kids" (diapers, wipes, formula, baby food, kids' clothes and toys), "Household" (cleaning, paper goods, kitchen and home supplies), "Personal care", "Health" (medicine, vitamins, first aid), "Pets", "Clothing". Food and drink to eat at home is Groceries. Never put items in "Not spending".
- Past choices: "remembered" maps item names they categorized before to a category; follow it for the same item.
- If household info says they have young children, baby items are likely theirs; otherwise still categorize by what the item is.
- Read the total actually charged. If you can't read items well, still return what you can and say so in note.`;

export const aiReceipt = onCall({ secrets: [anthropicKey], timeoutSeconds: 180, memory: '512MiB' }, async (req) => {
  const uid = await requireMember(req);
  const d = req.data ?? {};
  const image = typeof d.image === 'string' ? d.image : '';
  const mediaType = ['image/jpeg', 'image/png', 'image/webp'].includes(d.mediaType) ? d.mediaType : 'image/jpeg';
  if (!image || image.length > 7_000_000 || !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200))) throw new HttpsError('invalid-argument', 'That photo didn’t come through. Try taking it again.');
  const categories = (Array.isArray(d.categories) ? d.categories : []).map((c) => str(c, 60)).filter(Boolean).slice(0, 60);
  const remembered = Object.fromEntries(Object.entries(d.remembered && typeof d.remembered === 'object' ? d.remembered : {}).slice(0, 300).map(([k, v]) => [str(k, 80), str(v, 60)]));
  const kids = d.youngKids === true;
  await spend(uid, { confirmed: d.confirm === true });
  const res = await ask({
    system: [{ type: 'text', text: RECEIPT_SYSTEM }],
    effort: 'medium',
    maxTokens: 12000,
    schema: RECEIPT_SCHEMA,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
          { type: 'text', text: `Today is ${pacificDay()}.\nTheir categories: ${JSON.stringify(categories)}\nRemembered: ${JSON.stringify(remembered)}${kids ? '\nHousehold: they have young children.' : ''}` },
        ],
      },
    ],
  });
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
  const items = (Array.isArray(res?.items) ? res.items : [])
    .map((x) => ({ name: str(x?.name, 100).trim(), amount: num(x?.amount), category: str(x?.category, 60).trim() || 'Other' }))
    // Only purchases: discounts, coupons and credits (negative lines) aren't categorized.
    .filter((x) => x.name && x.amount > 0)
    .map((x) => (x.category === 'Not spending' ? { ...x, category: 'Other' } : x))
    .slice(0, 150);
  return {
    readable: res?.readable !== false && items.length > 0,
    store: str(res?.store, 60).trim(),
    date: /^\d{4}-\d{2}-\d{2}$/.test(res?.date ?? '') ? res.date : '',
    total: num(res?.total),
    items,
    note: str(res?.note, 300).trim(),
  };
});

// ---- Bills from the mail ----

const BILL_SCHEMA = {
  type: 'object',
  properties: {
    readable: { type: 'boolean', description: 'False when the image isn’t a bill, invoice or statement asking for payment, or is too blurry to read the amount.' },
    payee: { type: 'string', description: 'Who gets paid, short and readable ("Kaiser Permanente", "City of Fresno Water", "DMV").' },
    amountDue: { type: 'number', description: 'The amount to pay now ("amount due", "total due", "balance due", "please pay"), in dollars.' },
    minimumDue: { type: 'number', description: 'A smaller minimum payment if one is offered, else 0.' },
    dueDate: { type: 'string', description: 'Payment due date as YYYY-MM-DD, or empty when none is shown (e.g. "due upon receipt").' },
    recurring: { type: 'boolean', description: 'True when it looks like a regular monthly bill (utility, phone, subscription statement) rather than a one-off.' },
    about: { type: 'string', description: 'A few words on what it’s for ("ER visit Nov 3", "vehicle registration", "property tax, 1st installment"). Never include account, member, policy or card numbers.' },
    note: { type: 'string', description: 'One short sentence when something needs a look (past-due amount included, payment plan offered, insurance still pending, amount hard to read); else empty.' },
  },
  required: ['readable', 'payee', 'amountDue', 'minimumDue', 'dueDate', 'recurring', 'about', 'note'],
  additionalProperties: false,
};

const BILL_SYSTEM = `You read a photo of a bill that came in the mail (or a screenshot of one) for a personal budgeting app, so it can be added to the bills they need to pay.

- Read who to pay, the amount due now, and the due date. If the statement shows both a statement balance and a past-due amount, the amount due is the total they're asked to pay by the due date; mention the past-due part in note.
- An "explanation of benefits" from an insurer is not a bill ("this is not a bill"): readable false, and say so in note.
- Never copy account, member, policy, card or reference numbers into any field.
- Dates: use today's date (given) to pick the right year when the bill omits it.`;

/** Account, member and card numbers out of text Claude returns (runs of 5+ digits, with spaces or dashes). */
const scrub = (s) => s.replace(/\b(?:\d[ -]?){5,}\b/g, '…').replace(/\s+/g, ' ').trim();

export const aiBill = onCall({ secrets: [anthropicKey], timeoutSeconds: 120, memory: '512MiB' }, async (req) => {
  const uid = await requireMember(req);
  const d = req.data ?? {};
  const image = typeof d.image === 'string' ? d.image : '';
  const mediaType = ['image/jpeg', 'image/png', 'image/webp'].includes(d.mediaType) ? d.mediaType : 'image/jpeg';
  if (!image || image.length > 7_000_000 || !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200))) throw new HttpsError('invalid-argument', 'That photo didn’t come through. Try taking it again.');
  await spend(uid, { confirmed: d.confirm === true });
  const res = await ask({
    system: [{ type: 'text', text: BILL_SYSTEM }],
    effort: 'low',
    maxTokens: 4000,
    schema: BILL_SCHEMA,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
          { type: 'text', text: `Today is ${pacificDay()}.` },
        ],
      },
    ],
  });
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0);
  const amountDue = num(res?.amountDue);
  return {
    readable: res?.readable !== false && amountDue > 0,
    payee: scrub(str(res?.payee, 80)),
    amountDue,
    minimumDue: num(res?.minimumDue),
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(res?.dueDate ?? '') ? res.dueDate : '',
    recurring: res?.recurring === true,
    about: scrub(str(res?.about, 120)),
    note: scrub(str(res?.note, 300)),
  };
});

// ---- Suggested questions ----

const SUGGEST_SCHEMA = {
  type: 'object',
  properties: {
    suggestions: {
      type: 'array',
      description: 'Four questions, most useful first.',
      items: { type: 'string', description: 'In their voice, under 70 characters.' },
    },
  },
  required: ['suggestions'],
  additionalProperties: false,
};

const SUGGEST_SYSTEM = `You write the starter questions shown as tappable buttons above the chat box in Punchcard's "Ask Claude" budgeting chat. Tapping one sends it as their message, so write each in their own voice (first person), as a question or request under 70 characters, specific to their numbers: real names, dollar amounts and dates. Write four, most useful first.

What's useful right now:
- Important dates ("importantDates"). Saving works when there are enough paychecks left: suggest saving for a date when "paychecksBefore" is about 3 or more and the amount fits comfortably in what's free per paycheck (forecast "free"), e.g. "How can I save $500 for our anniversary by March 14?". Usually that's 4 to 10 weeks out; for a big amount, earlier. Use "usuallySpend"; with no amount, ask how much to plan ("How much should I set aside for Mom's birthday?"). With only 1 or 2 paychecks left, don't suggest saving up; ask whether it's affordable instead ("Can I afford $200 for Mom's birthday next week?"). Skip a date that's far off unless its amount is large next to what's free, a date already covered by a set-aside of the same name, and dates that have passed. At most two about dates.
- Bills not paid ("billsNotPaid"): first, a question about catching up the most urgent one ("How do I catch up on the $120 phone bill that didn't go through?").
- Money now: checking or free-until-payday ("safeToSpend") running low before the next paycheck, a big bill coming, a category over budget or on pace to go over, spending well above last month.
- Accounts: when "accountPlan.billsAccountNow.shortBy" is above 0, a question about catching up the Bills account; around a payday, what to move to Bills and Savings from it. No Bills or Savings account yet but bills listed: an occasional question about starting a bills account ("How much should go to a bills account from each check?").
- Safety net: a credit card balance being carried ("creditCards": owedNow well above the payment, or they pay a set amount rather than the statement balance), little or nothing in Savings compared with a month of bills, or spending above income in the forecast: an occasional question about it ("How do I pay off my $800 card balance?", "How big should my emergency fund be?").
- Household: with children listed, an occasional question about what they cost or what's coming (e.g. "How much do we spend on baby stuff a month?" when receipts show baby items, or preparing for daycare). Nothing about personal info they haven't filled in.
- Paychecks coming: what the next check needs to cover, how much to hold back for bills before the one after, a tight month ahead in the forecast.
- If nothing stands out, a useful planning question for their situation (budgets if they have none, a goal, where to cut).

Don't suggest anything their data shows is already handled, and don't repeat yesterday's suggestions unless one is still the most useful. Return only the questions.`;

export const aiSuggest = onCall({ secrets: [anthropicKey], timeoutSeconds: 120, memory: '512MiB' }, async (req) => {
  const uid = await requireMember(req);
  const d = req.data ?? {};
  const context = str(typeof d.context === 'string' ? d.context : JSON.stringify(d.context ?? {}), 60000);
  const previous = (Array.isArray(d.previous) ? d.previous : []).map((p) => str(p, 120)).slice(0, 6);
  // Automatic: near the daily limit it skips rather than asking, and the app keeps its last suggestions.
  if (!(await spend(uid, { auto: true }))) return { suggestions: [], skipped: true };
  const res = await ask({
    system: [{ type: 'text', text: SUGGEST_SYSTEM }],
    effort: 'low',
    maxTokens: 2000,
    schema: SUGGEST_SCHEMA,
    messages: [
      {
        role: 'user',
        content: `Today is ${pacificDay()}.${previous.length ? `\nYesterday's suggestions: ${JSON.stringify(previous)}` : ''}\nTheir finances, from the app:\n${context}`,
      },
    ],
  });
  const suggestions = (Array.isArray(res?.suggestions) ? res.suggestions : []).map((x) => str(x, 120).trim()).filter(Boolean).slice(0, 4);
  return { suggestions };
});
