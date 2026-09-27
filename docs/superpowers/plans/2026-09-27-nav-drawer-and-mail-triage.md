# Side navigation, mail triage with TypeSafe Jev, and "Te doen" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A start-edge navigation drawer, TypeSafe Jev triage of all new mail (payment / appointment / action), and a "Te doen" screen with urgent alerts.

**Architecture:** The drawer is a registry-driven overlay (`sheet` id `menu`) opened from a header button. Jev is called through a small `fetch` client; `src/integrations/mail/triage.ts` turns its answers into decisions, and the mail step stores appointment/action items in a new `tasks` table. The existing AI model extracts task details; two new alert kinds notify.

**Tech Stack:** Expo SDK 57 / React Native, expo-router, drizzle-orm + SQLite (migration 0017), zod 4, TanStack Query, zustand overlay store, jest + better-sqlite3.

**Spec:** `docs/superpowers/specs/2026-09-27-nav-drawer-and-mail-triage-design.md`

## Global Constraints

- Prototype first → regenerate (`python prototype/build.py && node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`, plus `node tools/design-sync/gen-icons.mjs` after new icons) → code. Never hand-edit `theme/`, `i18n/`, `design/`.
- No hex outside `theme/`; no inline user-facing text (`t(id)` / `tr(dutch)` only).
- New strings: `prototype/parts/10-extra-i18n.html`, EN after `'Contant noteren?':'Log cash?',`, AR after `'Contant noteren?':'تسجيل مبلغ نقدي؟',`. Regex rules: 9-i18n.html (EN) and 8-ar.html (AR), before `[/^Afzender toegevoegd, (\d+) bestellingen gelezen$/`.
- Every screen, sheet and state works in light and dark, and in NL, EN and AR (RTL mirrored: start/end, never left/right).
- New prototype screens/sheets get a `tools/design-sync/tests/routes.json` entry; it becomes `"done"` in the task that implements it; references regenerate with `node tools/design-sync/capture-run.mjs` (add new sheet ids to the list in `capture.mjs` line 26).
- Keys only in SecureStore (`getApiKey`/`setApiKey('typesafe', …)`); never in settings, logs, backups.
- Confidence bands: act ≥ 0.80, check 0.50–0.80, ignore < 0.50. At most 200 mails per sync; 3 triage tries; 10 s Jev timeout.
- Each commit: `npx jest`, `npx tsc --noEmit`, `node tools/design-sync/check-drift.mjs` green first. Trailer lines `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01Rnt2FTVeyEdoMnpwDWNGQa`. No model ids in commits.

## Review Focus

1. **A mail with no text body (image-only newsletter, calendar invite with only an .ics).** Expect: triage runs on sender + subject with empty text; no crash, no task unless Jev says so. → test in Task 6.
2. **Dates across DST and "tomorrow" relative phrasing.** `startsAt` is Amsterdam local; grouping and `appointment_soon` 18:00 the day before must use Amsterdam days, including the last Sunday of October. → test in Task 7.
3. **The same mail seen twice (resync, two mailboxes with the same message forwarded).** Expect one task per `mail_message_id`; a forwarded copy in another mailbox may create a second — accepted. → unique-index test in Task 2.
4. **Owner switches triage off mid-backlog, or forgets the key.** Expect: pending triage stops; existing tasks stay; payment path back to today's. → test in Task 6.
5. **Arabic drawer and Te doen rows with Latin sender names and times.** Expect: panel from the right, times and amounts isolated (LRI/PDI), no mirrored digits. → test in Tasks 3 and 8.

---

### Task 1: Verify the Jev API and build the client

**Files:**
- Create: `docs/typesafe.md`, `config/typesafe.json`, `src/integrations/typesafe/client.ts`, `src/integrations/typesafe/__tests__/client.test.ts`, `src/integrations/typesafe/__fixtures__/systemone-response.json`

**Interfaces:**
- Produces:
  ```ts
  export type Question =
    | { type: 'choice'; options: { name: string; description: string }[] }
    | { type: 'score'; levels: { name: string; description: string }[] }; // ordered, low → high
  export interface SystemOneRequest { state: Record<string, string>; questions: Record<string, Question> }
  export type Answer =
    | { type: 'choice'; choice: string; probabilities: Record<string, number>; confidence: number }
    | { type: 'score'; level: string; position: number; confidence: number };
  export class TypeSafeAuthError extends Error {}
  export class TypeSafeRateLimited extends Error {}
  export async function systemOne(db: Db, key: string, req: SystemOneRequest, f?: typeof fetch): Promise<Record<string, Answer>>;
  export const typesafeKey: () => Promise<string | null>; // getApiKey('typesafe')
  ```
  `config/typesafe.json`: `{ "endpoint": "https://api.typesafe.ai/v1/systemone", "model": "<from docs>", "timeoutMs": 10000, "bands": { "act": 0.8, "check": 0.5 }, "maxMailsPerSync": 200, "maxTriageTries": 3 }`.

