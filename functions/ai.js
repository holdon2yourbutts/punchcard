// Claude in Punchcard: categorizing bank transactions, and a budgeting advisor to chat with.
//
// The Anthropic API key is a Cloud Functions secret (firebase functions:secrets:set ANTHROPIC_API_KEY): it never
// reaches the app. The app sends what Claude needs (merchant descriptions, or a summary of its own numbers);
// nothing here reads bank secrets.
//
//   aiUsage/{uid}   { day, count } — requests today, server only (firestore.rules lets no app read it).
//
// Each morning, after the bank refresh, autoSort sends Claude only the merchants still on an automatic guess that it
// hasn't looked at before, and saves its rules (never over a category you chose). That run doesn't count toward the
// daily limit.
import Anthropic from '@anthropic-ai/sdk';
import { getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { assignCategory, categoryList, categoryOf, hasKeyword, merchantGroups, usableKeyword } from './lib/shared.js';

export const anthropicKey = defineSecret('ANTHROPIC_API_KEY');

const MODEL = 'claude-opus-5-5';
/** Requests per person per day (Pacific), so a stuck button or a bug can't run up the bill. */
export const DAILY_LIMIT = 15;

const requireUser = (req) => {
  if (!req.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  return req.auth.uid;
};

const pacificDay = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

/** Counts a request against today's limit, or refuses it. */
async function spend(uid) {
  const db = getFirestore();
  const ref = db.doc(`aiUsage/${uid}`);
  const day = pacificDay();
  await db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data();
    const count = d?.day === day ? d.count ?? 0 : 0;
    if (count >= DAILY_LIMIT) throw new HttpsError('resource-exhausted', `That's the ${DAILY_LIMIT} Claude requests for today. It resets at midnight.`);
    tx.set(ref, { day, count: count + 1 });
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
  const uid = requireUser(req);
  const d = req.data ?? {};
  const categories = (Array.isArray(d.categories) ? d.categories : []).map((c) => str(c, 40)).filter(Boolean).slice(0, 40);
  const groups = (Array.isArray(d.groups) ? d.groups : []).slice(0, 200).map((g) => ({
    keyword: str(g.keyword, 60),
    samples: (Array.isArray(g.samples) ? g.samples : []).map((s) => str(s, 120)).slice(0, 3),
    count: Number(g.count) || 0,
    total: Number(g.total) || 0,
    current: str(g.current, 40),
    source: str(g.source, 12),
  }));
  if (!groups.length) throw new HttpsError('invalid-argument', 'No transactions to sort.');
  await spend(uid);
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

/**
 * The morning auto-sort for one person: Claude looks at merchants still on an automatic guess that it hasn't seen,
 * and its rules are saved when every transaction they'd touch is still on a guess. Returns how many rules it saved.
 */
export async function autoSort(uid) {
  const db = getFirestore();
  const prefsRef = db.doc(`users/${uid}/config/bank`);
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
  const choices = { byTxn: prefs.byTxn ?? {}, rules: prefs.rules ?? {}, custom: Array.isArray(prefs.custom) ? prefs.custom : [] };
  const checked = new Set(Array.isArray(prefs.claudeChecked) ? prefs.claudeChecked : []);
  const groups = merchantGroups(txns, choices).filter((g) => g.source === 'guess' && !checked.has(g.keyword));
  if (!groups.length) return 0;

  const answer = await categorize(categoryList(choices), groups);
  let next = choices;
  const items = [];
  for (const s of answer.suggestions ?? []) {
    const keyword = usableKeyword(String(s.keyword ?? ''), txns);
    const category = String(s.category ?? '').trim().slice(0, 40);
    if (!keyword || !category || items.some((x) => x.keyword === keyword)) continue;
    const hits = txns.filter((t) => hasKeyword(t.description, keyword));
    // Never over something you chose: every transaction the rule touches must still be on a guess.
    if (!hits.length || hits.some((t) => categoryOf(t, next).source !== 'guess')) continue;
    if (hits.every((t) => categoryOf(t, next).category === category)) continue;
    next = assignCategory(next, [], category, keyword, txns);
    items.push({ keyword, category, merchant: String(s.merchant ?? '').slice(0, 60), count: hits.length });
  }
  const claudeChecked = [...checked, ...groups.map((g) => g.keyword)].slice(-MAX_CHECKED);
  await prefsRef.set(
    {
      rules: next.rules,
      byTxn: next.byTxn,
      custom: next.custom,
      claudeChecked,
      ...(items.length ? { autoSorted: { day: pacificDay(), items } } : {}),
    },
    { merge: true },
  );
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
          },
          required: ['name', 'target', 'by', 'perPaycheck', 'monthly'],
          additionalProperties: false,
        },
      ],
    },
  },
  required: ['reply', 'budgets', 'goal'],
  additionalProperties: false,
};

const ADVISOR_SYSTEM = `You are the budgeting advisor inside Punchcard, a pay and budget app used by one person. The app computed the snapshot of their finances below from their bank, bills and pay schedule; treat it as the truth and don't invent figures. If something you need isn't in it, say what's missing or ask.

How their money works: paychecks land twice a month (around the 5th and the 20th). Base pay is dependable; overtime varies, so build plans on base pay and treat overtime as extra. "Safe to spend" is checking minus bills due before the next payday minus what their budgets still need until then.

What to do:
- Give concrete numbers: dollar amounts, dates, how much per paycheck. Show the arithmetic briefly when it matters.
- Check plans against reality: bills, upcoming paychecks, recent spending by category and the checking balance. Never suggest a plan that would leave bills unpaid or push checking below zero.
- When a goal isn't realistic, say so plainly and propose the closest realistic version: a smaller amount, a later date, or specific cuts in named categories with amounts drawn from their actual spending.
- When drafting budgets, base them on their recent spending, trim where there's room, and make sure budgets + bills + set-asides fit in base take-home pay. Use their category names; you may add a new one if it clearly helps.
- You're not a licensed financial advisor. For investing, debt or tax choices beyond budgeting, give general guidance and suggest a professional when the stakes are high. Don't add disclaimers to ordinary budgeting answers.

Style: written for a phone. Plain text, short paragraphs or "- " bullets, no tables or headings, usually under 200 words. Warm and direct.

Fill budgets only when proposing category limits (the complete set), and goal only when proposing a savings plan they could adopt as a monthly set-aside; otherwise leave budgets empty and goal null. The reply should describe any proposal, since the app shows the numbers with an Apply button.`;

export const aiAdvisor = onCall({ secrets: [anthropicKey], timeoutSeconds: 300, memory: '512MiB' }, async (req) => {
  const uid = requireUser(req);
  const d = req.data ?? {};
  const context = str(typeof d.context === 'string' ? d.context : JSON.stringify(d.context ?? {}), 40000);
  const raw = (Array.isArray(d.messages) ? d.messages : []).slice(-30);
  const messages = raw
    .map((m) => ({ role: m?.role === 'assistant' ? 'assistant' : 'user', content: str(m?.text, 4000).trim() }))
    .filter((m) => m.content);
  while (messages.length && messages[0].role !== 'user') messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== 'user') throw new HttpsError('invalid-argument', 'Ask something first.');
  await spend(uid);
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
