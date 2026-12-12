# Punchcard

Log work hours and project pay with pay codes and pay rules. React + TypeScript + Vite PWA, with Google sign-in and Firestore storage.

```bash
npm install
npm test        # pay engine unit tests
npm run dev     # http://localhost:5173 (needs .env.local, see below)
```

## Firebase setup
1. Create a project at [console.firebase.google.com](https://console.firebase.google.com) (Google Analytics is optional).
2. On the project overview, click the web icon (`</>`), register an app, and copy its `firebaseConfig` values into `.env.local` (copy `.env.example` first). `*.local` is gitignored.
3. **Authentication → Sign-in method → Google**: enable it and choose a support email. `localhost` is allowed by default; add your deployed domain under **Authorized domains** later.
4. **Firestore Database → Create database** in production mode. Pick the region carefully; it can't be changed.
5. Publish the security rules in `firestore.rules`, either by pasting them into **Firestore → Rules → Publish**, or with the CLI:
   ```bash
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules --project <your-project-id>
   ```
   Until the rules are published, production mode blocks every read and write, and the app shows "Couldn't load this day".

## Deploy (Firebase Hosting)
One-time setup:
```bash
npx firebase-tools login
npx firebase-tools use --add      # pick your project; writes .firebaserc
```
Each release:
```bash
npm run deploy                    # tests, builds with .env.local, deploys the site and Firestore rules
```
The app is served at `https://<project-id>.web.app`. `firebase.json` stops browsers caching `index.html` and the service worker, so installed copies pick up new releases (on the next launch after an update downloads).

### Cloud Functions (Claude and the bank connection)
```bash
npx firebase-tools functions:secrets:set ANTHROPIC_API_KEY   # once
npm run deploy:functions
```
Anyone can sign in with Google, so the functions only serve the accounts in **`ALLOWED_EMAILS`** (comma-separated Google emails; `functions/access.js`). The first deploy asks for it and saves it in `functions/.env.<project-id>`, which is gitignored. To change the list, edit that file and deploy again. Everyone else gets "This account isn't allowed…", and the morning bank refresh skips them. An empty list lets nobody in.

## Household: sharing with a partner (`functions/sharing.js`, `src/data/sharing.ts`)
**Settings → Sharing**: enter your partner's Google account. When she signs in with it, her app joins your household (`members/{her uid}`).
- **Shared, and both edit:** bills, income, budgets, categories, set-asides, personal info and important dates (your `config/budget` and `config/bank`). Income says whose it is; a bill is "claimed" by paying it from that person's income (Bills & income → Paid from).
- **Each person's own:** bank connection (her own SimpleFIN), receipts, splits, Ask Claude chats (and daily limit) and sharing settings. Each of you chooses which of your own accounts the other sees and can hide single transactions (Hide Transaction) or vendors (Hide Vendor). A Cloud Function keeps a shared copy of each person's bank (`users/{uid}/shared/bank`) with only what they share; the other reads only that, never the bank snapshot.
- **Yours alone:** hours, schedules, pay rate, taxes and payslips.
- **Notifications** for both: each turns them on for their own phone (Settings → Notifications) with their own switches and quiet hours. Hers are worked out from the household (her bank plus your shared copy); she doesn't get missed punches, schedule running out or "from your partner". Her app has Home, Money, Paychecks (your next paychecks, the year, your upcoming shifts) and More, with no Work tab.
- **Household numbers:** free until payday, the monthly plan, cash flow and spending count both people's visible accounts and income, until your next paycheck. Claude plans with both incomes and every account the asker can see, saying whose money each step uses.
- **Sending things, both ways:** either of you can send the other an Ask Claude reply, a whole conversation or the messages you pick (Share in Ask Claude), or a budget plan for a second look. It lands in the other's Inbox (More, a card on Home, and a "From your partner" notification); budget plans can be applied category by category or rejected, and the sender sees what happened on their Money tab. The rest of each person's chats stays private.
- `firestore.rules`: she writes the shared budget and bank settings and her own data; reads your pay, schedule, days and cash receipts; you read her shared copy and cash receipts. Stop sharing removes her from the household at once.

## Notifications (`src/engine/alerts.ts`, `functions/notify.js`)
Turn them on in **Settings → Notifications** (on iPhone, from the Home Screen app). Every hour `notifyHourly` loads each signed-up user's data, works out alerts with the app's own code (bundled into `functions/lib/shared.js`), and pushes each one once, at most four a run, outside quiet hours. The service worker shows them (`public/push-handler.js`) and a tap opens the screen they're about.

| Alert | When |
|---|---|
| Autopay didn't go through | An autopay bill's charge hasn't shown up 3+ days after it was due (last 10 days) |
| Bills due | Two days before a bill you pay yourself, and once if it's overdue |
| Credit card payments | Three days before a card's due day |
| Bills account short | It won't cover the bills before the next paycheck |
| Free until payday below $0 | Once per pay period |
| Paycheck landed | The deposit matched, with what to move to Bills and Savings |
| Paycheck doesn't match | Off by more than $25 or 3% from the projected take-home, or not seen 2 days after payday |
| Missed punch | An hour after a scheduled shift ends with nothing logged (last 3 days) |
| Schedule running out | Two weeks before the last schedule ends |
| Important dates | Three or fewer paychecks before a date with an amount |
| Bank connection problems | Revoked, not refreshed in 2 days, or the bank reports an error |
| Possible double charges | Two identical posted charges of $20+ from one place within a day |

Phones are saved at `users/{uid}/devices`, settings at `users/{uid}/config/notifications`, and what was sent at `users/{uid}/notify/state` (kept 60 days).

## Data
Everything a user owns lives under `users/{uid}`, and the rules allow only that user to read or write it.

| Path | Contents |
|---|---|
| `users/{uid}` | profile: `rates` (base rate history, `[{from, rate}]`) |
| `users/{uid}/config/schedules` | `firstStart` + `schedules` in date order (`name`, `endDate`, `cycleLength`, `pattern`) |
| `users/{uid}/config/budget` | `billsById` (by bill id: `name`, `amount`, `recurrence`, `paid` due dates, `added`, `order`), `incomes` (`name`, `amount`, `recurrence`, `earlyOnHolidays`), set-asides, important dates, household. Each bill, and each paid date, saves on its own, so two devices don’t overwrite each other. Budgets saved before that have a `bills` list, read until the first bills save and then left as a fallback for devices still on an older version. |
| `users/{uid}/days/{YYYY-MM-DD}` | one day: `punches`, `entries`, optional `override` (`dayType`, `schedule`) |

- The day editor saves 0.8 s after the last edit, and immediately when you change dates or leave the page. Opening a date without editing doesn't create a document.
- Days saved before schedules existed still load: their typed-in day type and shift become that day's override. A profile with only `baseRate` loads as a one-entry rate history.
- Firestore keeps a copy on the device (`persistentLocalCache`), so the app opens and saves offline and syncs later. The save status says "Saved on this device" until the server confirms.

## Screens
- **Home**: the next paycheck, this month's income (received and still to come, against the month's bills), then what's coming up by calendar month: the rest of this month (plus unpaid bills from the last month, as overdue) and the next two months, each with its paychecks, other income and bills and what's left. A bill counts against the month it's due in. Tick a bill to mark that due date paid. Paychecks show take-home when it's turned on, gross otherwise (`cashFlow` in `src/engine/budget.ts`).
- **Bills & Income**: bills and other income (VA disability…), each one time, weekly, every 2 weeks, monthly or yearly, with an optional end date. Monthly dates past the end of a short month fall on its last day; monthly income can instead be set to the 1st or the last day of every month. Income can be paid the business day before a weekend or bank holiday, like VA payments, and/or deposited a business day early by the bank.
- **Pay**: next paycheck, then one pay period at a time (Prev / Next) with its pay date, each day's shift, hours and pay, totals by pay code, and a warning for past scheduled workdays with nothing logged.
  - **Scheduled** pay is what working exactly the schedule would pay. **Actual** is days that are done. **Projected** is days from today on with no punches yet.
  - A projected day assumes the scheduled shift plus everything already in its log is worked (`src/engine/project.ts`). Paid non-worked codes like PTO are left out of the assumed punches so they aren't paid twice. Once the day has punches it counts as actual, and only punched time is paid.