- [ ] **Step 1: Read the docs.** Needs `docs.typesafe.ai` allowed in the environment's network settings. Read `/llms.txt`, `/api`, `/primitives/choice`, `/primitives/score`, `/primitives/advanced`, `/confidence`, `/concepts/how-to-build-with-system-one`. If the host is still blocked: STOP and ask the owner (no guessing wire fields).
- [ ] **Step 2: Write `docs/typesafe.md`**: the exact request body (field names for state, model, questions, choice options, score levels), the exact response body per primitive, the model id, errors and rate limits, each with its doc URL. Save one real-shaped response as the fixture (labelled "shape from docs, values made up" if no live call).
- [ ] **Step 3: Write the failing tests** in `client.test.ts`:
  - `sends Bearer key, model and questions to the endpoint; maps choice and score answers` — fake `fetch` records the request; `expect(req.headers.Authorization).toBe('Bearer k')`; the result equals `{ payment: { type: 'choice', choice: 'invoice', probabilities: {...}, confidence: 0.91 }, action: { type: 'score', level: 'today', position: …, confidence: 0.7 } }` from the fixture.
  - `401 → TypeSafeAuthError, 429 → TypeSafeRateLimited, 500 → Error('typesafe 500')`.
  - `a malformed answer is rejected (zod), not half-used`.
  - `a call over 10 s aborts` (fake timers).
  - `every call is logged in llm_calls: task mailTriage, provider typesafe, ok 1/0, error class` — on `makeTestDb()`.
- [ ] **Step 4: Run** `npx jest src/integrations/typesafe` — Expected: FAIL (module missing).
- [ ] **Step 5: Implement `systemOne`** — `AbortController` timeout from config; zod schema written from `docs/typesafe.md`; map the wire shape to `Answer`; insert one `llm_calls` row per call (`promptVersion: 'triage@v1'`, tokens null).
- [ ] **Step 6: Run** `npx jest src/integrations/typesafe` — Expected: PASS.
- [ ] **Step 7: Commit** "Add the TypeSafe Jev client (System One)".

### Task 2: `tasks` table and mail triage columns

**Files:**
- Modify: `src/data/schema.ts`; generated `drizzle/0017_*.sql` + `drizzle/migrations.js` (generate with `(sleep 8; printf '\r'; sleep 4; printf '\r') | script -q -c "npx drizzle-kit generate" /dev/null`)
- Create: `src/data/repos/tasks.ts`, `src/data/repos/__tests__/tasks.test.ts`, `src/hooks/useTasks.ts` (`useOpenTaskCount(): number`)

**Interfaces:**
- Produces:
  ```ts
  // schema: tasks (spec §4.4 columns, snake_case), unique index on mail_message_id;
  // mail_messages + triaged_at text, triage_tries integer not null default 0
  export type TaskRow = typeof tasks.$inferSelect;
  export type NewTask = Omit<typeof tasks.$inferInsert, 'id' | 'status' | 'feedback' | 'doneAt'>;
  export async function insertTask(db: Db, t: NewTask): Promise<number | null>; // null when that mail already has a task
  export async function findChangeTarget(db: Db, sender: string, day: string): Promise<TaskRow | null>; // open, same sender, starts_at day ± 1
  export async function updateTask(db: Db, id: number, patch: Partial<Omit<TaskRow, 'id'>>): Promise<void>;
  export async function listTasks(db: Db, status: 'open' | 'done'): Promise<TaskRow[]>; // dismissed rows are in neither list
  export async function countOpenTasks(db: Db): Promise<number>;
  export async function setTaskStatus(db: Db, id: number, status: 'open' | 'done' | 'dismissed', now: Date): Promise<void>;
  export async function setTaskFeedback(db: Db, id: number, feedback: 'right' | 'wrong'): Promise<void>;
  export async function pendingTriage(db: Db, maxTries: number, limit: number): Promise<{ id: number; mailAccountId: number; messageId: string; sender: string; subject: string; receivedAt: string }[]>;
  export async function markTriaged(db: Db, mailMessageId: number, now: Date): Promise<void>;
  export async function bumpTriageTries(db: Db, mailMessageId: number): Promise<void>;
  ```
- [ ] **Step 1: Write failing tests** (`tasks.test.ts`, on `makeTestDb()`):
  - insert, then a second insert for the same `mailMessageId` returns `null`;
  - `listTasks('open')` is ordered by `coalesce(starts_at, due_at)` with nulls last, then `urgency` desc;
  - `countOpenTasks` ignores done and dismissed;
  - `findChangeTarget` matches same sender at ±1 day and ignores other senders and done items;
  - `pendingTriage` skips triaged rows and rows at 3 tries;
  - the migration applies on an empty DB and on a DB at 0016 with mail rows (`triage_tries` = 0).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the schema, the generated migration and the repo. `useOpenTaskCount()` reads `countOpenTasks` via TanStack Query (key `['tasks-open-count']`); demo returns 4.
- [ ] **Step 4: Run** `npx jest src/data` — Expected: PASS.
- [ ] **Step 5: Commit** "Add the tasks table and triage columns".

### Task 3: Side navigation drawer

**Files:**
- Modify: `prototype/parts/2-shell.html` (icons `i-menu`, `i-calendar`, `i-flag`, `i-todo`; menu button in the four tab headers `s-today`, `s-transactions`, `s-plan`, `s-insights`), `prototype/parts/1-head.html` (`.sheet.drawer` CSS), `prototype/parts/5b-extra-sheets.html` (`sh-menu`), `prototype/parts/10-extra-i18n.html`, `tools/design-sync/capture.mjs`, `tools/design-sync/tests/routes.json`
- Create: `src/navigation/features.ts`, `src/components/NavDrawer.tsx`, `src/components/sheets/Menu.tsx`, tests `src/navigation/__tests__/features.test.ts`, `src/components/__tests__/NavDrawer.test.tsx`
- Consumes: `useOpenTaskCount(): number` (Task 2).
- Modify: `src/state/overlay.ts` (SheetId `'menu'`), `src/components/sheets/index.ts`, `src/components/OverlayHost.tsx` (the `menu` sheet renders in the drawer frame, not the bottom `Sheet`), `src/components/ScreenHeader.tsx` (`menu?: boolean` prop → start button), the four tab screens

