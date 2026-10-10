# Kompas Clarity: one structure, one name per idea, AI on every input (design)

Owner approval, 5 Oct 2026: "go" on the Kompas Clarity Plan, version 6 (https://claude.ai/artifact/8LF8qc6mbeTEbr5JTKXZtU). The approval covers all seven decisions on that page:
1. the bottom bar;
2. no side menu (**reversed by the owner on 10 Oct 2026**: the side menu stays, see section 1, Side menu);
3. the merges;
4. "Can I afford it?" as a main feature;
5. the hidden items;
6. sharing as a core feature;
7. the order.

The page's sources are in `.superpowers/sdd/ia/`: screens-navigation.md, concepts-naming.md, vision-fit.md and market-research.md.

## Intent
The owner's words: "we have most of the app pieces but we need to organise the data and the inputs and outputs much more, fix any missing gaps, combine, more clarity".

The app answers four questions with as little effort as possible:
1. What did I spend, where and on what? (bank transactions plus item-level receipts)
2. What is left this period, after income, fixed costs, instalments due and savings?
3. What is due, and what must I not miss? (payments, appointments, to-dos, with alerts)
4. Can I afford this, and how do I buy it cheaper?

Two cross-cutting features run through every answer:
- **Sharing with a partner.** "Most of the time couples will need to share the data."
- **AI on every input.** Read, name, categorise, place, link and check, so the owner never files anything by hand.

## Success criteria
- Q1 takes 1 tap from Today (Money). Q2 takes 0 taps. Q3 takes 0 taps for the next three items and 1 tap for the full list. "Can I afford it?" takes 1 tap from Today and from the + button.
- One side menu of unique links (owner, 10 Oct 2026). Every screen belongs to exactly one of the five areas, the Inbox, the Assistant or Settings, and every old route redirects to its new home.
- About 17 user-facing ideas, each with one name in EN, NL and AR (the table below), used on every screen, sheet, notification and AI answer. No implementation word appears on a screen: cycle, commitment, candidate, provision, liability, alias, coverage, carrier, CAMT, PSD2 and PEM are allowed only inside the one setup step that needs them, with a plain explanation.
- Every figure opens its explanation in one tap: what it is made of, the period, and links to the parts.
- No confirm step anywhere (auto-record, spec 2026-10-04-auto-record-design.md). Problems show as quiet notes.
- Back always returns to the previous screen (the nav-back lane).

## Sub-projects and order
**Owner, 5 Oct 2026, later:** "just write the design and the plan but don't start any execution; first finish all open points or issues with the latest version, without iOS, and deploy a new preview. Will start the new concepts later."
- C0 and C1 are the open points, requested by the owner before this design. They are executed now, followed by an EAS preview build.
- C2–C12 are written as full plans and are **not executed** until the owner starts them.

Each sub-project gets its own implementation plan in `docs/superpowers/plans/`. Each runs prototype first (AGENTS.md):
- the frames come first, then design-sync, then the app;
- gates: tsc, drift, routes, jest, visual;
- an emulator pass on kompas-p8, then the merge on local gates.

The plan order is the merge order. Independent lanes run in parallel.

| # | Sub-project | Depends on | Notes |
|---|---|---|---|
| C0 | Step 0, running: auto-record receipts and plan, nav-back, health backfill, sharing e2e on two emulators | none | Already approved; finishing now |
| C1 | Auto-record decisions 4, 6 and 7: order email becomes a receipt; contracts merge into fixed costs; outstanding is derived and counted in left to spend | C0 | Spec: 2026-10-04-auto-record-design.md decisions 4, 6, 7 |
| C2 | Prototype redesign: the five areas, header, + button, hubs and names | C0 (prototype merged) | The largest design step; lanes by area |
| C3 | App structure: tab bar, header, + button, hubs, redirects, the side menu rebuilt as unique links, names applied | C2 | |
| C4 | Agenda | C2 | Can run with C3 |
| C5 | Money outputs: period picker, in/out/kept, by shop and product (all categories), receipts list, What changed, explain sheets | C2 | |
| C6 | Plan outputs: left to spend with instalments; Due list (certain and likely); provisions into fixed costs; goals and buffer into Savings; health under Savings | C1, C2 | |
| C7 | Can I afford it? | C6 | |
| C8 | Sharing in the flow | C0 (sharing e2e), C3 | |
| C9 | AI on every input, AI messages, Assistant actions | C3 | Needs an AI key on the phone for live checks |
| C10 | Alerts and status: missing expected payment, fixed-cost price rise, budget 80/95/100 %, sync status, update in place by reference | C1 | |
| C11 | Shopping: whole-basket best shop, open price data, "estimated" labels | C3 | |
| C12 | Clean-up, whole-app review, review build #3 (EAS preview) | all | |

## 1. Structure (C2, C3)

### Bottom bar
The bottom bar has five tabs: **Today · Money · Plan · Agenda · Shopping**.
- The current center Scan tab goes. **Scan** moves into the + menu.
- **The + button** is a floating action button above the bar, bottom-end (right in LTR, left in RTL), on Today, Money, Plan and Agenda. It opens one sheet: Scan a receipt, Cash payment, Appointment, Reminder or to-do, Fixed cost or income, "Can I afford it?".
- Shopping keeps its own add button (an item on the open list) and has no FAB.

Ruling: a FAB rather than a sixth center slot. Five tabs plus a center button do not fit 360 dp with Arabic labels. Cost if wrong: one prototype frame and the TabBar.

### Header
Every area root has the same header:
- the profile icon at start, which opens Settings;
- the area title;
- at end: the **Inbox** bell with its unread dot, and the **Assistant** icon.

Pushed screens have a back header (the nav-back lane's goBack).

### Side menu
**Owner, 10 Oct 2026:** "for the side navbar i think we still need it but as planned be the unique links and not collapsed"; asked which links, the owner chose "only links not elsewhere".
- A menu button at the start of every area root header, before the profile icon. It opens the side menu.
- The menu lists **only destinations that the tab bar and the header do not already reach**. No area roots (Today, Money, Plan, Agenda, Shopping), no Inbox, Assistant or Settings hub. Each destination appears exactly once.
- Groups are plain headings, always open. No collapsing, no chevrons, no badge sums.
- Content, in order:
  - **Money:** Transactions, What changed (until C5 builds the one What changed page, three rows: Leaks, Rising, Compare periods);
  - **Plan:** Income, Fixed costs, Outstanding, Budgets, Savings, Shared, Wishes;
  - **Shopping:** Products, Shops;
  - **Settings:** Sources, Household.
- The row of the current screen is marked (aria-current).
- A later plan that moves, merges or removes a screen the menu links (C5 What changed, C6 Fixed costs and Savings) updates the menu's rows in the prototype and in `src/navigation/features.ts` in the same task; the features test fails on a row that points at a legacy route.

### Areas

**Today** answers "how am I doing now?":
- Left to spend this period and per day, tappable to its explanation;
- spent so far against the same point last period;
- **Coming up**: the next three Agenda items (payments, appointments, to-dos), then "All" opens the Agenda;
- the partner balance when paired ("You owe Sara € 42" / "Sara owes you € 42" / "You're even");
- "Can I afford it?" as a full-width button;
- quiet lines: recorded items, the payday line, the backup and bank status;
- setup steps while setup is incomplete.

**Money** answers "what did I spend, where, on what?":
- a period picker (this period, last period, earlier periods by payday, a custom range) that drives every section;
- In, Out (including fixed costs) and Kept;
- by category, by shop, by product (every category, not only groceries);
- **What changed**: leaks, risers and compare merged into one page with three sections, each row explaining itself;
- **Transactions** (bank and cash), **Receipts** (every source, each with its source label and linked or not linked yet), **Accounts and balance**;
- a filter: Mine · Shared · All (when paired).

**Plan** answers "what is coming and what is left?":
- Left this period explained;
- **Due**: every payment in date order, marked certain or likely, with what is left after each;
- Income;
- Fixed costs (contracts and yearly costs included, C1 and C6);
- Outstanding (pay later and instalments);
- Budgets;
- Savings (goals, buffer, health);
- Shared (with a partner: shared costs, your share, the balance, Settle up);
- **Can I afford it?** and Wishes.

**Agenda** answers "what must I not miss?" (section 4).

**Shopping** answers "how do I buy smarter?":
- shopping lists (shared ones sync live), each with best price and best shop;
- Products (each with its price per shop and the cheapest now);
- Shops.

**Inbox** (header): every alert and notice, with the filters All · Payments · Recorded · Questions. A tap opens the item where it lives. Appointments and to-dos open in the Agenda.

**Assistant** (header): chat and search in one (C9).

**Settings** (profile icon):
- Sources: bank, statement import, shop apps, email, scan; each with connected or not, last update, what it brought and what it could not place;
- Assistant (the merged AI settings);
- Household;
- Notifications;
- Backup;
- Language;
- About;
- Diagnostics.

Removed: Server, Telegram, What-if (folded into "Can I afford it?"), Weekly review (replaced by the weekly look-ahead, C9), and the Nibud profile screen (Nibud remains only as the first budget suggestion).

### Routes
- C3 writes the full old→new route table into its plan.
- Every removed or moved route keeps a redirect (expo-router `Redirect`), so notification payloads, stored alert routes, deep links and the share links keep working. Alert routes stored in the DB are rewritten by a migration only where a redirect is impossible.
- `tools/design-sync/tests/routes.json` lists the new routes and frames.
- The Tabs stay in the expo-router `(tabs)` group with backBehavior history (nav-back lane). The hidden routes map to the tab each one highlights, by area.

## 2. One name per idea (C2, C3)
- New text goes into the prototype in English. NL and AR go at the anchors in `prototype/parts/10-extra-i18n.html`.
- Where a current word already fits, keep it to limit churn.

| Idea | EN | NL | AR | Replaces on screens |
|---|---|---|---|---|
| Bank or cash row | Transaction | Transactie | معاملة | payment, booking |
| Itemised proof | Receipt | Bon | إيصال | purchase, order, pending purchase, online purchase, kassabon |
| Where you buy | Shop | Winkel | متجر | store, merchant |
| What you buy | Product | Product | منتج | item, artikel, line |
| Payday to payday | Period | Periode | الفترة | cycle, month, rhythm |
| Home figure | Left to spend | Vrij te besteden | المتاح للإنفاق | safe to spend, daily budget, daily allowance |
| Regular money in | Income | Inkomen | الدخل | sources, salary, main income |
| Regular money out | Fixed cost | Vaste last | تكلفة ثابتة | commitment, contract, provision, subscription, candidate |
| Money still owed | Outstanding | Openstaand | المستحق | liability, pay later, instalment plan |
| To pay soon | Due | Te betalen | مستحق الدفع | commitment due, calendar event |
| Spending limit | Budget | Budget | ميزانية | Nibud budget, reference |
| Money kept aside | Savings | Sparen | الادخار | goal, buffer, potje, reservering |
| Quick check | Can I afford it? | Kan ik dit betalen? | هل أقدر عليه؟ | Check, what-if |
| Later purchase or plan | Wish | Wens | أمنية | wishlist item, parked |
| Dated thing not to miss | Agenda | Agenda | الأجندة | to-do list, tasks, calendar |
| Everything to act on | Inbox | Inbox | الوارد | alerts, notifications, questions, to confirm, to check, to tidy up |
| The AI | Assistant | Assistent | المساعد | chat, fast sorting, smart assistant, model, Jev |
| You and your partner | Household | Huishouden | الأسرة | group, members |
| Your part of a shared cost | Your share | Jouw deel | حصتك | split, portion |

- Ruling: keep NL "Vrij te besteden" and AR "المتاح للإنفاق" (existing, idiomatic), with EN "Left to spend". Cost if wrong: one dictionary line.
- Ruling: AR "الأسرة" replaces "منزلي" for Household. Cost if wrong: one line.
- Two known bugs are fixed on the way: "Reserveringen" versus "Potjes" (both become Fixed cost / Savings), and the Dutch "beslis nu" inside an English notification.

## 3. Inputs (C3, C9)
- **One rule:** every input is recorded at once, with no confirm step. What could not be placed shows as a short list ("Not linked yet", "No category yet") in Settings → Sources and in Money, never as a gate.
- **Settings → Sources** holds every input. It replaces the Today bank banner's setup role, the separate Settings rows and the Plan empty state's import link.
- **Update in place by reference (C10):** an email order, invoice or appointment carries its order or booking number; a later email with the same number updates the existing receipt, fixed-cost invoice or Agenda item instead of adding another. A store receipt already uses UNIQUE(source, external_id).

## 4. Agenda (C4)
Owner: "no calendar view, just a list with all appointments with date and hour, and notifications/alerts". "There is no place for email appointments and manually added ones; that should have its own page."
- **One list, no calendar view**, grouped by day (Today, Tomorrow, then dates). Each row shows the hour (or "all day"), the title, the place if any, the source ("Email · sender", "Added by hand", "Fixed cost", "Outstanding") and its alert time.
- **Sources:**
  - `tasks` with kind appointment (`starts_at`) and kind action (`due_at`), from mail and manual;
  - fixed costs due (from the cycle engine);
  - outstanding instalments due (liabilities);
  - contract notice dates (C1);
  - yearly costs (calendar_events / provisions after C6).
  Payments show their amount, and tapping one opens its fixed cost or outstanding item.
- **Add, edit, delete** for appointments and reminders (tasks source manual). Fields: title, date, time (optional), place (optional), alert (none, at time, 15 min, 1 h, 1 day before; default 1 h for timed and 9:00 on the day for all-day), and notes. Mail items can be edited (the owner's edit wins over a later mail update) and deleted (remembered by source_ref).
- **Done:** an action can be ticked done. A past appointment greys out and leaves the list after 7 days, and stays findable under "Past".
- **Filters:** All · Appointments · To-dos · Payments.
- **Notifications:** local notifications at the alert time, through the existing alert pipeline and quiet hours. Changing or deleting an item reschedules or cancels its notification.
- The old Todo screen and route become a redirect to the Agenda (filter To-dos).

## 5. Outputs (C5, C6)

**Left to spend** = income this period − fixed costs due − instalments due − set aside (savings contributions, yearly costs) − spent so far. Per day = left ÷ days left.
- Instalments are the change. Today they are not subtracted (vision-fit Q2).
- The explanation sheet shows each term with its parts and links.

**Due list** (Plan → Due; next three on Today, merged with the Agenda):
- fixed costs, instalments, contract notice dates and yearly costs, in date order;
- each marked **certain** (a contract, an instalment, an announced debit, a mail invoice) or **likely** (from history);
- a fixed cost past its contract end date is not predicted;
- each row shows what is left after it.

**Money period picker:**
- It works on every Money section, unlike today's inert Insights arrows (vision-fit).
- "vs last period" deltas are computed, not forced to 0.
- Out includes fixed costs: "what left my account", with fixed and variable shown apart.

**Products for every category:** receipt lines in every category, each product opening its price per shop over time, the cheapest shop now and how often it is bought.

**Receipts list:**
- every receipt with its source label (decision 5), shop, date, total, and linked or "Not linked yet";
- filter by source and by linked state;
- search.

**What changed:**
- three sections on one page: Leaks (with the reason line from engine thresholds), Rising (shops and products), Compare (this vs last period by category);
- each row explains itself and opens its shop, product or category;
- leak rows don't repeat the shop name in their meta line.

**Explain sheet:** a shared component used by Left to spend, Spent, Kept, Due totals, Outstanding and Health.

**Merges (C6):**
- Provisions and calendar events become fixed costs with a quarterly or yearly cadence and a due month. A migration converts each active provision into a commitment (cadence from its interval, due month from its next date) and moves its set-aside into the fixed cost's monthly reserve.
- Goals and buffer become **Savings**: goals with targets, the buffer as the goal flagged is_buffer.
- Health moves under Savings.

## 6. Can I afford it? (C7)
- **Entry points:** a Today button, the + sheet, Plan, and the Assistant ("can I afford a € 350 weekend?").
- **Input:** a free text or a name, an amount, and an optional date ("this Saturday", "in March"); kind product, outing or trip is inferred and not asked.
- **Answer:** yes, not yet or no, with the sum shown: "Left to spend € 480 − this € 120 − due before payday € 150 (rent share, Klarna) = € 210 for 9 days."
  - "Not yet" gives the date it fits ("after payday on the 23rd") and offers "Save as wish" with a reminder when it fits.
  - "No" (it takes the buffer below one month of fixed costs, or left goes below 0) offers a saving plan ("€ 40 a period for 3 periods") as a Savings goal.
  - For a product it adds the cheaper shop when price data knows it.
- **Shared:** a shared purchase counts only your share.
- **Wishes** are the saved "not yet" answers. Each shows when it fits and can be bought (recorded as a planned purchase) or dropped.
- What-if folds in: the scenario ("what if I cancel X") becomes an Assistant question.
- The engine is pure, in `src/engine/afford.ts`, tested on the Left to spend terms and the Due list.

## 7. Sharing in the flow (C8)
**Pairing:**
- offered in setup ("Do you share costs with a partner?") and on the Plan hub;
- joining is by a short code or a link shown as a QR on the other phone; no account, no server;
- Wi-Fi and file carriers as today.

**Shared switch** on a fixed cost, a receipt, a transaction and a shopping list:
- the split is half, by income, or a fixed amount;
- a default share per category can be set once (Settle Up, Zeta pattern).

**Your share counts:** every figure counts only your share of a shared item (left to spend, spent, Due, Can I afford it?). Money's filter is Mine · Shared · All.

**Balance:**
- one line on Today and Plan → Shared ("You owe Sara € 42");
- Settle up logs the payment;
- the creditor marks it settled, or the matching bank credit links automatically (S2 matchSettlements).

**Sync status:** visible on Plan → Shared and Settings → Household ("Synced 5 min ago", or "Waiting for Sara's phone").

**Verification:** the sharing-e2e lane's two-emulator run, then the owner's two real phones. `wifi.enabled` is switched on only after that.

## 8. AI on every input, AI messages, Assistant (C9)

**One pipeline, the same steps for every input** (bank, statement import, shop app, email, scan, manual):
1. read;
2. name the shop (merchant aliases, store identity);
3. name the product (product aliases, in the owner's language);
4. categorise (transaction, receipt line, manual entry);
5. place (fixed cost, income and payday, outstanding, Agenda, receipt);
6. link (receipt ↔ debit, order email ↔ debit, invoice ↔ fixed cost, refund ↔ purchase, settle-up ↔ transfer);
7. check (quiet notes: sum mismatch, double charge, price rise).

Most steps exist today, spread over sync steps. C9 makes manual entries go through the same steps: a typed cash "lunch 14,50" is categorised, and later linked to its card payment.

**Incoming text in the app language (owner, 10 Oct 2026).** Data that arrives in another language (bank descriptions, mail subjects, order and invoice lines, agenda items from mail, receipt lines) shows in the app language. The original is always kept and can be shown.
- **The original is never overwritten.** Received text stays as stored today (`description_raw`, `raw_name`, `raw_json`, the printed line). A translation is a separate layer.
- **One translation store** for every source: original text + kind + language → translated text, with its origin (machine, AI or the owner's edit).
  - Each distinct text is translated once and reused.
  - Product names keep their existing `name_en` / `name_ar`.
- **What is translated:** descriptive text, such as item names, mail subjects, agenda titles, order and invoice lines and the free-text part of a bank description.
- **Never translated:** shop and brand names, people, IBANs, references, amounts and dates.
- **How:**
  1. **Cache** first.
  2. **Google Cloud Translation** (owner's own API key; free tier; no DeepL, owner's choice) for every new text.
  3. **Quality check.** Free rules flag a result when the output equals the input, codes, all-caps abbreviations or units remain, or the text is very short. The small sorting model (Jev) judges borderline cases.
  4. **AI polish** only for flagged results. The configured model gets the original, the machine result and context (shop, category) and returns a clear, meaningful name instead of a word-by-word one.
  5. **Saved** with its origin.
  - Runs as a step of the one pipeline (step 3, "name"), batched.
  - When the app language changes, the new language is translated lazily.
  - **Privacy:** only the short text is sent, never amounts, IBANs, mail bodies or personal names. With no key set, nothing is sent and the original shows.
  - The existing small word list (`trName`) remains only as the offline fallback.
- **Display (owner's choice "a"):**
  - The app language by default, with the original small underneath on detail screens (transaction, receipt, agenda item).
  - A per-item "Original" toggle shows exactly what was received, the whole content.
  - A setting under Settings → Language: "Incoming text: In my language / As received".
  - Search matches both the translation and the original.
- **Corrections:** an edited translation is stored as the owner's own version and wins from then on. "Restore" returns to the automatic one. The original never changes.
- **Sharing:** only originals travel between phones; each phone translates into its own language.
- Prototype first: the "Original" toggle and the original line on tx-detail, receipt-detail and an agenda item, plus the Language setting row.

**Learning:** every correction (category, shop, product, place, link) is stored as a rule (merchant_rules, aliases, corrections) and applied to future inputs ("remember this shop"). Deletes are already remembered.

**AI messages** (Inbox lines that open what they mention):
- **Weekly look-ahead**, Monday 8:00: the week's payments, appointments and to-dos, and what is left after them.
- **Payday summary**, the day the salary books: the period that ended (in, out, kept; the top shops and products; what changed with the products behind it; saved), then the new period's plan.
- **Savings hints**, at most one a week: from the owner's own receipts and prices ("coffee 6× at AH € 4,79; Lidl € 3,99") and contract end dates.
- Without an AI key, the look-ahead and the payday summary are built from the engine's numbers with fixed sentences, and hints come only from price data.

**Assistant:**
- chat and search in one, answering in the app language with links into the screens;
- it can act **after the owner confirms**: recategorise, rename a shop, split, make a rule, add an Agenda item, save a wish;
- it never acts silently and never moves money.

**Privacy:** Settings → Assistant states, per feature, what stays on the phone and what is sent to the AI provider (only the minimal fields, no mail bodies or raw receipt text unless that feature needs them, as today). It is shown again on first use of each feature.

## 9. Alerts and status (C10)
- **Missing expected payment:** a certain or likely fixed cost not seen 5 days after its due day asks once ("Netflix did not come through. Cancelled?" with Yes, end it / No, wait).
- **Price rise on a fixed cost:** the new debit is more than 3 % and at least € 1 above the recorded amount. One alert, plus "Update amount".
- **Budget alerts** at 80, 95 and 100 % of a category budget, once per period each.
- **Sync status:** Today shows the last bank update when it is older than 24 h, the bank consent end date within 14 days, and a one-tap reconnect. Sources shows the same per source.
- **Update in place by reference:** section 3.

## 10. Shopping (C11)
- **Best shop for the whole basket:** total per shop, plus "split over 2 shops saves € X".
- **Open price data:** Checkjebon's MIT-licensed data and matching approach (exact, then fuzzy). A missing price is estimated and labelled "estimated".
- Lidl prices come from the owner's own Lidl Plus receipts, said plainly.
- Product → its cheapest shop feeds the list and "Can I afford it?".

## Security and privacy (all sub-projects)
- Never log passwords, tokens, cookies, header values, receipt raw text or mail bodies.
- The TypeSafe key never leaves the phone. Storage key strings for secrets stay byte-identical.
- Sharing pairing codes are single-use and short-lived. A QR code carries no secret beyond the existing pairing payload.
- The Assistant's actions run through the same repo functions as the screens (authorization is the phone owner; no new write paths).

## Testing
- Jest for every engine and repo change. A test is written first and seen failing; the orchestrator mutation-checks every lane.
- Visual references for every new or changed frame in EN, NL and AR.
- The back-nav Playwright spec is extended to the new routes and redirects.
- Emulator pass on kompas-p8 per sub-project.

## Out of scope
- iOS.
- A server or account system.
- Moving money or switching contracts on the owner's behalf.
- A calendar grid view.
