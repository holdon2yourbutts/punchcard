// Notifications: what's worth a push to the phone right now, worked out from the same numbers the app shows (the
// money picture, the schedule, the bank). Pure: functions/notify.js loads the user's data, calls alertsFor every
// hour, and sends the alerts it hasn't sent before (each has a stable key), outside quiet hours.
import { activeBills, billsDue, notSeen, paycheckArrival, type Budget } from './budget';
import { billKey, possibleDoubleCharges, type BankPrefs, type BankSnapshot } from './bank';
import { addDays, dayDiff, parseDate } from './dates';
import { DEFAULT_LUNCH, DEFAULT_RULES } from './defaults';
import { upcomingDates } from './importantDates';
import { firstCheckPeriod, moneyPicture, trendStart, TREND_CHECKS, type MoneyPicture } from './money';
import { PAY_CODES } from './payCodes';
import { getPayPeriod, nextPaycheckPeriod, shiftPayPeriod, type PayPeriod } from './payPeriod';
import { buildDay, calculatePaychecks, hasLogged, workCodes, workTimes, type DayEnv, type Paycheck } from './period';
import type { RateChange } from './rates';
import { resolveSchedules, type ResolvedSchedule, type ScheduleSet } from './schedule';
import type { LooseReceipt, Splits } from './splits';
import type { TaxSettings } from './taxes';
import { toMinutes } from './time';
import type { DayRecord } from './types';

// ---- Kinds of alerts, and the settings for them ----

export type AlertType =
  | 'autopayMissed'
  | 'billDue'
  | 'cardDue'
  | 'billsShort'
  | 'freeNegative'
  | 'paycheckLanded'
  | 'paycheckOff'
  | 'missedPunch'
  | 'scheduleEnding'
  | 'importantDate'
  | 'bankProblem'
  | 'doubleCharge'
  | 'partnerMessage';

/** Every kind, in the order Settings lists them. `ownerOnly`: about the owner's work or inbox, so not for a partner. */
export const ALERT_TYPES: { type: AlertType; label: string; hint: string; ownerOnly?: true }[] = [
  { type: 'autopayMissed', label: "Autopay didn't go through", hint: 'A few days after the due date, when no charge has shown up at the bank' },
  { type: 'billDue', label: 'Bills due', hint: "Two days before a bill that isn't on autopay, and if it's overdue" },
  { type: 'cardDue', label: 'Credit card payments', hint: 'Three days before a card payment is due' },
  { type: 'billsShort', label: 'Bills account short', hint: "When it won't cover the bills before your next paycheck" },
  { type: 'freeNegative', label: 'Free until payday below $0', hint: 'Once per pay period, when what\'s due is more than you have' },
  { type: 'paycheckLanded', label: 'Paycheck landed', hint: 'With what to move to Bills and Savings' },
  { type: 'paycheckOff', label: "Paycheck doesn't match", hint: "When the deposit is off from what the app expected, or hasn't shown up" },
  { type: 'missedPunch', label: 'Missed punch', hint: 'An hour after a shift, or logged trade or overtime (STW, MOT…), ends with no punches', ownerOnly: true },
  { type: 'scheduleEnding', label: 'Schedule running out', hint: 'Two weeks before your last schedule ends, to add the next bid', ownerOnly: true },
  { type: 'importantDate', label: 'Important dates', hint: 'Three paychecks before a date with an amount, to start setting money aside' },
  { type: 'bankProblem', label: 'Bank connection problems', hint: "When SimpleFIN stops working or hasn't refreshed in two days" },
  { type: 'doubleCharge', label: 'Possible double charges', hint: 'Two identical charges of $20 or more from one place within a day' },
  { type: 'partnerMessage', label: 'From your partner', hint: 'When they send you something from Ask Claude, or a budget plan to review' },
];