**Interfaces:**
- Produces:
  ```ts
  export type FeatureGroup = 'money' | 'todo' | 'tools';
  export interface Feature { key: string; route: string; icon: IconName; labelId: string; group: FeatureGroup; badge?: 'openTasks' | 'unreadAlerts' }
  export const FEATURES: Feature[];        // order = drawer order
  export const SETTINGS_FEATURE: Feature;  // footer row
  ```
  Entries: money — `index '/'`, `transactions '/transactions'`, `plan '/plan'`, `insights '/insights'`; todo — `todo '/todo' (badge openTasks)`, `inbox '/inbox' (badge unreadAlerts)`; tools — `chat '/chat'`, `scan '/scan'`, `wishlist '/plan/wishlist'`, `what-if '/plan/what-if'`; footer `settings '/settings'`.
  `ScreenHeader` gains `menu?: boolean`.

- [ ] **Step 1: Prototype.**
  - Icons.
  - The menu button (`<button class="icon-btn menu" onclick="openSheet('sh-menu')" aria-label="Menu">`) first in each tab header's `.h-left`.
  - `sh-menu` as `<div class="sheet drawer" id="sh-menu" data-component="Sheet/Menu" hidden>`:
    - Kompas mark and wordmark;
    - group titles "Geld", "Te doen & berichten", "Hulpmiddelen";
    - rows with icon and label (Te doen with count 4, Inbox with 3);
    - footer Instellingen;
    - the current row `aria-current="page"`.
  - CSS `#sheets .sheet.drawer`:
    - `inset-block:0; inset-inline-start:0; width:min(300px,84%)`, full height;
    - sheet shadow and radius on the end corners only;
    - rows 48 px;
    - current row `background:var(--color-brand-soft); color:var(--color-brand)`.
  - Strings (EN/AR): "Menu", "Geld", "Te doen & berichten", "Hulpmiddelen", "Te doen", "Wensenlijst", "Wat als".
  - Regenerate.
  - Add `sh-menu` to `capture.mjs` and to routes.json as `{ "route": "/?sheet=sh-menu", "status": "planned", "label": "Menu" }`.
- [ ] **Step 2: Write failing tests.**
  - `features.test.ts`:
    - `every feature route exists under app/`: resolve each route to a file under `app/(tabs)`, index or `_layout`, and assert it exists.
    - `labels exist in nl, en, ar`.
  - `NavDrawer.test.tsx`:
    - `renders the groups and rows in order with the badges`: 4 open tasks, 3 unread.
    - `the current route's row is selected`: `accessibilityState.selected`.
    - `choosing a row navigates then closes`.
    - `scrim tap closes`.
    - `Arabic: the panel is anchored at the end-of-screen right edge`: style `start: 0` under `I18nManager`/dir rtl, and the row label is in Arabic.
- [ ] **Step 3: Run** `npx jest src/navigation src/components/__tests__/NavDrawer.test.tsx` — Expected: FAIL.
- [ ] **Step 4: Implement.**
  - `NavDrawer` renders `FEATURES` from the registry; theme tokens only.
  - Use the `Animated` slide at the sheet duration token.
  - Close paths: `BackHandler` on Android, and route change via `usePathname` effect.
  - Badges: `useOpenTaskCount()` (Task 2) and `unreadCount`.
  - Focus: on open it moves to the first row (`AccessibilityInfo.setAccessibilityFocus`), on close back to the menu button; the panel has `accessibilityViewIsModal`.
  - Pass `menu` to `ScreenHeader` on Today, Transactions, Plan, Insights.
- [ ] **Step 5: Run** the tests — Expected: PASS. Set the routes.json entry to `"done"`; run `node tools/design-sync/capture-run.mjs` for the new references; run the visual test for `sh-menu` and the four tab screens (static export per CLAUDE.md) in en/nl/ar.
- [ ] **Step 6: Commit** "Add the side navigation drawer".

### Task 3b: Side panel categories (owner request, 27 Sep)

**Files:**
- Modify: `prototype/parts/5b-extra-sheets.html` (`sh-menu`), `prototype/parts/1-head.html` (group header + chevron + collapsed state), `prototype/parts/7-js.html` / `7b-extra-js.html` (toggle), `prototype/parts/2-shell.html` (icons as needed: `i-heart` health, `i-drop` leaks, `i-trend` movers, `i-compare`, `i-wallet` budgets, `i-target` goals, `i-coins` income, `i-shield` provisions reuse, `i-list` lists, `i-store` stores, `i-cart` groceries — reuse existing symbols where one fits), `prototype/parts/10-extra-i18n.html`, `src/navigation/features.ts`, `src/components/sheets/Menu.tsx`, `src/components/NavDrawer.tsx`
- Test: `src/navigation/__tests__/features.test.ts`, `src/components/__tests__/NavDrawer.test.tsx`

