# Kompas — work status and handoff

Last updated: 26 Dec 2026 (Kompas Clarity: C0 to C6, C10, the refund task, the known problems with their part two, and steps 1 to 3 of C11 are in main; part three of the known problems, C7 and steps 4 to 8 of C11 come together on `closing-dec26`). This file records where every piece of work stands so it can be
picked up later. Rules for all work: `AGENTS.md` (§3 English source and strings, §6 providers/adapters,
§7 performance budgets).

## CI
GitHub Actions runs again (seen 24 Dec 2026 on #65 and #66; from October it assigned no runners). A pull request runs `tsc`, the full Jest
run with the perf files, the drift checks and the visual suite. Two workflows are started by hand or by a push to `main`:
1. **Capture references** (workflow_dispatch on a branch) commits the Windows reference pictures to that branch on GitHub: merge the remote
   branch before the next push. Another browser build changes nearly every picture by a few bytes, so take only those of the frames the
   branch changed.
2. **Android APK** runs on every push to `main` and publishes "Kompas build N".

## Kompas Clarity (C0–C12) — where it stands
Spec `docs/superpowers/specs/2026-10-05-clarity-design.md`; plans `docs/superpowers/plans/2026-10-05-clarity-C*.md`.
- **C0, C1: merged** (#55, #56), plus the detached notification reschedule (#58).
- **C2, prototype structure: done** on branch `clarity-c23` (pushed). Part 1 (Tasks 0–6, the side-menu decision, review fixes) merged early at the owner's word as #59 (`41046d43`). The rest stays on the branch: from Task 11 on, the regenerated `i18n/`, `design/` and references would turn main's app gates red, so C2 and C3 merge together (plan ruling R1). The ledger with every ruling is `.superpowers/sdd/2026-10-05-clarity-C2-prototype-structure/progress.md` (git-ignored).
- **Owner decision, 10 Oct 2026:** the side menu stays as unique links, with groups always open (spec section 1 "Side menu"; C2 Task 10b; C3 Task 6 rebuilds the drawer).

| C2 task | State |
|---|---|
| 0–6 Split by area, audit tooling, shell (header, five tabs, + button), Today, Money | done, reviewed, merged (#59) |
| 7–10 Plan, Agenda/Assistant, Shopping, Settings (Sources) lanes | done, reviewed (one fix round each) |
| 10b Side menu as unique links | done, reviewed |
| 11 Lane dictionaries merged, design/i18n/routes regenerated, references captured on Windows | done |
| 12 UI spec and workflow docs, the C2 gate | done |
| Whole-branch review (correctness, language, visual) and one fix wave | done |

C2 gate on `clarity-c23`:
- `gen-strings --check`: in sync.
- `check-drift`: no drift (8 screens and 2 sheets `planned` for C3).
- `audit.mjs`: names clean (183 frames), structure clean, table 19/19.
- Node tests: 30/30.
- `audit.mjs i18n` is not a C2 gate: 293 findings, for C3's string-id migration.

**Handed to C3:** 15 Jest suites now fail because the app's tests pin the old prototype and dictionary:
- Icon, ListSheets, PriceSheets, sheets, wishSheets;
- insights, settingsModels, i18n, idLiterals, identifiers, itemCount;
- StoreDetail, settings/Ai, settings/Sharing, alerts/copy.

C3 migrates the app and its tests; its gate must be fully green before the C2+C3 merge. `src/screens/Chat.tsx` still uses the old "Kompas only looks" string id; its dictionary pair stays until C3 changes the screen.

- A date-dependent test fails on main since 6 Oct: `src/integrations/liabilities/__tests__/klarna.test.ts` "a Klarna mail purchase … dueDay 5" (`listLiabilityPurchases` uses the real clock). Not caused by C2.
- **C3, app structure: merged** as #61 (3fa452fd); main's app gates are green again. Five areas, area header, + button, Settings → Sources; old routes redirect through `src/navigation/legacyTable.json`; Server, Telegram, What-if, Weekly review, Nibud profile and the old drawer are removed, the side menu is rebuilt as unique links. "Save as wish" has a name field again (owner, 10 Oct). Gate: Jest, Playwright 561/561, drift, audits and the emulator pass on kompas-p8 (release build): a cold deep link's back walks up its logical parents to Today, and Arabic tab labels show on cold start. Prototype text fields now centre their text (the `.field label` rule no longer overrides `.input`).
- **C4, Agenda: merged** as #63. One Agenda list replaces Te doen: appointments, reminders/to-dos and payments by day, the All/Appointments/To-dos/Payments chips, Past, the item and detail sheets (+ → Appointment / Reminder or to-do), alerts the owner picks (`agenda_alert`, not moved by quiet hours, a tap opens the item), mail items the owner edited keep the owner's version, a deleted mail item stays only as a text-less tombstone. Migrations 0041–0042. The old Todo screen and sheets are removed; `kompas://todo` and `/agenda?filter=todos` open the To-dos filter. Gate: Jest 5113 (+ perf 109, tz 5), Playwright 566/566, drift, audits, node tests 35/35, and two emulator passes on kompas-p8 (release build over real data).
  - Recorded deviations: a mail-only row in the shared state opens the detail, not share-item (a mail item cannot be shared); the date field is typed, not a native picker.
- **C5, Money: merged** (#65, #66). Money has one period picker, In / Out / Kept that reconcile with the bank, By category / By shop / By product, Receipts, What changed (Leaks, Rising, Compare and the summary), a product's price per shop, and one "How is this calculated?" sheet. The old Leaks, Movers and Compare pages redirect to What changed. No migration. Rulings: `docs/DECISIONS.md`, 24 Dec 2026.
- **C10, alerts and status: merged** (#65, #67). Budget alerts at 80, 95 and 100 %, a fixed cost that did not come through, a price rise, sync status and bank consent with a one-tap Reconnect; order, invoice, refund and appointment mails update what they are about. Migrations 0043 and 0044. `src/integrations/mail/__tests__/sequences.test.ts` runs every short sequence of appointment mails; `KOMPAS_SEQUENCES=2` reads all of two mails. Rulings: `docs/DECISIONS.md`, 24 Dec 2026.
  - Open for C5 and C10: the pass by hand on kompas-p8. "Android smoke" on GitHub (`tools/emulator-smoke`) opens their pages with demo data, not with the owner's accounts.
  - **"Which row a receipt or refund lands on": merged** (#70). A new debit that an order took by its amount never got a shop or a category, so Today and the budgets missed it. No migration; a one-time repair at the first sync. Rulings: `docs/DECISIONS.md`, 24 Dec 2026. Left: without its mails (the mailbox is disconnected) that repair has only the day to go by, so two equal orders of one day lose one debt.
  - **Known problems, part one: merged** (#71). Which order a pay-later payment paid, typed balances and refunds, edited debts, cancelled orders that were paid at once, two equal orders, a period of 0 days with a payday on day 1 to 3 (which could hang the app), the due day and payday around a month's end, and three display faults on Android. Two one-time repairs (`recurring.day.v1`, `liabilities.derived.v2`). Rulings: `docs/DECISIONS.md`, 25 Dec 2026.
- **C6, Plan: merged** (#73). Plan has Left to spend and Due (every payment of the next 60 days, certain or likely, and what is left after each); yearly and quarterly costs are fixed costs with a month and an amount set aside; Savings holds the Buffer, the goals and Health; Today has Coming up; Left to spend, Due, Outstanding and Health each explain themselves. The pages Yearly fixed costs, Goals and Health are gone, their addresses redirect. Migration 0045. Rulings: `docs/DECISIONS.md`, 25 Dec 2026. The ledger with every ruling is `.superpowers/sdd/2026-10-05-clarity-C6-plan-outputs/progress.md` (git-ignored).
  - **The owner must be told with the release:** quarterly and yearly bills lower Left to spend a little every period; in the first year a bill still counts in its own period for what was not set aside yet, so Left to spend does not jump up on the day of the update; a detected quarterly bill counts for the first time, also one that stopped long ago (it says "not seen for N periods": delete it when it is over); an old yearly cost of the kind "income" is on Income now and needs its month and day once, or can be deleted when the real one is listed there; one bill may stand twice under Yearly and quarterly under two names: delete one; Due calls a payment certain only for a contract, an instalment or a cost the owner entered or edited, not after an invoice by mail as the plan said; and only when the phone shares costs and comes from build 59: the balance with the partner can rise at the first sync by the past bills of a shared quarterly cost that had no month (the money is right, no text says why).
  - **For C8 (sharing), all rare and temporary:** 0045 filled the month of a detected quarterly cost, and corrected that of a yearly one, but not that of its split, so one that was already shared does not enter the balance until it is saved again (`syncCommitmentSplit`). A partner keeps setting aside after the owner's contract ended, until sharing stops, and a shared due day or month that is moved in its own period doubles the partner's reserve once. After sharing stops, or a shared cost gets another frequency, Agenda and Due follow only when the period ends. A shared cost comes off "Left after" as your share, whoever pays it. A shared yearly cost shows no month in the list; the list shows your part of what is set aside, the cost's page the whole.
  - **Known problems, part two: merged** (#75): a fixed cost is paid by a debit near its day everywhere (no false "Rent is at risk"); "Left after" in Due takes off the savings Kompas asks to move, counts an income that came up to ten days early once, and gives each later period its own amount per day; a bill that falls due twice in one period is to be paid twice and comes off Left to spend once; a small payment of the employer starts no period; a salary up to ten days early is not "not received"; moved to savings is one thing everywhere, also to a statement that does not count; accounts without a bank connection have the switch that takes them out of the budget; a person whose name holds a word that reads as a legal form ("J. van As"), or who is known by name only, is no longer sent to the classifier or the model by name; About and Settings → Assistant say what goes to a service. Rulings: `docs/DECISIONS.md`, 25 Dec 2026.
  - **Known problems, part three: ready on `known-problems-3`, not merged.** It goes to the owner together with C7 and the shopping branch, as one update. No migration. Rulings: `docs/DECISIONS.md`, 25 Dec 2026; the ledger is `.superpowers/sdd/2026-12-24-known-problems/progress.md` (git-ignored).
    - **The Assistant sends codes instead of the names of people**, and Settings → Assistant and About say what does go (two privacy reviews, all points repaired). Of a sender at a public mail service only the domain goes to the mail check.
    - **Due and Left to spend.** Until the salary is booked, Due and the notice "at risk" count on it for five days after payday (Due said "Not enough" on every row); a salary from a new account number is not counted twice. Savings moved with a salary that came 4 to 10 days early are not asked for again. The sheet behind "Due this period" names the amount per day and the savings that come off. A bill just before a payday on the 29th to 31st comes off Left to spend once per bill. An instalment without an order (a credit card, a loan) is paid by a debit near its day.
    - **The money of a refund that a mail ties to one debit is filed as that debit is. The owner must be told:** in past periods of Money it moves from Refund to the category; Out, Kept and Left to spend stay the same. Not for an order that nobody has sorted yet, nor for a payer that the owner files under Refund.
    - **Display.** Category and Bank say so when there is no such page; "Bank and cash" in Money is "Your bank accounts"; in Arabic a comma stands before a number in place of the dot, which reads as a zero there; at Android's largest text no amount on Today breaks, and the words in the tab bar stay on one line; the amount per day in Today's chart is not under the marker of today.
  - **Left after part three:**
    - Due does not say that it counts on a salary that is not booked yet; the sheet behind "Due this period" is the place for that line.
    - The notice of a fixed cost ("Balance after other fixed costs") names the balance without that salary, so it can be below zero on the morning of payday.
    - An extra payment within seven days of an instalment's day counts as the instalment: it is not in Due until the real one is debited (`paidNear`).
    - The last instalment of a loan without orders: once it is debited and nothing is owed, it no longer comes off Left to spend in that period (`instalmentsDue`, older).
    - **Which day the bank's balance is of, nobody knows.** Kompas takes the closing booked balance, else the first one, and drops its `reference_date` (`enablebanking/map.ts`). With yesterday's balance beside today's rows, Due would be a salary too low on payday; with an available balance that holds a salary whose row is not there yet, one too high. A look at Diagnostics on the owner's phone on a payday tells.
    - In Arabic a line that begins with an account number runs from left to right, and its new comma stands at the wrong end (`ar/settings-bank-imported`): keep the dot in `LtrText`.
    - The frame of Today in Arabic still has a dot behind the amount of Outstanding ("١٠٣" reads as 1030); the app has it right.
    - A name that somebody typed in a description goes along until the translation's masking is in main. No real model has seen the codes yet: ask the Assistant a few questions with the owner's key after the update.
    - A month beside another month ("tussen Mei en juni", "compare May with April") becomes a code when a payee is called so, and the model misses the month; an everyday word at the start of a second sentence does too. The same for the English months in "for May", "between May and June" and "1-15 May".
    - A search of the Assistant for "ah" finds only the payments whose bank name holds "AH", not the others of the same shop, and does not say so.
    - `paymentNames` says that it never gives the bank's description, but a row without a name yet has that text as its shown name. It is only compared on the phone.
    - Two holders of an account written as "EO" or "CJ", without a slash, are not told apart.
    - A model on the owner's own network needs https: Android lets the released app reach no http address, and the page says so. Three ways out stand in the report of part three; the owner has not asked for it.
    - At the largest text the tail of the "y" in the title "Today" is cut off by the header (seen on the emulator, 200 %).
    - In Today's chart the word "today" under the axis can lie over the first or last date in the first and last days of a period (at the normal size from about day 27 of 31, at the largest text earlier): leave the date out when the two meet.
    - **Accepted:** at the largest text the label with the amount per day lies half transparent over some bars of that chart. It can be read.
  - **Accepted with part two:** a 13th month or holiday pay on its own, up to ten days before payday, counts as the salary in Due until payday. "Not enough" can come without a notice, because "at risk" does not know the savings. Less than half a salary says "Income not received yet". Purchases from an account that does not count still count in Left to spend.
  - **Still open from the last review of C6:** the budget proposal takes the one-off part of a bill into its gap (`loadPlanInputs`): in the period of the insurance it proposes cuts for money that is needed once; it should leave `unreservedCents` out, "what if" should keep it. An amount that is raised in a cost's first year counts as if the new share had been set aside from the start: € 200 a year corrected to € 600 in the tenth period leaves € 100 to count where € 400 is missing. A shared cost that reaches a partner's phone after its update, when that phone had no shared cost yet, has no day of the update (0045 writes `reserve.since` only when a split exists); if the split is older, too much counts as set aside.
  - **Still open from the reviews of C6:** the morning notice ("€ 35 today") is written for seven days ahead and never replaced, so it can be up to a week old. Cash payments are listed nowhere.
  - **Accepted:** the periods a cost has been set aside in are counted on the payday itself; when the update, or the cost, falls in the three days a salary may come early, a bill's own period in the first year counts one set-aside too little. A cost without a month never falls due, so its first-year part counts nowhere. An estimate the owner makes quarterly gets no notice (only yearly ones have the 30 days' one). The last monthly bill of an ended contract, debited a few days late across payday, counts in both periods, once in a cost's life; Left to spend is then too low. A learned instalment (no table) that is paid early stays in Due until its day, and "next instalment" on Outstanding ignores an early payment. Bills that passed without a debit lower "Left after" without being named. A monthly cost whose day has passed says "expected 2 Sep" until its debit or the next period. The rows of Yearly and quarterly are whole euros and can add up to a euro or two beside the heading. A quarterly cost's page names the month it is due in next, its sheet the stored one.
  - **For developers:** a development or emulator database that ran an earlier 0045 of the branch clarity-c6 has no `reserve_since` and fails on it: remove the app's data. No phone has it.
  - **Small, older:** the demo's contract detail differs 14 % from its frame (older demo data); a `ListRow` that grows past its height is 1 px short (`ownsSeparator` is the exact way); the Fixed costs queries have no day in their key, so a page left open over midnight keeps yesterday's status; a cost without a due day is read, and saved, as day 1. Seen on the emulator at Android's largest text (200 %): the filter chips (36 px, fixed) only just hold their word (a button grows with its label since C7). In "Can I afford it?" the tail of the y in "Yes, you can." loses a pixel or two. In Arabic the tails of ح and ع are cut off by a pixel or two in some lines, and a shortened Latin name loses a few pixels at its end.
- **C7, Can I afford it?: built, not merged; on `closing-dec26`.** One question from Today, Plan, Wishes, the + button and a price shared from a shop, answered with Yes, you can. / Not yet. / No, not now.; a wish that is reminded of on the day it fits; a saving plan that takes its part off every period; the Assistant gives the same answer. Migration 0046. Rulings: `docs/DECISIONS.md`, 25 Dec 2026.
  - **The owner must be told with the release:** (1) a yes also asks that half of the usual amount per day stays; (2) with a balance of more than a week ago there is no answer, and after payday none from a statement without the salary, so who brings in a statement once a month gets none on most days (C-19, C-44); (3) the category with its budget and the "days of Left to spend" are gone from the sheet; (4) what you owe your partner comes off until the payment is recorded on the Shared page (C-51); (5) a shared thing takes its whole price off Left to spend after paying, and a shared wish that the partner marks as bought does that too, until C8; (6) a saving plan makes other things "not yet", the answer names it, and Due shows less from its first payday on; it can be stopped, not changed; (7) a thing paid in two parts comes off Left to spend twice (C-56); under another name the Inbox asks (C-63); (8) a thing marked bought comes off Due as well; (9) savings that are still to be moved are not there for a thing, and a transfer that Kompas does not know as savings has to be filed under Savings; (10) a savings account that counts in the budget is money to spend: Due is lower than before for who has one, until "Count" is switched off (C-68); (11) if you take money out of savings while you save for something, Kompas thinks it is that money; (12) Due is lower too for who has a loan or card that ends within two months: the days after its last instalment have more to spend (C-67); the old figure was too high; (13) an account that is quiet in an import gets the day of the newest one beside its balance (C-33); the amount does not change.
  - **Known limits of "Can I afford it?" (C7).** The answer goes by the account that is known up to the oldest day: a quiet second account makes it too strict, never too generous (C-25 gives the owner the switch). One import gives its accounts its newest closing day, but for a file that ends more than 35 days earlier (C-46) or of an account of which Kompas has later rows (C-54); that file's older balance does replace the newer one, on Today and in Due too, and only "Can I afford it?" adds the later rows to it.
  - **Known limits of a saving plan (C7).** Money's Out and a category's budget show the whole price in the month it is paid (true: it left the account), while Left to spend pays only the last part. Money the owner moved to a savings account must come back first, or the answer says that the accounts are short, which is right. A payday that is changed while a plan runs can give one period more or less its part, so together a little more or less than the price. The thing itself is paid for once when it is paid in one debit. **In two debits (a flight and a hotel, a deposit, pay later) it is taken off twice (C-56):** no debit is within 2 % of its price, so none is linked, and what was put aside does not come back: too strict, never too generous. A wish with several debits is a task of its own after C7. Until a purchase can be split (C8), a shared thing takes the whole price off Left to spend, less what was put aside. After a plan is stopped or let go, what was put aside is on the account and does not come back into Left to spend. A partner who lowers the price of a shared wish lowers the plan's target, and a price that goes up again does not raise it: on the ready day the answer is then an honest "not yet". A plan can be stopped, not changed: for another amount the wish has to go and the thing asked about again. Money taken out of savings while a plan runs is taken for the plan's (C-73): the answer and Due are then too strict until the plan ends. The other way round, a plan that was stopped while its money stayed in savings covers what a running plan has not moved yet: savings is one pot (C-57, C-73). Money that went to savings for a plan counts as moved for the Buffer too, so the payday reminder and "savings not seen" stay silent.
  - **"I bought it" (C7).** It counts as bought for the period it was pressed in, until its debit comes in, and stays on this phone. A debit within 2 % of the price with a word of the name in common takes its place; under another name the Inbox asks (C-63), for a debit of three days before to 31 days after. Until the owner answers it counts twice. A thing marked bought is on no page. A wrong Yes in the Inbox cannot be taken back: the payment stays tied to the thing, Left to spend is then right to within 2 %, and a saving plan has ended for good. When the partner removes a shared wish with a plan, a question about it stays in the Inbox and Yes does nothing. A shared thing takes its whole price, as its debit will, until a purchase can be split (C8). Undo stands in the toast, so for 2,5 seconds. The answer of a wish goes by the part it was saved with, also when the household changed.
  - **Known limits of the reminder of a wish (C7).** On payday, with a statement of the day before, the income is not in, so tonight's reminder is dropped and comes back after the next import or sync that says yes. After an older backup is put back, a reminder whose time has passed counts as said for that period (it is in the Inbox). One that was said stays in the Inbox when the wish is bought. The hour is the phone's, the day is Amsterdam's: on a journey "tonight" can be a day off.
  - **The Assistant's first call (C7)** looks for a saving plan in the whole question: "a laptop of € 2.000 instead of Rome?", with a plan for Rome of that price, is answered with Rome's money. Rare; then the model should give the name itself.
  - **For C8, from C7:** a wish that the partner marked as bought comes off this phone's Left to spend, Due and answer by its whole price, until the period or 14 days are over, though they paid and no debit will come here.
  - **Small, from the last reviews of C7:** "12 wishes" in the sharing switches counts every row, also the things marked bought, which are never shared (`sharing/settings.ts`). Wishes says nothing above the list when the balance is too old for an answer. A price shared from a shop is lost when the sheet first sends the owner to import a statement.
  - **For known problems, from C7: Due and Agenda know less than the answer.** They still list a cost typed by hand that the bank shows as paid (C-34); they do not take off your part of a bill your partner paid (C-35), nor the rows that are newer than a balance (C-40), nor what is counted as spent on days without bank rows (C-32), nor a cost typed by hand that the bank did not show (C-12). A share that starts or stops in a later period is in the answer only: Due counts with this period's shares. The sheet behind "Due this period" names what a saving plan puts aside, beside the savings.
- **C11, Shopping, steps 1 to 3 (honest prices): merged** (#74). They went before the rest of C11 because Kompas named a cheapest shop from prices of a year ago. No migration. Rulings: `docs/DECISIONS.md`, 25 Dec 2026; the price sources: `docs/stores.md` (Prices).
  - **The open price file (Checkjebon) has stood still since 12 December 2026.** For most of its shops it stopped long before: Albert Heijn, Plus, DekaMarkt and Hoogvliet over a year ago, Dirk and Vomar over half a year ago. Main dates every one of those prices today. Only Jumbo, SPAR and Poiesz still changed until 12 December, so only they count, and only while their prices are at most 14 days old: **after 26 December 2026 the file gives no price at all**, unless it changes again. Its issue #26 asks whether the updates have ended.
  - **The owner must be told with the release.** (1) Plus, Dirk, Hoogvliet, DekaMarkt and Vomar have no current prices any more, only what the owner paid there in the last 90 days, else "no price". Another source exists, but it would get every word of the list and its terms are no open licence. (2) For Aldi, Ekoplaza, Coop, Jan Linders and Lidl a price can now come from the owner's receipts: a receipt icon and its day stand beside it. (3) Totals and plans get smaller, a shop can disappear from them, and Albert Heijn no longer says "confirmed" or "prices differ": it was compared with prices of a year ago. (4) "Cheapest now" on a product's page compares prices of the last 90 days, before the discount, so its badge can move to another shop. (5) A check that finds nothing says so. (6) A plan chosen before the update keeps its old amounts until it is chosen again.
  - Not proven: nothing ran against the real file on a phone. The time to read it (`prices.file parsed` in the log) and whether Android hands "not changed" (304) to the app are to be seen there.
- **C11, Shopping, steps 4 to 8 (the whole list per shop): built, not merged; on `closing-dec26` together with part three of the known problems.** Totals per shop, a cheapest shop or two shops only where Kompas can stand for it, guesses and doubts said, "This is it" and "Not this", plans, the shop on the Shopping page; `kompas-ui-spec.md` 5.58. No migration.
  - **Not started: step 8b (weekly offers from PrijsProfeet, wished by the owner on 26 Dec) and steps 9 to 11.** What each needs, and every ruling in a sentence: `docs/superpowers/handoffs/2026-12-26-shopping-next.md`. Step 8b fetches whole lists of offers, so no word of a shopping list leaves the phone; that takes away the objection to this source named above.
- **Incoming-text translation plan: approved by the owner (11 Oct), 12 tasks, not started.** Before it is turned on, confirm Google's no-training terms for the Translation API.

## Merged into main
| PR | What |
|---|---|
| #24 | Side navigation drawer, TypeSafe Jev mail check, Te doen screen and task sheet, two AI choices in Settings |
| #25 | Backups include the receipt photos in year folders (they were skipped) |
| #26 | English first: English source, full Dutch and Arabic, numbers/amounts/dates per language, AGENTS §6 and §7 |
| #27 | Winkels (stores): store identity across every source, no preset lists, AI names/labels/insight, list + detail + rename/merge/split, privacy for private names (plan Tasks 1–10 complete) |
| #30 | Jev everywhere: the central classifier layer (`src/integrations/classifier/`, `config/classifier.json`, Jev as one adapter, boundary test, byte-identical requests) and Jev for recurring payments/income, receipt products, payment method, refunds, wishes, sender discovery, subcategories, tone guard, chat routing; Winkels' store checks on the layer; transfer-named payees withheld like IBAN payees. |
| #32 | Jev follow-up: invoice → fixed cost, payments ↔ orders, the Inbox questions for the ask band, Diagnose labels. |
| #31 | AI model layer (`src/integrations/model/`: one `generate()`, provider adapters chosen by the preset's `api`, boundary test, byte-identical requests incl. the store insight) and the app version 0.2.0. |
| #28 | Performance A: keyset pages + virtualised lists (Transactions, Inbox, Todo, Outstanding, log), SQL search, per-write/per-sync refresh (query-key registry `src/hooks/queryKeys.ts`), 15-min foreground sync throttle, indexes (migration 0021), Today 11 statements (was 52) + Outstanding bar fix, shared Insights input, batched rollover, selector re-renders, permanent perf suite (5-year seed, budgets, query-plan and render guards). Transactions first page 1.2 s → 2.5 ms; Inbox 0.3 s → 4 ms. |
| #33 | Jev everywhere Task 9: the classifier's thresholds calibrated on live TypeSafe Jev answers (`tests/fixtures/jev/`, `docs/classifier.md` "Calibration"; `orderMatch` merges from 0.90). |
| #34 | Import revisit: code-first ABN AMRO parsing, one key across CAMT and MT940, the bank step with download steps, a summary per account, other banks' CSV, payment method on the detail. |
| #35 | Performance B: Winkels hooks ~78 → ~25 ms and ~72 → ~14 ms, post-processing 282 → ~83 statements, sheets and the sync graph load on first use, fonts 38 → 16 and zod locales out (JS 4.87 → 4.56 MB), backup scrypt async + 1 MiB GCM chunks (KMP2). |
| #36 | Shops & receipts repair (below). |
| #37–#39 | Jumbo through jumbo.com, receipt-source adapters, TypeSafe error bodies, classifier batching. |
| #40 | Shopping list (below). |
| #41 | Mail: outages leave mail unread; one-time re-read of mail stuck in error (verified on kompas-p8: 66 read, 0 errors); Settings mail row "Gmail · N senders". |
| #42–#43 | A list store known only from a document shows its real name; suggested list names in the app language ("Weekly 29 Sep – 5 Oct"), old Dutch defaults renamed once. |
| #44–#45 | Design sync captures every prototype screen (a load-time crash had hidden ~60 frames); the visual gate is green (0 failures). |
| #46, #48 | Household sharing S1 (below), plus the inflate-cap test fix. |
| #47, #49, #50 | Bank setup on a phone: secure random numbers on Hermes, a multi-line key field, key-before-id storage, and the Enable Banking card with Edit on the bank list. |
| #51 | List prices query ~3x faster; millisecond-budget suites run serially after the main jest run (`npm test`). |
| #61–#63 | Kompas Clarity C3 (app structure), demo wishes, C4 (the Agenda); see "Kompas Clarity" above. |
| #65 | Kompas Clarity C5 tasks 1–8 (Money readers and engines) and C10 tasks 1–8 (alerts and status); see "Kompas Clarity" above. |
| adapter conversions | Every vendor family behind a neutral interface, a registry and a `config/*.json`, each with a boundary test (empty allowlist): SecretStore, OAuthProvider, BankAggregator (Enable Banking), pay-later registry, BackupStore, mail providers, ImageStore, platform shims (battery, notifications and incoming share included), statement importers, bank list and launcher. The temporary re-exports are gone. Details: `docs/DECISIONS.md` (4 Oct, adapter conversions). |

## Shops & receipts repair (merged)
**Shops & receipts repair** (#36, merged 4 Oct), plan
`docs/superpowers/plans/2026-10-03-shops-receipts-repair.md`, all 14 tasks plus a four-lens final review —
- Lidl: one printed line is one item (spans grouped by line; weighed, multi-buy, Lidl Plus and "In prijs verlaagd"
  discounts, returned deposits as their own line, article numbers dropped from names). Real receipts as fixtures.
- AH: bonus discounts (till codes matched to their product by shared letters, else a "Bonus" line), bottle deposits,
  stamps and weights; a products-only fallback if AH refuses a field; sessions kept across app starts (AH, Lidl).
- AH sign-in returns to the app; Jumbo's firewall refusal says "the shop changed its sign-in", not "wrong password".
- Stored receipts repaired once (Lidl and AH): re-fetched per store with its own bookmark, at most 40 per sync, an
  owner-edited receipt kept and flagged, a broken one skipped, an interrupted one redone.
- Receipts show every line grouped; a product with a bonus keeps its row with the discount under it; items in the
  app's language with the Dutch print under them; deposit/stamp/bonus lines translated.
- Shops: all-time total, this period and last visit per row; a shop's page filters by any period incl. months; raw
  card-terminal names re-keyed (owner's store-pair decisions moved with them).
- Mail: with no AI model set up, mails wait for the next sync instead of being marked failed.
- Live check on kompas-p8 with the owner's accounts (3–4 Oct): Lidl 22/22 and AH 31/31 receipts add up; Gmail
  connected and read 66 mails; Lidl appears once in Shops (€1,501.13, 33 purchases).
- Gates: 3,391 tests, perf suite serially 78/78, tsc 0, no drift; visual gate no new failure on the shop and receipt
  screens (the 33 others are main's known baseline).
Jumbo through jumbo.com followed in #37.

## Shopping list (merged, #40)
Lists with renewal and rhythm suggestions, smart adding, check-off from receipts, and Check prices (AH, Lidl, Jumbo apps and the
Checkjebon file; equivalence, offers, cross-check, three plans). Docs: `docs/stores.md` (Prices), `docs/classifier.md`
(calibration), `docs/DECISIONS.md` (2026-10-04). Live checks on kompas-p8 with the owner's logins ran on 4 Oct: AH, Lidl and
Jumbo answer, names and size picks are right, plans choose the fewest stops; l1/e1 recorded on the phone (jev-1.13.0). The
visual gate passes for every shopping frame and sheet in en/nl/ar. Owner-gated and still open: one Lidl Plus coupon activated
in the Lidl Plus app, to see the "activate" hint disappear on a real coupon.
Known and left as it is (C11):
- At Android's largest text (200 %) the names of products on a list are cut short ("Hal…", "Volkoren br…"), and on the card of a list "0 van 5"
  breaks over two lines beside "producten afgevinkt".
- For an item in kilos or litres every product without a size is a doubt, however dear it is (S-68): one of € 8,99 beside a kilo of € 1,29 gets the
  chip "alternative?", and usually only "Not this". That is honest, for nobody knows what is in it, but it asks the owner more. To be looked at on a
  phone.
- "Without an AI key, Kompas counts few prices" stands on a list also when an AI model is set up: only TypeSafe judges whether a product is the one
  on the list. The page its button opens says that without a TypeSafe key the model does the sorting, which is not so for these prices.
- An item of "10 st" eggs is counted as ten packs of eggs, at every shop alike, so its amounts and what is saved on it are ten times too
  high. Kilos and litres are counted by what is in the pack; "4 kg" of apples that every shop sells by the number ("6 stuks") is counted as
  four bags.
- When the usual size is 800 g and every shop sells its bread "per stuk", there is no price by weight to hold the loaves against: bread is
  left out for every shop alike.
- "12 plakjes" beside "150 g" is another unit, so the two are not compared. Only a single piece is held against a weight.
- Receipts and the words on a list do not know the sizes in rolls, washes, tablets and slices ("TOILETPAPIER 8 ROLLEN" has no size): the
  reading of a name also makes the key under which it is remembered. For the same reason "COLA 6X330ML" on a receipt is one can: beside
  "Cola 6 x 330 ml" on the list, which is six, it is not compared.
- A product without a readable size is taken to hold between half and twice the usual size. For an item in kilos or litres any size is compared, so
  there it can hold anything: the totals and the plans count it as the usual size, and nothing is called the cheapest or cheaper that leans on it.
- A question about such a product at a shop that has a pack with a size stays open until the shop gives the size: the owner can only say "Not this".

## Household sharing S1 (merged, #46)
Serverless, end-to-end encrypted sharing of lists, wishes, purchases, goals and owner-typed to-dos: household, pairing by QR and
code, key rotation, the share file (default, two-way), Drive and OneDrive carriers (disabled), settings and pairing screens,
shared markers, Private and demo data. A four-lens gate review found 5 critical, 25 important and 29 minor issues; all were fixed
before the merge (key generations bound into sealed keys, the join authenticated with the QR nonce, a capped inflate, backfill on
switch-on, sync order receive → collect keys → send, Leave rotates the key). Docs: `docs/sharing.md`, `docs/DECISIONS.md` (4 Oct 2026). Plan S2 follows below. Owner-gated, all open and nothing of it live-checked:
- A second phone: send a `.kompas` file by a messenger, open it on the other phone, pair, sync both ways, remove a member (rotation).
- Google: Cloud project, Drive and Picker APIs, Android OAuth client, API key, then the two-account spike; Drive stays `enabled: false` until it passes.
- Microsoft: Entra app (public client, `Files.ReadWrite`), then a two-account check; OneDrive stays `enabled: false` until it passes.
- A new development build (intent filters for `.kompas`); an EAS preview build from main carries them.

## Household sharing S2 (merged, #54)
Shared fixed costs and purchases with split modes (equal, by income, custom), your share in Today and Plan, who owes whom (netted pairs for 3+ members), creditor-only settle-up with the bank-credit proposal, a card debit that can be split, and the same-Wi-Fi "Sync now nearby" exchange. Docs: `docs/sharing.md` (Shared costs; Same Wi-Fi), `docs/DECISIONS.md` (4 Oct 2026, two S2 entries). Budget splits do not exist. Never run on two real phones; owner-gated:
- Two phones on one Wi-Fi with a new dev build (zeroconf and tcp-socket; Android permissions `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`, `NEARBY_WIFI_DEVICES`): edit on one, run Sync now nearby, watch the other converge, check a third phone sees nothing; then set `wifi.enabled` to true in `config/sharing.json` (the row stays hidden until then).
- A local Android build needs `KOMPAS_NDK_PATH` set to a space-free copy of NDK 27.1.12297006 (`patches/react-native-zeroconf+0.17.3.patch`).
- Two members sharing a fixed cost and a purchase, a settle-up on the creditor's phone, and a bank credit proposal on real data.

## Parked
Nothing. All other built work is in `main`.

## Remaining Jev everywhere work (not built)
Nothing: Task 9 is merged (#33).

## Not started (decided order)
0. **A real bank via Enable Banking, live:** the owner's application is registered (Restricted Production, ABN AMRO linked) and
   Enable Banking accepted the app's signed request on 4 Oct; the first consent and sync on kompas-p8 are next, then scrubbed real
   fixtures, fixes for doc/real differences, consent renewal and bank rows joining their shops. (The receipt-source adapters are done.)
1. Release: `app.json` is at 0.2.0. Build locally with `npx eas-cli build -p android --profile preview` (EAS project linked in `app.json`, build numbers managed remotely), or through the Android APK workflow once Actions runs.
2. Sharing S2 is merged (#54); the owner's two-phone check is open.
3. Later, on the owner's word only: iOS.

## Owner-blocked checks after the adapter conversions
None of these can run without the owner: Enable Banking live (application id and key, then a live session on kompas-p8), the Outlook client id (`config/mail.json` `graph.clientId` is empty), reconnecting Gmail (the stored token must still refresh through the new OAuth module), and the sessions on the phone (stores, bank, backup export and restore, receipt scan, notifications, language switch) on kompas-p8 before the next build.

## Needs a new dev build (sharing S1, Task 11)
`app.json` gained Android intent filters (VIEW and SEND for `application/x-kompas` and `.kompas`) and `app/+native-intent.tsx` / `app/share-open.tsx` handle an opened share file: a new development client is required. Owner-gated live check, not done: install on kompas-p8 and a second phone, send a `.kompas` file by a messenger, open it on the other phone, confirm it applies and that Send changes returns. Result: pending.

## Where the details are
- Specs and plans: `docs/superpowers/specs/`, `docs/superpowers/plans/`.
- Decisions and rulings: `docs/DECISIONS.md`.
- Layer docs: `docs/classifier.md` and `docs/model.md` (on their branches), `docs/typesafe.md`, `docs/stores.md`.
- Performance: the perf suite (`src/hooks/__tests__/hooks.perf.test.ts`, `src/screens/__tests__/lists.perf.test.tsx`,
  seed `src/data/__tests__/perfSeed.ts`); run with `KOMPAS_PERF_REPORT=1` to print the numbers.