export interface NotifyPrefs {
  /** Kinds turned off (everything is on unless turned off). */
  off: AlertType[];
  /** Quiet hours, as hours of the day (0–23) in their time zone; start === end means none. */
  quietStart: number;
  quietEnd: number;
  /** Their time zone (IANA), from the phone. */
  timeZone: string;
}

/** Kinds a partner never gets. */
export const OWNER_ONLY = new Set(ALERT_TYPES.filter((a) => a.ownerOnly).map((a) => a.type));

export const DEFAULT_NOTIFY_PREFS: NotifyPrefs = { off: [], quietStart: 22, quietEnd: 7, timeZone: 'America/Los_Angeles' };

/** Whether `hour` (0–23) falls in quiet hours, which can wrap past midnight (22 → 7). */
export function inQuietHours(hour: number, start: number, end: number): boolean {
  if (start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/** The date and time it is in a time zone: YYYY-MM-DD and minutes after midnight. */
export function localNow(ms: number, timeZone: string): { date: string; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

// ---- The alerts ----

export interface Alert {
  type: AlertType;
  /** Stable for the thing it's about, so it's sent once (e.g. "due:rent:2026-12-28"). */
  key: string;
  title: string;
  body: string;
  /** Where tapping it opens, as an app route ("#/day/2026-12-10"). */
  url: string;
}

/** Everything alerts are worked out from: the user's saved data, as the app parses it (src/data/parse.ts). */
export interface UserSnapshot {
  rates: RateChange[];
  tax: TaxSettings | null;
  scheduleSet: ScheduleSet;
  budget: Budget;
  /** The household's bank: this person's own and the other's shared copy, merged (see mergeBanks). */
  bank: BankSnapshot | null;
  /** This person's own connection, for bank-problem alerts (defaults to `bank`). */
  ownBank?: BankSnapshot | null;
  bankPrefs: BankPrefs;
  splits: Splits;
  receipts: LooseReceipt[];
  /** Saved days covering dayRange(today), by date. */
  days: Map<string, DayRecord>;
  /** New things the other person sent (users/{uid}/inbox, status new). */
  inbox?: { id: string; kind: string; fromName: string }[];
}

const usd = (n: number) => Math.abs(n).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const asUtc = (date: string) => {
  const [y, m, d] = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d));
};
/** "Mon, Dec 28" */
const day = (date: string) => asUtc(date).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
/** "today", "tomorrow" or "Mon, Dec 28" */
const when = (date: string, today: string) => (date === today ? 'today' : date === addDays(today, 1) ? 'tomorrow' : day(date));
/** "7:00 am" from "07:00" */
const clock = (hhmm: string) => {
  const m = toMinutes(hhmm);
  const h = Math.floor(m / 60) % 24;
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 0).toString(36);

/** Days back an autopay miss is still news. */
const AUTOPAY_LOOKBACK = 10;
/** Days missed punches look back over. */
const PUNCH_DAYS = 3;
/** How long after a shift ends before it counts as missed. */
const PUNCH_GRACE_MIN = 60;

/** The saved days alerts need, for today: the trend paychecks' periods (and the day before), through this month's. */
export function dayRange(today: string): { start: string; end: string } {
  const [y, m] = parseDate(today);
  const month = getPayPeriod(firstCheckPeriod([y, m]));
  const last = shiftPayPeriod(month, 1).end;
  const start = addDays(trendStart(today), -1);
  return { start: start < addDays(today, -PUNCH_DAYS - 1) ? start : addDays(today, -PUNCH_DAYS - 1), end: last > today ? last : today };
}

const periodsFrom = (first: string, count: number) => {
  const list: PayPeriod[] = [];
  for (let p = getPayPeriod(first), i = 0; i < count; i++, p = shiftPayPeriod(p, 1)) list.push(p);
  return list;
};

/** Every alert that applies now (`ms`, in `timeZone`), before checking what was already sent or which are off. */
export function alertsFor(data: UserSnapshot, ms: number, timeZone: string): Alert[] {
  const now = localNow(ms, timeZone);
  const today = now.date;
  const schedules = resolveSchedules(data.scheduleSet);
  const env: DayEnv = { schedules, rates: data.rates, today, ctx: { codes: PAY_CODES, rules: DEFAULT_RULES, lunch: DEFAULT_LUNCH } };
  // Accounts set to Ignore are left out, as in the app.
  const roles = data.bankPrefs.accountRoles ?? {};
  const bank = data.bank && {
    ...data.bank,
    accounts: data.bank.accounts.filter((a) => roles[a.id] !== 'ignore'),
    transactions: data.bank.transactions.filter((t) => roles[t.account] !== 'ignore'),
  };
  const [y, m] = parseDate(today);
  const monthChecks = calculatePaychecks(periodsFrom(firstCheckPeriod([y, m]), 2), data.days, env);
  const trendChecks = calculatePaychecks(periodsFrom(trendStart(today), TREND_CHECKS), data.days, env);
  const money = moneyPicture({ env, tax: data.tax, budget: data.budget, bank, bankPrefs: data.bankPrefs, savedSplits: data.splits, receipts: data.receipts, monthChecks, trendChecks });
  return [
    ...billAlerts(data.budget, money, today),
    ...moneyAlerts(money, today),
    ...paycheckAlerts(bank, money, [...trendChecks, ...monthChecks], today),
    ...punchAlerts(data.days, env, now),
    ...scheduleAlerts(schedules, today),
    ...dateAlerts(data.budget, today),
    ...bankAlerts(data.ownBank === undefined ? data.bank : data.ownBank, bank, ms, today),
    ...(data.inbox ?? []).map((x): Alert => ({
      type: 'partnerMessage',
      key: `inbox:${x.id}`,
      title: x.kind === 'budget' ? `${x.fromName || 'Your partner'} sent a budget plan` : x.kind === 'chat' ? `${x.fromName || 'Your partner'} shared an Ask Claude conversation` : `${x.fromName || 'Your partner'} sent you something from Ask Claude`,
      body: x.kind === 'budget' ? 'Review it and apply the categories you agree with.' : 'Tap to read it.',
      url: '#/inbox',
    })),
  ];
}

function billAlerts(budget: Budget, money: MoneyPicture, today: string): Alert[] {
  const cleared = (id: string, due: string) => money.billMatches.has(billKey(id, due));
  const out: Alert[] = [];
  // Autopay with no charge at the bank, a few days after it was due (older misses are already on Home).
  if (money.bankOn) {
    for (const b of billsDue(budget.bills, addDays(today, -AUTOPAY_LOOKBACK), addDays(today, -1), today)) {
      if (b.unpaid || !notSeen(b, cleared(b.bill.id, b.due), today)) continue;
      out.push({
        type: 'autopayMissed',
        key: `autopay:${b.bill.id}:${b.due}`,
        title: "Autopay may not have gone through",
        body: `${b.bill.name || 'A bill'} (${usd(b.bill.amount)}) was due ${day(b.due)}, but no charge has shown up at the bank. Check that it went through.`,
        url: '#/',
      });
    }
  }
  // Bills you pay yourself: two days ahead, and once if a few days overdue.
  for (const b of billsDue(activeBills(budget.bills, today), addDays(today, -3), addDays(today, 2), today)) {
    if (b.bill.autopay && !b.unpaid) continue;
    if (b.paid || cleared(b.bill.id, b.due) || (b.bill.added && b.due < b.bill.added)) continue;
    const late = b.due < today;
    out.push({
      type: 'billDue',
      key: `${late ? 'overdue' : 'due'}:${b.bill.id}:${b.due}`,
      title: late ? `${b.bill.name || 'A bill'} is overdue` : `${b.bill.name || 'A bill'} is due ${when(b.due, today)}`,
      body: late
        ? `${usd(b.bill.amount)} was due ${day(b.due)} and isn't marked paid. Tick it on Home once it's paid.`
        : `${usd(b.bill.amount)} due ${day(b.due)}. Tick it on Home once it's paid.`,
      url: '#/',
    });
  }
  return out;
}

function moneyAlerts(money: MoneyPicture, today: string): Alert[] {
  const out: Alert[] = [];
  for (const c of money.cardDue) {
    if (!c.due || c.amount <= 0 || dayDiff(today, c.due) < 0 || dayDiff(today, c.due) > 3) continue;
    out.push({
      type: 'cardDue',
      key: `card:${c.id}:${c.due}`,
      title: `${c.name} payment due ${when(c.due, today)}`,
      body: `${usd(c.amount)} due ${day(c.due)}${c.statement !== null && Math.abs(c.statement - c.amount) >= 1 ? ` (statement about ${usd(c.statement)})` : ''}. ${usd(c.owed)} owed on it now.`,
      url: '#/budget',
    });
  }
  if (money.coverage && money.coverage.short > 0) {
    const first = [...money.coverage.due].sort((a, b) => a.date.localeCompare(b.date))[0];
    out.push({
      type: 'billsShort',
      key: `short:${money.payday}`,
      title: `Bills account is short ${usd(money.coverage.short)}`,
      body: `Move ${usd(money.coverage.short)} into Bills to cover ${plural(money.coverage.due.length, 'bill')} due before your paycheck on ${day(money.payday)}${first ? `, starting with ${first.name} on ${day(first.date)}` : ''}.`,
      url: '#/budget',
    });
  }
  if (money.safe && money.safe.amount < 0) {
    out.push({
      type: 'freeNegative',
      key: `negative:${money.payday}`,
      title: `Free until payday is −${usd(money.safe.amount)}`,
      body: `What's due before ${day(money.payday)} (bills, card payments, budgets) is ${usd(money.safe.amount)} more than what's in Everyday.`,
      url: '#/',
    });
  }
  return out;
}

function paycheckAlerts(bank: BankSnapshot | null, money: MoneyPicture, checks: Paycheck[], today: string): Alert[] {
  if (!bank || !money.bankOn) return [];
  const out: Alert[] = [];
  const seen = new Set<string>();
  for (const c of checks) {
    const expected = money.amountOf(c);
    const lands = expected.payDate;
    if (seen.has(lands) || lands > today || lands < addDays(today, -5)) continue;
    seen.add(lands);
    const match = money.depositMatches.get(`pay${lands}`);
    // Without take-home pay set up, the app only knows gross pay: count the biggest deposit near payday.
    const nearby = bank.transactions
      .filter((t) => t.amount > 0 && !money.transferIds.has(t.id) && Math.abs(dayDiff(lands, t.date)) <= 2)
      .sort((a, b) => b.amount - a.amount)[0];
    const landed = match ? { amount: match.paid, date: match.txn.date } : !money.takeHome && nearby && nearby.amount >= 100 ? { amount: nearby.amount, date: nearby.date } : null;
    if (landed && lands >= addDays(today, -3)) {
      const t = money.transfers?.transfers.find((x) => x.source === (parseDate(c.payDate)[2] < 12 ? 'check1' : 'check2'));
      const moves = t && t.total > 0 ? [t.toBills > 0 && `${usd(t.toBills)} to Bills`, t.toSavings > 0 && `${usd(t.toSavings)} to Savings`].filter(Boolean).join(' and ') : '';
      out.push({
        type: 'paycheckLanded',
        key: `landed:${lands}`,
        title: `Paycheck landed: ${usd(landed.amount)}`,
        body: moves ? `Move ${moves}.` : `Deposited ${day(landed.date)}.`,
        url: '#/flow',
      });
    }
    if (!money.takeHome) continue; // the expected amount is gross: no fair comparison
    const near = Math.max(25, expected.amount * 0.03);
    if (match && Math.abs(match.diff) > near) {
      out.push({
        type: 'paycheckOff',
        key: `off:${lands}`,
        title: `Paycheck is ${usd(match.diff)} ${match.diff < 0 ? 'less' : 'more'} than expected`,
        body: `${usd(match.paid)} came in; the app expected about ${usd(expected.amount)}. Check your hours and your payslip.`,
        url: `#/pay/${c.period.start}`,
      });
    } else if (!match && lands <= addDays(today, -1)) {
      if (nearby && nearby.amount >= expected.amount * 0.3) {
        out.push({
          type: 'paycheckOff',
          key: `off:${lands}`,
          title: "Paycheck doesn't match",
          body: `A ${usd(nearby.amount)} deposit came in ${day(nearby.date)}; the app expected about ${usd(expected.amount)}. Check your hours and your payslip.`,
          url: `#/pay/${c.period.start}`,
        });
      } else if (lands <= addDays(today, -2)) {
        out.push({
          type: 'paycheckOff',
          key: `off:${lands}`,
          title: 'Paycheck not seen yet',
          body: `No deposit near ${usd(expected.amount)} has shown up for the ${day(lands)} paycheck.`,
          url: `#/pay/${c.period.start}`,
        });
      }
    }
  }
  return out;
}

/**
 * Days you were due to work (your shift, or a logged trade or overtime: STW, MOT…) with no punches, an hour after the
 * work ends. Past days are paid from punches, so a logged STW without them pays nothing. Full days off and entries
 * logged as hours ("TRO 2") need no punches.
 */
function punchAlerts(days: Map<string, DayRecord>, env: DayEnv, now: { date: string; minutes: number }): Alert[] {
  const out: Alert[] = [];
  for (let i = PUNCH_DAYS; i >= 0; i--) {
    const date = addDays(now.date, -i);
    const record = days.get(date);
    if (record?.punches.some((p) => p.in && p.out)) continue;
    const built = buildDay(date, record, env);
    const work = workTimes(built, env.ctx.codes);
    if (!work.length) continue;
    // When the last stretch ends, counting past midnight (an overnight shift, or OT running on from it).
    let last = -Infinity;
    let end = 0;
    for (const w of work) {
      let start = toMinutes(w.start);
      while (last !== -Infinity && start < last - 720) start += 1440;
      let stop = toMinutes(w.end) + (start - toMinutes(w.start));
      if (stop <= start) stop += 1440;
      end = Math.max(end, stop);
      last = stop;
    }
    if (dayDiff(date, now.date) * 1440 + now.minutes < end + PUNCH_GRACE_MIN) continue;
    const when = date === now.date ? 'today' : day(date);
    const times = work.map((w) => `${clock(w.start)}–${clock(w.end)}`).join(', ');
    const logged = hasLogged(record, env.ctx.codes);
    out.push(
      logged
        ? {
            type: 'missedPunch',
            key: `punches:${date}`,
            title: `Add punches for ${when}`,
            body: `You logged ${workCodes(built).join(', ') || 'your day'} (${times}), but no punches yet, so it isn't paid. Tap to add them.`,
            url: `#/day/${date}`,
          }
        : {
            type: 'missedPunch',
            key: `punch:${date}`,
            title: `Nothing logged for ${when}`,
            body: `You were scheduled ${times}. Tap to log your hours.`,
            url: `#/day/${date}`,
          },
    );
  }
  return out;
}

function scheduleAlerts(schedules: ResolvedSchedule[], today: string): Alert[] {
  const last = schedules[schedules.length - 1];
  if (!last?.endDate) return [];
  const left = dayDiff(today, last.endDate);
  if (left > 14) return [];
  return [{
    type: 'scheduleEnding',
    key: `schedule:${last.endDate}`,
    title: left < 0 ? `Your schedule ended ${day(last.endDate)}` : left === 0 ? 'Your schedule ends today' : `Your schedule ends in ${plural(left, 'day')}`,
    body: "Add next month's bid so your pay projections stay right. Past the last schedule, the app assumes base pay.",
    url: '#/schedules',
  }];
}

function dateAlerts(budget: Budget, today: string): Alert[] {
  // When each of the next year's paychecks lands.
  const landings: string[] = [];
  for (let p = nextPaycheckPeriod(today), i = 0; i < 26; i++, p = shiftPayPeriod(p, 1)) landings.push(paycheckArrival(p, budget.paycheckDayEarly));
  const covered = new Set((budget.setAsides ?? []).map((s) => s.name.trim().toLowerCase()));
  return upcomingDates(budget.dates ?? [], today)
    .filter((u) => u.date.amount && u.daysAway > 0 && !covered.has(u.date.name.trim().toLowerCase()))
    .flatMap((u): Alert[] => {
      const checks = landings.filter((l) => l > today && l < u.on).length;
      if (checks < 1 || checks > 3) return [];
      return [{
        type: 'importantDate',
        key: `date:${u.date.id}:${u.on}`,
        title: `${u.date.name} is ${day(u.on)}`,
        body: `${plural(checks, 'paycheck')} before then. Set aside about ${usd(u.date.amount! / checks)} from ${checks === 1 ? 'it' : 'each'} for the ${usd(u.date.amount!)} you plan to spend.`,
        url: '#/settings/dates',
      }];
    });
}

function bankAlerts(raw: BankSnapshot | null, shown: BankSnapshot | null, ms: number, today: string): Alert[] {
  if (!raw) return [];
  const out: Alert[] = [];
  if (raw.revoked) {
    out.push({
      type: 'bankProblem',
      key: 'bank:revoked',
      title: 'Bank connection stopped working',
      body: 'SimpleFIN turned down the connection, so balances and bill checks are out of date. Reconnect in Settings → Bank connection.',
      url: '#/settings/bank',
    });
  } else if (raw.syncedAt && ms - raw.syncedAt > 48 * 3600_000) {
    out.push({
      type: 'bankProblem',
      key: `bank:stale:${Math.floor(raw.syncedAt / 86_400_000)}`,
      title: "Bank hasn't refreshed in 2 days",
      body: 'Balances and bill checks are out of date. Open Settings → Bank connection to refresh, and check your SimpleFIN subscription.',
      url: '#/settings/bank',
    });
  }
  if (!raw.revoked && raw.errors.length) {
    out.push({
      type: 'bankProblem',
      key: `bank:errors:${hash(raw.errors.join('|'))}`,
      title: 'Your bank needs attention',
      body: raw.errors[0].slice(0, 180),
      url: '#/settings/bank',
    });
  }
  if (shown && !shown.revoked) {
    for (const [a, b] of possibleDoubleCharges(shown.transactions, addDays(today, -7))) {
      out.push({
        type: 'doubleCharge',
        key: `double:${a.id}:${b.id}`,
        title: `Possible double charge: ${usd(a.amount)}`,
        body: `Two ${usd(a.amount)} charges from ${a.description.slice(0, 60)} on ${day(a.date)}${a.date !== b.date ? ` and ${day(b.date)}` : ''}. If you only bought once, ask the merchant or your bank.`,
        url: '#/transactions',
      });
    }
  }
  return out;
}

/** The alerts to send now: turned on, not sent before, and not in quiet hours. */
export function toSend(alerts: Alert[], prefs: NotifyPrefs, sent: Record<string, number>, ms: number): Alert[] {
  const hour = Math.floor(localNow(ms, prefs.timeZone).minutes / 60);
  if (inQuietHours(hour, prefs.quietStart, prefs.quietEnd)) return [];
  const off = new Set(prefs.off);
  return alerts.filter((a) => !off.has(a.type) && !(a.key in sent));
}
