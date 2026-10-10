# Kompas Clarity C3: app structure (tab bar, header, + button, hubs, Settings regrouping, redirects, names) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the five-area app from the C2 prototype: a five-tab bar with Today, Money, Plan, Agenda and Shopping, one header on every area root, a floating + button with its sheets, a hub per area, Settings regrouped around Sources, a redirect for every moved or removed route, the one-name-per-idea words on every screen, the side menu rebuilt as unique links (owner, 10 Oct 2026), and no Server, Telegram, What-if, Weekly review or Nibud profile screen.

**Architecture:** The route table is data (`src/navigation/legacyRoutes.json`); a generator writes one `Redirect` stub per old route into `app/(legacy)/`, so notification payloads, stored alert routes, deep links and share links keep working, and a completeness test proves that the app's real routes, the table and the logical-parent map agree. Files move with `git mv`, then a codemod rewrites route literals through the same table. The header is one component (`AreaHeader`) used by `TabScreen`; the + button is one component (`PlusFab`) mounted beside the tabs. Names are enforced by tests that scan every string the app can show against the same ban list C2's audit uses.

**Tech Stack:** Expo SDK 57, React Native 0.86, expo-router (Tabs inside a `(tabs)` group, `Redirect`), zustand overlay store, drizzle + expo-sqlite, Jest (jest-expo), Playwright for the web gate, Node 20 scripts in `tools/clarity/`.