**Interfaces:**
- Consumes: `FEATURES`, `SETTINGS_FEATURE`, `GROUP_LABEL`, `Feature`, `FeatureGroup` (Task 3).
- Produces:
  ```ts
  export type FeatureGroup = 'overview' | 'spending' | 'plan' | 'commitments' | 'shopping' | 'todo' | 'assistant';
  export const GROUP_ORDER: FeatureGroup[];                 // the table order below
  export const GROUP_DEFAULT_OPEN: FeatureGroup[] = ['overview', 'spending', 'todo'];
  // Feature gains `planned?: true` for entries whose route is built by a later plan (hidden until the route exists).
  ```
  Groups and rows, in order (route → labelId):

  | Group (labelId) | Rows |
  |---|---|
  | overview (`overzicht`) | `/` vandaag · `/insights` inzicht · `/insights/health` financiele-gezondheid |
  | spending (`uitgaven`) | `/transactions` transacties · `/scan` bonnen-scannen · `/insights/leaks` lekken · `/insights/movers` stijgers-dalers · `/insights/compare` vergelijken |
  | plan (`plannen-sparen`) | `/plan` plan · `/plan/budgets` budgetten · `/plan/income` inkomen · `/plan/fixed` vaste-lasten · `/plan/provisions` reserveringen · `/plan/goals` doelen · `/plan/what-if` wat-als |
  | commitments (`verplichtingen`) | `/plan/contracts` contracten · `/plan/outstanding` openstaand |
  | shopping (`winkelen`) | `/lists` boodschappenlijst (planned) · `/stores` winkels (planned) · `/insights/groceries` boodschappen · `/plan/wishlist` wensenlijst |
  | todo (`te-doen-berichten`) | `/todo` te-doen (badge openTasks) · `/inbox` inbox (badge unreadAlerts) |
  | assistant (`assistent`) | `/chat` chat |
  | footer | `/settings` instellingen |

  Reuse existing i18n ids where the label already exists (check `i18n/nl.json` first); new labels only where none exists.
- Behaviour:
  - Each group title is a button with a chevron. It toggles the group, persists the state in setting `drawer.groups` (JSON of open groups; default `GROUP_DEFAULT_OPEN`), and has `accessibilityState.expanded`.
  - The group containing the current route is always open.
  - A collapsed group shows the sum of its rows' badges next to its title.
  - `planned` rows are not rendered.

- [ ] **Step 1: Prototype.** Implement the table above in `sh-menu`:
  - collapsible group headers with a chevron (rotating 90° when open; mirrored in RTL);
  - the default open state per `GROUP_DEFAULT_OPEN`, with Uitgaven's "Transacties" as the current row in the frame;
  - a collapsed Plannen & sparen group;
  - the Te doen & berichten badges (4, 3).

  Then: EN/AR strings, regenerate, run gen-icons.
- [ ] **Step 2: Write failing tests.**
  - `features.test.ts`:
    - every non-planned route exists under `app/`;
    - every group in `GROUP_ORDER` has at least one non-planned row;
    - every labelId exists in nl, en and ar;
    - no route appears twice.
  - `NavDrawer.test.tsx`:
    - the groups render in `GROUP_ORDER`;
    - the default-open groups show their rows and the others don't;
    - tapping a group title toggles it and persists `drawer.groups`;
    - the current route's group opens even when saved closed;
    - a collapsed group shows the badge sum (4 + 3 = 7 on Te doen & berichten);
    - planned rows are hidden;
    - Arabic: the chevron is mirrored and the labels are in Arabic;
    - the group title has `accessibilityRole="button"` with `expanded`.
- [ ] **Step 3: Run** `npx jest src/navigation src/components/__tests__/NavDrawer.test.tsx`. Expected: FAIL.
- [ ] **Step 4: Implement.** Menu rows are 48 px; group titles follow the prototype. Tokens only.
- [ ] **Step 5: Run.** Expected: PASS; full gate green. References via the capture workflow (routes.json `sh-menu` stays as ruled in Task 3).
- [ ] **Step 6: Commit** "Side panel: categories per purpose, collapsible".

### Task 4: Settings → AI: the Jev section

**Files:**
- Modify: `prototype/parts/4-insights-settings.html` (settings-ai frame), `prototype/parts/10-extra-i18n.html`, `src/screens/settings/Ai.tsx`, `src/screens/settings/__tests__/Ai.test.tsx`
- Create: `src/hooks/useTriageSettings.ts`

**Interfaces:**
- Consumes: `systemOne`, `typesafeKey` (Task 1).
- Produces:
  - setting `mailTriage: boolean` (default false);
  - setting `mailTriage.keyRefused: boolean`;
  - `useTriageSettings(): { hasKey: boolean; enabled: boolean; refused: boolean; setKey(k: string | null): Promise<void>; setEnabled(on: boolean): Promise<void>; test(): Promise<'ok' | 'auth' | 'network'> }`.
- [ ] **Step 1: Prototype.**
  - Section "Snelle e-mailcontrole (TypeSafe Jev)" with:
    - a key row "Sleutel" and meta "niet ingesteld";
    - a text button "Test verbinding";
    - a toggle "Alle e-mail controleren op afspraken en acties" with the sub-line "Afzender, onderwerp en het begin van de tekst (zonder persoonsgegevens) gaan naar TypeSafe.";
    - a hidden meta line "Sleutel geweigerd".
  - Toasts "Verbinding werkt", "Sleutel geweigerd", "Geen verbinding".
  - EN/AR strings; regenerate; refresh the settings-ai references.