- **Day**: punches and log for one date. The day type and shift come from the schedule; tick "Adjusted schedule today" to change them for that date (an adjusted shift is paid as REG; time outside it needs its own code; the day shows an "adjusted" tag on the Pay screen). The 1st-day-off OT for the 2nd-day-off rule is worked out from the day before.
- **Schedules**: repeating cycles (1–8 weeks, 4 by default). Only the first schedule has a start date; each later one starts the day after the previous one ends. Days off must come in pairs within a cycle (including across the wrap from the last cycle day to the first). The 1st/2nd day off count starts over at each schedule, so a change can make 3–4 days off in a row.
- **Year**: totals by pay date (how payroll and the W-2 count them, so Dec 16–31 counts toward the next year): paid so far, projected for the year, every paycheck, and totals by pay code.
- **Settings**: base rate history (a raise applies from its date on); whether the bank deposits paychecks a day early (moves paychecks on Home to the deposit date; Pay and Year keep payroll's pay date); taxes and deductions.

## Take-home pay (`src/engine/taxes.ts`)
Turn off **Show take-home pay** in Settings to see gross pay only.

Worked out in the app, with no outside API or key, from the W-4, DE 4 and deductions entered in Settings:
- **Federal:** IRS Pub 15-T percentage method (annualized, 2020+ W-4) with the 2026 brackets (Rev. Proc. 2025-32).
- **California:** EDD 2026 Method B, annual payroll period, prorated.
- **Payroll taxes:** Social Security 6.2% up to the $184,500 wage base (tracked across the year on the Year screen), Medicare 1.45%, CA SDI 1.3% (imputed income excluded).
- **Deductions:** pre-tax deductions lower every tax; retirement (401k) lowers income tax only; after-tax deductions come out last.
- **Checked against a real payslip:** the tests reproduce a real 2026 payslip to the penny.
- **Other years:** only 2026 tables are built in. Later years use them and show "2026 tax tables" until updated.

## Bills and their payments (`src/engine/bank.ts` matchBillPayments)
Each bill can list **payees** (Bills & income → Paid to): merchant words from the bank charge, like category rules ("bilt", "flex", "geico"). Payments are matched to due dates in this order:
1. Charges you linked to a bill (Transactions → Pays a bill). Linking also teaches the bill that payee.
2. Charges to the bill's payees, any amount: each goes to its nearest due date (up to 10 days early), or the next unpaid one. They add up, so rent paid back to a service in two installments pays one month (shown as "paid so far" until it's done), and a payment of 1.5× the bill or more pays the oldest unpaid months first (a late double payment). A bill can have several payees.
3. A guess by name and amount for bills without payees.
Matched payments (full or partial) never count as spending; a partly paid bill leaves only what's still owed in free until payday. Bills made from Repeating charges or Ask Claude get their payee automatically, and Ask Claude can add payees to bills whose payments aren't matching.