**Spec:** `docs/superpowers/specs/2026-10-05-clarity-design.md` sections 1 (Structure, Routes), 2 (One name per idea), 3 (Inputs: Settings → Sources) and "Testing". Prototype source of truth: the C2 frames (`design/screens.json`). Plan C2: `docs/superpowers/plans/2026-10-05-clarity-C2-prototype-structure.md` (its frame inventory is this plan's screen list).

## Preconditions

- C0, C1 and C2 are on branch `clarity-c23` (C2's commits are there; Ruling R1 of C2: C2 and C3 merge to main as one train). Check from the repo root:
  ```bash
  git branch --show-current
  test -f tools/clarity/audit.mjs && node tools/clarity/audit.mjs structure && echo C2-OK
  test ! -f "app/(tabs)/plan/confirm.tsx" && test ! -f "app/(tabs)/scan/review/[id].tsx" && echo C0-OK
  test ! -f "app/(tabs)/plan/contracts.tsx" && echo C1-OK
  ls src/navigation/goBack.ts && echo NAVBACK-OK
  ```
  Expected: `clarity-c23`, then `structure: clean` and `C2-OK`, `C0-OK`, `C1-OK`, `NAVBACK-OK`. Anything else: stop and report.
- `design/screens.json` lists the C2 frames (`money`, `agenda`, `shopping`, `settings-sources`, `settings-mail-senders`) and `tools/clarity/renames.json` exists.
- Run `npx jest --clearCache` once before the first jest run of the day (Jest caches `.sql`).

## Rulings

- **R1. Ruling: redirects are generated stub files, one per old route, not a catch-all** — a root `[...catch-all]` route is not guaranteed to win against a nested `(tabs)` stack for an unmatched path, and a stub per route is the literal "a `Redirect` for every moved or removed route" of the spec; `tools/clarity/gen-legacy-stubs.mjs` writes them from the JSON table and a test keeps them in sync — cost if wrong: delete `app/(legacy)` and add one catch-all file.
- **R2. Ruling: a route moves under its area's path; a leaf keeps its name unless a name of the table forces a change.** Moves: `/insights/*` to `/money/*` (Health to `/plan/health`, Groceries to `/shopping/products`), `/transactions`, `/purchases`, `/receipts` into `/money/*`, `/stores` to `/shopping/shops`, `/lists` to `/shopping`, `/chat` to `/assistant`, `/todo` to `/agenda`, `/settings/{banks,import,receipts,mail}` under `/settings/sources`, `/settings/ai` to `/settings/assistant`, `/settings/sharing` to `/settings/household`, `/settings/sharing/split` to `/plan/shared`. `/plan/*` leaves, `/inbox`, `/scan`, `/settings/{backup,notifications,language,about,diagnostics,reset}` stay. — Why: fewest redirects, tab highlight follows the first path segment — cost if wrong: table rows.
- **R3. Ruling: the product screens live at `/shopping/products/...`** (C2 R7); Money's "by product" links into them; C5's new product page at `/money/product/<key>` is separate. — Cost if wrong: three table rows.
- **R4. Ruling: `/todo` redirects to `/agenda?filter=todos`; the Agenda tab root renders the existing To-do screen until C4 replaces its component.** C4's "modify `app/(tabs)/todo.tsx` to a redirect" is therefore already done here: `app/(tabs)/todo.tsx` does not exist after Task 2, and `app/(legacy)/todo.tsx` is the redirect. C4 creates `agenda/past.tsx` and replaces the component of `agenda/index.tsx`. — Cost if wrong: none.
- **R5. Ruling: `/insights/{leaks,movers,compare}` redirect to `/money/leaks`, `/money/rising`, `/money/compare` here; C5 re-points those three rows (and the three new paths) to its `/money/changed`.** — Cost if wrong: six rows.
- **R6. Ruling: no database migration for alert routes.** Every stored route (`alerts.route`, notification payloads, the demo `alertCopy` links) is redirectable by the table, and `resolveLegacy` also rewrites a route before a notification tap or an Inbox row pushes it (no flash). The spec's "migration only where a redirect is impossible" finds no such route. — Cost if wrong: one migration.
- **R7. Ruling: Settings, Inbox and Assistant keep a back header whose label is "Back"; only the five area roots get the area header.** Back from them is `goBack` (the nav-back lane). — Cost if wrong: labels.
- **R8. Ruling: the + sheet rows "Appointment" and "Reminder or to-do" both open the existing "New to-do" sheet; "Fixed cost or income" opens `plus-plan`, whose rows open the existing `candidate` and `income` sheets over the current screen.** C4 re-points the first two. — Cost if wrong: one `openSheet` each.
- **R9. Ruling: the Nibud profile sheet, its overlay id, `useSaveNibudProfile` and the Budgets entry point go; `src/data/repos/nibudProfile.ts` stays with its single/2000-2750 default** (the first budget suggestion keeps using it). — Cost if wrong: couples see single reference amounts until a later task derives the household from the Household members.
- **R10. Ruling: the `weekly_review` alert kind stays in the `AlertKind` union and the notification kind map (stored rows and settings reference it); its rule returns `[]` and the screen, route, hook, engine and Today card go.** — Cost if wrong: one rule.
- **R11. Ruling: What-if's screen, route, hooks and demo data go; `src/engine/whatIf.ts` and the chat read tool stay until C7 and C9 fold the scenario into the Assistant.** — Cost if wrong: dead engine code until then.
- **R12. Ruling: screen component files keep their names** (`Insights.tsx`, `Todo.tsx`, `Lists.tsx`, `Stores.tsx`, `Chat.tsx`); C12's clean-up renames them. Their `testID`s follow the prototype ids (`screen-money`, `screen-agenda`, `screen-shopping`). — Why: C4 and C5 name these files in their plans — cost if wrong: renames later.
- **R13. Ruling: the Inbox filter of a row is computed from its kind: Questions are the five question kinds (`paylater_question`, `payment_method_question`, `invoice_match_question`, `refund_match_question`, `wish_match_question`), Payments are the nine kinds of C2 R16, everything else is Recorded.** Equal to C2's prototype rule (a row with answer buttons is a question), but stable after the row is answered. — Cost if wrong: two `Set`s.
- **R14. Ruling: the Plan hub rows "Shared" and "Health" show their value only in demo (the prototype's text); outside demo they show none until C8 and C6 give them data.** — Cost if wrong: a value line.
- **R15. Ruling: the names are enforced by tests, not an id codemod.** A new case in `src/i18n/__tests__/idLiterals.test.ts` checks every id the app passes to `t()` against `tools/clarity/names-ban.json` in EN, NL and AR; `src/__tests__/names.test.ts` scans the sentence builders. A failing id is fixed to the id of the new English string in `design/strings.json`. — Cost if wrong: none; a codemod would have mis-mapped ambiguous keys such as `check` and `alerts`.
- **R16. Ruling: the Settings → Sources rows show the same value strings the old hub rows showed (banks, receipts, mail) plus a "No category yet" count; "last update" and "what it brought" lines beyond those wait for C9/C10, which own the data.** — Cost if wrong: a line per row.

## Global Constraints

- Prototype first: every screen change matches the C2 frame in `design/reference/<lang>/<id>.png`; `routes.json` entries go `done` only when the frame renders with `?demo=1`, switches language with `?lang=` and matches its reference (AGENTS.md section 4).
- No hex or rgb literals outside `theme/` and `design/`. No inline user-facing text: strings come from `i18n/<lang>.json` by id; composed sentences go through `src/i18n/compose.ts` (`tr()` rules from the prototype's `RULES`). Never edit `theme/`, `i18n/`, `design/` by hand.
- A route string is written once: static routes in `src/navigation/routes.ts`; dynamic ones as template literals that start with a `ROUTES`-listed prefix. A route that is not in `APP_ROUTES` is a bug (the completeness test).
- Arabic mirrors: use logical style props (`start`, `end`, `marginStart`, `marginEnd`); the + button sits at `end`.
- Performance (AGENTS.md section 7): a tab switch or sheet shows within 100 ms; nothing new runs before first paint; any new read is one indexed statement and gets a perf pin in `src/hooks/__tests__/hooks.perf.test.ts`; query keys come from `src/hooks/queryKeys.ts`.
- Security: never log tokens, cookies, header values, receipt raw text or mail bodies; storage key strings for secrets stay byte-identical (this plan touches none).
- Each commit: `npx tsc --noEmit` and the touched jest files green, trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. The full gate is Task 18.

## The complete route table

Built from `app/` (after C0 and C1) and `HIDDEN_ROUTES` in `src/components/TabBar.tsx`. "File" is the action on the route file. Every row of "Redirect" is a row of `src/navigation/legacyRoutes.json` (Task 1) and an `app/(legacy)/` stub.

**HIDDEN_ROUTES today (8) and after:**

| Old key (tab it highlighted) | After |
|---|---|
| `inbox` (Today) | stays `inbox` (Today) |
| `todo` (Today) | removed: Agenda is a tab, `/todo` redirects |
| `chat` (Today) | renamed `assistant` (Today) |
| `receipts/[id]` (Transactions) | removed: `/money/receipts/[id]` lives in the Money stack |
| `purchases/[id]` (Transactions) | removed: `/money/purchases/[id]` lives in the Money stack |
| `settings` (Today) | stays `settings` (Today) |
| `stores` (Today) | removed: `/shopping/shops` lives in the Shopping stack |
| `lists` (Today) | removed: `/shopping` is the tab |
| (the old `scan` tab with the bar hidden) | `scan`, now hidden like the others (Today), bar hidden |

New `HIDDEN_ROUTES`: `inbox`, `assistant`, `settings`, `scan`, all highlighting `index`. New tabs, in order: `index`, `money`, `plan`, `agenda`, `shopping`.

**Routes:**

| Old route | File (old to new) | New route | Redirect |
|---|---|---|---|
| `/` | `(tabs)/index.tsx` kept | `/` | no |
| `/transactions` | `transactions/index.tsx` to `money/transactions/index.tsx` | `/money/transactions` | yes |
| `/transactions/[id]` | `transactions/[id].tsx` to `money/transactions/[id].tsx` | `/money/transactions/[id]` | yes |
| `/purchases/[id]` | `purchases/[id].tsx` to `money/purchases/[id].tsx` | `/money/purchases/[id]` | yes |
| `/receipts/[id]` | `receipts/[id].tsx` to `money/receipts/[id].tsx` | `/money/receipts/[id]` | yes |
| `/scan` | `scan/index.tsx`, `scan/_layout.tsx` kept | `/scan` | no |
| `/scan/review/[id]` (removed by C0) | none | `/money/receipts/[id]` | yes |
| `/insights` | `insights/index.tsx` to `money/index.tsx` | `/money` | yes |
| `/insights/category/[id]` | to `money/category/[id].tsx` | `/money/category/[id]` | yes |
| `/insights/leaks` | to `money/leaks.tsx` | `/money/leaks` | yes |
| `/insights/movers` | to `money/rising.tsx` | `/money/rising` | yes |
| `/insights/compare` | to `money/compare.tsx` | `/money/compare` | yes |
| `/insights/health` | to `plan/health.tsx` | `/plan/health` | yes |
| `/insights/groceries` | `insights/groceries.tsx` to `shopping/products/index.tsx` | `/shopping/products` | yes |
| `/insights/groceries/[sub]` | to `shopping/products/[sub]/index.tsx` | `/shopping/products/[sub]` | yes |
| `/insights/groceries/[sub]/[product]` | to `shopping/products/[sub]/[product].tsx` | `/shopping/products/[sub]/[product]` | yes |
| (`insights/_layout.tsx`) | deleted | none | none |
| `/plan` | kept | `/plan` | no |
| `/plan/income`, `/plan/fixed`, `/plan/fixed/[id]`, `/plan/provisions`, `/plan/goals`, `/plan/budgets`, `/plan/proposal`, `/plan/wishlist`, `/plan/outstanding` | kept | same | no |
| `/plan/confirm` (removed by C0) | none | `/plan` | yes |
| `/plan/contracts` (removed by C1) | none | `/plan/fixed` | yes |
| `/plan/what-if` | `plan/what-if.tsx` deleted | `/plan` | yes |
| `/review` | `app/review.tsx` deleted | `/` | yes |
| `/todo` | `todo.tsx` to `agenda/index.tsx` | `/agenda?filter=todos` | yes |
| `/chat` | `chat.tsx` to `assistant.tsx` | `/assistant` | yes |
| `/inbox` | `inbox/index.tsx`, `inbox/_layout.tsx` kept | `/inbox` | no |
| `/inbox/senders` | `inbox/senders.tsx` to `settings/sources/email/senders.tsx` | `/settings/sources/email/senders` | yes |
| `/stores` | `stores/index.tsx` to `shopping/shops/index.tsx` | `/shopping/shops` | yes |
| `/stores/[key]` | `stores/[key].tsx` to `shopping/shops/[key].tsx` | `/shopping/shops/[key]` | yes |
| `/lists` | `lists/index.tsx` to `shopping/index.tsx` | `/shopping` | yes |
| `/lists/[id]` | `lists/[id].tsx` to `shopping/lists/[id].tsx` | `/shopping/lists/[id]` | yes |
| `/settings` | kept | `/settings` | no |
| `/settings/server` | deleted | `/settings` | yes |
| `/settings/telegram` | deleted | `/settings` | yes |
| `/settings/banks` | `banks.tsx` to `sources/banks/index.tsx` | `/settings/sources/banks` | yes |
| `/settings/banks/add` | to `sources/banks/add.tsx` | `/settings/sources/banks/add` | yes |
| `/settings/banks/[id]` | to `sources/banks/[id].tsx` | `/settings/sources/banks/[id]` | yes |
| `/settings/receipts` | `receipts.tsx` to `sources/shops/index.tsx` | `/settings/sources/shops` | yes |
| `/settings/receipts/login/[source]` | to `sources/shops/login/[source].tsx` | `/settings/sources/shops/login/[source]` | yes |
| `/settings/mail` | `mail.tsx` to `sources/email/index.tsx` | `/settings/sources/email` | yes |
| `/settings/import` | `import.tsx` to `sources/import/index.tsx` | `/settings/sources/import` | yes |
| `/settings/import/[bank]` | to `sources/import/[bank].tsx` | `/settings/sources/import/[bank]` | yes |
| (new) | `settings/sources/index.tsx` | `/settings/sources` | none |
| `/settings/ai` | `ai.tsx` to `assistant.tsx` | `/settings/assistant` | yes |
| `/settings/sharing` | `sharing/index.tsx` to `household/index.tsx` | `/settings/household` | yes |
| `/settings/sharing/invite`, `/join`, `/confirm` | to `household/invite.tsx`, `join.tsx`, `confirm.tsx` | `/settings/household/invite`, `/join`, `/confirm` | yes |
| `/settings/sharing/split` | `sharing/split.tsx` to `plan/shared.tsx` | `/plan/shared` | yes |
| `/settings/backup`, `/notifications`, `/language`, `/about`, `/diagnostics`, `/diagnostics/log`, `/reset` | kept | same | no |
| `/bank/callback` | `app/bank/callback.tsx` kept; replaces to `/settings/sources/banks` | same | no (external contract `kompas://bank/callback`) |
| `/auth/mail-callback` | kept; `Redirect` to `/settings/sources/email` | same | no (external) |
| `/auth/share-callback` | kept; `Redirect` to `/settings/household` (was `/settings`) | same | no (external) |
| `/share-open`, `+native-intent` | kept | same | no (external) |
| new | `money/index.tsx`, `agenda/index.tsx`, `shopping/index.tsx`, `assistant.tsx`, `settings/sources/index.tsx`, three stack layouts | `/money`, `/agenda`, `/shopping`, `/assistant`, `/settings/sources` | none |

**Alert kinds and their stored routes** (every one resolves through the table; the rule files emit the new routes after Task 3): `daily_allowance`, `stale_data` `/`; `commitment_*` `/plan/fixed/[id]`; `payday_save`, `savings_not_moved` `/plan/goals`; `income_missing` `/plan/income`; `pace_warn`, `over_budget` `/insights/category/[k]` to `/money/category/[k]`; `leak_summary` `/insights/leaks` to `/money/leaks`; `new_recurring` `/plan/confirm` to `/plan`; `unusual_transaction`, `large_transaction` `/transactions/[id]` to `/money/transactions/[id]`; `wish_decide` `/plan/wishlist`; `weekly_review` `/review` to `/`; `contract_expiring` `/plan/contracts` to `/plan/fixed`; `liability_due` `/plan/outstanding`; `calendar_upcoming` `/plan/provisions`; `bank_session_expiring` `/settings/banks/[id]` to `/settings/sources/banks/[id]`; `receipt_needs_review` `/scan/review/[id]` to `/money/receipts/[id]`; `receipt_source_failing` `/settings/receipts` to `/settings/sources/shops`; `cycle_summary` `/insights/compare` to `/money/compare`; `mail_account_expired` `/settings/mail` to `/settings/sources/email`; task alerts `/todo` to `/agenda?filter=todos`; `purchase_pending_stale` `/purchases/[id]` to `/money/purchases/[id]`; `commitment_amount_changed` `/plan/fixed`.

## Parallel lanes and merge order

| Lane | Tasks | Files owned | Can start |
|---|---|---|---|
| R, routes | 1, then 2, 3 | `src/navigation/**`, `app/**`, `tools/clarity/gen-legacy-stubs.mjs`, `rewrite-routes.mjs`, route literals everywhere | now |
| H, header and + | 4, 5, 6 | `src/components/{AreaHeader,PlusFab,TabScreen,TabBar,ScreenHeader,OverlayHost}.tsx`, `sheets/Plus.tsx`, `state/overlay.ts`, the side menu rebuild (`NavDrawer`, `features.ts`) | after 2 |
| A, Today and Plan | 7, 9 | `Today.tsx`, `useToday.ts`, `Plan.tsx`, `usePlan.ts`, Plan screens | after 3 and 4 |
| B, Money and Shopping | 8, 10 | `Insights.tsx`, `Transactions.tsx`, `Lists.tsx`, `Stores.tsx`, product screens | after 3 and 4 |
| C, Agenda, Settings, Inbox | 11, 12, 13 | `Todo.tsx`, `screens/settings/**`, `Inbox.tsx`, `hooks/settings/**` | after 3 and 4 |
| D, removals | 14 | the weekly review, What-if, Server, Telegram, Nibud profile files | after 7, 9, 12 |
| N, names and gates | 15, 16, 17, 18 | tests, `routes.json`, Playwright specs | after all lanes |

Tasks 1 to 3 are serial (everything else needs the new paths). Tasks 4, 5, 6 are serial in lane H (they edit the same components). Lanes A, B, C run in parallel worktrees after Tasks 3 and 4 merge; they edit disjoint screens and hooks. Shared files: `src/hooks/queryKeys.ts` (a lane adds a key only if it adds a read) and `i18n/*.json` (regenerated, never merged by hand: after a merge run `node tools/design-sync/gen-strings.mjs`).

## Review Focus

1. **An old link, notification or stored alert route.** Expected: every old route of the table lands on its new screen with `?state=`, `?demo=`, `?lang=` and an ID such as `albert%20heijn` intact, and no redirect loops. Pinned in Task 1 (table test, stub test) and Task 17 (Playwright table run).
2. **Back from a redirected or cold-started screen.** `/insights/leaks` opened cold must go back to `/money`, `/settings/sources/banks` to `/settings/sources`, a shop to Shopping, never to Today or out of the app. Expected: `logicalParent` returns an existing route for every route. Pinned in Task 2 and Task 17.
3. **The + button where it must not be.** Not on Shopping, a pushed screen, a sheet, the scan screens; at the start edge in Arabic by mistake. Expected: visible on `/`, `/money`, `/plan`, `/agenda` only, at `end`. Pinned in Task 5 and Task 17.
4. **A removed feature's leftovers.** The `weekly_review` kind still alerting, a Today card pointing at `/review`, a Budgets button to What-if, a stored `drawer.groups` setting being read. Expected: `grep -rn "review'\|what-if\|NavDrawer\|settings/server\|settings/telegram" src app` finds nothing outside the table and tests that name them; the app still reads stored alerts of removed kinds without a crash. Pinned in Task 14.
5. **A banned word reached only through an id the prototype no longer uses.** Expected: the extended `idLiterals` case and `names.test.ts` pass in EN, NL and AR. Pinned in Task 15.
6. **Tab highlight and hidden routes.** Settings, Inbox, Assistant and Scan highlight Today; a pushed Money screen highlights Money; the Money stack's back button never lands on a stale detail (`popToTopOnBlur`). Expected: the TabBar test and the back-nav spec. Pinned in Task 2 and Task 17.
7. **Performance.** The + button, area header and Sources hub add no query on the first paint path; the Sources "No category yet" count is one indexed statement. Expected: `hooks.perf.test.ts` stays green with its pins. Pinned in Task 12.

---

### Task 1: The route table, the redirect stubs and their tests

Lane R. First; pure data and a generator, no file moves.

**Files:**
- Create: `src/navigation/legacyRoutes.json`, `src/navigation/legacyRoutes.ts`, `src/navigation/LegacyRedirect.tsx`, `src/navigation/routes.ts`, `tools/clarity/gen-legacy-stubs.mjs`, `src/navigation/__tests__/legacyRoutes.test.ts`, `src/navigation/__tests__/legacyStubs.test.ts`, `app/(legacy)/**` (generated: one stub per row, 41 files)

**Interfaces:**
- Produces:
  - `LEGACY: readonly { from: string; to: string }[]` (`:name` segments);
  - `matchLegacy(pathname: string): { to: string; names: string[] } | null`;
  - `withSearch(to: string, search: string): string` (the target's own query wins; the incoming query is appended);
  - `resolveLegacy(href: string): string` (a path with an optional query in, the new href out, unchanged when no row matches);
  - `LegacyRedirect` (the component every stub exports as default);
  - `APP_ROUTES: readonly string[]` (every real route pattern after Task 2, `:name` segments) and `ROUTES` (static route strings).
- Consumes: nothing.

- [ ] **Step 1: Write the failing test** `src/navigation/__tests__/legacyRoutes.test.ts`

```ts
import { LEGACY, matchLegacy, resolveLegacy, withSearch } from '../legacyRoutes';
import { APP_ROUTES } from '../routes';

const CASES: [string, string][] = [
  ['/transactions', '/money/transactions'],
  ['/transactions/demo-tx-15', '/money/transactions/demo-tx-15'],
  ['/purchases/demo-bol-103', '/money/purchases/demo-bol-103'],
  ['/receipts/2', '/money/receipts/2'],
  ['/scan/review/7', '/money/receipts/7'],
  ['/insights', '/money'],
  ['/insights/category/boodschappen', '/money/category/boodschappen'],
  ['/insights/leaks', '/money/leaks'],
  ['/insights/movers', '/money/rising'],
  ['/insights/compare', '/money/compare'],
  ['/insights/health', '/plan/health'],
  ['/insights/groceries', '/shopping/products'],
  ['/insights/groceries/fruit', '/shopping/products/fruit'],
  ['/insights/groceries/fruit/banaan', '/shopping/products/fruit/banaan'],
  ['/plan/confirm', '/plan'],
  ['/plan/contracts', '/plan/fixed'],
  ['/plan/what-if', '/plan'],
  ['/review', '/'],
  ['/todo', '/agenda?filter=todos'],
  ['/chat', '/assistant'],
  ['/inbox/senders', '/settings/sources/email/senders'],
  ['/stores', '/shopping/shops'],
  ['/stores/albert%20heijn', '/shopping/shops/albert%20heijn'],
  ['/lists', '/shopping'],
  ['/lists/weekboodschappen', '/shopping/lists/weekboodschappen'],
  ['/settings/server', '/settings'],
  ['/settings/telegram', '/settings'],
  ['/settings/banks', '/settings/sources/banks'],
  ['/settings/banks/add', '/settings/sources/banks/add'],
  ['/settings/banks/demo-abnamro', '/settings/sources/banks/demo-abnamro'],
  ['/settings/receipts', '/settings/sources/shops'],
  ['/settings/receipts/login/jumbo', '/settings/sources/shops/login/jumbo'],
  ['/settings/mail', '/settings/sources/email'],
  ['/settings/import', '/settings/sources/import'],
  ['/settings/import/abnamro', '/settings/sources/import/abnamro'],
  ['/settings/ai', '/settings/assistant'],
  ['/settings/sharing', '/settings/household'],
  ['/settings/sharing/invite', '/settings/household/invite'],
  ['/settings/sharing/join', '/settings/household/join'],
  ['/settings/sharing/confirm', '/settings/household/confirm'],
  ['/settings/sharing/split', '/plan/shared'],
];

test.each(CASES)('%s redirects to %s', (from, to) => {
  expect(resolveLegacy(from)).toBe(to);
});

test('the table has exactly the 41 rows above', () => {
  expect(LEGACY).toHaveLength(41);
  expect(CASES).toHaveLength(41);
});

test('the incoming query merges with the target query and never overwrites it', () => {
  expect(resolveLegacy('/todo?state=empty')).toBe('/agenda?filter=todos&state=empty');
  expect(resolveLegacy('/todo?filter=appointments')).toBe('/agenda?filter=todos');
  expect(resolveLegacy('/stores/albert%20heijn?state=shared&lang=nl')).toBe('/shopping/shops/albert%20heijn?state=shared&lang=nl');
  expect(withSearch('/money', '')).toBe('/money');
});

test('a decoded segment is re-encoded, an encoded one is not encoded twice', () => {
  expect(resolveLegacy('/stores/albert heijn')).toBe('/shopping/shops/albert%20heijn');
  expect(resolveLegacy('/stores/albert%20heijn')).toBe('/shopping/shops/albert%20heijn');
});

test('static rows win over dynamic ones: /settings/banks/add is not a bank id', () => {
  expect(resolveLegacy('/settings/banks/add')).toBe('/settings/sources/banks/add');
});

test('a live route is never redirected (no loops, no shadowing)', () => {
  for (const r of APP_ROUTES) expect(matchLegacy(r.replace(/:[a-z]+/g, 'x1'))).toBeNull();
});

test('every redirect target is a live route', () => {
  const live = APP_ROUTES.map((r) => new RegExp('^' + r.replace(/:[a-z]+/g, '[^/]+') + '$'));
  for (const [, to] of CASES) expect(live.some((re) => re.test(to.split('?')[0]))).toBe(true);
});
```
`src/navigation/__tests__/legacyStubs.test.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';
import { LEGACY } from '../legacyRoutes';

const dir = path.resolve(__dirname, '../../../app/(legacy)');
function files(d: string): string[] {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : [path.join(d, e.name)]));
}
const expected = (from: string) => path.join(dir, from.replace(/:([a-z]+)/g, '[$1]').replace(/^\//, '') + '.tsx');

test('there is one stub per row of the table, and no other file', () => {
  expect(files(dir).sort()).toEqual(LEGACY.map((r) => expected(r.from)).sort());
});

test('every stub only re-exports LegacyRedirect', () => {
  for (const f of files(dir)) expect(fs.readFileSync(f, 'utf8').trim()).toBe("export { LegacyRedirect as default } from '@/navigation/LegacyRedirect';");
});
```

- [ ] **Step 2: Run it, see it fail**

Run: `npx jest src/navigation/__tests__/legacyRoutes.test.ts src/navigation/__tests__/legacyStubs.test.ts`
Expected: FAIL, `Cannot find module '../legacyRoutes'`.

- [ ] **Step 3: Implement.** `src/navigation/legacyRoutes.json` is the 41-row table (static rows before dynamic ones of the same prefix):

```json
[
  { "from": "/transactions", "to": "/money/transactions" },
  { "from": "/transactions/:id", "to": "/money/transactions/:id" },
  { "from": "/purchases/:id", "to": "/money/purchases/:id" },
  { "from": "/receipts/:id", "to": "/money/receipts/:id" },
  { "from": "/scan/review/:id", "to": "/money/receipts/:id" },
  { "from": "/insights", "to": "/money" },
  { "from": "/insights/category/:id", "to": "/money/category/:id" },
  { "from": "/insights/leaks", "to": "/money/leaks" },
  { "from": "/insights/movers", "to": "/money/rising" },
  { "from": "/insights/compare", "to": "/money/compare" },
  { "from": "/insights/health", "to": "/plan/health" },
  { "from": "/insights/groceries", "to": "/shopping/products" },
  { "from": "/insights/groceries/:sub", "to": "/shopping/products/:sub" },
  { "from": "/insights/groceries/:sub/:product", "to": "/shopping/products/:sub/:product" },
  { "from": "/plan/confirm", "to": "/plan" },
  { "from": "/plan/contracts", "to": "/plan/fixed" },
  { "from": "/plan/what-if", "to": "/plan" },
  { "from": "/review", "to": "/" },
  { "from": "/todo", "to": "/agenda?filter=todos" },
  { "from": "/chat", "to": "/assistant" },
  { "from": "/inbox/senders", "to": "/settings/sources/email/senders" },
  { "from": "/stores", "to": "/shopping/shops" },
  { "from": "/stores/:key", "to": "/shopping/shops/:key" },
  { "from": "/lists", "to": "/shopping" },
  { "from": "/lists/:id", "to": "/shopping/lists/:id" },
  { "from": "/settings/server", "to": "/settings" },
  { "from": "/settings/telegram", "to": "/settings" },
  { "from": "/settings/banks", "to": "/settings/sources/banks" },
  { "from": "/settings/banks/add", "to": "/settings/sources/banks/add" },
  { "from": "/settings/banks/:id", "to": "/settings/sources/banks/:id" },
  { "from": "/settings/receipts", "to": "/settings/sources/shops" },
  { "from": "/settings/receipts/login/:source", "to": "/settings/sources/shops/login/:source" },
  { "from": "/settings/mail", "to": "/settings/sources/email" },
  { "from": "/settings/import", "to": "/settings/sources/import" },
  { "from": "/settings/import/:bank", "to": "/settings/sources/import/:bank" },
  { "from": "/settings/ai", "to": "/settings/assistant" },
  { "from": "/settings/sharing", "to": "/settings/household" },
  { "from": "/settings/sharing/invite", "to": "/settings/household/invite" },
  { "from": "/settings/sharing/join", "to": "/settings/household/join" },
  { "from": "/settings/sharing/confirm", "to": "/settings/household/confirm" },
  { "from": "/settings/sharing/split", "to": "/plan/shared" }
]
```

`src/navigation/legacyRoutes.ts`:

```ts
import table from './legacyRoutes.json';

// Clarity C3: every route that moved or was removed (the table in docs/superpowers/plans/2026-10-05-clarity-C3-app-structure.md).
// Each row has a stub in app/(legacy)/ (tools/clarity/gen-legacy-stubs.mjs) that redirects, so a notification payload, a stored
// alert route, a deep link or a share link written before the five-area structure still opens the right screen.
export interface LegacyRoute { from: string; to: string }
export const LEGACY: readonly LegacyRoute[] = table;

const enc = (s: string): string => { try { return encodeURIComponent(decodeURIComponent(s)); } catch { return encodeURIComponent(s); } };
const compiled = LEGACY.map((r) => ({
  r,
  names: [...r.from.matchAll(/:([a-z]+)/g)].map((m) => m[1]),
  re: new RegExp('^' + r.from.replace(/:[a-z]+/g, '([^/]+)') + '$'),
}));

export function matchLegacy(pathname: string): { to: string; names: string[] } | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  for (const { r, names, re } of compiled) {
    const m = re.exec(p);
    if (!m) continue;
    let i = 0;
    return { to: r.to.replace(/:[a-z]+/g, () => enc(m[++i])), names };
  }
  return null;
}

/** The target's own query wins; the incoming one is appended for the keys the target does not set. */
export function withSearch(to: string, search: string): string {
  if (!search) return to;
  const [path, own = ''] = to.split('?');
  const q = new URLSearchParams(own);
  for (const [k, v] of new URLSearchParams(search)) if (!q.has(k)) q.append(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

/** An href as an old build wrote it (path and optional query) to its new href; unchanged when it is not an old route. */
export function resolveLegacy(href: string): string {
  const [pathname, search = ''] = href.split('?');
  const hit = matchLegacy(pathname);
  return hit ? withSearch(hit.to, search) : href;
}
```
(A `resolveJsonModule` import: `@i18n/en.json` imports already work in this repo, so the setting is on.)

`src/navigation/LegacyRedirect.tsx`:

```tsx
import { Redirect, useGlobalSearchParams, usePathname, type Href } from 'expo-router';
import { matchLegacy, withSearch } from './legacyRoutes';

// What every app/(legacy) stub renders: the old route's new address, with the query string the old link carried.
export function LegacyRedirect() {
  const pathname = usePathname();
  const params = useGlobalSearchParams<Record<string, string | string[]>>();
  const hit = matchLegacy(pathname);
  if (!hit) return null;
  const own = new Set(hit.names);
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (!own.has(k)) for (const x of Array.isArray(v) ? v : [v]) search.append(k, String(x));
  return <Redirect href={withSearch(hit.to, search.toString()) as Href} />;
}
```

`src/navigation/routes.ts`:

```ts
// Every real route of the app (Clarity C3), the pattern as the file system gives it (`:name` for [name]). The completeness test
// (src/navigation/__tests__/routesComplete.test.ts) keeps this list equal to app/, and legacyRoutes.json never shadows one of them.
export const APP_ROUTES = [
  '/', '/money', '/money/transactions', '/money/transactions/:id', '/money/purchases/:id', '/money/receipts/:id',
  '/money/category/:id', '/money/leaks', '/money/rising', '/money/compare',
  '/plan', '/plan/income', '/plan/fixed', '/plan/fixed/:id', '/plan/provisions', '/plan/goals', '/plan/budgets', '/plan/proposal',
  '/plan/wishlist', '/plan/outstanding', '/plan/shared', '/plan/health',
  '/agenda',
  '/shopping', '/shopping/lists/:id', '/shopping/products', '/shopping/products/:sub', '/shopping/products/:sub/:product',
  '/shopping/shops', '/shopping/shops/:key',
  '/inbox', '/assistant', '/scan',
  '/settings', '/settings/sources', '/settings/sources/banks', '/settings/sources/banks/add', '/settings/sources/banks/:id',
  '/settings/sources/shops', '/settings/sources/shops/login/:source', '/settings/sources/email', '/settings/sources/email/senders',
  '/settings/sources/import', '/settings/sources/import/:bank',
  '/settings/assistant', '/settings/household', '/settings/household/invite', '/settings/household/join', '/settings/household/confirm',
  '/settings/backup', '/settings/notifications', '/settings/language', '/settings/about', '/settings/diagnostics', '/settings/diagnostics/log', '/settings/reset',
  '/bank/callback', '/auth/mail-callback', '/auth/share-callback', '/share-open',
] as const;

/** The static routes screens push; a dynamic route is a template literal that starts with one of these prefixes. */
export const ROUTES = {
  today: '/', money: '/money', transactions: '/money/transactions', plan: '/plan', agenda: '/agenda', shopping: '/shopping',
  inbox: '/inbox', assistant: '/assistant', scan: '/scan', settings: '/settings', sources: '/settings/sources',
  banks: '/settings/sources/banks', bankAdd: '/settings/sources/banks/add', shopApps: '/settings/sources/shops',
  email: '/settings/sources/email', emailSenders: '/settings/sources/email/senders', importStatement: '/settings/sources/import',
  assistantSettings: '/settings/assistant', household: '/settings/household', shared: '/plan/shared', health: '/plan/health',
  products: '/shopping/products', shops: '/shopping/shops', backup: '/settings/backup', diagnostics: '/settings/diagnostics',
} as const;
```

`tools/clarity/gen-legacy-stubs.mjs`:

```js
// node tools/clarity/gen-legacy-stubs.mjs : rewrites app/(legacy)/ from src/navigation/legacyRoutes.json (one Redirect stub per row).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const table = JSON.parse(fs.readFileSync(path.join(root, 'src/navigation/legacyRoutes.json'), 'utf8'));
const dir = path.join(root, 'app/(legacy)');
fs.rmSync(dir, { recursive: true, force: true });
for (const { from } of table) {
  const file = path.join(dir, from.replace(/:([a-z]+)/g, '[$1]').replace(/^\//, '') + '.tsx');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "export { LegacyRedirect as default } from '@/navigation/LegacyRedirect';\n");
}
console.log(`wrote ${table.length} stubs under app/(legacy)`);
```

- [ ] **Step 4: Generate the stubs and run the tests**

```bash
node tools/clarity/gen-legacy-stubs.mjs
npx jest src/navigation/__tests__/legacyRoutes.test.ts src/navigation/__tests__/legacyStubs.test.ts
```
Expected: `wrote 41 stubs under app/(legacy)`; every case of legacyRoutes and both legacyStubs tests PASS (the live-route tests read only `APP_ROUTES` and the table, so they pass before Task 2 moves the files). If a case fails, the JSON row is wrong, not the test.

- [ ] **Step 5: Commit**

```bash
git add src/navigation tools/clarity/gen-legacy-stubs.mjs "app/(legacy)"
git commit -m "Clarity C3: the route table as data, a redirect stub per moved or removed route" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Move the route files, the five tabs, the back map

Lane R. After Task 1. The app is in a transitional state until Task 3; it must type-check and pass the touched tests at the end.

**Files:**
- Modify: `app/(tabs)/_layout.tsx`, `src/components/TabBar.tsx`, `src/navigation/goBack.ts`, `app/auth/mail-callback.tsx`, `app/auth/share-callback.tsx`, `src/screens/settings/BankCallback.tsx` (its `replace` target), the moved files' headers only where they name their old path in a comment
- Create: `app/(tabs)/money/_layout.tsx` (by move), `app/(tabs)/agenda/_layout.tsx`, `src/components/__tests__/TabBar.test.tsx`, `src/navigation/__tests__/routesComplete.test.ts`, `src/navigation/__tests__/logicalParent.test.ts`
- Move and delete: the `git mv` list of Step 4

**Interfaces:**
- Produces: tabs `index`, `money`, `plan`, `agenda`, `shopping` and hidden `inbox`, `assistant`, `settings`, `scan` (`HIDDEN_ROUTES`); `logicalParent(pathname)` for the new routes.
- Consumes: Task 1's `APP_ROUTES`.

- [ ] **Step 1: Write the failing tests.** `src/components/__tests__/TabBar.test.tsx`:

```tsx
import { render } from '@testing-library/react-native';
import { TabBar, HIDDEN_ROUTES } from '../TabBar';
import { useSession } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';

const NAMES = ['index', 'money', 'plan', 'agenda', 'shopping', 'inbox', 'assistant', 'settings', 'scan'];
const routes = NAMES.map((name) => ({ key: `${name}-k`, name }));

async function bar(active: string) {
  const state = { index: routes.findIndex((r) => r.name === active), routes } as never;
  const descriptors = Object.fromEntries(routes.map((r) => [r.key, { options: {} }])) as never;
  const navigation = { emit: jest.fn(() => ({ defaultPrevented: false })), navigate: jest.fn() } as never;
  const insets = { top: 0, bottom: 0, left: 0, right: 0 } as never;
  return render(withSafeArea(<TabBar state={state} descriptors={descriptors} navigation={navigation} insets={insets} />));
}

beforeEach(() => useSession.setState({ lang: 'en' }));

test('five tabs in order, no centre scan button', async () => {
  const r = await bar('index');
  expect(r.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).toEqual(['Today', 'Money', 'Plan', 'Agenda', 'Shopping']);
  expect(r.queryByLabelText('Scan receipt')).toBeNull();
});

test('the hidden routes highlight Today', async () => {
  expect(HIDDEN_ROUTES).toEqual({ inbox: 'index', assistant: 'index', settings: 'index', scan: 'index' });
  for (const hidden of ['inbox', 'assistant', 'settings']) {
    const r = await bar(hidden);
    const selected = r.getAllByRole('tab').filter((t) => t.props.accessibilityState.selected).map((t) => t.props.accessibilityLabel);
    expect(selected).toEqual(['Today']);
  }
});

test('a real tab highlights itself', async () => {
  const r = await bar('agenda');
  expect(r.getAllByRole('tab').filter((t) => t.props.accessibilityState.selected).map((t) => t.props.accessibilityLabel)).toEqual(['Agenda']);
});
```

`src/navigation/__tests__/routesComplete.test.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';
import { APP_ROUTES } from '../routes';

// The routes of app/ as patterns: groups removed, index and _layout dropped, [x] to :x. (legacy) stubs are the redirects, not routes.
const APP = path.resolve(__dirname, '../../../app');
function walk(d: string): string[] {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
}
const patterns = walk(APP)
  .map((f) => path.relative(APP, f).replace(/\\/g, '/'))
  .filter((f) => !f.startsWith('(legacy)/') && !f.startsWith('+') && !/(^|\/)_layout\.tsx$/.test(f))
  .map((f) => '/' + f.replace(/\.tsx$/, '').split('/').filter((s) => !/^\(.*\)$/.test(s)).join('/').replace(/\/index$/, '').replace(/^index$/, '').replace(/\[([a-z]+)\]/g, ':$1'))
  .map((p) => (p === '/' ? '/' : p.replace(/\/$/, '')));

test('app/ has exactly the routes of APP_ROUTES', () => {
  expect([...new Set(patterns)].sort()).toEqual([...APP_ROUTES].sort());
});
```
(`+native-intent.tsx` and `_layout.tsx` are skipped; root `index` is `(tabs)/index.tsx`, which becomes `/`.)

`src/navigation/__tests__/logicalParent.test.ts`:

```ts
import { logicalParent } from '../goBack';
import { APP_ROUTES } from '../routes';

const live = APP_ROUTES.map((r) => new RegExp('^' + r.replace(/:[a-z]+/g, '[^/]+') + '$'));
const sample = (r: string) => r.replace(/:[a-z]+/g, 'x1');

test('every route has a logical parent that is a live route (null only at Today)', () => {
  for (const r of APP_ROUTES) {
    const parent = logicalParent(sample(r));
    if (r === '/') { expect(parent).toBeNull(); continue; }
    expect(`${r} -> ${parent}`).toMatch(/-> \//);
    expect(live.some((re) => re.test(String(parent)))).toBe(true);
  }
});

test('the parents the owner would expect', () => {
  expect(logicalParent('/money/receipts/2')).toBe('/money');
  expect(logicalParent('/money/transactions/demo-tx-15')).toBe('/money/transactions');
  expect(logicalParent('/money/category/boodschappen')).toBe('/money');
  expect(logicalParent('/money/leaks')).toBe('/money');
  expect(logicalParent('/shopping/lists/weekboodschappen')).toBe('/shopping');
  expect(logicalParent('/shopping/shops/albert%20heijn')).toBe('/shopping/shops');
  expect(logicalParent('/shopping/products/fruit/banaan')).toBe('/shopping/products/fruit');
  expect(logicalParent('/settings/sources')).toBe('/settings');
  expect(logicalParent('/settings/sources/banks/demo-abnamro')).toBe('/settings/sources/banks');
  expect(logicalParent('/settings/sources/shops/login/jumbo')).toBe('/settings/sources/shops');
  expect(logicalParent('/settings/sources/email/senders')).toBe('/settings/sources/email');
  expect(logicalParent('/plan/shared')).toBe('/plan');
  expect(logicalParent('/money')).toBe('/');
  expect(logicalParent('/agenda')).toBe('/');
});
```

- [ ] **Step 2: Run, see them fail**

Run: `npx jest src/components/__tests__/TabBar.test.tsx src/navigation/__tests__/routesComplete.test.ts src/navigation/__tests__/logicalParent.test.ts`
Expected: FAIL (TabBar lists the old four tabs; routesComplete shows the old routes; logicalParent gives `/money/receipts` for a receipt).

- [ ] **Step 3: `goBack.ts`.** Replace the `ROOTS` and `ELSEWHERE` constants (the block after the comment "The logical parent of a route") with

```ts
const ROOTS = new Set(['/', '/money', '/plan', '/agenda', '/shopping', '/scan', '/settings', '/inbox', '/assistant']);
const ELSEWHERE: [RegExp, Href][] = [
  [/^\/money\/(receipts|purchases)\/[^/]+$/, '/money'],
  [/^\/money\/category\/[^/]+$/, '/money'],
  [/^\/shopping\/lists\/[^/]+$/, '/shopping'],
  [/^\/settings\/sources\/shops\/login\/[^/]+$/, '/settings/sources/shops'],
];
```
(`logicalParent` itself is unchanged: ELSEWHERE first, then ROOTS to `/`, then the path without its last segment.) `areaOf` is unchanged: the first path segment is the area.

- [ ] **Step 4: Move the files.** From the repo root (quote every path: `(tabs)` and `[id]`):

```bash
T="app/(tabs)"
mkdir -p "$T/money/transactions" "$T/money/purchases" "$T/money/receipts" "$T/money/category" "$T/shopping/lists" "$T/shopping/products/[sub]" "$T/shopping/shops" "$T/agenda" "$T/settings/sources/banks" "$T/settings/sources/shops/login" "$T/settings/sources/email" "$T/settings/sources/import" "$T/settings/household"
git mv "$T/transactions/_layout.tsx" "$T/money/_layout.tsx"
git mv "$T/transactions/index.tsx" "$T/money/transactions/index.tsx"
git mv "$T/transactions/[id].tsx" "$T/money/transactions/[id].tsx"
git mv "$T/purchases/[id].tsx" "$T/money/purchases/[id].tsx"
git mv "$T/receipts/[id].tsx" "$T/money/receipts/[id].tsx"
git mv "$T/insights/index.tsx" "$T/money/index.tsx"
git mv "$T/insights/category/[id].tsx" "$T/money/category/[id].tsx"
git mv "$T/insights/leaks.tsx" "$T/money/leaks.tsx"
git mv "$T/insights/movers.tsx" "$T/money/rising.tsx"
git mv "$T/insights/compare.tsx" "$T/money/compare.tsx"
git mv "$T/insights/health.tsx" "$T/plan/health.tsx"
git mv "$T/insights/groceries.tsx" "$T/shopping/products/index.tsx"
git mv "$T/insights/groceries/[sub]/index.tsx" "$T/shopping/products/[sub]/index.tsx"
git mv "$T/insights/groceries/[sub]/[product].tsx" "$T/shopping/products/[sub]/[product].tsx"
git rm -q "$T/insights/_layout.tsx"
git mv "$T/lists/_layout.tsx" "$T/shopping/_layout.tsx"
git mv "$T/lists/index.tsx" "$T/shopping/index.tsx"
git mv "$T/lists/[id].tsx" "$T/shopping/lists/[id].tsx"
git mv "$T/stores/index.tsx" "$T/shopping/shops/index.tsx"
git mv "$T/stores/[key].tsx" "$T/shopping/shops/[key].tsx"
git rm -q "$T/stores/_layout.tsx"
git mv "$T/todo.tsx" "$T/agenda/index.tsx"
git mv "$T/chat.tsx" "$T/assistant.tsx"
git mv "$T/settings/banks.tsx" "$T/settings/sources/banks/index.tsx"
git mv "$T/settings/banks/add.tsx" "$T/settings/sources/banks/add.tsx"
git mv "$T/settings/banks/[id].tsx" "$T/settings/sources/banks/[id].tsx"
git mv "$T/settings/import.tsx" "$T/settings/sources/import/index.tsx"
git mv "$T/settings/import/[bank].tsx" "$T/settings/sources/import/[bank].tsx"
git mv "$T/settings/receipts.tsx" "$T/settings/sources/shops/index.tsx"
git mv "$T/settings/receipts/login/[source].tsx" "$T/settings/sources/shops/login/[source].tsx"
git mv "$T/settings/mail.tsx" "$T/settings/sources/email/index.tsx"
git mv "$T/inbox/senders.tsx" "$T/settings/sources/email/senders.tsx"
git mv "$T/settings/ai.tsx" "$T/settings/assistant.tsx"
git mv "$T/settings/sharing/index.tsx" "$T/settings/household/index.tsx"
git mv "$T/settings/sharing/invite.tsx" "$T/settings/household/invite.tsx"
git mv "$T/settings/sharing/join.tsx" "$T/settings/household/join.tsx"
git mv "$T/settings/sharing/confirm.tsx" "$T/settings/household/confirm.tsx"
git mv "$T/settings/sharing/split.tsx" "$T/plan/shared.tsx"
git rm -q "$T/settings/server.tsx" "$T/settings/telegram.tsx" "$T/plan/what-if.tsx" app/review.tsx
find "$T" -type d -empty -delete
```
Then create `app/(tabs)/agenda/_layout.tsx` (the same `Stack` the other areas use):

```tsx
import { Stack } from 'expo-router';

// Agenda (Clarity C3): one stack under its tab; C4 adds the Past list.
export default function Layout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />;
}
```
and make `money/_layout.tsx` and `shopping/_layout.tsx` carry the same `contentStyle` (edit their comments: "Money: one stack under its tab", "Shopping: the lists, products and shops of the Shopping tab, one stack"). `settings/_layout.tsx` stays as it is.

- [ ] **Step 5: The tab layout and the bar.** `app/(tabs)/_layout.tsx` (replace the file; keep the existing explanatory comment about `popToTopOnBlur` and `freezeOnBlur`, shortened):

```tsx
import { Tabs } from 'expo-router';
import { HIDDEN_ROUTES, TabBar } from '@/components/TabBar';

// Five tabs (Clarity C3): Today, Money, Plan, Agenda, Shopping. Inbox, Assistant, Settings and Scan are hidden routes that keep the
// bar mounted and highlight Today (HIDDEN_ROUTES); Scan hides the bar itself. backBehavior "history" and popToTopOnBlur: back is the
// screen before (src/navigation/goBack.ts); an area left for another one comes back at its overview. freezeOnBlur: a hidden tab
// does not re-render on every store or query change until it is shown again (Performance A).
export default function TabsLayout() {
  return (
    <Tabs backBehavior="history" screenOptions={{ headerShown: false, freezeOnBlur: true, popToTopOnBlur: true }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="money" />
      <Tabs.Screen name="plan" />
      <Tabs.Screen name="agenda" />
      <Tabs.Screen name="shopping" />
      {Object.keys(HIDDEN_ROUTES).map((name) => (
        <Tabs.Screen key={name} name={name} options={{ href: null, ...(name === 'scan' ? { tabBarStyle: { display: 'none' } } : {}) }} />
      ))}
    </Tabs>
  );
}
```
`src/components/TabBar.tsx`: replace `TABS` and `HIDDEN_ROUTES` and delete the `if (route.name === 'scan') { … }` branch with its imports (`LinearGradient`, `boxShadow`, `palette`, `size`):

```tsx
const TABS = {
  index: { icon: 'sun', labelId: 'today' },
  money: { icon: 'tx', labelId: 'money' },
  plan: { icon: 'plan', labelId: 'plan' },
  agenda: { icon: 'calendar', labelId: 'agenda' },
  shopping: { icon: 'cart', labelId: 'shopping' },
} satisfies Record<string, { icon: IconName; labelId: string }>;

// The hidden routes: pushed screens that keep the bar mounted but have no button; each shows the tab named here active.
// app/(tabs)/_layout.tsx registers one `href: null` screen per key. Settings, Inbox, Assistant and Scan are not areas, so they
// highlight Today (D3 ruling 7 kept). An area's own pages live in its stack and highlight their tab by being in it.
export const HIDDEN_ROUTES: Record<string, keyof typeof TABS> = {
  inbox: 'index',
  assistant: 'index',
  settings: 'index',
  scan: 'index',
};
```
The `highlightedName` logic, the `tabBarStyle` check and the tab rendering stay as they are.

- [ ] **Step 6: Callbacks.** `app/auth/mail-callback.tsx`: `<Redirect href="/settings/sources/email" />` and its comment "land back on Settings → E-mail" stays true. `app/auth/share-callback.tsx`: `<Redirect href="/settings/household" />` and the comment ends "land back on Settings → Household". In `src/screens/settings/BankCallback.tsx` the `router.replace('/settings/banks')` becomes `router.replace('/settings/sources/banks')` (Task 3's codemod would do it too; do it now so this commit is self-consistent).

- [ ] **Step 7: Run the three tests and the type check**

Run: `npx jest src/components/__tests__/TabBar.test.tsx src/navigation && npx tsc --noEmit`
Expected: the three new tests PASS (routesComplete lists exactly `APP_ROUTES`: if it reports an extra pattern, a file is in the wrong place; if one is missing, Task 12/13 creates it, see below). `tsc` PASS. `/settings/sources` and `/agenda` exist only after Tasks 11 and 12 create their index files: **until then** `routesComplete` fails on `/settings/sources`; create the placeholder `app/(tabs)/settings/sources/index.tsx` now as `export { SettingsSources as default } from '@/screens/settings/SettingsSources';` and `src/screens/settings/SettingsSources.tsx` as a stub that Task 12 replaces:

```tsx
import { ScreenStub } from '@/components/ScreenStub';
export function SettingsSources() { return <ScreenStub id="settings-sources" />; }
```
(`ScreenStub` renders `testID="screen-settings-sources"`; check its props with `sed -n 1,20p src/components/ScreenStub.tsx` and pass what it needs.)

- [ ] **Step 8: Commit**

```bash
git add -A app src/components/TabBar.tsx src/components/__tests__/TabBar.test.tsx src/navigation src/screens/settings
git commit -m "Clarity C3: route files moved under their areas, five tabs, the back map for the new routes" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Rewrite the route literals, and the boundary for stored routes

Lane R. After Task 2. After this commit no code or test names an old route except the table, the redirect tests and the tests that prove a redirect.

**Files:**
- Create: `tools/clarity/rewrite-routes.mjs`, `tools/clarity/__tests__/rewrite-routes.test.mjs`
- Modify: every `src/**` and `app/**` file the codemod reports; `src/components/NotificationTaps.tsx`; `src/screens/Inbox.tsx` (row tap)

**Interfaces:**
- Produces: `rewriteSource(text: string, resolve: (href: string) => string): { text: string; changes: number }` (exported); `NotificationTaps` and the Inbox row push `resolveLegacy(route)`.

- [ ] **Step 1: Write the failing test** `tools/clarity/__tests__/rewrite-routes.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { rewriteSource } from '../rewrite-routes.mjs';

const table = [
  ['/insights/leaks', '/money/leaks'],
  ['/settings/banks/PLACEHOLDER0', '/settings/sources/banks/PLACEHOLDER0'],
  ['/stores/PLACEHOLDER0', '/shopping/shops/PLACEHOLDER0'],
  ['/todo', '/agenda?filter=todos'],
];
const resolve = (h) => table.find(([a]) => a === h.split('?')[0])?.[1] ?? h;

test('a plain literal in single, double and backtick quotes', () => {
  const src = "router.push('/insights/leaks'); a(\"/insights/leaks\"); b(`/insights/leaks`);";
  const { text, changes } = rewriteSource(src, resolve);
  assert.equal(text, "router.push('/money/leaks'); a(\"/money/leaks\"); b(`/money/leaks`);");
  assert.equal(changes, 3);
});

test('a template literal keeps its interpolation', () => {
  const { text } = rewriteSource('router.push(`/settings/banks/${c.id}`); go(`/stores/${encodeURIComponent(key)}`);', resolve);
  assert.equal(text, 'router.push(`/settings/sources/banks/${c.id}`); go(`/shopping/shops/${encodeURIComponent(key)}`);');
});

test('the query of the old literal is carried over', () => {
  assert.equal(rewriteSource("push('/todo?state=empty')", resolve).text, "push('/agenda?filter=todos&state=empty')");
});

test('a string that is not an old route is left alone', () => {
  const src = "const a = 'insights'; const b = '/plan/fixed'; const c = '/insights/unknown';";
  assert.equal(rewriteSource(src, resolve).text, src);
});
```

- [ ] **Step 2: Run, see it fail**

Run: `node --test tools/clarity/__tests__/rewrite-routes.test.mjs`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement** `tools/clarity/rewrite-routes.mjs`

```js
// node tools/clarity/rewrite-routes.mjs [--write] : rewrites old route string literals in src/ and app/ through the legacy table.
// Without --write it only lists the files it would change. The table is src/navigation/legacyRoutes.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const LITERAL = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;

export function rewriteSource(text, resolve) {
  let changes = 0;
  const out = text.replace(LITERAL, (lit) => {
    const quote = lit[0];
    const body = lit.slice(1, -1);
    if (!/^\/[a-z]/.test(body)) return lit;
    const holes = [];
    const probe = body.replace(/\$\{[^}]*\}/g, (h) => { holes.push(h); return `PLACEHOLDER${holes.length - 1}`; });
    const next = resolve(probe);
    if (next === probe) return lit;
    changes++;
    return quote + next.replace(/PLACEHOLDER(\d+)/g, (_, i) => holes[Number(i)]) + quote;
  });
  return { text: out, changes };
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const table = JSON.parse(fs.readFileSync(path.join(root, 'src/navigation/legacyRoutes.json'), 'utf8'));
  const compiled = table.map((r) => ({ r, re: new RegExp('^' + r.from.replace(/:[a-z]+/g, '([^/]+)') + '$') }));
  // The same algorithm as src/navigation/legacyRoutes.ts resolveLegacy (a script cannot import the TypeScript file).
  const resolve = (href) => {
    const [pathname, search = ''] = href.split('?');
    for (const { r, re } of compiled) {
      const m = re.exec(pathname);
      if (!m) continue;
      let i = 0;
      const [to, own = ''] = r.to.replace(/:[a-z]+/g, () => m[++i]).split('?');
      const q = new URLSearchParams(own);
      for (const [k, v] of new URLSearchParams(search)) if (!q.has(k)) q.append(k, v);
      const s = q.toString();
      return s ? `${to}?${s}` : to;
    }
    return href;
  };
  const write = process.argv.includes('--write');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === '(legacy)' ? [] : walk(p);
    return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
  const skip = new Set(['src/navigation/legacyRoutes.ts', 'src/navigation/__tests__/legacyRoutes.test.ts', 'src/navigation/__tests__/legacyStubs.test.ts', 'src/navigation/routes.ts']);
  let total = 0;
  for (const file of [...walk(path.join(root, 'src')), ...walk(path.join(root, 'app'))]) {
    const rel = path.relative(root, file).replace(/\\/g, '/');
    if (skip.has(rel)) continue;
    const { text, changes } = rewriteSource(fs.readFileSync(file, 'utf8'), resolve);
    if (!changes) continue;
    total += changes;
    console.log(`${changes}\t${rel}`);
    if (write) fs.writeFileSync(file, text);
  }
  console.log(`${total} literal(s) ${write ? 'rewritten' : 'would change (run with --write)'}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
```

- [ ] **Step 4: Run the unit test, then the codemod**

```bash
node --test tools/clarity/__tests__/rewrite-routes.test.mjs
node tools/clarity/rewrite-routes.mjs
```
Expected: 4 tests PASS; the dry run lists files (about 60, among them `src/navigation/features.ts`, `src/services/alerts/rules.ts`, `src/hooks/settings/hub.ts`, `src/screens/Today.tsx`, `src/screens/Insights.tsx`, `src/hooks/usePlan.ts`) and a total of about 150 literals. Read the list: no file under `tools/` or `docs/` appears.

- [ ] **Step 5: Apply it and fix what a literal rewrite cannot know**

```bash
node tools/clarity/rewrite-routes.mjs --write
git diff --stat | tail -3
grep -rn "plan/confirm\|/inbox?tab=mail\|'/inbox/senders'\|insights/\|'/stores\|'/lists\|'/todo'\|'/chat'\|settings/\(banks\|mail\|import\|receipts\|ai\|sharing\|server\|telegram\)\|'/transactions\|'/purchases\|'/receipts" src app --include=*.ts --include=*.tsx | grep -v __tests__ | grep -v "src/navigation/"
```
Expected: the grep prints only (a) `plan/confirm` leftovers the table rewrote to `/plan` that are dead code (a banner, a chip, a link for a screen C0 removed: `Plan.tsx` lines 64 to 79, `MailSenders.tsx:29`): fix each by hand: the Plan hub's "To confirm" block is removed in Task 9; `MailSenders.tsx`'s Proposed chip pushes `ROUTES.emailSenders`; (b) the `Mail.tsx` senders row (`/inbox?tab=mail`), replaced in Task 13; (c) string concatenations such as `'/lists/' + id` that the codemod cannot see: rewrite them to the new prefix. Nothing else.

- [ ] **Step 6: The boundary for stored routes.** `src/components/NotificationTaps.tsx`:

```tsx
import { useEffect } from 'react';
import { useRouter, type Href } from 'expo-router';
import { useAcknowledgeAlert } from '@/hooks/useAlertWrites';
import { notifications } from '@/platform/registry';
import { resolveLegacy } from '@/navigation/legacyRoutes';
import { log } from '@/lib/log';

// A tapped Kompas notification opens its screen and marks its inbox row read (Phase 6a Task 7). The route was written when the
// alert was raised, maybe by an older build: resolveLegacy gives its current address (the app/(legacy) stubs catch the rest).
export function NotificationTaps() {
  const router = useRouter();
  const { mutate } = useAcknowledgeAlert();
  useEffect(() => notifications().onTap(({ route, alertId }) => {
    if (alertId != null) mutate(alertId, { onError: (e) => log.warn('notification ack failed', String(e)) });
    if (route) router.push(resolveLegacy(route) as Href);
  }), [router, mutate]);
  return null;
}
```
In `src/screens/Inbox.tsx` line 82 (`if (row.link) router.push(row.link as Href);`) becomes `if (row.link) router.push(resolveLegacy(row.link) as Href);` with the import. Add the failing-first test to `src/screens/__tests__/Inbox.test.tsx` (the existing mock `mockPush` and a row with `link: '/plan/confirm'`; the existing tests at lines 143 and 192 expect `'/plan/confirm'` and are updated to `'/plan'`) plus this new one:

```tsx
test('an alert stored with an old route opens its current screen', async () => {
  mockUseInbox.mockReturnValue({ data: [row({ id: 5, title: 'Over budget', link: '/insights/category/uiteten' })] });
  const r = await renderInbox();
  await act(async () => { fireEvent.press(r.getByText('Over budget')); });
  expect(mockPush).toHaveBeenCalledWith('/money/category/uiteten');
});
```
(`renderInbox` and `row` are the helpers already in that file; use the same names it uses.) Add the same case for `NotificationTaps` in `src/components/__tests__/NotificationTaps.test.tsx` only if such a test file exists (`ls src/components/__tests__ | grep -i notificationtaps`); if not, the Inbox case and the stub tests cover it.

- [ ] **Step 7: Update the tests the rewrite touched, then run everything that moved**

Run: `npx tsc --noEmit && npx jest src/screens src/hooks src/services/alerts src/navigation src/components`
Expected: PASS after you update, in tests only, expectations that spelled an old route and are now rewritten (the codemod did them) and expectations of removed behaviour (leave those failing tests for the task that removes the behaviour: Tasks 6, 7, 9, 14 name them). List the red tests in the commit message body so the next lane knows; none may be red for a reason other than a removed or restyled feature of a later task.

- [ ] **Step 8: Commit**

```bash
git add -A src app tools/clarity
git commit -m "Clarity C3: route literals rewritten through the table; stored alert routes resolve before they are pushed" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: The area header

Lane H. After Task 2.

**Files:**
- Create: `src/components/AreaHeader.tsx`, `src/components/__tests__/AreaHeader.test.tsx`
- Modify: `src/components/TabScreen.tsx`, `src/screens/Today.tsx`, `src/screens/Inbox.tsx`, `src/hooks/useHeaderIcons.ts` (deleted), `src/components/icons.gen.ts` (regenerated)
- Delete: `src/hooks/useHeaderIcons.ts`

**Interfaces:**
- Produces: `AreaHeader({ title, light? })`; `TabScreen`, `TabSectionList` props `{ testID?, title, sky?, back? }` (`sync` and `settings` removed; `back` makes a pushed screen with a `ScreenHeader` instead of the area header).
- Consumes: `useUnreadAlertCount()`, `inboxUnread`, `IconButton`, the symbols `user` and `sparkle` (from the prototype sprite via `gen-icons`).

- [ ] **Step 1: Regenerate the icons** (C2 added `i-user` and `i-sparkle`)

Run: `node tools/design-sync/gen-icons.mjs && grep -c "'user'\|'sparkle'" src/components/icons.gen.ts`
Expected: `2` or more (both names exist in `IconName`). If C2's regeneration already committed them, the command changes nothing.

- [ ] **Step 2: Write the failing test** `src/components/__tests__/AreaHeader.test.tsx`

```tsx
import { act, fireEvent, render } from '@testing-library/react-native';
import { AreaHeader } from '../AreaHeader';
import { TabScreen } from '../TabScreen';
import { useSession } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Text } from 'react-native';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
let mockUnread = 3;
jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => mockUnread }));

beforeEach(() => { mockPush.mockClear(); mockUnread = 3; useSession.setState({ lang: 'en', demo: true }); });
const view = (node: React.ReactElement) => render(withQueryClient(withSafeArea(node)));

test('profile at the start, the title, the Inbox bell with its count, the Assistant', async () => {
  const r = await view(<AreaHeader title="Money" />);
  expect(r.getByLabelText('Settings')).toBeTruthy();
  expect(r.getByText('Money')).toBeTruthy();
  expect(r.getByLabelText(/^Inbox/)).toBeTruthy();
  expect(r.getByText('3')).toBeTruthy();
  expect(r.getByLabelText('Assistant')).toBeTruthy();
});

test('each button opens its place', async () => {
  const r = await view(<AreaHeader title="Plan" />);
  await act(async () => { fireEvent.press(r.getByLabelText('Settings')); });
  await act(async () => { fireEvent.press(r.getByLabelText(/^Inbox/)); });
  await act(async () => { fireEvent.press(r.getByLabelText('Assistant')); });
  expect(mockPush.mock.calls.map((c) => c[0])).toEqual(['/settings', '/inbox', '/assistant']);
});

test('no unread: the bell is plain "Inbox" and shows no count', async () => {
  mockUnread = 0;
  const r = await view(<AreaHeader title="Agenda" />);
  expect(r.getByLabelText('Inbox')).toBeTruthy();
  expect(r.queryByText('0')).toBeNull();
});

test('a TabScreen draws the area header, a TabScreen with back draws the back header instead', async () => {
  const a = await view(<TabScreen title="Money"><Text>body</Text></TabScreen>);
  expect(a.getByLabelText('Assistant')).toBeTruthy();
  a.unmount();
  const b = await view(<TabScreen title="Transactions" back={{ label: 'Money', onPress: jest.fn() }}><Text>body</Text></TabScreen>);
  expect(b.getByText('Money')).toBeTruthy();
  expect(b.queryByLabelText('Assistant')).toBeNull();
});
```

- [ ] **Step 3: Run, see it fail**

Run: `npx jest src/components/__tests__/AreaHeader.test.tsx`
Expected: FAIL, `Cannot find module '../AreaHeader'`.

- [ ] **Step 4: Implement** `src/components/AreaHeader.tsx`

```tsx
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Txt } from './primitives/Txt';
import { IconButton } from './IconButton';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useUnreadAlertCount } from '@/hooks/useUnreadAlertCount';
import { t } from '@/i18n';
import { inboxUnread } from '@/i18n/compose';
import { color as palette } from '@theme';

// The header of every area root (prototype frame AreaHeader, Clarity C2): the profile icon at the start (it opens Settings), the
// area title, then at the end the Inbox bell with its unread count and the Assistant. `light`: on the Today sky (white title,
// glass buttons). Replaces the brand bar and the side menu button.
export function AreaHeader({ title, light }: { title: string; light?: boolean }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const unread = useUnreadAlertCount();
  const { space } = useTheme();
  return (
    <View testID="area-header" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, paddingHorizontal: space.screen, paddingBottom: light ? 0 : 8 }}>
      <IconButton name="user" label={t('settings', lang)} glass={light} onPress={() => router.push('/settings')} />
      <Txt style="title" color={light ? palette.light['on-brand'] : undefined} textStyle={{ flex: 1, minWidth: 0 }}>{title}</Txt>
      <View style={{ flexDirection: 'row', gap: 4, marginEnd: -8 }}>
        <IconButton name="bell" count={unread} glass={light} label={unread > 0 ? inboxUnread(unread, lang) : t('inbox', lang)} onPress={() => router.push('/inbox')} />
        <IconButton name="sparkle" glass={light} label={t('assistant', lang)} onPress={() => router.push('/assistant')} />
      </View>
    </View>
  );
}
```
The row mirrors by itself (`flexDirection: 'row'` follows the app's RTL direction), so the file needs no `dirOf`.

`src/components/TabScreen.tsx`: change `FrameProps` and `TabFrame` (remove the `BrandBar`, `ScreenHeader menu` and `useHeaderIcons` imports and uses):

```tsx
import { AreaHeader } from './AreaHeader';
import { ScreenHeader } from './ScreenHeader';

interface FrameProps { testID?: string; title: string; sky?: 'on' | 'negative'; back?: { label: string; onPress: () => void } }

function TabFrame({ testID, title, sky, back, children }: FrameProps & { children: ReactNode }) {
  const { color } = useTheme();
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: sky === 'negative' ? color['hero-negative-1'] : sky ? color['hero-1'] : color.paper }}>
      {/* An area root has the area header; a pushed screen that still lives in a tab's frame (Transactions) has a back header and draws its own title. */}
      {back ? <ScreenHeader back={back} /> : <AreaHeader title={title} light={!!sky} />}
      {children}
    </View>
  );
}
```
and thread `back` through `TabScreen` and `TabSectionList` (`{ testID, title, sky, back, children, … }` into `<TabFrame testID={testID} title={title} sky={sky} back={back}>`; remove `sync` and `settings` from both signatures). Update the file header comment (no brand bar, no menu button).

`src/screens/Today.tsx`: remove the `sync={…}` and `settings` props from `<TabScreen …>` (Task 7 places the sync line); `src/screens/Inbox.tsx` stops importing `useHeaderIcons` only if it used it (it mentions it in a comment: leave the comment text that names `useUnreadAlertCount`). Delete `src/hooks/useHeaderIcons.ts`. In tests: `Insights.test.tsx`, `Plan.test.tsx`, `Today.test.tsx`, `Transactions.test.tsx`, `lists.perf.test.tsx` mock `useHeaderIcons`: change each `jest.mock('@/hooks/useHeaderIcons', …)` to `jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => 0 }))`, and fix assertions about the old menu or brand bar to the area header (profile `Settings`, `Assistant`).

- [ ] **Step 5: Run the touched tests and the type check**

Run: `npx jest src/components/__tests__/AreaHeader.test.tsx src/screens/__tests__/Insights.test.tsx src/screens/__tests__/Plan.test.tsx src/screens/__tests__/Transactions.test.tsx && npx tsc --noEmit`
Expected: AreaHeader PASS; screen tests PASS except assertions that Tasks 7 to 10 own (Today, Plan rows, Transactions back): note them, do not weaken them.

- [ ] **Step 6: Commit**

```bash
git add -A src
git commit -m "Clarity C3: one area header (profile, title, Inbox, Assistant) for every area root; brand bar and menu button leave TabScreen" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: The + button and its sheets

Lane H. After Task 4.

**Files:**
- Create: `src/components/PlusFab.tsx`, `src/components/sheets/Plus.tsx`, `src/components/__tests__/PlusFab.test.tsx`
- Modify: `src/state/overlay.ts` (SheetId, SHEET_IDS), `src/components/sheets/index.ts`, `app/(tabs)/_layout.tsx`, `tools/design-sync/tests/routes.json` (two sheet entries, `planned`)

**Interfaces:**
- Produces: `PlusFab` (mounted beside the tabs; visible on `FAB_ROOTS`), `FAB_ROOTS`; sheets `'plus'` (`Plus`) and `'plus-plan'` (`PlusPlan`); every prototype sheet id is `sh-` + the SheetId (`sh-plus`, `sh-plus-plan`).
- Consumes: sheets `cash`, `task-add`, `candidate`, `income`, `check`; route `/scan`.

- [ ] **Step 1: Write the failing test** `src/components/__tests__/PlusFab.test.tsx`

```tsx
import { act, fireEvent, render } from '@testing-library/react-native';
import { PlusFab } from '../PlusFab';
import { Plus, PlusPlan } from '../sheets/Plus';
import { useOverlay, sheetIdFromPrototype } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';

let mockPath = '/';
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useRouter: () => ({ push: mockPush }) }));

beforeEach(() => { mockPath = '/'; mockPush.mockClear(); useOverlay.setState({ sheet: null }); useSession.setState({ lang: 'en', demo: true }); });

test.each(['/', '/money', '/plan', '/agenda'])('the + button shows on %s', async (p) => {
  mockPath = p;
  const r = await render(withSafeArea(<PlusFab />));
  expect(r.getByTestId('plus-fab')).toBeTruthy();
});

test.each(['/shopping', '/money/transactions', '/money/receipts/2', '/plan/fixed', '/settings', '/inbox', '/assistant', '/scan', '/shopping/lists/x'])('and not on %s', async (p) => {
  mockPath = p;
  const r = await render(withSafeArea(<PlusFab />));
  expect(r.queryByTestId('plus-fab')).toBeNull();
});

test('pressing it opens the plus sheet', async () => {
  const r = await render(withSafeArea(<PlusFab />));
  await act(async () => { fireEvent.press(r.getByTestId('plus-fab')); });
  expect(useOverlay.getState().sheet?.id).toBe('plus');
});

test('the prototype ids sh-plus and sh-plus-plan map to sheets', () => {
  expect(sheetIdFromPrototype('sh-plus')).toBe('plus');
  expect(sheetIdFromPrototype('sh-plus-plan')).toBe('plus-plan');
});

test('the plus sheet has the six entries, each doing what the prototype says', async () => {
  const r = await render(withSafeArea(<Plus />));
  for (const label of ['Scan a receipt', 'Cash payment', 'Appointment', 'Reminder or to-do', 'Fixed cost or income', 'Can I afford it?']) expect(r.getByText(label)).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Cash payment')); });
  expect(useOverlay.getState().sheet?.id).toBe('cash');
  await act(async () => { fireEvent.press(r.getByText('Appointment')); });
  expect(useOverlay.getState().sheet?.id).toBe('task-add');
  await act(async () => { fireEvent.press(r.getByText('Reminder or to-do')); });
  expect(useOverlay.getState().sheet?.id).toBe('task-add');
  await act(async () => { fireEvent.press(r.getByText('Fixed cost or income')); });
  expect(useOverlay.getState().sheet?.id).toBe('plus-plan');
  await act(async () => { fireEvent.press(r.getByText('Can I afford it?')); });
  expect(useOverlay.getState().sheet?.id).toBe('check');
  await act(async () => { fireEvent.press(r.getByText('Scan a receipt')); });
  expect(mockPush).toHaveBeenCalledWith('/scan');
});

test('plus-plan opens the fixed-cost and the income sheets over the current screen', async () => {
  const r = await render(withSafeArea(<PlusPlan />));
  await act(async () => { fireEvent.press(r.getByText('Fixed cost')); });
  expect(useOverlay.getState().sheet?.id).toBe('candidate');
  await act(async () => { fireEvent.press(r.getByText('Income')); });
  expect(useOverlay.getState().sheet?.id).toBe('income');
  expect(mockPush).not.toHaveBeenCalled();
});
```
(Labels come from `i18n/en.json`, regenerated in C2; if `Plus` renders a translated string by id and the English differs from the prototype text, the prototype text wins: fix the id.)

- [ ] **Step 2: Run, see it fail**

Run: `npx jest src/components/__tests__/PlusFab.test.tsx`
Expected: FAIL, `Cannot find module '../PlusFab'`.

- [ ] **Step 3: Implement.** `src/state/overlay.ts`: add `'plus' | 'plus-plan'` to `SheetId` and to `SHEET_IDS`; remove `'nibud'` in Task 14 (not now); `'menu'` stays (the side menu, Task 6). `src/components/sheets/index.ts` registry:

```ts
  // The + button (Clarity C3): the six things to add, and the second step of "Fixed cost or income".
  'plus': () => require('./Plus').Plus,
  'plus-plan': () => require('./Plus').PlusPlan,
```

`src/components/sheets/Plus.tsx`:

```tsx
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { List } from '../List';
import { ListRow } from '../ListRow';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';

// prototype/parts/areas/shell-sheets.html Sheet/Plus and Sheet/PlusPlan (Clarity C2). Appointment and Reminder or to-do both open the
// to-do sheet until C4 gives them the full form; Fixed cost and Income open the existing editors over the screen the owner is on.
export function Plus() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { openSheet, closeSheet } = useOverlay();
  const rows = [
    { key: 'scan', label: t('scan-a-receipt', lang), icon: 'camera' as const, tile: color.brand, go: () => { closeSheet(); router.push('/scan'); } },
    { key: 'cash', label: t('cash-payment', lang), icon: 'cash' as const, tile: categoryColor('inkomen'), go: () => openSheet('cash') },
    { key: 'appointment', label: t('appointment', lang), icon: 'calendar' as const, tile: categoryColor('vers'), go: () => openSheet('task-add') },
    { key: 'reminder', label: t('reminder-or-to-do', lang), icon: 'flag' as const, tile: categoryColor('bezorgd'), go: () => openSheet('task-add') },
    { key: 'plan', label: t('fixed-cost-or-income', lang), icon: 'bank' as const, tile: categoryColor('wonen'), go: () => openSheet('plus-plan') },
    { key: 'afford', label: t('can-i-afford-it', lang), icon: 'scale' as const, tile: color.brand, go: () => openSheet('check') },
  ];
  return (
    <>
      <Txt style="title">{t('add', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <List>
          {rows.map((r) => <ListRow key={r.key} title={r.label} tile={{ icon: r.icon, color: r.tile }} chevron onPress={r.go} />)}
        </List>
      </View>
    </>
  );
}

export function PlusPlan() {
  const lang = useSession((s) => s.lang);
  const openSheet = useOverlay((s) => s.openSheet);
  return (
    <>
      <Txt style="title">{t('add-to-your-plan', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <List>
          <ListRow two title={t('fixed-cost', lang)} sub={t('a-cost-that-repeats-like-rent', lang)} tile={{ icon: 'bank', color: categoryColor('wonen') }} chevron onPress={() => openSheet('candidate')} />
          <ListRow two title={t('income', lang)} sub={t('regular-money-in', lang)} tile={{ icon: 'cash', color: categoryColor('inkomen') }} chevron onPress={() => openSheet('income')} />
        </List>
      </View>
    </>
  );
}
```
(Category keys `inkomen`, `vers`, `bezorgd`, `wonen` are the ones the prototype tiles use; `categoryColor` accepts the keys the hub code passes, as `categoryColor('vers')` in `hub.ts`. The `t('…')` ids are the slugs of the English: `scan-a-receipt`, `cash-payment`, `appointment`, `reminder-or-to-do`, `fixed-cost-or-income`, `can-i-afford-it`, `add`, `add-to-your-plan`, `fixed-cost`, `a-cost-that-repeats-like-rent`, `income`, `regular-money-in`; the idLiterals test fails on a typo.)

`src/components/PlusFab.tsx`:

```tsx
import { LinearGradient } from 'expo-linear-gradient';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './Icon';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useOverlay } from '@/state/overlay';
import { color as palette } from '@theme';
import { t } from '@/i18n';

// The + button (Clarity C3, spec section 1): above the tab bar at the end edge (right in LTR, left in RTL) on the four area roots
// that have it. Shopping has its own add row and no button; a pushed screen has none. It is mounted beside the tabs (app/(tabs)/_layout.tsx),
// not inside the bar, because Android only delivers touches inside a parent's bounds.
export const FAB_ROOTS: readonly string[] = ['/', '/money', '/plan', '/agenda'];
const BAR = 74; // TabBar's height without the device's bottom inset

export function PlusFab() {
  const pathname = usePathname();
  const { size, shadow, color } = useTheme();
  const insets = useSafeAreaInsets();
  const openSheet = useOverlay((s) => s.openSheet);
  if (!FAB_ROOTS.includes(pathname)) return null;
  return (
    <Press
      testID="plus-fab"
      accessibilityLabel={t('add')}
      onPress={() => openSheet('plus')}
      style={{ position: 'absolute', end: 16, bottom: BAR + insets.bottom + 16, width: size.fab, height: size.fab, borderRadius: size.fab / 2, ...boxShadow(shadow.fab) }}
    >
      <LinearGradient
        colors={[color['hero-2'], color['brand-deep']]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ width: size.fab, height: size.fab, borderRadius: size.fab / 2, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name="plus" size={26} color={palette.light['on-brand']} strokeWidth={2.25} />
      </LinearGradient>
    </Press>
  );
}
```
(The gradient uses `color['hero-2']` and `color['brand-deep']` from `useTheme()` exactly as the old centre button in `TabBar.tsx` did, so dark mode keeps its own colours.)

`app/(tabs)/_layout.tsx`: wrap the `Tabs` and the button:

```tsx
import { View } from 'react-native';
import { PlusFab } from '@/components/PlusFab';
// … inside TabsLayout's return:
    <View style={{ flex: 1 }}>
      <Tabs …>…</Tabs>
      <PlusFab />
    </View>
```
(the existing `<Tabs …>` block unchanged). Add the two sheet entries to `tools/design-sync/tests/routes.json` `sheets` if C2 did not (`"sh-plus": { "route": "/?sheet=sh-plus", "status": "planned", "label": "Plus" }`, same for `sh-plus-plan`).

- [ ] **Step 4: Run, see it pass**

Run: `npx jest src/components/__tests__/PlusFab.test.tsx src/i18n/__tests__/idLiterals.test.ts && npx tsc --noEmit`
Expected: PASS (13 cases in PlusFab, idLiterals finds every id in `i18n/en.json`).

- [ ] **Step 5: Commit**

```bash
git add -A src app tools/design-sync/tests/routes.json
git commit -m "Clarity C3: the + button on the four area roots, its sheet and the fixed-cost-or-income step" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: The side menu as unique links (and the brand bar removed)

Lane H. After Task 5.

**Owner, 10 Oct 2026** (spec section 1, Side menu; C2 Task 10b): the side menu stays, holds only destinations that the tab bar and the header do not reach, each once, and its groups are plain headings that are always open. This task rebuilds the existing drawer from the C2 `sh-menu` frame rather than deleting it: the collapsing machinery and the brand bar go, `NavDrawer`, the `menu` sheet and the `features.ts` registry stay.

**Files:**
- Delete: `src/hooks/useDrawerGroups.ts`, `src/state/drawerGroups.ts`, `src/components/BrandBar.tsx` (after moving `Wordmark`)
- Modify: `src/navigation/features.ts` (the registry), `src/navigation/__tests__/features.test.ts`, `src/components/NavDrawer.tsx`, `src/components/sheets/Menu.tsx`, `src/components/__tests__/NavDrawer.test.tsx`, `src/components/AreaHeader.tsx` (the menu button, Task 4's component), `src/components/ScreenHeader.tsx`, `src/test-utils/preloadNative.ts`, `src/__tests__/tokenSizes.test.ts`, `src/screens/__tests__/{Lists,Stores,lists.perf}.test.tsx`

**Interfaces:**
- Produces: `FEATURES` equal to the C2 `sh-menu` rows, in order, with the C3 routes:

| group | key | route | icon | label |
|---|---|---|---|---|
| money | transactions | `/money/transactions` | `tx` | Transactions |
| money | leaks | `/money/leaks` | `drop` | Leaks |
| money | rising | `/money/rising` | `trend` | Rising |
| money | compare | `/money/compare` | `compare` | Compare |
| plan | income | `/plan/income` | `cash` | Income |
| plan | fixed | `/plan/fixed` | `bank` | Fixed costs |
| plan | outstanding | `/plan/outstanding` | `coins` | Outstanding |
| plan | budgets | `/plan/budgets` | `scale` | Budgets |
| plan | goals | `/plan/goals` | `star` | Savings |
| plan | shared | `/plan/shared` | `users` | Shared |
| plan | wishlist | `/plan/wishlist` | `bookmark` | Wishes |
| shopping | products | `/shopping/products` | `cart` | Products |
| shopping | shops | `/shopping/shops` | `store` | Shops |
| settings | sources | `/settings/sources` | `bank` | Sources |
| settings | household | `/settings/household` | `users` | Household |

  `FeatureGroup = 'money' | 'plan' | 'shopping' | 'settings'`; `GROUP_ORDER` in that order; `GROUP_LABEL` uses the area names' i18n ids. No `badge`, no `SETTINGS_FEATURE` footer, no `GROUP_DEFAULT_OPEN`. Labels are the i18n ids Task 11 of C2 generated for those strings (read `i18n/en.json`). C5 replaces the three Leaks/Rising/Compare rows with one `changed` row → `/money/changed`.

- [ ] **Step 1: The failing proof.** In `src/navigation/__tests__/features.test.ts` replace the tests with:

```ts
import { FEATURES, GROUP_ORDER } from '../features';
import legacy from '../legacyRoutes.json';

const TAB_ROOTS = ['/', '/money', '/plan', '/agenda', '/shopping'];
const HEADER = ['/inbox', '/assistant', '/settings'];

test('the side menu holds only unique links: no tab root, no header target, no duplicate, no legacy route', () => {
  const routes = FEATURES.map((f) => f.route);
  expect(new Set(routes).size).toBe(routes.length);
  for (const r of routes) {
    expect(TAB_ROOTS).not.toContain(r);
    expect(HEADER).not.toContain(r);
    expect(Object.keys(legacy)).not.toContain(r);
  }
  expect(routes).toEqual(['/money/transactions', '/money/leaks', '/money/rising', '/money/compare', '/plan/income', '/plan/fixed', '/plan/outstanding', '/plan/budgets', '/plan/goals', '/plan/shared', '/plan/wishlist', '/shopping/products', '/shopping/shops', '/settings/sources', '/settings/household']);
  expect(GROUP_ORDER).toEqual(['money', 'plan', 'shopping', 'settings']);
});
```
(If `legacyRoutes.json` has another shape, read its keys the way Task 1's test does.) In `NavDrawer.test.tsx`: every group title renders as a heading (`accessibilityRole="header"`) and is not pressable; every row is visible at open (no collapsed group); pressing a row navigates and closes; the current route's row has `accessibilityState.selected`. Add to `src/components/__tests__/PlusFab.test.tsx`:

```tsx
import fs from 'node:fs';
import path from 'node:path';

test('the menu has no collapsing and the brand bar is gone', () => {
  const src = path.resolve(__dirname, '../..');
  for (const f of ['state/drawerGroups.ts', 'hooks/useDrawerGroups.ts', 'components/BrandBar.tsx']) {
    expect(fs.existsSync(path.join(src, f))).toBe(false);
  }
  expect(fs.readFileSync(path.join(src, 'components/AreaHeader.tsx'), 'utf8')).toMatch(/openSheet\('menu'\)/);
});
```
Run: `npx jest src/navigation/__tests__/features.test.ts src/components/__tests__/NavDrawer.test.tsx src/components/__tests__/PlusFab.test.tsx`
Expected: FAIL.

- [ ] **Step 2: Rebuild**

```bash
git rm -q src/hooks/useDrawerGroups.ts src/state/drawerGroups.ts
grep -rn "Wordmark" src --include=*.tsx | grep -v "BrandBar.tsx"
```
`Wordmark` (exported by `BrandBar.tsx`) is used by `AboutLockup.tsx`, the drawer head and maybe a splash: move it verbatim into `src/components/Brand.tsx` (it already holds the mark), repoint the imports, then `git rm src/components/BrandBar.tsx`. Then:
  - `src/navigation/features.ts`: the registry above; keep `currentFeatureKey` (longest route prefix) and drop `planned` if nothing uses it.
  - `src/components/NavDrawer.tsx` / `sheets/Menu.tsx`: draw the prototype `sh-menu` exactly: the drawer head (mark and wordmark), then per group a plain title (`accessibilityRole="header"`, not pressable, no chevron, no badge sum) and its rows, all always visible; no footer Settings row. The panel stays a start-edge drawer (right in RTL) as today.
  - `src/components/AreaHeader.tsx`: a menu `IconButton` (`icon="menu"`, label `t('menu')`, `testID="header-menu"`) first, before the profile button, `onPress={() => openSheet('menu')}`; keep the focus return (`returnFocus`) the drawer already supports. Update the header comment ("Replaces the brand bar and the side menu button" becomes "Replaces the brand bar; the menu button opens the side menu of unique links").
  - `src/components/ScreenHeader.tsx`: remove the old `menu` prop, `menuRef` and its `IconButton` (pushed screens have no menu); `sky` and `afterBrandBar` go if nothing passes them (`grep -rn "afterBrandBar\|sky=" src`).
  - `src/test-utils/preloadNative.ts`, `src/__tests__/tokenSizes.test.ts`, `Lists.test.tsx`, `Stores.test.tsx`, `lists.perf.test.tsx`: fix the drawer mocks and assertions the build errors point at (`GROUP_DEFAULT_OPEN`, `useDrawerGroups`, old group keys).
  - The persisted setting `drawer.groups` is no longer read; nothing writes it. Leave the stored key (harmless); do not migrate.

- [ ] **Step 3: Run the proof, the type check and the leftovers grep**

Run: `npx jest src/navigation src/components/__tests__/NavDrawer.test.tsx src/components/__tests__/PlusFab.test.tsx && npx tsc --noEmit && grep -rn "useDrawerGroups\|drawerGroups\|GROUP_DEFAULT_OPEN\|SETTINGS_FEATURE\|BrandBar" src app | grep -v "__tests__/PlusFab"`
Expected: PASS, `tsc` clean, grep prints nothing.

- [ ] **Step 4: Commit**

```bash
git add -A src app
git commit -m "Clarity C3: the side menu as unique links (groups always open); the brand bar removed"
```

### Task 7: Today

Lane A. After Tasks 3 and 4. Frame ids: `today`, `today-setup`, `today-payday`, `today-negative`, `today-nopayday` (references in `design/reference/<lang>/`).

**Files:**
- Modify: `src/screens/Today.tsx`, `src/hooks/useToday.ts`, `src/screens/__tests__/Today.test.tsx`, `src/hooks/__tests__/useToday.test.ts`
- Delete (after the review card goes): `src/components/QuickAction.tsx` only if nothing else imports it (`grep -rn "QuickAction" src`)

**Interfaces:**
- Produces: the Today screen with no quick-action row, one "Can I afford it?" button, no review card, the sync status as the last quiet line, setup and banners pointing at Settings → Sources.
- Consumes: `openSheet('check')`, `ROUTES.sources`.

- [ ] **Step 1: Read the references.** Open `design/reference/en/today.png`, `today-setup.png`, `today-payday.png` and `ar/today.png`. Differences from the current screen: the header (done by Task 4), the single full-width button under the hero, no weekly-review card, the quiet sync line at the bottom, setup checklist of three steps ending in "Add a source".

- [ ] **Step 2: Write the failing tests** (edit `src/screens/__tests__/Today.test.tsx`; use the file's own render helper `renderToday`)

```tsx
test('the quick actions are one button: Can I afford it?', async () => {
  const r = await renderToday();
  expect(r.getByText('Can I afford it?')).toBeTruthy();
  expect(r.queryByText('Wish')).toBeNull();
  expect(r.queryByText('Cash')).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Can I afford it?')); });
  expect(useOverlay.getState().sheet?.id).toBe('check');
});

test('there is no weekly-review card and nothing pushes /review', async () => {
  useSession.setState({ state: 'payday' });
  const r = await renderToday();
  expect(r.queryByText(/Weekly review/i)).toBeNull();
  expect(mockPush).not.toHaveBeenCalledWith('/review');
});

test('the hero says Left to spend', async () => {
  const r = await renderToday();
  expect(r.getByText('Left to spend')).toBeTruthy();
  expect(r.queryByText(/Safe to spend/i)).toBeNull();
});

test('the first run ends in one step that opens Settings → Sources', async () => {
  useSession.setState({ state: 'setup' });
  const r = await renderToday();
  expect(r.getByText('Add a source')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Add a source')); });
  expect(mockPush).toHaveBeenCalledWith('/settings/sources');
});

test('the sync status is the last quiet line, not in the header', async () => {
  const r = await renderToday();
  expect(r.getByTestId('sync-line')).toBeTruthy();
});
```
`src/hooks/__tests__/useToday.test.ts`: the existing test at line 174 (banners never contain `/plan/confirm`) stays; add

```ts
test('no review card (Weekly review is gone) and the setup steps are payday, backup and sources', () => {
  const m = buildToday({ ...base(), demo: false, state: 'setup' });
  expect(m.reviewCard).toBeUndefined();
  expect(m.setupChecklist?.steps.map((s) => s.key)).toEqual(['income', 'backup', 'sources']);
});
```
(Adjust `reviewCard` and `steps[*].key` to the model's real field names: `grep -n "reviewCard\|setupChecklist\|key: 'import'" src/hooks/useToday.ts`.)

- [ ] **Step 3: Run, see them fail**

Run: `npx jest src/screens/__tests__/Today.test.tsx src/hooks/__tests__/useToday.test.ts`
Expected: FAIL on the five new cases.

- [ ] **Step 4: Implement**
  - `Today.tsx`: replace the `QuickAction` block (`{isData && <QuickAction items={[…]} />}`) by
    ```tsx
    {isData && <Button label={t('can-i-afford-it', lang)} variant="secondary" icon="scale" onPress={() => openSheet('check')} />}
    ```
    inside a `<View style={{ marginTop: 12 }}>`; delete the `model.reviewCard` block and the `ReviewCard` and `QuickAction` imports; after the last section add `<View testID="sync-line" style={{ marginTop: 16 }}><SyncStatus state={syncing ? 'syncing' : model.sync.state} text={syncing ? t('updating', lang) : model.sync.text} /></View>`; remove the `sync={…}` and `settings` props if Task 4 left them.
  - `useToday.ts`: delete `reviewDue`, the `reviewCard` field and its import from `@/engine/review` (Task 14 deletes the engine); in `importBanner`/`bankBanner` and the setup checklist replace the three steps `import`, `backup`, `bank` by `income` (existing payday step if present), `backup` and `sources`: `{ key: 'sources', title: t('add-a-source', lang), sub: t('bank-statement-shop-apps-or-e-mail', lang), route: '/settings/sources' }`; `importBanner` and `bankBanner` become one `sourcesBanner` with `route: '/settings/sources'` and `action: t('add-a-source', lang)`. The ring text "1 of 4" becomes "1 of 3" (the checklist's `total`).
  - Names on this screen: the ids the audit flags in `Today.tsx`, `useToday.ts` and `HeroExplain.tsx` (`t('safe-to-spend')` and its siblings) become the ids of the C2 strings (`left-to-spend`, `fixed-costs`, `savings`): find them with `grep -n "t('safe-to-spend\|t('provisions\|t('goals\|t('check'" src/screens/Today.tsx src/hooks/useToday.ts src/components/sheets/HeroExplain.tsx`.
  - `SheetId` unchanged; `HeroExplain` rows link `/plan/fixed` and `/plan/goals` (it already does after Task 3).

- [ ] **Step 5: Run, see them pass**

Run: `npx jest src/screens/__tests__/Today.test.tsx src/hooks/__tests__/useToday.test.ts src/components/sheets && npx tsc --noEmit`
Expected: PASS. Then `npx jest src/hooks/__tests__/hooks.perf.test.ts -t today`; Expected: PASS, Today still at its statement budget (the change adds no query).

- [ ] **Step 6: Commit**

```bash
git add -A src
git commit -m "Clarity C3: Today (Can I afford it? button, no weekly-review card, sources step, Left to spend)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Money

Lane B. After Tasks 3 and 4. Frames `money`, `transactions`, `transactions-empty`, `tx-detail*`, `receipt-detail*`, `insights-category|leaks|movers|compare`.

**Files:**
- Modify: `src/screens/Insights.tsx`, `src/screens/Transactions.tsx`, `src/screens/InsightsCategory.tsx`, `src/screens/InsightsLeaks.tsx`, `src/screens/InsightsMovers.tsx`, `src/screens/InsightsCompare.tsx`, `src/screens/TransactionDetail.tsx`, `src/screens/ReceiptDetail.tsx` (back labels), `src/hooks/useInsights.ts` (drop health if only the overview used it), their tests
- Test: `src/screens/__tests__/Insights.test.tsx`, `Transactions.test.tsx`, `InsightsLeaks.test.tsx`, `InsightsMovers.test.tsx`, `InsightsCompare.test.tsx`, `InsightsCategory.test.tsx`

**Interfaces:**
- Produces: `screen-money` (the hub: a Transactions row, Breakdown, Trend, Planned vs actual, Groceries, E-mail receipts, a three-row What changed list); `/money/transactions` as a pushed screen with back label "Money".

- [ ] **Step 1: Read** `design/reference/en/money.png`, `transactions.png` and the C2 notes: R6 of C2 (hub content) and the Transactions row.

- [ ] **Step 2: Write the failing tests** (`src/screens/__tests__/Insights.test.tsx`, using its existing render helper; rename `screen-insights` to `screen-money`)

```tsx
test('the Money hub: Transactions row, What changed with its three rows, no Health block, no Leaks preview', async () => {
  const r = await renderInsights();
  expect(r.getByTestId('screen-money')).toBeTruthy();
  expect(r.getByText('Transactions')).toBeTruthy();
  expect(r.getByText('Bank and cash')).toBeTruthy();
  for (const label of ['What changed', 'Leaks', 'Rising', 'Compare']) expect(r.getByText(label)).toBeTruthy();
  expect(r.queryByText('Health')).toBeNull();
  expect(r.queryByText(/Online purchases/i)).toBeNull();
  expect(r.getByText('Receipts from e-mail')).toBeTruthy();
});

test('each row opens its place', async () => {
  const r = await renderInsights();
  for (const [label, route] of [['Transactions', '/money/transactions'], ['Leaks', '/money/leaks'], ['Rising', '/money/rising'], ['Compare', '/money/compare']] as const) {
    mockPush.mockClear();
    await act(async () => { fireEvent.press(r.getByText(label)); });
    expect(mockPush).toHaveBeenCalledWith(route);
  }
});

test('the Groceries link opens the Products screen of Shopping', async () => {
  const r = await renderInsights();
  await act(async () => { fireEvent.press(r.getAllByText('All')[1]); });
  expect(mockPush).toHaveBeenCalledWith('/shopping/products');
});
```
(The index of `All` links and `mockPush` follow the file's existing names; `getAllByText('All')` order is Planned vs actual, Groceries.) `Transactions.test.tsx`:

```tsx
test('Transactions is a pushed screen with a back header to Money and its own title', async () => {
  const r = await renderTransactions();
  expect(r.getByTestId('screen-transactions')).toBeTruthy();
  expect(r.queryByLabelText('Assistant')).toBeNull();
  expect(r.getByText('Money')).toBeTruthy();
  expect(r.getAllByText('Transactions').length).toBeGreaterThan(0);
});

test('a transaction opens under Money', async () => {
  const r = await renderTransactions();
  await act(async () => { fireEvent.press(r.getAllByTestId(/^tx-row-/)[0]); });
  expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/money\/(transactions|purchases)\//));
});
```

- [ ] **Step 3: Run, see them fail**

Run: `npx jest src/screens/__tests__/Insights.test.tsx src/screens/__tests__/Transactions.test.tsx`
Expected: FAIL.

- [ ] **Step 4: Implement**
  - `Insights.tsx`: `testID="screen-money"`, `title={t('money', lang)}`; add below `CycleSelector`: `<List card><ListRow two title={t('transactions', lang)} sub={t('bank-and-cash', lang)} tile={{ icon: 'tx', color: color.brand }} chevron onPress={() => router.push('/money/transactions')} /></List>`; the Groceries `All` goes to `/shopping/products` (the codemod did it); the `Online purchases` section is `Receipts from e-mail` with link `Sources` pushing `ROUTES.sources`; delete the Leaks preview, the Narration card (and `useNarration`, `Narration`, `LeakRow`, `HealthFigure`, `OnlineShare` imports if unused after) and the Health section; append the three-row What changed list (`SectionHeader title={t('what-changed', lang)}`, rows Leaks `/money/leaks`, Rising `/money/rising`, Compare `/money/compare`, tiles `drop`, `trend`, `compare`). Remove from `useInsights` the health and narration reads this screen no longer renders (the health read stays in its own hook `useHealth` for `/plan/health`; verify with `grep -rn "useInsights" src`).
  - `Transactions.tsx`: `<TabSectionList testID="screen-transactions" title={t('transactions', lang)} back={{ label: t('money', lang), onPress: () => goBack(router, '/money') }} …>` and put `<Txt style="title" textStyle={{ marginTop: 4 }}>{t('transactions', lang)}</Txt>` first in the `header` content; the row push is `` `/money/${tx.kind === 'purchase' ? 'purchases' : 'transactions'}/${tx.id}` `` (the codemod already did it); `import-camt` empty action pushes `ROUTES.importStatement`.
  - Back labels of the pushed Money screens (each currently `t('insights', lang)` or `t('transactions', lang)`): `InsightsCategory`, `InsightsLeaks`, `InsightsMovers`, `InsightsCompare` say `t('money', lang)`; `TransactionDetail` says `t('transactions', lang)`; `ReceiptDetail` `t('back', lang)` stays. Each back uses `goBack(router, '/money')` (leaks, rising, compare, category) or `goBack(router, '/money/transactions')` (detail).
  - Movers screen title `Rising` (`t('rising', lang)`), `tr()` rule from C2.

- [ ] **Step 5: Run, see them pass**

Run: `npx jest src/screens/__tests__/Insights.test.tsx src/screens/__tests__/Transactions.test.tsx src/screens/__tests__/InsightsLeaks.test.tsx src/screens/__tests__/InsightsMovers.test.tsx src/screens/__tests__/InsightsCompare.test.tsx src/screens/__tests__/InsightsCategory.test.tsx src/screens/__tests__/TransactionDetail.test.tsx && npx tsc --noEmit`
Expected: PASS. Then `npx jest --runInBand --testPathIgnorePatterns=/node_modules/ src/hooks/__tests__/hooks.perf.test.ts -t insights`; Expected: PASS (the overview does fewer reads, not more).

- [ ] **Step 6: Commit**

```bash
git add -A src
git commit -m "Clarity C3: Money hub (Transactions row, What changed), Transactions pushed under Money, Money back labels" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Plan

Lane A. After Tasks 3 and 4. Frames `plan`, `plan-empty`, `plan-goals`, `plan-provisions`, `plan-wishlist`, `plan-budgets`, `plan-proposal`, `insights-health*`, `sharing-split*`.

**Files:**
- Modify: `src/screens/Plan.tsx`, `src/hooks/usePlan.ts`, `src/screens/PlanBudgets.tsx` (What-if button, Nibud link), `src/screens/InsightsHealth.tsx` (back label), `src/screens/settings/SharingSplit.tsx` (back label), `src/screens/PlanGoals.tsx`, `PlanProvisions.tsx`, `PlanWishlist.tsx`, `PlanLiabilities.tsx` (titles), tests
- Test: `src/screens/__tests__/Plan.test.tsx`, `PlanBudgets.test.tsx`, `src/hooks/__tests__/plan.test.ts`

**Interfaces:**
- Produces: the Plan hub: afford button, rows Income, Fixed costs, Yearly fixed costs, Savings, Budgets, Wishes, Outstanding, Shared, Health; the Plan empty state's link to Sources.

- [ ] **Step 1: Read** `design/reference/en/plan.png`, `plan-empty.png`.

- [ ] **Step 2: Write the failing tests** (`src/screens/__tests__/Plan.test.tsx`; its helper `renderPlan`)

```tsx
test('the hub: the afford button, the nine rows in order, no To confirm block', async () => {
  const r = await renderPlan();
  expect(r.getByText('Can I afford it?')).toBeTruthy();
  expect(r.queryByText(/To confirm/i)).toBeNull();
  const labels = ['Income', 'Fixed costs', 'Yearly fixed costs', 'Savings', 'Budgets', 'Wishes', 'Outstanding', 'Shared', 'Health'];
  const found = r.getAllByTestId('plan-row').map((n) => n.props.accessibilityLabel ?? '');
  expect(labels.every((l) => r.getByText(l))).toBe(true);
  expect(found.length).toBe(labels.length);
});

test('Shared opens Plan → Shared, Health opens Plan → Health', async () => {
  const r = await renderPlan();
  await act(async () => { fireEvent.press(r.getByText('Shared')); });
  expect(mockPush).toHaveBeenCalledWith('/plan/shared');
  await act(async () => { fireEvent.press(r.getByText('Health')); });
  expect(mockPush).toHaveBeenCalledWith('/plan/health');
});

test('the empty Plan sends the owner to Sources', async () => {
  useSession.setState({ state: 'empty' });
  const r = await renderPlan();
  await act(async () => { fireEvent.press(r.getByText('Add a source')); });
  expect(mockPush).toHaveBeenCalledWith('/settings/sources');
});

test('Budgets has no What-if button and no Nibud profile link', async () => {
  // in PlanBudgets.test.tsx with its renderBudgets helper
});
```
(Put the last case in `PlanBudgets.test.tsx`:

```tsx
test('no What if button, no Nibud profile link; the reference column is Typical', async () => {
  const r = await renderBudgets();
  expect(r.queryByText(/What if/i)).toBeNull();
  expect(r.queryByText(/Nibud/i)).toBeNull();
  expect(r.getByText('Typical')).toBeTruthy();
  expect(useOverlay.getState().sheet).toBeNull();
});
```
and, in `plan.test.ts`, the model test:

```ts
test('plan rows after Clarity: shared and health appended, no contracts, demo values only in demo', () => {
  const rows = buildPlan({ ...planInput(), demo: true }).rows;
  expect(rows.map((r) => r.key)).toEqual(['income', 'fixed', 'provisions', 'goals', 'budgets', 'wishlist', 'liabilities', 'shared', 'health']);
  expect(rows.find((r) => r.key === 'shared')?.value).toBe('You owe Sara € 42');
  const real = buildPlan({ ...planInput(), demo: false }).rows;
  expect(real.find((r) => r.key === 'shared')?.value).toBe('');
});
```
(use the file's actual builder and fixture names: `grep -n "export function build\|const planInput\|function input" src/hooks/usePlan.ts src/hooks/__tests__/plan.test.ts`.)

- [ ] **Step 3: Run, see them fail**

Run: `npx jest src/screens/__tests__/Plan.test.tsx src/screens/__tests__/PlanBudgets.test.tsx src/hooks/__tests__/plan.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement**
  - `usePlan.ts` rows: keep the codemod's routes; rename the label ids to the C2 strings (`provisions-calendar` becomes `yearly-fixed-costs`, `savings-goals` becomes `savings`, `wishlist` becomes `wishes`); delete the `contracts` row; append

    ```ts
    { key: 'shared', label: t('shared', i.lang), icon: 'users', colorKey: 'vers', value: i.demo ? tr('You owe Sara € 42', i.lang) : '', route: '/plan/shared' },
    { key: 'health', label: t('health', i.lang), icon: 'heart', colorKey: CATEGORY_KEY.income, value: i.demo ? t('savings-rate-6', i.lang) : '', route: '/plan/health' },
    ```
    (ids per the C2 dictionary: `shared`, `health`; the value strings are the lane's `Savings rate 6 %` and `You owe Sara € 42` keys, `grep` for their ids in `i18n/en.json`).
  - `Plan.tsx`: delete the "To confirm" section header, the three count chips, `plan-confirm-preview` and their imports (`Chip variant="count"`, `fixedCostsCount`, `incomeCount`, `senders`, `viewAll`); add under the header `<Button label={t('can-i-afford-it', lang)} variant="secondary" icon="scale" onPress={() => openSheet('check')} />`; the empty state's action: `{ label: t('add-a-source', lang), onPress: () => router.push('/settings/sources') }`; each row carries `testID="plan-row"`. The model's `counts` and the confirm queue reads in `usePlan` (candidates, senders) are removed if C0 left them unused (`grep -n "counts\|candidates" src/hooks/usePlan.ts`; delete what no test or screen reads).
  - `PlanBudgets.tsx`: delete the What-if button and its route push, delete the Nibud profile `Press` (`openSheet('nibud', …)`) and `model.nibudLine`/`model.profile` reads, rename the column header id `nibud` to `typical` (`t('typical', lang)`); `useBudgets.ts` drops `profile` and `nibudLine` from its model.
  - Re-homed screens: `InsightsHealth` back label `t('plan', lang)` with `goBack(router, '/plan')`; `SharingSplit` title `t('shared', lang)`, back label `t('plan', lang)` with `goBack(router, '/plan')`; `PlanProvisions` title `t('yearly-fixed-costs', lang)`, `PlanGoals` `t('savings', lang)`, `PlanWishlist` `t('wishes', lang)`.
  - The `data-tab` equivalent: all of these are under `/plan/...`, which is the Plan tab's stack; nothing more to do.

- [ ] **Step 5: Run, see them pass**

Run: `npx jest src/screens/__tests__/Plan.test.tsx src/screens/__tests__/PlanBudgets.test.tsx src/hooks/__tests__/plan.test.ts src/screens/__tests__/PlanGoals.test.tsx src/screens/__tests__/PlanWishlist.test.tsx src/screens/__tests__/InsightsHealth.test.tsx && npx tsc --noEmit`
Expected: PASS. (`PlanWhatIf.test.tsx` and the What-if hook tests are removed in Task 14.)

- [ ] **Step 6: Commit**

```bash
git add -A src
git commit -m "Clarity C3: Plan hub (Can I afford it?, Shared, Health, Yearly fixed costs, Savings, Wishes), Budgets without What-if and Nibud profile" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Shopping

Lane B. After Tasks 3 and 4. Frames `shopping`, `shopping-empty`, `list-detail*`, `stores*`, `store-detail*`, `insights-groceries|subcategory|product`.

**Files:**
- Modify: `src/screens/Lists.tsx`, `src/screens/Stores.tsx`, `src/screens/StoreDetail.tsx`, `src/screens/InsightsGroceries.tsx`, `InsightsSubcategory.tsx`, `InsightsProduct.tsx`, `src/screens/ListDetail.tsx`, `src/components/sheets/NewList.tsx`, `ListSettings.tsx` (route targets are codemod-done; back labels here), tests
- Test: `src/screens/__tests__/Lists.test.tsx`, `Stores.test.tsx`, `InsightsGroceries.test.tsx`, `StoreDetail.test.tsx`, `ListDetail.test.tsx`

**Interfaces:**
- Produces: `screen-shopping` (and `-empty`): the area header, an "Add an item" row, the lists, a two-row Browse card (Products, Shops); no + button.

- [ ] **Step 1: Read** `design/reference/en/shopping.png`, `shopping-empty.png`, `ar/shopping.png`.

- [ ] **Step 2: Write the failing tests** (`Lists.test.tsx`; helper `renderLists`)

```tsx
test('Shopping is an area root: the area header, Add an item, the lists, Browse with Products and Shops', async () => {
  const r = await renderLists();
  expect(r.getByTestId('screen-shopping')).toBeTruthy();
  expect(r.getByLabelText('Assistant')).toBeTruthy();
  expect(r.getByText('Add an item')).toBeTruthy();
  expect(r.getByText('Browse')).toBeTruthy();
  expect(r.getByText('Products')).toBeTruthy();
  expect(r.getByText('Shops')).toBeTruthy();
});

test('Products and Shops open under Shopping, a list opens under Shopping too', async () => {
  const r = await renderLists();
  await act(async () => { fireEvent.press(r.getByText('Products')); });
  expect(mockPush).toHaveBeenCalledWith('/shopping/products');
  await act(async () => { fireEvent.press(r.getByText('Shops')); });
  expect(mockPush).toHaveBeenCalledWith('/shopping/shops');
  await act(async () => { fireEvent.press(r.getByText('Monthly Sep')); });
  expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/shopping\/lists\/\d+$/));
});

test('Add an item opens the add-item sheet for the first open list', async () => {
  const r = await renderLists();
  await act(async () => { fireEvent.press(r.getByText('Add an item')); });
  expect(useOverlay.getState().sheet?.id).toBe('add-item');
});

test('the empty Shopping offers New list and still shows Browse', async () => {
  useSession.setState({ state: 'empty' });
  const r = await renderLists();
  expect(r.getByTestId('screen-shopping-empty')).toBeTruthy();
  expect(r.getByText('Shops')).toBeTruthy();
});
```
`Stores.test.tsx` and `InsightsGroceries.test.tsx`: add `expect(...).toHaveBeenCalledWith` for back with label `Shopping` (`getByText('Shopping')`), and the groceries title `Products`; the product row pushes `/shopping/products/<slug>`.

- [ ] **Step 3: Run, see them fail**

Run: `npx jest src/screens/__tests__/Lists.test.tsx src/screens/__tests__/Stores.test.tsx src/screens/__tests__/InsightsGroceries.test.tsx`
Expected: FAIL.

- [ ] **Step 4: Implement**
  - `Lists.tsx`: from `<ScreenHeader back…/>` + own list to the area root: use `TabScreen` (if the body is a `ScrollView`) or `TabSectionList` (if it is a virtualised list; `grep -n "FlatList\|SectionList\|ScrollView" src/screens/Lists.tsx` decides), `title={t('shopping', lang)}`, `testID={empty ? 'screen-shopping-empty' : 'screen-shopping'}`. First child: `<AddField label={t('add-an-item', lang)} onPress={() => openSheet('add-item', { listId: firstOpenListId })} />` (only when not empty; read `src/components/sheets/AddItem.tsx` for the prop it takes for the list, and pass exactly that; with no open list the row opens `new-list`). After the lists: `<SectionHeader title={t('browse', lang)} />` and `<List card><ListRow title={t('products', lang)} value={t('cheapest-shop-for-each', lang)} tile={{ icon: 'cart', color: categoryColor('boodschappen') }} chevron onPress={() => router.push('/shopping/products')} /><ListRow title={t('shops', lang)} value={shopsCount} tile={{ icon: 'store', color: color.brand }} chevron onPress={() => router.push('/shopping/shops')} /></List>`; `shopsCount` is the demo string `12 shops` in demo and the stores count (the `useStores` hook's length) outside demo, composed with the rule `[/^(\d+) shops$/, …]` from C2's Shopping lane (add the rule there if missing).
  - Back labels: `Stores` (shops list) `t('shopping', lang)` with `goBack(router, '/shopping')`; `InsightsGroceries` (Products) `t('shopping', lang)`; `InsightsSubcategory`, `InsightsProduct` keep their parent label; `InsightsGroceries`'s `Movers` link text becomes `t('rising', lang)` and pushes `/money/rising`; `StoreDetail` back `t('shops', lang)`; `ListDetail` back `t('shopping', lang)`.
  - Titles: `Stores.tsx` `t('shops', lang)`, `InsightsGroceries` `t('products', lang)`.
  - `Stores.tsx`'s empty action: `{ label: t('add-a-source', lang), onPress: () => router.push('/settings/sources') }` (the spec: the Sources entry replaces the import link in empty states; likewise `Transactions.tsx` empty action).

- [ ] **Step 5: Run, see them pass**

Run: `npx jest src/screens/__tests__/Lists.test.tsx src/screens/__tests__/Stores.test.tsx src/screens/__tests__/StoreDetail.test.tsx src/screens/__tests__/InsightsGroceries.test.tsx src/screens/__tests__/InsightsSubcategory.test.tsx src/screens/__tests__/InsightsProduct.test.tsx src/screens/__tests__/ListDetail.test.tsx && npx tsc --noEmit && npx jest --runInBand --testPathIgnorePatterns=/node_modules/ src/screens/__tests__/lists.perf.test.tsx`
Expected: PASS (the lists perf guard: 500 rows still mount at most 2x the cost of 20; opening a sheet re-renders no row).

- [ ] **Step 6: Commit**

```bash
git add -A src
git commit -m "Clarity C3: Shopping hub (Add an item, lists, Products and Shops), product and shop screens under Shopping" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Agenda root

Lane C. After Tasks 3 and 4. Frames `agenda`, `agenda-empty`, `agenda-shared`.

**Files:**
- Modify: `src/screens/Todo.tsx`, `src/screens/__tests__/Todo.test.tsx`, `app/(tabs)/agenda/index.tsx` (already `Todo`)
- (C4 replaces the component; nothing else changes here.)

**Interfaces:**
- Produces: `screen-agenda`, `screen-agenda-empty`, `screen-agenda-shared` rendered by the existing To-do component inside an area root.

- [ ] **Step 1: The failing tests** (`Todo.test.tsx`; helper `renderTodo`)

```tsx
test('the Agenda is an area root: area header, title Agenda, no back button, testIDs of the prototype ids', async () => {
  const r = await renderTodo();
  expect(r.getByTestId('screen-agenda')).toBeTruthy();
  expect(r.getByText('Agenda')).toBeTruthy();
  expect(r.getByLabelText('Assistant')).toBeTruthy();
  expect(r.queryByText('Today')).toBeNull();
});

test('empty: "Nothing on the agenda" and the mail-check button opens Settings → Assistant', async () => {
  useSession.setState({ state: 'empty' });
  const r = await renderTodo();
  expect(r.getByTestId('screen-agenda-empty')).toBeTruthy();
  expect(r.getByText('Nothing on the agenda')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText(/Turn on the mail check/)); });
  expect(mockPush).toHaveBeenCalledWith('/settings/assistant');
});

test('the shared frame keeps its sharing markers', async () => {
  useSession.setState({ state: 'shared' });
  const r = await renderTodo();
  expect(r.getByTestId('screen-agenda-shared')).toBeTruthy();
});
```
Run: `npx jest src/screens/__tests__/Todo.test.tsx`; Expected: FAIL (`screen-todo` today).

- [ ] **Step 2: Implement.** In `Todo.tsx` replace `<View testID={…todo…}><ScreenHeader back… /><SectionList …/></View>` by `<TabSectionList testID={state ? `screen-agenda-${state}` : 'screen-agenda'} title={t('agenda', lang)} header={…} sections=… renderItem=… …/>`, moving the existing SectionList props across (`TabSectionList` sets `contentContainerStyle`, `stickySectionHeadersEnabled`, `ListHeaderComponent` and `refreshControl` itself: do not pass those; the previous title `Txt` and the add field go into `header`). The empty-state strings: `Nothing on the agenda` is `t('nothing-on-the-agenda', lang)`; the button label the C2 string `Turn on the mail check, in Settings → Assistant`; its route is `ROUTES.assistantSettings` (the codemod already rewrote `/settings/ai`). Keep the `GROUP_TITLE` ids (`today-urgent`, `this-week`, `later`, `no-date`). `popToTopOnBlur` makes the Agenda tab come back at its root.

- [ ] **Step 3: Run, see them pass**

Run: `npx jest src/screens/__tests__/Todo.test.tsx && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add -A src
git commit -m "Clarity C3: the Agenda tab root (the to-do screen in an area root until C4)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Settings regrouped, and Sources

Lane C. After Tasks 3 and 4. Frames `settings`, `settings-sources`, `settings-banks`, `settings-import*`, `settings-receipts`, `settings-mail`, `settings-mail-senders`, `settings-ai`, `settings-sharing*`, `sharing-*`, `settings-backup`, `settings-language`.

**Files:**
- Create: `src/screens/settings/SettingsSources.tsx` (replaces the Task 2 stub), `src/hooks/settings/sources.ts`, `src/hooks/settings/__tests__/sources.test.ts` (or the folder the other settings hook tests use: `ls src/hooks/__tests__ | grep -i settings`), `src/screens/settings/__tests__/SettingsSources.test.tsx`
- Modify: `src/hooks/settings/hub.ts`, `src/screens/settings/Hub.tsx`, `src/hooks/useSettingsData.ts`, `src/data/repos/transactions.ts` (`countUncategorised`), `src/data/repos/__tests__/` (its test), `src/screens/settings/{Banks,Bank,BankAdd,Import,ImportBank,Receipts,Mail,Ai,Sharing,SharingInvite,SharingJoin,SharingConfirm,Backup,Language}.tsx` (back labels, titles), `src/i18n/compose.ts` (`connectedCount`), `src/hooks/__tests__/hooks.perf.test.ts`
- Test: `src/screens/settings/__tests__/Hub.test.tsx`, `src/hooks/__tests__/settingsModels.test.ts`

**Interfaces:**
- Produces:
  - `HubKey = 'sources' | 'assistant' | 'household' | 'notifications' | 'backup' | 'language' | 'about' | 'diagnostics'` and `hubRows` returning those eight rows;
  - `countUncategorised(db: Db): Promise<number>` (transactions with `category_id IS NULL`, one indexed statement);
  - `SettingsSnapshot.uncategorised: number`;
  - `sourceRows({ demo, lang, real? }): { rows: SourceRow[]; notPlaced: { label: string; count: string; route: string }[] }` with `SourceRow = { key: 'bank' | 'import' | 'shops' | 'email' | 'scan'; label: string; chip?: 'connected' | 'not-set-up'; sub: string; tile: { icon: IconName; color: string }; route: string }`;
  - screen `screen-settings-sources`.

- [ ] **Step 1: Read** `design/reference/en/settings.png`, `settings-sources.png`.

- [ ] **Step 2: Write the failing tests.** `src/data/repos/__tests__/uncategorised.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, transactions } from '@/data/schema';
import { countUncategorised } from '../transactions';

test('counts the transactions with no category, nothing else', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  expect(await countUncategorised(db)).toBe(0);
  const [acc] = await db.insert(accounts).values({ iban: 'NL00TEST0000000001', name: 'Test', source: 'manual' } as never).returning();
  const base = { accountId: acc.id, bookingDate: '2026-09-01', amountCents: -500, descriptionRaw: 'x', merchantKey: 'x', displayName: 'X', source: 'manual', hash: 'h' };
  await db.insert(transactions).values([{ ...base, hash: 'h1' }, { ...base, hash: 'h2' }, { ...base, hash: 'h3', categoryId: 1 }] as never);
  expect(await countUncategorised(db)).toBe(2);
});
```
(Use the real required columns of `accounts` and `transactions` (`sed -n 30,60p src/data/schema.ts`); another repo test that inserts transactions, e.g. `src/data/repos/__tests__/dataReview.test.ts`, shows the insert helper to copy.)

`src/hooks/settings/__tests__/sources.test.ts`:

```ts
import { sourceRows } from '../sources';

test('demo: the five sources of the prototype, in order, with their states', () => {
  const { rows, notPlaced } = sourceRows({ demo: true, lang: 'en' });
  expect(rows.map((r) => [r.key, r.label])).toEqual([['bank', 'Bank'], ['import', 'Statement import'], ['shops', 'Shop apps'], ['email', 'E-mail'], ['scan', 'Scan']]);
  expect(rows.map((r) => r.chip)).toEqual(['connected', undefined, 'connected', 'connected', undefined]);
  expect(rows.map((r) => r.route)).toEqual(['/settings/sources/banks', '/settings/sources/import', '/settings/sources/shops', '/settings/sources/email', '/scan']);
  expect(notPlaced).toEqual([{ label: 'No category yet', count: '4 transactions', route: '/money/transactions?review=1' }]);
});

test('real data: nothing connected reads "not set up", a connected bank reads connected', () => {
  const snap = { connections: [], receiptSources: { lidl: false, ah: false, jumbo: false, mail: { connected: false, providers: [], senders: 0 } }, photoReceipts: 0, uncategorised: 0 } as never;
  const empty = sourceRows({ demo: false, lang: 'en', real: { snap } });
  expect(empty.rows.map((r) => r.chip)).toEqual(['not-set-up', undefined, 'not-set-up', 'not-set-up', undefined]);
  expect(empty.notPlaced).toEqual([]);
  const withBank = sourceRows({ demo: false, lang: 'en', real: { snap: { ...(snap as object), connections: [{ id: 1 }], uncategorised: 3 } as never } });
  expect(withBank.rows[0].chip).toBe('connected');
  expect(withBank.notPlaced[0].count).toBe('3 transactions');
});
```
(The shape of `receiptSources` follows `SettingsSnapshot`: read it with `grep -n "receiptSources" -B2 -A6 src/hooks/useSettingsData.ts` and build the fixture from it.)

`src/screens/settings/__tests__/Hub.test.tsx` (update its row expectations) and `settingsModels.test.ts`:

```tsx
test('the Settings hub has eight rows in the order of the spec', async () => {
  const r = await renderHub();
  expect(['Sources', 'Assistant', 'Household', 'Notifications', 'Backup', 'Language', 'About', 'Diagnostics'].map((l) => r.getByText(l))).toHaveLength(8);
  expect(r.queryByText('Server')).toBeNull();
  expect(r.queryByText('Telegram')).toBeNull();
  expect(r.queryByText('Reset data')).toBeNull();
});

test('Sources opens the Sources hub, Household opens the household', async () => {
  const r = await renderHub();
  await act(async () => { fireEvent.press(r.getByText('Sources')); });
  expect(mockPush).toHaveBeenCalledWith('/settings/sources');
  await act(async () => { fireEvent.press(r.getByText('Household')); });
  expect(mockPush).toHaveBeenCalledWith('/settings/household');
});
```
`SettingsSources.test.tsx`:

```tsx
test('Sources: five rows with state chips, and the not-placed list; every row opens its place', async () => {
  const r = await renderSources();
  expect(r.getByTestId('screen-settings-sources')).toBeTruthy();
  for (const l of ['Bank', 'Statement import', 'Shop apps', 'E-mail', 'Scan', 'Not placed yet', 'No category yet']) expect(r.getByText(l)).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Shop apps')); });
  expect(mockPush).toHaveBeenCalledWith('/settings/sources/shops');
  await act(async () => { fireEvent.press(r.getByText('Scan')); });
  expect(mockPush).toHaveBeenCalledWith('/scan');
  await act(async () => { fireEvent.press(r.getByText('No category yet')); });
  expect(mockPush).toHaveBeenCalledWith('/money/transactions?review=1');
});
```
Run: `npx jest src/data/repos/__tests__/uncategorised.test.ts src/hooks/settings src/screens/settings/__tests__/Hub.test.tsx src/screens/settings/__tests__/SettingsSources.test.tsx`
Expected: FAIL (missing module / old rows).

- [ ] **Step 3: Implement.**
  - `src/data/repos/transactions.ts`:
    ```ts
    /** Transactions with no category yet (the "No category yet" line of Settings → Sources): one statement over transactions_category_booking_date_idx. */
    export async function countUncategorised(db: Db): Promise<number> {
      const rows = await db.select({ n: sql<number>`count(*)` }).from(transactions).where(isNull(transactions.categoryId));
      return Number(rows[0]?.n ?? 0);
    }
    ```
    (`sql` and `isNull` from `drizzle-orm`: add to the file's imports if missing.) In `useSettingsData.ts` `loadSettingsSnapshot`: add `countUncategorised(db)` to the existing `Promise.all`, return `uncategorised` and add it to the `SettingsSnapshot` interface. In `hooks.perf.test.ts` add the statement to the settings snapshot's expected statement count and keep the plan check (it uses the index: `category_id IS NULL` is a leading-column probe of `transactions_category_booking_date_idx`).
  - `hub.ts`: replace `HubKey`, `HUB_ROUTES`, `HUB_DEFS` and `realHubValue` with the eight rows:
    ```ts
    export type HubKey = 'sources' | 'assistant' | 'household' | 'notifications' | 'backup' | 'language' | 'about' | 'diagnostics';
    const HUB_ROUTES: Record<HubKey, string> = {
      sources: '/settings/sources', assistant: '/settings/assistant', household: '/settings/household', notifications: '/settings/notifications',
      backup: '/settings/backup', language: '/settings/language', about: '/settings/about', diagnostics: '/settings/diagnostics',
    };
    const HUB_DEFS: { key: HubKey; label: (l: Lang) => string; icon: IconName; tileColor: () => string; value: (l: Lang) => string }[] = [
      { key: 'sources', label: (l) => t('sources', l), icon: 'cloud', tileColor: brand, value: (l) => connectedCount(4, l) },
      { key: 'assistant', label: (l) => t('assistant', l), icon: 'zap', tileColor: () => categoryColor(CATEGORY_KEY.clothing), value: (l) => tr('DeepSeek', l) },
      { key: 'household', label: (l) => t('household', l), icon: 'users', tileColor: () => categoryColor('vers'), value: (l) => memberCount(2, l) },
      { key: 'notifications', label: (l) => t('notifications', l), icon: 'bell', tileColor: () => categoryColor('potjes'), value: (l) => t('quiet-22-00-07-00', l) },
      { key: 'backup', label: (l) => t('backup', l), icon: 'shield', tileColor: () => categoryColor(CATEGORY_KEY.income), value: (l) => t('last-today-14-02', l) },
      { key: 'language', label: (l) => t('language', l), icon: 'globe', tileColor: () => categoryColor(CATEGORY_KEY.transport), value: (l) => t('english-light', l) },
      { key: 'about', label: (l) => t('about', l), icon: 'kompas', tileColor: brand, value: (l) => t('kompas-0-1', l) },
      { key: 'diagnostics', label: (l) => t('diagnostics', l), icon: 'activity', tileColor: () => categoryColor(CATEGORY_KEY.other), value: () => '' },
    ];
    ```
    `realHubValue` keeps the cases `sources` (the count of connected sources: `connectionsConnected + storeSourcesOn + (mail.connected ? 1 : 0)`; zero reads `t('nothing-yet', lang)`, else `connectedCount(n, lang)`), `assistant`, `household`, `backup`, `notifications`, `language`, `about`; `hubRows` loses `demoOnly`. Add to `src/i18n/compose.ts`: `export const connectedCount = (n: number, lang?: Lang) => tr(`${n} connected`, lang);` (the rule comes from C2's settings lane). `Hub.tsx`: the `ScreenHeader` back label is `t('back', lang)` with `goBack(router, '/')`.
  - `src/hooks/settings/sources.ts`:
    ```ts
    import { CATEGORY_KEY } from '@/lib/categoryKeys';
    import { categoryColor } from '@/lib/theme';
    import { brand } from './brand';
    import { t } from '@/i18n';
    import { connectionsCount, mailboxSummary, receiptSourcesState, photoReceiptsThisPeriod, transactionsCount } from '@/i18n/compose';
    import { descriptors } from '@/integrations/receipts/registry';
    import { useSettingsSnapshot, type SettingsSnapshot } from '../useSettingsData';
    import { useSession, type Lang } from '@/state/session';
    import type { IconName } from '@/components/icons.gen';

    export interface SourceRow { key: 'bank' | 'import' | 'shops' | 'email' | 'scan'; label: string; chip?: 'connected' | 'not-set-up'; sub: string; tile: { icon: IconName; color: string }; route: string }
    export interface NotPlaced { label: string; count: string; route: string }

    // Settings → Sources (prototype frame settings-sources, Clarity C2): every input in one place, each with its state. Values reuse the old hub
    // rows' strings; "last update" and "what it brought" beyond them belong to C9 and C10, which own that data.
    export function sourceRows({ demo, lang, real }: { demo: boolean; lang: Lang; real?: { snap: SettingsSnapshot } }): { rows: SourceRow[]; notPlaced: NotPlaced[] } {
      const tiles = {
        bank: { icon: 'bank' as const, color: brand() }, import: { icon: 'upload' as const, color: categoryColor(CATEGORY_KEY.housing) },
        shops: { icon: 'receipt' as const, color: categoryColor(CATEGORY_KEY.eatingOut) }, email: { icon: 'inbox' as const, color: categoryColor(CATEGORY_KEY.outstanding) },
        scan: { icon: 'camera' as const, color: categoryColor('vers') },
      };
      if (demo || !real) {
        return {
          rows: [
            { key: 'bank', label: t('bank', lang), chip: 'connected', sub: t('updated-yesterday-142-transactions', lang), tile: tiles.bank, route: '/settings/sources/banks' },
            { key: 'import', label: t('statement-import', lang), sub: t('last-file-12-sep-421-transactions', lang), tile: tiles.import, route: '/settings/sources/import' },
            { key: 'shops', label: t('shop-apps', lang), chip: 'connected', sub: t('lidl-ah-38-receipts-this-period', lang), tile: tiles.shops, route: '/settings/sources/shops' },
            { key: 'email', label: t('e-mail-2', lang), chip: 'connected', sub: t('gmail-12-senders-4-receipts-this-period', lang), tile: tiles.email, route: '/settings/sources/email' },
            { key: 'scan', label: t('scan', lang), sub: t('3-receipts-this-period', lang), tile: tiles.scan, route: '/scan' },
          ],
          notPlaced: [{ label: t('no-category-yet', lang), count: t('4-transactions', lang), route: '/money/transactions?review=1' }],
        };
      }
      const s = real.snap;
      const stores = descriptors().filter((d) => d.kind === 'store');
      const shopsOn = stores.some((d) => !!s.receiptSources[d.id]);
      const mail = s.receiptSources.mail;
      return {
        rows: [
          { key: 'bank', label: t('bank', lang), chip: s.connections.length ? 'connected' : 'not-set-up', sub: s.connections.length ? connectionsCount(s.connections.length, lang) : t('nothing-yet', lang), tile: tiles.bank, route: '/settings/sources/banks' },
          { key: 'import', label: t('statement-import', lang), sub: '', tile: tiles.import, route: '/settings/sources/import' },
          { key: 'shops', label: t('shop-apps', lang), chip: shopsOn ? 'connected' : 'not-set-up', sub: receiptSourcesState(stores.map((d) => ({ label: d.shortName, on: !!s.receiptSources[d.id] })), lang), tile: tiles.shops, route: '/settings/sources/shops' },
          { key: 'email', label: t('e-mail-2', lang), chip: mail.connected ? 'connected' : 'not-set-up', sub: mail.connected ? mailboxSummary(mail.providers, mail.senders, lang) : t('nothing-yet', lang), tile: tiles.email, route: '/settings/sources/email' },
          { key: 'scan', label: t('scan', lang), sub: photoReceiptsThisPeriod(s.photoReceipts, lang), tile: tiles.scan, route: '/scan' },
        ],
        notPlaced: s.uncategorised > 0 ? [{ label: t('no-category-yet', lang), count: transactionsCount(s.uncategorised, lang), route: '/money/transactions?review=1' }] : [],
      };
    }

    export function useSources() {
      const demo = useSession((s) => s.demo);
      const lang = useSession((s) => s.lang);
      const snap = useSettingsSnapshot();
      return sourceRows({ demo, lang, real: snap ? { snap } : undefined });
    }
    ```
    The three compose helpers: `photoReceiptsThisPeriod(n, lang) = tr(`${n} receipts this period`, lang)` and `transactionsCount(n, lang) = tr(`${n} transactions`, lang)` (both are rule pairs of C2's Settings lane; `grep -n "receipts this period" prototype/parts/10-extra-i18n.html` must find them)\|transactions'" prototype/parts/10-extra-i18n.html`). Chips render as `<Chip sm status="fine" label={t('connected', lang)} />` or `<Chip sm label={t('not-set-up', lang)} />`.
  - `SettingsSources.tsx`:
    ```tsx
    import { useRouter, type Href } from 'expo-router';
    import { ScrollView, View } from 'react-native';
    import { ScreenHeader } from '@/components/ScreenHeader';
    import { SectionHeader } from '@/components/SectionHeader';
    import { List } from '@/components/List';
    import { ListRow } from '@/components/ListRow';
    import { Chip } from '@/components/Chip';
    import { Txt } from '@/components/primitives/Txt';
    import { useTheme, categoryColor } from '@/lib/theme';
    import { useSession } from '@/state/session';
    import { useSources } from '@/hooks/settings/sources';
    import { goBack } from '@/navigation/goBack';
    import { t } from '@/i18n';

    // prototype frame settings-sources: every input in one place (spec section 3). The "Not linked yet" receipts row joins the list in C5.
    export function SettingsSources() {
      const router = useRouter();
      const lang = useSession((s) => s.lang);
      const { color, space } = useTheme();
      const { rows, notPlaced } = useSources();
      return (
        <View testID="screen-settings-sources" style={{ flex: 1, backgroundColor: color.paper }}>
          <ScreenHeader back={{ label: t('settings', lang), onPress: () => goBack(router, '/settings') }} />
          <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
            <Txt style="title" textStyle={{ marginTop: 4 }}>{t('sources', lang)}</Txt>
            <Txt style="meta" color={color['ink-2']}>{t('everything-kompas-reads-for-you-each-one-records-at-once', lang)}</Txt>
            <View style={{ marginTop: 16 }}>
              <List card>
                {rows.map((r) => (
                  <ListRow key={r.key} two title={r.label} sub={r.sub} tile={r.tile} chevron
                    chips={r.chip ? [r.chip === 'connected' ? { label: t('connected', lang), status: 'fine' as const } : { label: t('not-set-up', lang) }] : undefined}
                    onPress={() => router.push(r.route as Href)} />
                ))}
              </List>
            </View>
            {notPlaced.length > 0 && (
              <>
                <SectionHeader title={t('not-placed-yet', lang)} />
                <List card>
                  {notPlaced.map((n) => <ListRow key={n.label} two title={n.label} sub={n.count} tile={{ icon: 'tag', color: categoryColor('overig') }} chevron onPress={() => router.push(n.route as Href)} />)}
                </List>
              </>
            )}
          </ScrollView>
        </View>
      );
    }
    ```
    (`ListRow`'s `chips` prop shape: `grep -n "chips" src/components/ListRow.tsx`; adapt the chip object to it. The demo state shows the "No category yet" row because `notPlaced` is non-empty.)
  - Back labels and titles of the Sources children: `Banks`, `Bank`, `BankAdd` back `t('sources', lang)` with `goBack(router, '/settings/sources')`; `Import` title `t('statement-import', lang)`, back `Sources`; `Receipts` title `t('shop-apps', lang)`, back `Sources`; `Mail` back `Sources` (Task 13 adds the senders); `Ai` title `t('assistant', lang)`, sections `t('sorting', lang)` and `t('answers', lang)` (the `Fast sorting (TypeSafe Jev)` and `Smart assistant` titles go; provider names stay data); `Sharing*` titles `t('household', lang)`; `Language` title `t('language', lang)`; `Backup` gets the Reset row: `<List card><ListRow title={t('reset-data', lang)} tile={{ icon: 'trash', color: categoryColor('overig') }} chevron onPress={() => router.push('/settings/reset')} /></List>` as its last block; `Diagnostics` "Copy cycle figures" text is `t('copy-period-figures', lang)`.

- [ ] **Step 4: Run, see them pass**

Run: `npx jest src/data/repos/__tests__/uncategorised.test.ts src/hooks/settings src/hooks/__tests__/settingsModels.test.ts src/screens/settings && npx tsc --noEmit && npx jest --runInBand --testPathIgnorePatterns=/node_modules/ src/hooks/__tests__/hooks.perf.test.ts -t settings`
Expected: PASS; the perf run keeps the settings snapshot within its statement and time budget.

- [ ] **Step 5: Commit**

```bash
git add -A src app
git commit -m "Clarity C3: Settings has eight rows, Settings → Sources shows every input with its state, Reset moves into Backup" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 13: Inbox filters, and the mail senders under Sources

Lane C. After Task 12.

**Files:**
- Modify: `src/hooks/useInbox.ts` (`inboxFilterOf`), `src/screens/Inbox.tsx`, `src/screens/settings/Mail.tsx`, `src/components/MailSenders.tsx`, `src/screens/InboxSenders.tsx` (back label), `src/hooks/__tests__/` and `src/screens/__tests__/Inbox.test.tsx`, `src/screens/settings/__tests__/Mail.test.tsx`
- Interfaces: `inboxFilterOf(a: { kind: string }): 'payments' | 'recorded' | 'questions'`, `QUESTION_KINDS`, `PAYMENT_KINDS` (both `ReadonlySet<string>`), `InboxFilter = 'all' | 'payments' | 'recorded' | 'questions'`.

- [ ] **Step 1: Write the failing tests.** `src/hooks/__tests__/inboxFilter.test.ts`:

```ts
import { inboxFilterOf, PAYMENT_KINDS, QUESTION_KINDS } from '../useInbox';

test('questions are the five question kinds', () => {
  for (const k of ['paylater_question', 'payment_method_question', 'invoice_match_question', 'refund_match_question', 'wish_match_question']) expect(inboxFilterOf({ kind: k })).toBe('questions');
  expect(QUESTION_KINDS.size).toBe(5);
});
test('payments are the nine money-due kinds', () => {
  for (const k of ['commitment_due', 'commitment_risk', 'commitment_missing', 'liability_due', 'calendar_upcoming', 'contract_expiring', 'income_missing', 'payday_save', 'savings_not_moved']) expect(inboxFilterOf({ kind: k })).toBe('payments');
  expect(PAYMENT_KINDS.size).toBe(9);
});
test('everything else is Recorded, task alerts included', () => {
  for (const k of ['new_recurring', 'refund_received', 'cycle_summary', 'leak_summary', 'daily_allowance', 'pace_warn', 'over_budget', 'stale_data', 'bank_session_expiring', 'mail_account_expired', 'receipt_source_failing', 'task_urgent', 'appointment_soon', 'weekly_review', 'unusual_transaction', 'large_transaction', 'wish_decide', 'commitment_amount_changed', 'purchase_pending_stale']) expect(inboxFilterOf({ kind: k })).toBe('recorded');
});
```
`Inbox.test.tsx` (helpers `renderInbox`, `row`, `mockUseInbox`):

```tsx
test('four filters: All, Payments, Recorded, Questions, and no mail tab', async () => {
  mockUseInbox.mockReturnValue({ data: [row({ id: 1, kind: 'commitment_due', title: 'Rent due' }), row({ id: 2, kind: 'new_recurring', title: 'Added Netflix' }), row({ id: 3, kind: 'paylater_question', title: 'Is Klarna a debt?' })] });
  const r = await renderInbox();
  for (const l of ['All', 'Payments', 'Recorded', 'Questions']) expect(r.getByText(l)).toBeTruthy();
  expect(r.queryByText('E-mail')).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Payments')); });
  expect(r.getByText('Rent due')).toBeTruthy();
  expect(r.queryByText('Added Netflix')).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Questions')); });
  expect(r.getByText('Is Klarna a debt?')).toBeTruthy();
  expect(r.queryByText('Rent due')).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('All')); });
  expect(r.getByText('Added Netflix')).toBeTruthy();
});

test('an old link to ?tab=mail opens Settings → Sources → E-mail', async () => {
  mockParams.tab = 'mail';
  await renderInbox();
  expect(mockRedirect).toHaveBeenCalledWith('/settings/sources/email');
});
```
(`mockParams` and `mockRedirect` are added to the file's `expo-router` mock: `useLocalSearchParams: () => mockParams`, `Redirect: ({ href }) => { mockRedirect(href); return null; }`.) `Mail.test.tsx`: `expect(r.getByText('Active · 12')).toBeTruthy()` (the sender chips render under Sources → E-mail) and the senders row `/inbox?tab=mail` is gone.
Run: `npx jest src/hooks/__tests__/inboxFilter.test.ts src/screens/__tests__/Inbox.test.tsx src/screens/settings/__tests__/Mail.test.tsx`; Expected: FAIL.

- [ ] **Step 2: Implement.**
  - `useInbox.ts`:
    ```ts
    export type InboxFilter = 'all' | 'payments' | 'recorded' | 'questions';
    export const QUESTION_KINDS: ReadonlySet<string> = new Set(['paylater_question', 'payment_method_question', 'invoice_match_question', 'refund_match_question', 'wish_match_question']);
    export const PAYMENT_KINDS: ReadonlySet<string> = new Set(['commitment_due', 'commitment_risk', 'commitment_missing', 'liability_due', 'calendar_upcoming', 'contract_expiring', 'income_missing', 'payday_save', 'savings_not_moved']);
    export const inboxFilterOf = (a: { kind: string }): Exclude<InboxFilter, 'all'> => (QUESTION_KINDS.has(a.kind) ? 'questions' : PAYMENT_KINDS.has(a.kind) ? 'payments' : 'recorded');
    ```
  - `Inbox.tsx`: delete `tab`, `setTab`, `useLocalSearchParams` state for `mail`, the E-mail chip and the `MailSenders` import; add `const [filter, setFilter] = useState<InboxFilter>('all');` four `Chip variant="filter"`s (labels `t('all', lang)`, `t('payments', lang)`, `t('recorded', lang)`, `t('questions', lang)`), the sections built from `data.filter((a) => filter === 'all' || inboxFilterOf(a) === filter)` (do the filter inside the `sections` memo so only the loaded pages are touched); at the top `const { tab } = useLocalSearchParams<{ tab?: string }>(); if (tab === 'mail') return <Redirect href="/settings/sources/email" />;` (hooks before the early return stay in order: put the redirect after all hooks); back label `t('back', lang)` with `goBack(router, '/')`.
  - `Mail.tsx`: replace the senders `ListRow` (`/inbox?tab=mail`) by `<MailSenders />` under the existing setup block, with a `SectionHeader title={t('senders', lang)}`; `MailSenders.tsx`'s Proposed chip pushes `ROUTES.emailSenders`.
  - `InboxSenders.tsx`: testID `screen-settings-mail-senders`, back label `t('e-mail-2', lang)` with `goBack(router, '/settings/sources/email')`.

- [ ] **Step 3: Run, see them pass**

Run: `npx jest src/hooks/__tests__/inboxFilter.test.ts src/screens/__tests__/Inbox.test.tsx src/screens/settings src/components/__tests__/MailSenders.test.tsx && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add -A src
git commit -m "Clarity C3: Inbox filters (All, Payments, Recorded, Questions); the mail senders move under Settings → Sources → E-mail" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Remove Server, Telegram, What-if, Weekly review and the Nibud profile

Lane D. After Tasks 7, 9 and 12 (their screens no longer reference these).

**Files:**
- Delete: `src/screens/settings/Server.tsx`, `src/screens/settings/Telegram.tsx`, `src/screens/settings/__tests__/Telegram.test.tsx`, `src/screens/PlanWhatIf.tsx`, `src/screens/__tests__/PlanWhatIf.test.tsx`, `src/hooks/useWhatIf.ts`, `src/hooks/__tests__/useWhatIf.test.ts`, `src/hooks/__tests__/useWhatIfSave.test.ts`, `src/components/SliderField.tsx` and `src/components/WhatIfResult.tsx` (if nothing else imports them), `src/data/demo/whatIf.ts`, `src/screens/WeeklyReview.tsx`, `src/screens/__tests__/WeeklyReview.test.tsx`, `src/hooks/useReview.ts`, `src/hooks/__tests__/useReview.test.ts`, `src/hooks/__tests__/review.test.ts`, `src/data/repos/review.ts`, `src/data/repos/__tests__/review.test.ts`, `src/engine/review.ts`, `src/engine/__tests__/review.test.ts`, `src/components/sheets/NibudProfile.tsx`
- Modify: `src/services/alerts/rules.ts`, `src/services/alerts/context.ts`, `src/services/alerts/types.ts`, `src/test-utils/alertContext.ts`, `src/services/alerts/__tests__/rules.test.ts`, `src/state/overlay.ts`, `src/components/sheets/index.ts`, `src/components/sheets/__tests__/planSheets.test.tsx`, `src/hooks/usePlanWrites.ts`, `src/hooks/queryKeys.ts`, `src/hooks/useChat.ts`, `src/i18n/compose.ts`, `src/hooks/settings/about.ts`, `src/components/StatusCard.tsx`

**Interfaces:**
- Produces: `rules.weekly_review = () => []`; `AlertContext` without `weeklyReview`; no sheet `nibud`.

- [ ] **Step 1: The failing proof tests.** `src/navigation/__tests__/removed.test.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';
import { rules } from '@/services/alerts/rules';
import { makeAlertContext } from '@/test-utils/alertContext';

const src = path.resolve(__dirname, '../..');
const exists = (f: string) => fs.existsSync(path.join(src, f));

test('the removed screens, hooks and engines are gone', () => {
  for (const f of ['screens/settings/Server.tsx', 'screens/settings/Telegram.tsx', 'screens/PlanWhatIf.tsx', 'hooks/useWhatIf.ts', 'data/demo/whatIf.ts', 'screens/WeeklyReview.tsx', 'hooks/useReview.ts', 'data/repos/review.ts', 'engine/review.ts', 'components/sheets/NibudProfile.tsx']) {
    expect([f, exists(f)]).toEqual([f, false]);
  }
});

test('the What-if engine stays for the Assistant tool until C7 and C9', () => {
  expect(exists('engine/whatIf.ts')).toBe(true);
});

test('weekly_review raises nothing any more, and an old stored row still has its kind', () => {
  expect(rules.weekly_review(makeAlertContext())).toEqual([]);
});

test('no sheet nibud and no overlay id for it', () => {
  expect(fs.readFileSync(path.join(src, 'state/overlay.ts'), 'utf8')).not.toMatch(/'nibud'/);
});
```
(`makeAlertContext` is the helper exported by `src/test-utils/alertContext.ts`: `grep -n "export" src/test-utils/alertContext.ts` for its real name.)
Run: `npx jest src/navigation/__tests__/removed.test.ts`; Expected: FAIL.

- [ ] **Step 2: Delete and untangle** (commands, then the compiler leads):

```bash
git rm -q src/screens/settings/Server.tsx src/screens/settings/Telegram.tsx src/screens/settings/__tests__/Telegram.test.tsx src/screens/PlanWhatIf.tsx src/screens/__tests__/PlanWhatIf.test.tsx src/hooks/useWhatIf.ts src/hooks/__tests__/useWhatIf.test.ts src/hooks/__tests__/useWhatIfSave.test.ts src/data/demo/whatIf.ts src/screens/WeeklyReview.tsx src/screens/__tests__/WeeklyReview.test.tsx src/hooks/useReview.ts src/hooks/__tests__/useReview.test.ts src/hooks/__tests__/review.test.ts src/data/repos/review.ts src/data/repos/__tests__/review.test.ts src/engine/review.ts src/engine/__tests__/review.test.ts src/components/sheets/NibudProfile.tsx
grep -rln "SliderField\|WhatIfResult" src | head
npx tsc --noEmit 2>&1 | head -40
```
Then, per hit of `tsc` and these greps (`grep -rn "weeklyReview\|markReviewCompleted\|useSaveNibudProfile\|'nibud'\|whatIf\|WhatIf\|StatusCard\|Telegram\|'server'" src app`):
  - `SliderField` and `WhatIfResult`: delete if only the What-if screen imported them (`grep` shows no other importer), with their tests.
  - `src/services/alerts/rules.ts`: `weekly_review: () => [],  // kept so Record<AlertKind, Rule> is total; stored rows of this kind still read` (comment names C9's look-ahead as its replacement); delete the `weeklyReview` computation in `context.ts` (line 136 and the `weeklyReview,` field at 168), the `weeklyReview` field of `AlertContext` in `types.ts`, `weeklyReview: null` in `src/test-utils/alertContext.ts`, and the `weekly_review` rule tests in `rules.test.ts` (replaced by the new proof above). The `AlertKind` union, `services/notifications/settings.ts` (`weekly_review: 'wishes'`), `plan.ts` PRIORITY and `alerts/copy.ts` keep `weekly_review` (stored rows and notification settings reference it).
  - `usePlanWrites.ts`: remove the `markReviewCompleted` import and the mutation that used it (the weekly review's "Done"); `queryKeys.ts`: remove the `review` read key and its write-kind mapping only if no other reader uses them.
  - `useChat.ts`: remove `import … useReview` mentions in comments only (it just says "same convention as useReview": reword); the chat tool that uses `engine/whatIf.ts` stays.
  - Nibud: delete from `src/state/overlay.ts` `'nibud'` in `SheetId` and `SHEET_IDS`, the registry entry in `sheets/index.ts`, `useSaveNibudProfile` in `usePlanWrites.ts`, and the `NibudProfile` case in `planSheets.test.tsx`; `data/repos/nibudProfile.ts` and its test stay (R9).
  - Server and Telegram: `hooks/settings/about.ts` and `StatusCard.tsx` mention `Server`/`Telegram` only if they are the removed screens' components: `grep -n "Telegram\|Server" src/components/StatusCard.tsx src/hooks/settings/about.ts`; delete `StatusCard` and `Switch` pieces only if nothing else imports them (the compiler tells); `src/components/primitives/Field.tsx` and `Switch.tsx` hits are generic words: leave.

- [ ] **Step 3: Run the proof, the type check and the leftovers grep**

Run: `npx jest src/navigation/__tests__/removed.test.ts src/services src/components/sheets && npx tsc --noEmit && grep -rn "settings/server\|settings/telegram\|PlanWhatIf\|WeeklyReview\|'/review'\|NibudProfile\|useWhatIf" src app | grep -v "__tests__/removed\|legacyRoutes"`
Expected: PASS, `tsc` clean, grep prints nothing.

- [ ] **Step 4: Commit**

```bash
git add -A src app
git commit -m "Clarity C3: Server, Telegram, What-if, Weekly review and the Nibud profile sheet are removed (the weekly_review kind stays inert for stored rows)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 15: The names, applied and enforced

Lane N. After every lane merged and `design/` regenerated (C2 Task 11 already did; re-run Step 1 after merges).

**Files:**
- Modify: `src/i18n/__tests__/idLiterals.test.ts` (one new case), `src/i18n/compose.ts`, `src/services/alerts/copy.ts`, `src/data/demo/alertCopy.ts`, `src/data/demo/**` strings the fixes below name, every file the failing case lists
- Create: `src/__tests__/names.test.ts`

**Interfaces:**
- Consumes: `tools/clarity/names-ban.json`, `tools/clarity/names-allow.json` (C2).

- [ ] **Step 1: Regenerate and write the failing cases.** `node tools/design-sync/gen-strings.mjs && node tools/design-sync/gen-strings.mjs --check` (Expected: `strings are in sync`). Append to `src/i18n/__tests__/idLiterals.test.ts` (it already has `idLiterals()`, `en`, and imports `fs`/`path` indirectly: add `import fs from 'node:fs'`, `import nl from '@i18n/nl.json'`, `import ar from '@i18n/ar.json'`):

```ts
// Clarity (spec section 2): no string the app can show reads a word the names table retired, in any language. The ban list is
// tools/clarity/names-ban.json; an exception is an entry of tools/clarity/names-allow.json with its reason.
test('no id the app passes to t() reads a banned word in English, Dutch or Arabic', () => {
  const ban = JSON.parse(fs.readFileSync(path.join(root, 'tools/clarity/names-ban.json'), 'utf8')) as Record<'en' | 'nl' | 'ar', { id: string; re: string; hint: string }[]>;
  const allow = JSON.parse(fs.readFileSync(path.join(root, 'tools/clarity/names-allow.json'), 'utf8')) as { re: string }[];
  const tables = { en, nl, ar } as Record<'en' | 'nl' | 'ar', Record<string, string>>;
  const hits: string[] = [];
  for (const f of idLiterals()) {
    for (const lang of ['en', 'nl', 'ar'] as const) {
      const text = tables[lang][f.id];
      if (typeof text !== 'string' || allow.some((a) => new RegExp(a.re, 'i').test(text))) continue;
      for (const rule of ban[lang]) if (new RegExp(rule.re, 'i').test(text)) hits.push(`${f.where} '${f.id}' ${lang} [${rule.id}] "${text.slice(0, 60)}" -> ${rule.hint}`);
    }
  }
  expect([...new Set(hits)]).toEqual([]);
}, 120000);
```
`src/__tests__/names.test.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';

// The sentence builders are code, not dictionary ids: scan their string literals (with a space in them, so not identifiers) for the
// retired words, in the languages those builders write (English and Dutch; Arabic builders use the same table in compose.ts).
const root = path.resolve(__dirname, '../..');
const ban = JSON.parse(fs.readFileSync(path.join(root, 'tools/clarity/names-ban.json'), 'utf8')) as Record<'en' | 'nl' | 'ar', { id: string; re: string }[]>;
const allow = JSON.parse(fs.readFileSync(path.join(root, 'tools/clarity/names-allow.json'), 'utf8')) as { re: string }[];
const LITERAL = /'((?:\\.|[^'\\\n])+)'|"((?:\\.|[^"\\\n])+)"|`((?:\\.|[^`\\])+)`/g;
const FILES = ['src/i18n/compose.ts', 'src/services/alerts/copy.ts', 'src/data/demo/alertCopy.ts'];

test.each(FILES)('%s writes no retired word in a sentence', (file) => {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  const hits: string[] = [];
  for (const m of text.matchAll(LITERAL)) {
    const s = m[1] ?? m[2] ?? m[3];
    if (!/\s/.test(s) || allow.some((a) => new RegExp(a.re, 'i').test(s))) continue;
    for (const lang of ['en', 'nl', 'ar'] as const) for (const rule of ban[lang]) if (new RegExp(rule.re, 'i').test(s)) hits.push(`[${rule.id}] "${s.slice(0, 70)}"`);
  }
  expect(hits).toEqual([]);
});
```

- [ ] **Step 2: Run, see them fail**

Run: `npx jest src/i18n/__tests__/idLiterals.test.ts src/__tests__/names.test.ts`
Expected: FAIL with a list: `file:line 'id' lang [rule] "text" -> hint` (typically `'safe-to-spend'`, `'provisions-calendar'`, `'wishlist'`, `'chat'`, `'contracts'`, `'liabilities'`, `'merchant'`, plus sentence builders in `compose.ts` such as "daily budget").

- [ ] **Step 3: Fix every line of the list.** For an id: open the C2 string in `design/strings.json` that replaced the retired English (`node -e "const s=require('./design/strings.json').strings;console.log(Object.entries(s).filter(([,v])=>/<new English>/.test(v.en)).map(([k,v])=>k+' = '+v.en))"`; `tools/clarity/renames.json` maps old English to new English) and change the id in the code to that id. For a sentence builder: change the English template to the new wording and make sure its rule pair exists in the prototype dictionary (a missing pair is added in C2's lane files and regenerated: this task never edits `i18n/` by hand). For demo fixtures (`src/data/demo/*`): change the English text the fixture holds, keeping the fixture's data shape. Typical edits: `Safe to spend` to `Left to spend`; `payment`/`purchase` to Transaction/Receipt/Outstanding by meaning; `store` to `Shop`; `contract` row labels to the Fixed cost sections (allowed only in the frames of the allow list: the id test ignores frames, so a string allowed for `plan-fixed-detail` is allowed everywhere, review each such allow entry's usage).

- [ ] **Step 4: Run, see them pass**

Run: `npx jest src/i18n src/__tests__/names.test.ts src/screens src/hooks && npx tsc --noEmit`
Expected: PASS. (The screens' tests assert English text; a test that asserted a retired word is updated to the new word, never skipped.)

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Clarity C3: the names applied in the app, with tests that fail on any retired word in EN, NL or AR" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 16: routes.json, testIDs and visual parity

Lane N. After Task 15.

**Files:**
- Modify: `tools/design-sync/tests/routes.json`, screen `testID`s that the smoke spec finds missing
- Delete: `tools/design-sync/gen-routes.mjs` if nothing references it (`grep -rn gen-routes package.json .github tools`)
- Create: `tools/clarity/sync-routes.mjs` (one-off, kept for the record)

- [ ] **Step 1: Rewrite the routes through the table and set statuses**

`tools/clarity/sync-routes.mjs`:

```js
// node tools/clarity/sync-routes.mjs : moves every route of tools/design-sync/tests/routes.json to its new address through the legacy table.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const file = path.join(root, 'tools/design-sync/tests/routes.json');
const table = JSON.parse(fs.readFileSync(path.join(root, 'src/navigation/legacyRoutes.json'), 'utf8'));
const compiled = table.map((r) => ({ r, re: new RegExp('^' + r.from.replace(/:[a-z]+/g, '([^/]+)') + '$') }));
function resolve(href) {
  const [pathname, search = ''] = href.split('?');
  for (const { r, re } of compiled) {
    const m = re.exec(pathname);
    if (!m) continue;
    let i = 0;
    const [to, own = ''] = r.to.replace(/:[a-z]+/g, () => m[++i]).split('?');
    const q = new URLSearchParams(own);
    for (const [k, v] of new URLSearchParams(search)) if (!q.has(k)) q.append(k, v);
    const s = q.toString();
    return s ? `${to}?${s}` : to;
  }
  return href;
}
const json = JSON.parse(fs.readFileSync(file, 'utf8'));
let moved = 0;
for (const section of ['screens', 'sheets']) {
  for (const [id, e] of Object.entries(json[section] ?? {})) {
    const next = resolve(e.route);
    if (next !== e.route) { e.route = next; moved++; }
  }
}
fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
console.log(`${moved} routes moved`);
```
Run: `node tools/clarity/sync-routes.mjs && node tools/design-sync/check-drift.mjs`
Expected: `NN routes moved` (about 55); check-drift `routes.json complete: N of N screens done, 8 planned` and exit 0. Sheet routes that start with `/?sheet=` stay (Today is `/`).

- [ ] **Step 2: The smoke run lists what is missing**

```bash
npm run visual:static
# in another terminal:
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts tools/design-sync/tests/routes-smoke.spec.ts
```
Expected before fixes: failures only for ids whose `screen-<id>` testID is wrong: `money`, `shopping`, `shopping-empty`, `agenda*`, `settings-sources`, `settings-mail-senders`, `chat` if its testID changed. Set each: `Insights.tsx` `screen-money` (Task 8), `Lists.tsx` `screen-shopping[-empty]` (Task 10), `Todo.tsx` `screen-agenda[-empty|-shared]` (Task 11), `SettingsSources` (Task 12), `InboxSenders` (Task 13). Re-run until `passed` for every entry.

- [ ] **Step 3: Visual parity, area by area.** With the static export still served, run the suite per area and fix the app until it passes (the prototype is right; AGENTS.md section 4 step 5):

```bash
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts tools/design-sync/tests/visual.spec.ts -g "today"
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts tools/design-sync/tests/visual.spec.ts -g "money|transactions|tx-detail|receipt|insights-"
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts tools/design-sync/tests/visual.spec.ts -g "plan|sharing-split"
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts tools/design-sync/tests/visual.spec.ts -g "agenda|shopping|list-detail|stores|store-detail"
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts tools/design-sync/tests/visual.spec.ts -g "settings|sharing-|bank-callback|inbox|chat|scan"
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts tools/design-sync/tests/visual.spec.ts -g "sh-plus|sh-check"
```
Expected at the end of each: `N passed`. A failure writes the actual, expected and diff images under `test-results/`: open the diff, fix the screen's spacing, text or row (never the reference), re-export (`npm run visual:static` again after a code change) and re-run. Work the Arabic failures last: they are usually a `marginStart`/`end` misuse or a chevron that must mirror. Do not raise `KOMPAS_DIFF`.

- [ ] **Step 4: Mark the eight planned entries done** (only after their visual tests pass in all three languages): edit `routes.json` `"status": "done"` for `money`, `agenda`, `agenda-empty`, `agenda-shared`, `shopping`, `shopping-empty`, `settings-sources`, `settings-mail-senders`, `sh-plus`, `sh-plus-plan`. Run `node tools/design-sync/check-drift.mjs`; Expected: `routes.json complete: N of N screens done, 0 planned`.

- [ ] **Step 5: Commit**

```bash
git add -A tools/design-sync tools/clarity src
git commit -m "Clarity C3: routes.json at the new addresses, every frame done, visual parity in EN, NL and AR" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 17: The Playwright specs: back navigation, redirects, the + button

Lane N. After Task 16. Extends `tools/design-sync/tests/back-nav.spec.ts` (from the nav-back lane: helpers `path`, `at`, `back`, `start`, `tab`, `vis`, `openReceipt`, and the drawer helper `menu`, which now opens the drawer with `header-menu`).

**Files:**
- Modify: `tools/design-sync/tests/back-nav.spec.ts`
- Create: `tools/design-sync/tests/redirects.spec.ts`, `tools/design-sync/tests/nav-structure.spec.ts`

- [ ] **Step 1: Rewrite the back-nav spec.** Keep the helpers at the top of the file exactly as they are (point the `menu(...)` helper at `getByTestId('header-menu')`), add one test that opens the menu from Money and presses Shops (lands on `/shopping/shops`; back returns to `/money`), and replace every test with these (they must fail before Task 2 to 16 and pass now; run the file first against the parent commit if in doubt):

```ts
test('Money > Transactions > a transaction > its receipt: back, back, back', async ({ page }) => {
  await start(page);
  await tab(page, 'Money');
  await at(page, '/money');
  await page.getByText('Transactions', { exact: true }).first().click();
  await at(page, '/money/transactions');
  await vis(page, 'tx-row-102').evaluate((e: HTMLElement) => e.click());
  await expect.poll(() => path(page)).toMatch(/^\/money\/transactions\/.+/);
  const tx = path(page);
  await vis(page, 'tx-receipt-link').click();
  await at(page, '/money/receipts/2');
  await back(page); await at(page, tx);
  await back(page); await at(page, '/money/transactions');
  await back(page); await at(page, '/money');
});

test('Today > profile > Settings > Sources > Bank > a bank: back x4', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await at(page, '/settings');
  await page.getByText('Sources', { exact: true }).first().click();
  await at(page, '/settings/sources');
  await page.getByText('Bank', { exact: true }).first().click();
  await at(page, '/settings/sources/banks');
  await page.getByText('ABN AMRO', { exact: true }).first().click();
  await expect.poll(() => path(page)).toMatch(/^\/settings\/sources\/banks\/.+/);
  await back(page); await at(page, '/settings/sources/banks');
  await back(page); await at(page, '/settings/sources');
  await back(page); await at(page, '/settings');
  await back(page); await at(page, '/');
});

test('Plan > Fixed costs > a fixed cost: back, back', async ({ page }) => {
  await start(page);
  await tab(page, 'Plan');
  await at(page, '/plan');
  await page.getByText('Fixed costs', { exact: true }).first().click();
  await at(page, '/plan/fixed');
  await page.getByText('Rent', { exact: true }).first().click();
  await expect.poll(() => path(page)).toMatch(/^\/plan\/fixed\/.+/);
  await back(page); await at(page, '/plan/fixed');
  await back(page); await at(page, '/plan');
});

test('Shopping > Shops > a shop: back, back', async ({ page }) => {
  await start(page);
  await tab(page, 'Shopping');
  await at(page, '/shopping');
  await page.getByText('Shops', { exact: true }).first().click();
  await at(page, '/shopping/shops');
  await vis(page, 'store-row').click();
  await expect.poll(() => path(page)).toMatch(/^\/shopping\/shops\/.+/);
  await back(page); await at(page, '/shopping/shops');
  await back(page); await at(page, '/shopping');
});

test('Shopping > a list: back, back', async ({ page }) => {
  await start(page);
  await tab(page, 'Shopping');
  await page.getByTestId('screen-shopping').getByText(/Weekboodschappen|Weekly/i).first().click();
  await expect.poll(() => path(page)).toMatch(/^\/shopping\/lists\/.+/);
  await back(page); await at(page, '/shopping');
});

test('Plan > Inbox (header bell) > an alert\'s screen: back lands on the Inbox, then on Plan', async ({ page }) => {
  await start(page);
  await tab(page, 'Plan');
  await page.getByRole('button', { name: /^Inbox/ }).first().click();
  await at(page, '/inbox');
  await page.getByText(/Netflix/).first().click();
  await at(page, '/plan/fixed');
  await back(page); await at(page, '/inbox');
  await back(page); await at(page, '/plan');
});

test('Money > Assistant (header icon) > back returns to Money', async ({ page }) => {
  await start(page);
  await tab(page, 'Money');
  await page.getByRole('button', { name: 'Assistant', exact: true }).first().click();
  await at(page, '/assistant');
  await back(page); await at(page, '/money');
});

test('a cold deep link to Banks: back lands on Sources', async ({ page }) => {
  await start(page, '/settings/sources/banks');
  await expect(page.getByTestId('screen-settings-banks')).toBeVisible();
  await back(page); await at(page, '/settings/sources');
  await expect(page.getByTestId('screen-settings-sources')).toBeVisible();
});

test('a cold deep link to a fixed cost: back lands on Fixed costs', async ({ page }) => {
  await start(page, '/plan/fixed/demo-huur');
  await back(page); await at(page, '/plan/fixed');
});

test('a cold OLD link (the Insights leaks): it redirects, and back lands on Money', async ({ page }) => {
  await start(page, '/insights/leaks');
  await at(page, '/money/leaks');
  await back(page); await at(page, '/money');
});

test('hardware back (browser back): receipt > transaction > Transactions > Money > Today', async ({ page }) => {
  await start(page);
  await tab(page, 'Money');
  await page.getByText('Transactions', { exact: true }).first().click();
  await openReceipt(page);
  await at(page, '/money/receipts/2');
  await page.goBack(); await expect.poll(() => path(page)).toMatch(/^\/money\/transactions\/.+/);
  await page.goBack(); await at(page, '/money/transactions');
  await page.goBack(); await at(page, '/money');
  await page.goBack(); await at(page, '/');
});

test('hardware back (browser back): Settings > Sources > Banks > a bank', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await page.getByText('Sources', { exact: true }).first().click();
  await page.getByText('Bank', { exact: true }).first().click();
  await page.getByText('ABN AMRO', { exact: true }).first().click();
  await page.goBack(); await at(page, '/settings/sources/banks');
  await page.goBack(); await at(page, '/settings/sources');
  await page.goBack(); await at(page, '/settings');
  await page.goBack(); await at(page, '/');
});
```
(The `tx-row-102`, `tx-receipt-link`, `store-row` test IDs are the ones the old spec used; `Rent` and `ABN AMRO` are demo data.)

- [ ] **Step 2: The redirects spec** `tools/design-sync/tests/redirects.spec.ts`

```ts
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Every old route of src/navigation/legacyRoutes.json lands on its new address, keeps its query, and does not loop.
const table: { from: string; to: string }[] = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../src/navigation/legacyRoutes.json'), 'utf8'));
const SAMPLE: Record<string, string> = { id: 'x1', sub: 'fruit', product: 'banaan', key: 'albert%20heijn', source: 'jumbo', bank: 'abnamro' };
const fill = (p: string) => p.replace(/:([a-z]+)/g, (_, n) => SAMPLE[n]);

for (const { from, to } of table) {
  test(`${from} redirects to ${to}`, async ({ page }) => {
    await page.goto(`${fill(from)}${from.includes('?') ? '&' : '?'}demo=1&lang=en`);
    const want = fill(to);
    const [wantPath, wantQuery = ''] = want.split('?');
    await expect.poll(() => new URL(page.url()).pathname).toBe(wantPath);
    for (const [k, v] of new URLSearchParams(wantQuery)) expect(new URL(page.url()).searchParams.get(k)).toBe(v);
    expect(new URL(page.url()).searchParams.get('demo')).toBe('1');
    await page.waitForTimeout(500);
    expect(new URL(page.url()).pathname).toBe(wantPath);
  });
}

test('an old link keeps its state parameter and an encoded id', async ({ page }) => {
  await page.goto('/stores/albert%20heijn?state=shared&demo=1&lang=en');
  await expect.poll(() => new URL(page.url()).pathname).toBe('/shopping/shops/albert%20heijn');
  expect(new URL(page.url()).searchParams.get('state')).toBe('shared');
  await expect(page.getByTestId('screen-store-detail-shared')).toBeVisible();
});

test('/todo?state=empty opens the empty Agenda', async ({ page }) => {
  await page.goto('/todo?state=empty&demo=1&lang=en');
  await expect.poll(() => new URL(page.url()).pathname).toBe('/agenda');
  await expect(page.getByTestId('screen-agenda-empty')).toBeVisible();
});
```

- [ ] **Step 3: The structure spec** `tools/design-sync/tests/nav-structure.spec.ts`

```ts
import { test, expect, type Page } from '@playwright/test';

const start = async (page: Page, to = '/') => { await page.goto(`${to}${to.includes('?') ? '&' : '?'}demo=1&lang=en`); };
const path = (page: Page) => new URL(page.url()).pathname;
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

test('five tabs in order, no Menu button anywhere, no Scan tab', async ({ page }) => {
  await start(page);
  await expect(page.getByRole('tab')).toHaveText(['Today', 'Money', 'Plan', 'Agenda', 'Shopping']);
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Scan receipt')).toHaveCount(0);
});

for (const [name, p] of [['Today', '/'], ['Money', '/money'], ['Plan', '/plan'], ['Agenda', '/agenda']] as const) {
  test(`the + button is on ${name} and opens the six entries`, async ({ page }) => {
    await start(page);
    if (name !== 'Today') await tab(page, name);
    await expect.poll(() => path(page)).toBe(p);
    await page.getByTestId('plus-fab').click();
    for (const l of ['Scan a receipt', 'Cash payment', 'Appointment', 'Reminder or to-do', 'Fixed cost or income', 'Can I afford it?']) await expect(page.getByText(l, { exact: true })).toBeVisible();
  });
}

test('the + button is not on Shopping, a pushed screen, Settings or Scan', async ({ page }) => {
  await start(page, '/shopping');
  await expect(page.getByTestId('plus-fab')).toHaveCount(0);
  for (const p of ['/money/transactions', '/plan/fixed', '/settings', '/inbox', '/assistant', '/scan']) {
    await start(page, p);
    await expect(page.getByTestId('plus-fab')).toHaveCount(0);
  }
});

test('Scan a receipt opens the camera, and back returns to where the + was pressed', async ({ page }) => {
  await start(page);
  await tab(page, 'Plan');
  await page.getByTestId('plus-fab').click();
  await page.getByText('Scan a receipt', { exact: true }).click();
  await expect.poll(() => path(page)).toBe('/scan');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/plan');
});

test('Fixed cost or income opens a second step over the same screen, no navigation', async ({ page }) => {
  await start(page, '/money');
  await page.getByTestId('plus-fab').click();
  await page.getByText('Fixed cost or income', { exact: true }).click();
  await expect(page.getByText('Add to your plan', { exact: true })).toBeVisible();
  await expect.poll(() => path(page)).toBe('/money');
});

test('Settings, Inbox and Assistant keep the Today tab selected', async ({ page }) => {
  for (const p of ['/settings', '/inbox', '/assistant']) {
    await start(page, p);
    await expect(page.getByRole('tab', { name: 'Today', exact: true })).toHaveAttribute('aria-selected', 'true');
  }
});

test('the + button sits at the start-opposite edge: right in English, left in Arabic', async ({ page }) => {
  await page.goto('/?demo=1&lang=en');
  const en = await page.getByTestId('plus-fab').boundingBox();
  await page.goto('/?demo=1&lang=ar');
  const ar = await page.getByTestId('plus-fab').boundingBox();
  const width = page.viewportSize()!.width;
  expect(en!.x + en!.width / 2).toBeGreaterThan(width / 2);
  expect(ar!.x + ar!.width / 2).toBeLessThan(width / 2);
});
```

- [ ] **Step 4: Run all three on the static export**

```bash
npm run visual:static
# in another terminal:
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts tools/design-sync/tests/back-nav.spec.ts tools/design-sync/tests/redirects.spec.ts tools/design-sync/tests/nav-structure.spec.ts
```
Expected: all pass (back-nav 12, redirects 43, structure 10). A redirect failure on a dynamic row with `x1` means its target screen is not found for that id: the assertion is on the path and the screen may show its not-found state; if the page crashes instead, that screen has a bug: fix the screen, not the spec.

- [ ] **Step 5: Commit**

```bash
git add tools/design-sync/tests
git commit -m "Clarity C3: Playwright specs for back navigation, every redirect, and the + button and tab bar" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 18: The gate, the emulator pass, the docs

Lane N, last.

**Files:**
- Modify: `docs/STATUS.md` (or the status file the repo keeps: `ls docs | grep -i status`), `tools/design-sync/README.md` (routes section), `AGENTS.md` section 3 ("Screens are named by prototype id" example list)

- [ ] **Step 1: The full gate**

```bash
npx tsc --noEmit
node tools/design-sync/gen-strings.mjs --check && node tools/design-sync/check-drift.mjs
node tools/clarity/audit.mjs names && node tools/clarity/audit.mjs structure && node tools/clarity/audit.mjs table && node tools/clarity/audit.mjs i18n
node --test tools/clarity/__tests__/
npx jest --clearCache && npm test -- --ci
npm run visual:static
# other terminal:
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts
```
Expected: `tsc` clean; `strings are in sync`; drift `0 planned`; four audits clean; node tests pass; `npm test -- --ci` all green (main jest run plus the serial perf suites; if a perf test fails by a few percent on a loaded machine, re-run it alone with `KOMPAS_PERF_REPORT=1` before judging); the whole Playwright suite (smoke, visual en/nl/ar, back-nav, redirects, structure) passes with no skipped entry.

- [ ] **Step 2: The emulator pass on kompas-p8.** Build and install the debug build the way `docs` describe for this repo (`kompas-local-release-build` memory: space-free SDK junction, JDK 25 flag; or `npx expo run:android` against the running AVD `kompas-p8`), then walk this checklist and write the result in the PR description:
  1. Cold start lands on Today with five tabs; the header has profile, title, bell, sparkle; the + button floats above the bar at the right; the menu button at the start opens the side menu: Money, Plan, Shopping and Settings groups, all open, 15 rows, no tab root, no Inbox/Assistant/Settings row.
  2. Tabs: Money (hub, Transactions row, What changed rows), Plan (nine rows), Agenda, Shopping (no + button, Add an item row, Browse card).
  3. + sheet: all six rows; Scan opens the camera, hardware back returns to the previous area; Cash payment, Reminder, Fixed cost or income (second step), Can I afford it? open their sheets.
  4. Profile opens Settings (eight rows); Sources shows five rows and "No category yet"; Bank, Statement import, Shop apps, E-mail (with the sender chips) each open and go back one step.
  5. Inbox (bell): four filters; Assistant (sparkle).
  6. Hardware back from every screen above never closes the app from a screen with a parent and never lands on Today by mistake.
  7. Switch to Arabic: the profile icon at the right, the + button at the left, the five tab labels fit, the tab bar does not wrap.
  8. Deep links: `adb shell am start -a android.intent.action.VIEW -d "kompas://insights/leaks"` opens Money → Leaks; `kompas://settings/banks` opens Sources → Banks (the Kaspersky note: TLS problems on the emulator are environmental, not this change).
  Fix what fails with a test first; do not merge on a partial pass.

- [ ] **Step 3: Docs.** `docs/STATUS.md` (or its equivalent): one paragraph "Clarity C2 and C3 merged: five areas, area header, + button, Settings → Sources, redirects table in `src/navigation/legacyRoutes.json`; Server, Telegram, What-if, Weekly review, Nibud profile and the side menu removed; C4 to C12 next". `tools/design-sync/README.md` routes paragraph: note that old routes live in `src/navigation/legacyRoutes.json` and that `routes.json` holds new addresses. `AGENTS.md` section 3 example ids: replace `insights-groceries` with a still-valid id (it still is: ids kept) and add one line: "an old route is never deleted without a row in `src/navigation/legacyRoutes.json` and `node tools/clarity/gen-legacy-stubs.mjs`".

- [ ] **Step 4: Commit and hand over**

```bash
git add -A docs tools/design-sync/README.md AGENTS.md
git commit -m "Clarity C3: status and workflow docs" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git log --oneline main..clarity-c23 | wc -l
```
Expected: the commit count of the C2+C3 train; the orchestrator merges `clarity-c23` to main on these local gates (the plan order is the merge order; C4 and C8 may start from it).

---

## Self-review

- **Spec coverage.** Tab bar (Tasks 2, 5 removes the center scan slot's role), header with profile, Inbox and Assistant (Task 4), the + button and sheet with all six entries (Task 5), area hubs (Tasks 7 to 11), Settings regrouping and Sources (Task 12), the complete old to new route table with a `Redirect` for every moved or removed route (the table above, Task 1 rows and stubs, Task 3 boundary), names applied in the app (Task 15), removal of Server, Telegram, What-if, Weekly review, the Nibud profile screen and the drawer (Tasks 6 and 14), the back-nav Playwright spec extended (Task 17). Stored alert routes: resolved at tap and by stubs (R6), no migration needed. Deliberately later: Coming up, period picker, Due, Receipts row, partner balance (C4 to C8, C2 R5).
- **Placeholders.** None left: every new file and test is written out. Where an existing file's exact text is not reproduced (a screen's `SectionList` props, a `ListRow` chip shape), the step names the file, the field to read, and the edit; the compiler and the named tests are the check. Two lines in Task 1 and Task 4 show a draft that must not be kept: both say so and give the final form.
- **Type consistency.** `matchLegacy`/`resolveLegacy`/`withSearch` (Task 1) are used by `LegacyRedirect`, `NotificationTaps`, Inbox (Task 3) and mirrored by `rewrite-routes.mjs` and `sync-routes.mjs`; `APP_ROUTES` (Task 1) is the set `routesComplete` (Task 2) and `logicalParent.test` (Task 2) read; `FAB_ROOTS`, `SheetId` `plus` and `plus-plan` (Task 5) match the C2 sheet ids; `inboxFilterOf` kinds equal C2 R16; `HubKey` and `sourceRows` (Task 12) match the prototype rows; route strings in the tests equal the table.
- **Review focus.** Items 1 to 7 map to Tasks 1, 2, 3, 5, 14, 15, 12 and 17 as stated in the list.