- [ ] **Step 2: Write failing tests.**
  - The switch is disabled without a key, and on with a key.
  - Pasting a key calls `setApiKey('typesafe', key)`.
  - "Test verbinding" asks one tiny question, `{ state: { text: 'test' }, questions: { ok: choice yes/no } }`, and toasts per result.
  - A refused key shows "Sleutel geweigerd".
  - The texts render in all three languages.
- [ ] **Step 3: Run** — Expected: FAIL.
- [ ] **Step 4: Implement.** Setting a new key clears `mailTriage.keyRefused`.
- [ ] **Step 5: Run** — Expected: PASS; visual `settings-ai` in en/nl/ar.
- [ ] **Step 6: Commit** "Settings → AI: TypeSafe Jev key and mail check switch".

### Task 4b: Two AI choices across the app (owner request, 27 Sep)

**Goal:** Settings → AI shows only two choices: **Fast sorting (TypeSafe Jev)** for every classification task, and **Smart assistant (your AI model)** for everything else. The per-task and per-provider configuration stays in the backend (`ai.<task>` overrides, `ai.default`) for later use, with no UI.

**Files:**
- Modify: prototype `settings-ai` frame (`prototype/parts/4-insights-settings.html`) + `10-extra-i18n.html`, `src/screens/settings/Ai.tsx`, `src/integrations/llm/settings.ts`, `src/integrations/llm/tasks/categorise.ts`, the item-kinds task (`src/integrations/receipts/classify.ts` / `src/integrations/llm/tasks/*itemKinds*`), `docs/DECISIONS.md`
- Create: `src/integrations/ai/route.ts`, `src/integrations/ai/classifyQuestions.ts` (category and item-kind Jev questions + thresholds), tests `src/integrations/ai/__tests__/route.test.ts`, `src/integrations/ai/__tests__/classifiers.test.ts`, updated `src/screens/settings/__tests__/Ai.test.tsx`

**Interfaces:**
- Consumes: `systemOne`, `typesafeKey` (Task 1); `getTaskConfig`, `setTaskConfig` (existing); the provider list (`config/providers.json`).
- Produces:
  ```ts
  export type Engine = 'jev' | 'model' | 'rules';
  export const JEV_TASKS = ['mailClassify', 'categorise', 'itemKinds', 'mailTriage', 'storeMatch', 'payeeType', 'storeName', 'storeLabel', 'listWord', 'productEquivalence'] as const;
  export async function engineFor(db: Db, task: string): Promise<Engine>; // JEV task: jev when a TypeSafe key is set, else model when a model is configured and the task has a model prompt, else rules; other tasks: model when configured, else rules
  export async function visionReady(db: Db): Promise<{ ok: boolean; suggestion: { providerId: string; model: string } | null }>; // the default model can read images, else the provider's recommended vision model
  ```
  **Before anything else in this task:** `systemOne` gains `opts.task` (default `'mailTriage'`), so each caller logs its own task name in `llm_calls`. Test: a call with `task: 'categorise'` logs `categorise`.

  **Pay-later bug fix (Jev audit, 27 Sep).**
  - The bug: bank-side debt detection (`updateLiabilitiesFromInstalments`, `src/data/repos/liabilities.ts`) only sees rows in category `openstaand`, which only seed rules with exact `name:` keys reach. Klarna and Riverty direct debits carry an `iban:` key, and the categorise prompt maps them to `lening`, so detection never fires on real data.
  - The fix:
    - The category Choice **offers `openstaand`**.
    - A Jev Noul per new merchant key asks "Is `payee` a buy-now-pay-later or consumer-credit provider being repaid in instalments?", and a Choice picks the provider (klarna / riverty / in3 / afterpay / billink / credit_card / other_credit / none). The state is the display name, two PII-stripped description samples, amounts and dates.
    - At ≥ 0.80 the key gets category `openstaand` with provider-based naming. At 0.50–0.80 it gets `needs_review` plus the existing `liability_needs_balance` flow only after the owner confirms. Below that, no change.
    - The balance is never written by AI; the payment arithmetic stays in `updateLiabilitiesFromInstalments`.
  - Tests:
    - an `iban:` Klarna direct debit at 0.90 → `openstaand` and a liability is created on the next debit;
    - at 0.60 → `needs_review` and no liability until confirmed;
    - "KLARNA BANK AB" (a `name:` variant) is detected the same way.

  Category and item kinds on Jev:
  - **Category:** one Choice over the taxonomy categories per merchant batch, as one fan-out request.
  - **Item kinds:** one Choice over the **17 grocery subcategories** (`src/data/seed/subcategories.ts`) per receipt line, as one fan-out request per receipt; the item kind is derived with the existing `itemKindOf` (Jev audit: the data model stores the subcategory, and analytics use it).
  - **Bands:** ≥ 0.80 applied; 0.50–0.80 applied with `needs_review`; < 0.50 falls back to the model prompt when configured, else stays unset (to review).
  - New merchant **names** stay with the model.
