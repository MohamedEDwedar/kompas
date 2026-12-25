# Kompas — work status and handoff

Last updated: 25 Dec 2026 (Kompas Clarity: C0 to C5, C10, the refund task and the known problems are in main; C6 is built on `clarity-c6`). This file records where every piece of work stands so it can be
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
  - Backlog (small): Category and Bank detail render an empty page for an unknown id.
- **C5, Money: merged** (#65, #66). Money has one period picker, In / Out / Kept that reconcile with the bank, By category / By shop / By product, Receipts, What changed (Leaks, Rising, Compare and the summary), a product's price per shop, and one "How is this calculated?" sheet. The old Leaks, Movers and Compare pages redirect to What changed. No migration. Rulings: `docs/DECISIONS.md`, 24 Dec 2026.
- **C10, alerts and status: merged** (#65, #67). Budget alerts at 80, 95 and 100 %, a fixed cost that did not come through, a price rise, sync status and bank consent with a one-tap Reconnect; order, invoice, refund and appointment mails update what they are about. Migrations 0043 and 0044. `src/integrations/mail/__tests__/sequences.test.ts` runs every short sequence of appointment mails; `KOMPAS_SEQUENCES=2` reads all of two mails. Rulings: `docs/DECISIONS.md`, 24 Dec 2026.
  - Open for C5 and C10: the pass by hand on kompas-p8. "Android smoke" on GitHub (`tools/emulator-smoke`) opens their pages with demo data, not with the owner's accounts.
  - **"Which row a receipt or refund lands on": merged** (#70). A new debit that an order took by its amount never got a shop or a category, so Today and the budgets missed it. No migration; a one-time repair at the first sync. Rulings: `docs/DECISIONS.md`, 24 Dec 2026. Left: without its mails (the mailbox is disconnected) that repair has only the day to go by, so two equal orders of one day lose one debt.
  - **Known problems, part one: merged** (#71). Which order a pay-later payment paid, typed balances and refunds, edited debts, cancelled orders that were paid at once, two equal orders, a period of 0 days with a payday on day 1 to 3 (which could hang the app), the due day and payday around a month's end, and three display faults on Android. Two one-time repairs (`recurring.day.v1`, `liabilities.derived.v2`). Rulings: `docs/DECISIONS.md`, 25 Dec 2026.
- **C6, Plan: built on `clarity-c6`, not merged.** Plan has Left to spend and Due (every payment of the next 60 days, certain or likely, and what is left after each); yearly and quarterly costs are fixed costs with a month and an amount set aside; Savings holds the Buffer, the goals and Health; Today has Coming up; Left to spend, Due, Outstanding and Health each explain themselves. The pages Yearly fixed costs, Goals and Health are gone, their addresses redirect. Migration 0045. Rulings: `docs/DECISIONS.md`, 25 Dec 2026. The ledger with every ruling is `.superpowers/sdd/2026-10-05-clarity-C6-plan-outputs/progress.md` (git-ignored).
  - **The owner must be told with the release:** quarterly and yearly bills lower Left to spend a little every period; in the first year a bill still counts in its own period for what was not set aside yet, so Left to spend does not jump up on the day of the update; a detected quarterly bill counts for the first time, also one that stopped long ago (it says "not seen for N periods": delete it when it is over); an old yearly cost of the kind "income" is on Income now and needs its month and day once, or can be deleted when the real one is listed there; one bill may stand twice under Yearly and quarterly under two names: delete one; Due calls a payment certain only for a contract, an instalment or a cost the owner entered or edited, not after an invoice by mail as the plan said; and only when the phone shares costs and comes from build 59: the balance with the partner can rise at the first sync by the past bills of a shared quarterly cost that had no month (the money is right, no text says why).
  - **For C8 (sharing), all rare and temporary:** 0045 filled the month of a detected quarterly cost, and corrected that of a yearly one, but not that of its split, so one that was already shared does not enter the balance until it is saved again (`syncCommitmentSplit`). A shared due day or month that is moved in its own period doubles the partner's reserve once. After sharing stops, or a shared cost gets another frequency, Agenda and Due follow only when the period ends. A shared cost comes off "Left after" as your share, whoever pays it. A shared yearly cost shows no month in the list; the list shows your part of what is set aside, the cost's page the whole.
  - **For known problems, part two, first of all (before C7 merges):** the rent of payday that is debited the day before stays "still to pay" on Today and in Fixed costs, and raises "Rent is at risk" a week before the salary, every period: `loadCycleInputs` counts a debit by period, Due and the alerts by its window (`paidWindow.ts`). "Left after" in Due does not take off the savings Kompas itself asks to move: every row is a month's savings too high after this period's transfer, two after the next (proposal: what is still to be moved this period, and the amount again at each later payday). An instalment without an order (a credit card, a loan) is not followed as orders are: debited a day early it is listed and taken off again, debited late it is missing for those days (`agendaPayments.ts`).
  - **For known problems, part two, from the last review of C6:** the budget proposal takes the one-off part of a bill into its gap (`loadPlanInputs`): in the period of the insurance it proposes cuts for money that is needed once; it should leave `unreservedCents` out, "what if" should keep it. An amount that is raised in a cost's first year counts as if the new share had been set aside from the start: € 200 a year corrected to € 600 in the tenth period leaves € 100 to count where € 400 is missing. A shared cost that reaches a partner's phone after its update, when that phone had no shared cost yet, has no day of the update (0045 writes `reserve.since` only when a split exists); if the split is older, too much counts as set aside.
  - **For known problems, part two:** a refund that a mail ties to one debit should be filed under that debit's category instead of Refund (it changes past periods in Money); until then a purchase that was refunded in full still counts in its category's budget. Arabic needs another separator than " · " before a number ("Next instalment · 5 Oct · € 103", "Fixed costs · € 1.830"). The morning notice ("€ 35 today") is written for seven days ahead and never replaced, so it can be up to a week old. A period with two due days of one monthly bill (30 Oct to 30 Nov, rent on the 31st) counts it once in Left to spend: `dueDate` returns the first day only, proposal: all days, as `occurrencesBetween` does. Money's "Bank and cash" becomes "Your bank accounts" (cash payments are listed nowhere). A not-found page for Category and Bank.
  - **Accepted:** the periods a cost has been set aside in are counted on the payday itself; when the update, or the cost, falls in the three days a salary may come early, a bill's own period in the first year counts one set-aside too little. A cost without a month never falls due, so its first-year part counts nowhere. An estimate the owner makes quarterly gets no notice (only yearly ones have the 30 days' one). The last monthly bill of an ended contract, debited a few days late across payday, counts in both periods, once in a cost's life; Left to spend is then too low. A salary more than three days early, or an early second income, counts twice in "Left after" until its day. A learned instalment (no table) that is paid early stays in Due until its day, and "next instalment" on Outstanding ignores an early payment. Bills that passed without a debit lower "Left after" without being named. A monthly cost whose day has passed says "expected 2 Sep" until its debit or the next period. The rows of Yearly and quarterly are whole euros and can add up to a euro or two beside the heading. A quarterly cost's page names the month it is due in next, its sheet the stored one.
  - **For developers:** a development or emulator database that ran an earlier 0045 of the branch clarity-c6 has no `reserve_since` and fails on it: remove the app's data. No phone has it.
  - **Small, older:** the demo's contract detail differs 14 % from its frame (older demo data); a `ListRow` that grows past its height is 1 px short (`ownsSeparator` is the exact way); the Fixed costs queries have no day in their key, so a page left open over midnight keeps yesterday's status; a cost without a due day is read, and saved, as day 1. Seen on the emulator at Android's largest text (200 %): "Agenda" and "Shopping" in the tab bar break inside the word, and the filter chips (36 px, fixed) only just hold their word. In Arabic the tails of ح and ع are cut off by a pixel or two in some lines, and a shortened Latin name loses a few pixels at its end.
- **C7–C9, C11, C12: not merged.** Order: C7, known problems part two, C8, C9 with the translation of incoming text, C11, C12.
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
- **A joint account (C8), stopped on 26 Dec 2026, no page yet.** Where it stands and what comes first: `docs/superpowers/handoffs/2026-12-26-joint-account.md`. An account can be marked (`repos/joint.ts`), and nothing paid from it or put on it makes or settles a debt; the plan keeps its costs and incomes apart; the sums of what each puts in and of its own forecast are there. Before a page may offer the mark:
  - Left to spend still counts the payments from it, and the pages still list them under Mine.
  - After the mark, and after it goes off, the detector has to look at all rows once (`detectRecurringCandidates` without ids): what the joint account pays beside the owner's own accounts is free then, and a sync looks at new rows only.
  - Another phone does not know that the account is marked here; it can still share a payment from it.
  - The page has to ask whether there is one (`askJoint`, `noJoint`), and after each sync, import and opened file what `beforeJoint` finds, not only once: `takeBackBefore` or `leaveBefore` answers it (`sharing/joint.ts`). When the mark goes off on a later day than it was set: "Was it never a joint account?" (`setJoint`, `never`).
- Known and accepted (C8, a joint account), all too low and never too high: a small first amount to try the account makes the whole agreed amount count in that month. Less than what a month still misses, more than seven days before its due day, counts on its day and again in the month it is for: two halves that both come early, 800 of 900, or the half that a whole amount has left after it filled the month before.
- Known (C8, a joint account): when the owner takes back a bill that the joint account paid, the partner's closed period shows that part again, as any end of a shared cost that comes late does; no figure of now changes. An account that is marked again long after it stopped being joint takes the months in between with it: they were the owner's alone, and the question about what was shared before the mark asks about shared payments only.
- Known and not built (C8, review of 25 Dec 2026):
  - "Reset everything" in a household ends no shared cost: the partner goes on paying a share. It has to go through Leave household first (with its text in C8's Tasks 10 and 12).
  - A shared cost whose fixed cost an earlier version deleted with "Reset plan" stays shared. No repair: nobody shares yet.
  - When the partner finishes a shared list, your Private items on it are not on the next one (nothing leaks).
  - Pruned history leaves dead row ids in `share_settlements` (harmless: ids are never used twice).
  - A pay-later order refunded in part before "Reset transactions" is not found again after the import: its row has the lower amount.
  - A settle-up in cash: the debtor's cash withdrawal counts as spending next to their share. Too low for them, never too high.
- Known and accepted (C8, second review of 25 Dec 2026). The total is right or too low, except where it says so; what "moves" lands in another period:
  - Moves: an instalment that is paid early comes at your share on its due day, not on the day it was paid. Two refunds of the same amount for one purchase both take the day of the first credit. A shared payment of a fixed cost on the edge of a payday comes off another period than its bill.
  - A refund as a gift card has no credit: what the partner no longer owes becomes yours 31 days after the mail, without a word about it.
  - The refund of a shared purchase stands under Mine in Money, the purchase under Shared. They add up; nothing says why.
  - A shared cost that ends in a period that has closed changes the balance, not the partner's closed Left to spend: too low there. "Share it again" for a bill of a period that has closed: the partner's part of it is in the balance and in no Left to spend of theirs, so that is too high by it, once.
  - With a budget on a category of fixed costs, the bars of its page count a shared bill in full, Money's row your share of it.
  - The monthly summary names categories at your share, and products and subcategories at their whole amount.
  - A yearly cost that is shared halfway its first year: what you set aside for it before stays counted whole.
  - Fixed costs, a payment that was shared by itself: the summary counts your part as paid, the row shows the whole amount.
  - After "Reset transactions" a settle-up whose credit belongs to an income that was kept with "Keep" stays without its row. Nothing counts twice.
  - A transfer of exactly what you owe to somebody else can be taken for your payment when you paid the partner in cash and their account is not known. With three members, a settle-up in cash of the same amount within three days can take another member's credit. Both can be corrected on the row's page.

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