## Pay periods (`src/engine/payPeriod.ts`, `src/engine/period.ts`)
- Periods are the 1st–15th (paid the 20th) and the 16th–end of month (paid the 5th of the next month). A pay date on a weekend or a Federal Reserve bank holiday moves to the business day before.
- Periods are calculated with the day before them, so OT on a 1st day off at the end of one period carries into a 2nd day off at the start of the next.

## How pay is calculated (`src/engine/calculate.ts`)
1. Punches, schedule and log entries go onto one timeline (overnight shifts are handled).
2. **Unpaid** codes (LWOP, etc.) remove their time first. They win over everything except that a worked trade (STW, PSTW, TTW) beats STO/PSTO where they overlap. Unpaid time doesn't count toward 12 hours or the OT trigger.
3. A shift trade (STW, TTW, PSTW) keeps every minute it covers, even where an OT code overlaps it, and is always straight time. Each other punched minute goes to the highest-paying code covering it, or REG if scheduled. Punches outside the schedule with no code aren't paid. A full shift trade (**STW**) or a time trade (**TTW**, swapping schedules for the day) replaces your own shift that day, so only logged time is paid (unless you adjusted the day's schedule: an adjusted shift is worked and paid alongside the trade); a partial trade (**PSTW**) is paid on top of your scheduled hours.
4. **Paid non-worked** codes (PTO, jury, holiday) pay their own time.
   - **Hours instead of times:** a log entry can give hours instead of a range (`ONW 5`, `TVL-PAID 5`, `TRO 2`). It's paid as written at the code's rate, with no punches needed and no lunch taken out. Hours-only OT still counts toward the 4-hr trigger and 12-hr double time, after timed hours.
   - **A paid non-worked code alone** (`HOL`, `PTO`) is 8 hrs at the regular rate. A future day logged that way is projected as a day off.
5. **Lunches** come out of each block over 4 hrs (exactly 4.0 keeps its lunch), at that block's rate (`1 + floor((block hrs − 4) / 8)`). NLR/NLO/NLD each cancel one. LWOP inside a block's span still counts toward its lunch; if the block worked 4 hrs or less, that lunch comes out of the day's longest other block instead.
6. **Double time** (non-contract full-time; shift trades never count):
   - With 4+ hrs OT, paid hours count REG and trades first, then OT blocks in time order. OT past 12 paid hrs moves to its DT code (TRO → TRD, VOT → DT).
   - On a scheduled day off, OT hours past 8 move to DT.
   - On the 2nd day off, after 4+ hrs OT on the 1st day off, all OT is paid at 2x.
7. Hours round to tenths per code, like payroll. Punched time with no code or schedule is not paid.

Rules live in `src/engine/defaults.ts`, codes in `src/engine/payCodes.ts`.

## Shift premiums (`src/engine/premiums.ts`, Supervisor/Team Leader amounts)
- **$85/month** when 4+ scheduled shifts in the month start after noon or before 5am.
- **$25/month** when a work week (Sun–Sat) has 2+ scheduled shifts whose start times vary by 30+ min.
- Both come from the schedules (not day-by-day adjustments) and are paid on the 20th, with the 1st–15th period.
- **Shifts scheduled to start 1am–5am** add half time for the scheduled hours between 1am and 5am.

## Next
- Editors for pay codes and rules (still hard-coded in `src/engine/payCodes.ts` and `src/engine/defaults.ts`)
- Compare a period against the actual paycheck, by pay code
- Export a period as CSV or PDF