- **Screen:**
  - **Fast sorting (TypeSafe Jev):** key, Test connection, the mail-check switch, and a "Used for: …" line.
  - **Smart assistant (your AI model):** provider, model and key via the existing provider sheet (writes `ai.default`), Test, a "Used for: …" line, and — when the model can't read images — a note with a one-tap button that sets `ai.receiptVision` to the suggestion.
  - Remove the "Per task" and "Providers" sections from the screen.
  - Existing setups keep their `ai.default`; old per-task entries remain as hidden overrides.
- [ ] **Step 1: Prototype** the simplified `settings-ai` frame (English/Dutch/Arabic, light/dark); regenerate.
- [ ] **Step 2: Write failing tests.**
  - `route.test.ts`:
    - every `JEV_TASKS` entry → jev with a key; without it → model when configured, else rules;
    - chat, explain, receiptVision, narration and mailExtract → model;
    - an `ai.<task>` override still wins for model tasks.
  - `classifiers.test.ts`:
    - the category and item-kind bands at 0.49 / 0.50 / 0.79 / 0.80;
    - the fallback to the model below 0.50;
    - the request holds merchant and item names only.
  - `Ai.test.tsx`:
    - only the two sections render;
    - the vision note appears for a text-only model, and its button sets `ai.receiptVision`;
    - it renders in English, Dutch and Arabic.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement.** Every existing call site asks `engineFor` instead of reading per-task settings directly.
- [ ] **Step 5: Run.** Expected: PASS; full gate.
- [ ] **Step 6: Commit** "AI settings: two choices; Jev for classification app-wide".

### Task 5: Triage decisions and task extraction

**Files:**
- Create: `src/integrations/mail/triage.ts`, `src/integrations/llm/prompts/mailTask.ts`, `src/integrations/mail/extractTask.ts`, tests `src/integrations/mail/__tests__/triage.test.ts`, `src/integrations/mail/__tests__/extractTask.test.ts`
- Modify: `src/integrations/llm/types.ts` (`LlmTask` + `'mailTask'`), `src/i18n/compose.ts` (`aiCallsPerTask`: `mailTriage` label `e-mailcontrole`; `mailTask` joins the e-mail group)

**Interfaces:**
- Consumes: `systemOne`, `Answer` (Task 1); `redact` (`src/integrations/mail/redact.ts`); `complete` (`openaiCompatible.ts`).
- Produces:
  ```ts
  export type Band = 'act' | 'check' | 'ignore';
  export type PaymentClass = 'none' | 'purchase' | 'receipt' | 'bnpl' | 'invoice' | 'refund' | 'shipping';
  export type AppointmentKind = 'none' | 'new' | 'changed_or_cancelled' | 'reminder' | 'needs_booking';
  export type ActionLevel = 'none' | 'can_wait' | 'this_week' | 'today';
  export const TRIAGE_QUESTIONS: SystemOneRequest['questions']; // keys payment, appointment, action; options per spec §4.2 with one-line descriptions
  export function bandOf(confidence: number): Band;              // from config bands
  export interface Triage { payment: { cls: PaymentClass; band: Band }; appointment: { kind: AppointmentKind; band: Band }; action: { level: ActionLevel; band: Band } }
  export function triageState(h: { from: string; subject: string }, text: string): Record<string, string>; // from = display name + domain only; text = redact(text).slice(0, 600)
  export async function triageMail(db: Db, key: string, h: { from: string; subject: string }, text: string, f?: typeof fetch): Promise<Triage>;
  export function taskWanted(t: Triage): null | { kind: 'appointment' | 'action'; needsCheck: boolean; urgency: 0 | 1 | 2 | 3; change: boolean };
  // extractTask.ts
  export interface ExtractedTask { title: string; startsAt: string | null; endsAt: string | null; dueAt: string | null; place: string | null; action: string | null; cancelled: boolean }
  export async function extractTask(db: Db, h: { from: string; subject: string; receivedAt: string }, text: string, opts?: { fetchImpl?: typeof fetch }): Promise<ExtractedTask | null>; // null when no model configured
  ```
  `MAIL_TASK_PROMPT`:
  - `version: 'mailTask@v1'`;
  - zod schema: `title` ≤ 60 chars; `startsAt`, `endsAt` as `YYYY-MM-DDTHH:mm` Amsterdam local or null; `dueAt` as `YYYY-MM-DD` or null; `place`, `action` as string or null; `cancelled` boolean.
- [ ] **Step 1: Write failing tests** (`triage.test.ts`):
  - `bandOf` at 0.49 → ignore, 0.50 → check, 0.79 → check, 0.80 → act;
  - `triageState` drops the local part of the address and masks an IBAN and a phone number in the text;
  - `triageMail` sends the three questions and maps the fixture;
  - `taskWanted`:
    - appointment `new` at 0.9 → appointment, no check;
    - appointment at 0.6 → check;
    - appointment at 0.4 with action `today` at 0.85 → action, urgency 3;
    - action `can_wait` → null;
    - `changed_or_cancelled` → change true;
    - all none → null.
- [ ] **Step 2: Write failing tests** (`extractTask.test.ts`):
  - maps a model answer;
  - a `startsAt` before `receivedAt − 1 day` or after `+ 400 days` becomes null;
  - a title over 60 chars is cut at a word;
  - not configured → `null`;
  - invalid JSON → `null`, logged.
- [ ] **Step 3: Run** — Expected: FAIL.
- [ ] **Step 4: Implement.** `triageMail` uses `bandOf` on each answer's `confidence`. `urgency` maps the action level: `none` 0, `can_wait` 1, `this_week` 2, `today` 3.
- [ ] **Step 5: Run** `npx jest src/integrations/mail src/i18n` — Expected: PASS.
- [ ] **Step 6: Commit** "Mail triage decisions and task extraction".

### Task 6: Triage in the mail step

**Files:**
- Modify: `src/integrations/mail/types.ts` (`MailQuery.allMail?: boolean`), `src/integrations/mail/gmail.ts` (query adds `-category:promotions -category:social -category:forums` when `allMail`), `src/integrations/mail/graph.ts` (`$filter` adds `inferenceClassification eq 'focused'` when `allMail`), `src/integrations/mail/sync.ts`, `src/integrations/mail/classify.ts` (`classify` takes an optional pre-computed Jev payment class)
- Test: `src/integrations/mail/__tests__/sync.test.ts`, `providers.test.ts`

**Interfaces:**
- Consumes:
  - `triageMail`, `taskWanted`, `extractTask`, `bandOf` (Task 5);
  - `insertTask`, `findChangeTarget`, `updateTask`, `pendingTriage`, `markTriaged`, `bumpTriageTries` (Task 2);
  - `typesafeKey` (Task 1);
  - setting `mailTriage`;
  - `upsertSender` with status `proposed`.
- Produces: `syncMail` returns `{ fetched, stored, tasks: number }`; `runMailStep` passes `tasks` through; `onTask?: (db, taskId, now) => Promise<void>` hook in `MailSyncDeps` (Task 7 fills it).
- [ ] **Step 1: Write failing tests** in `sync.test.ts` (fake provider, fake Jev `fetch`):
  - switch off → identical calls and results to today (existing tests stay green, and one explicit assertion that `listHeaders` got no `allMail`);
  - switch on:
    - an unknown sender's appointment mail → one task with the extracted fields;
    - an unknown sender's invoice at 0.9 → sender proposed, no purchase, no body extraction;
    - an approved sender's invoice → Jev's class used and `classify`'s model not called;
    - an approved sender with payment at 0.4 → the model classifier is called;
  - marketing subject → no Jev call;
  - a mail with empty text → Jev called with `text: ''`, no crash;
  - Jev 500 → `triaged_at` empty and `triage_tries` 1; the next sync retries; at 3 it stops;
  - 401 → setting `mailTriage.keyRefused` true and no more calls this sync;
  - 429 → the rest wait;
  - `changed_or_cancelled` with `cancelled: true` updates the matching open task (`change: 'cancelled'`);
  - at most 200 mails per sync;
  - key removed mid-backlog → no calls, and existing tasks stay.
- [ ] **Step 2: Write failing tests** in `providers.test.ts`: Gmail's query string contains the three `-category:` terms only with `allMail`; Graph's filter contains `inferenceClassification eq 'focused'` only with `allMail`.
- [ ] **Step 3: Run** — Expected: FAIL.
- [ ] **Step 4: Implement.**
  - With the switch on and a key, list all mail with `allMail: true, max: 200`.
  - Approved-sender mail runs today's path and is also triaged.
  - For unknown senders: store the `mail_messages` row (for dedupe), fetch the body only when not dropped by the marketing rule, triage it, and act per spec §4.3.
  - After the new headers, run `pendingTriage` for retries.
  - One failing mail never stops the rest (keep the existing try/catch shape).
- [ ] **Step 5: Run** `npx jest src/integrations/mail` — Expected: PASS.
- [ ] **Step 6: Commit** "Triage all new mail with Jev in the mail step".

### Task 7: Alerts `task_urgent` and `appointment_soon`

**Files:**
- Modify: `src/services/alerts/types.ts` (two kinds), `src/services/alerts/copy.ts`, `prototype/parts/4-insights-settings.html` (the inbox frame, two hidden alert rows), `prototype/parts/10-extra-i18n.html` / 9-i18n / 8-ar (rules for the titles with the task title and time), `src/services/sync/appSync.ts` (wire `onTask`)
- Create: `src/services/alerts/tasks.ts`, `src/services/alerts/__tests__/tasks.test.ts`

**Interfaces:**
- Consumes: `TaskRow`, `setTaskStatus` (Task 2); `raiseAlert`, `dropPendingAlerts` (`src/data/repos/alerts.ts`).
- Produces: `export async function alertsForTask(db: Db, task: TaskRow, now: Date): Promise<void>` and `export async function dropTaskAlerts(db: Db, taskId: number, now: Date): Promise<void>`; route `/todo` on both kinds.
- [ ] **Step 1: Write failing tests** (`tasks.test.ts`):
  - an action at urgency 3 → one `task_urgent` (dedupe `task_urgent:<id>`, severity `warn`, `scheduleAt` null);
  - an appointment 30 h away → `task_urgent` and `appointment_soon` at 18:00 Amsterdam the day before (`appointment_soon:<id>:<day>`);
  - an appointment on Monday 27 Oct 2026 (after the DST change) → the reminder at Sunday 26 Oct 18:00 local;
  - an appointment 5 days away → only `appointment_soon`;
  - `dropTaskAlerts` removes the pending reminder;
  - copy renders in nl/en/ar with the title and a Latin-digit time isolated in Arabic.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** Payload is flat: `{ taskId, title, startsAt, kind }`. Copy titles follow the tone rules: "Afspraak morgen: <title> om 10:30" and "Vandaag regelen: <title>"; the Dutch prototype text is the source for EN/AR.
- [ ] **Step 4: Run** `npx jest src/services` — Expected: PASS.
- [ ] **Step 5: Commit** "Alerts for urgent tasks and tomorrow's appointments".

### Task 8: "Te doen" screen and task sheet

**Files:**
- Modify:
  - Prototype: `prototype/parts/4b-extra-screens.html` (screens `todo` and `todo-empty`), `prototype/parts/5b-extra-sheets.html` (`sh-task`), `prototype/parts/7-js.html` (SCREENS list under "Vandaag"), `prototype/parts/10-extra-i18n.html`.
  - Design sync: `tools/design-sync/capture.mjs`, `tools/design-sync/tests/routes.json`.
  - App: `src/components/TabBar.tsx` (`HIDDEN_ROUTES.todo = 'index'`), `src/state/overlay.ts` (`'task'`), `src/components/sheets/index.ts`.
- Create: `app/(tabs)/todo.tsx`, `src/screens/Todo.tsx`, `src/components/sheets/Task.tsx`, `src/hooks/useTasks.ts` (extend), `src/data/demo/tasks.ts`, tests `src/screens/__tests__/Todo.test.tsx`, `src/components/sheets/__tests__/Task.test.tsx`

**Interfaces:**
- Consumes: `listTasks`, `setTaskStatus`, `setTaskFeedback` (Task 2); `dropTaskAlerts` (Task 7).
- Produces:
  - `useTasks(): { groups: { key: 'today' | 'week' | 'later' | 'nodate'; rows: TaskView[] }[]; done: TaskView[] } | undefined`;
  - `TaskView = { id; kind; title; meta: string; chips: ('urgent' | 'check' | 'changed' | 'cancelled')[]; openUrl: string | null }`;
  - `openUrl` from the task's mail row: Gmail `https://mail.google.com/mail/u/0/#all/<messageId>`, Outlook `https://outlook.live.com/mail/0/inbox/id/<encodeURIComponent(messageId)>`; null for a task without a mail row (the button is hidden).
- [ ] **Step 1: Prototype.**
  - `todo` frame with the four demo items:
    - "Tandarts — controle", tomorrow 10:30, Tandartspraktijk Centrum, chip none;
    - "Paspoort verlengen — afspraak maken", urgent;
    - "Formulier school terugsturen", this week, chip "Klopt dit?";
    - "Huurverhoging bekijken", no date.
  - A collapsed "Gedaan (2)" group.
  - `todo-empty` with the one line "Nog niets te doen." and, when triage is off, the button "E-mailcontrole aanzetten".
  - `sh-task` showing the fields with the buttons Gedaan / Niet relevant / Open e-mail, and the check variant "Klopt dit?" Ja / Nee.
  - Dates in the meta use the existing date formats.
  - EN/AR strings; regenerate; routes.json entries `todo`, `todo-empty`, `sh-task` as planned; `sh-task` added to `capture.mjs`.
- [ ] **Step 2: Write failing tests.**
  - `Todo.test.tsx`:
    - the demo renders the groups in order with the chips;
    - real data is grouped by Amsterdam day, with `startsAt` preferred over `dueAt`;
    - nodate items are ordered by urgency;
    - the done group is collapsed until tapped;
    - empty state with triage off shows the settings button, and pressing it goes to `/settings/ai`;
    - Arabic renders with times isolated.
  - `Task.test.tsx`:
    - Gedaan → `setTaskStatus(done)` and `dropTaskAlerts`, closes;
    - Niet relevant → dismissed;
    - check item: Nee → feedback wrong and dismissed; Ja → feedback right, flag cleared;
    - Open e-mail calls `Linking.openURL` with the URL.
- [ ] **Step 3: Run** — Expected: FAIL.
- [ ] **Step 4: Implement** the screen (reuse `List`, `ListRow`, `Chip`, `SectionHeader`), the sheet, the route, demo data, and the `useTasks` query key `['tasks', demo, lang]`. The mutations invalidate `['tasks']`, `['tasks-open-count']`, `['alerts']`.
- [ ] **Step 5: Run** the tests; set the three routes.json entries `"done"`; capture references; run the visual test for `todo`, `todo-empty`, `sh-task` in en/nl/ar and `todo` dark. Expected: PASS.
- [ ] **Step 6: Commit** "Add the Te doen screen and task sheet".

### Task 9: Docs and wrap-up

**Files:**
- Modify: `README.md` ("What leaves the phone" row: `api.typesafe.ai`, when the mail check is on, sender name + domain, subject, first 600 masked characters), `docs/DECISIONS.md` (drawer destinations ruling: no receipts/purchases list screens exist, so Tools lists Chat, Scan, Wishlist, What-if; the Jev wire shape from `docs/typesafe.md`; the bands), `docs/stores.md` if it lists mail hosts.
- [ ] **Step 1:** Update the docs.
- [ ] **Step 2:** Run the full gate: `npx jest`, `npx tsc --noEmit`, `node tools/design-sync/check-drift.mjs`, and the visual suite on the static export. Expected: all green, and every routes.json entry `"done"`.
- [ ] **Step 3: Commit** "Docs: TypeSafe mail check and side navigation".
