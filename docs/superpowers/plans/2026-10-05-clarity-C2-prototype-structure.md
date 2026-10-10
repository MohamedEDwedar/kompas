# Kompas Clarity C2: prototype structure (five areas, header, + button, hubs, Sources, one name per idea) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redraw the prototype so the app has five areas (Today, Money, Plan, Agenda, Shopping), one header on every area root (menu, profile, title, Inbox, Assistant), a floating + button with its sheet, one hub per area, Settings → Sources, a side menu of unique links (owner, 10 Oct 2026), and one name per idea (EN, NL, AR) on every string, so C3 can build the app from it.

**Architecture:** Task 0 splits the mixed prototype part files into one screens file and one sheets file per area, so six lanes (Today, Money, Plan, Agenda and assistant, Shopping, Settings) edit different files at the same time. Two lanes own the shared shell (header, tab bar, + button, scripts). Lanes never touch the three dictionary files: each writes its Dutch and Arabic into `prototype/lanes/<lane>.json`, and one script merges them at the anchors in `10-extra-i18n.html`. Two tools make "done" objective: `tools/clarity/dom-hash.mjs` proves the split lost nothing, and `tools/clarity/audit.mjs` checks every rendered string of every frame in EN, NL and AR against a ban list, the 19-row names table and the frame contract.

**Tech Stack:** static HTML parts assembled by `prototype/build.py`; Node 20 ESM scripts (`node:test`, jsdom, `@playwright/test` which the repo has); design-sync scripts in `tools/design-sync/`.

**Spec:** `docs/superpowers/specs/2026-10-05-clarity-design.md` sections 1 (Structure) and 2 (One name per idea), and "Testing". Source analyses: `.superpowers/sdd/ia/` (screens-navigation.md, concepts-naming.md).

## Preconditions

- C0 and C1 are merged. Check before starting, from the repo root:
  ```bash
  git log --oneline -8
  grep -c 'id="s-plan-confirm"' prototype/parts/*.html | grep -v ':0' ; echo "plan-confirm gone if nothing printed"
  grep -c 'id="s-scan-review"' prototype/parts/*.html | grep -v ':0' ; echo "scan-review gone if nothing printed"
  grep -c 'id="s-plan-contracts"' prototype/parts/*.html | grep -v ':0' ; echo "plan-contracts gone if nothing printed (C1)"
  ```
  Expected: nothing printed before each echo. If `plan-contracts` is still there, C1 has not merged: stop and report to the orchestrator.
- Work on branch `clarity-c23`, cut from main. **C2 and C3 merge as one train** (Ruling R1): C2's commits stay on this branch, C3 continues on it, and the pair goes to main after C3's gates.
- The frame inventory below lists ids as they are after C0 and the health backfill. A frame C0 or C1 already removed is skipped silently by the tools; a frame on disk that the inventory does not list stops `split-parts.mjs` with its id.

## Rulings

Each is cheap to reverse and is recorded here because the spec is silent or ambiguous.

- **R1. Ruling: C2 and C3 merge together** — the repo's rules say every prototype screen must be in `routes.json` and `done` in the same PR (`tools/design-sync/README.md`, CI `design-drift.yml`), so a prototype-only merge turns CI red — cost if wrong: main carries a red visual gate between two PRs.
- **R2. Ruling: split the part files by area before any lane starts** — six agents cannot safely edit `4d-shopping-sharing-screens.html` (shopping, sharing, Plan and Today frames in one 142 KB file) at once — cost if wrong: one revert of Task 0.
- **R3. Ruling: lanes write NL/AR into `prototype/lanes/<lane>.json`, never into the dictionaries** — every lane would otherwise edit the same anchor lines of `10-extra-i18n.html` and every cherry-pick would conflict — cost if wrong: paste the entries by hand at the anchors.
- **R4. Ruling: a prototype id stays unless the frame becomes a different screen.** Renames: `insights` → `money`, `todo*` → `agenda*` (`agenda`, `agenda-empty`, `agenda-shared`), `lists*` → `shopping*` (`shopping`, `shopping-empty`; the `list-detail*` ids stay), `plan-confirm-mail` → `settings-mail-senders`. `chat` keeps its id (route `/assistant`). The `insights-*` detail ids stay. — Why: testIDs `screen-<id>`, reference images and routes.json entries survive — cost if wrong: a rename codemod.
- **R5. Ruling: hubs show only what existing data can fill.** Blocks that belong to later sub-projects are added by their plans: Coming up (C4), the period picker, In/Out/Kept, receipts list (C5), Due list and "left explained" (C6), the "Can I afford it?" screen (C7), the partner balance (C8). — Why: the visual gate compares the app with the prototype, so a frame must not draw what C3 cannot build — cost if wrong: Today looks thinner than the spec's list until C4–C8 land.
- **R6. Ruling: the Money hub keeps the Insights overview content (cycle selector, Breakdown, Trend, Planned vs actual, Groceries, mail receipts) and gains one "Transactions" row at the top and a three-row "What changed" list (Leaks, Rising, Compare) in place of the Leaks preview and the narration; the Health block moves to Plan.** There is no Receipts row until C5 builds the list. — Why: structure without new data — cost if wrong: one section.
- **R7. Ruling: the product screens (Groceries → Products) belong to Shopping**, because "price per shop, cheapest now" is a buying question; Money's by-product section links into them. — Cost if wrong: three `data-tab` values.
- **R8. Ruling: Settings, Inbox, Assistant and Scan highlight Today** (they did; D3 ruling 7) — they are not areas. Cost if wrong: `data-tab` values.
- **R9. Ruling: the brand bar (logo and wordmark) leaves the area roots**; the profile icon takes its place at the start of the header. The mark stays on pushed screens (`brand-mini`), About and the splash. — Cost if wrong: one header variant.
- **R10. Ruling: the profile icon's accessible label is "Settings"; the Assistant icon is a new `i-sparkle`; the profile icon is a new `i-user`.** — Cost if wrong: two symbols.
- **R11. Ruling: the + sheet rows "Appointment" and "Reminder or to-do" both open the existing "New to-do" sheet until C4 gives them the full form; "Fixed cost or income" opens a second small sheet (`sh-plus-plan`) with two rows that open the existing fixed-cost and income sheets over the current screen (no navigation).** — Cost if wrong: one sheet.
- **R12. Ruling: the Provisions screen is titled "Yearly fixed costs" until C6 merges it into Fixed costs. "Contract" survives only as the optional Contract section of a fixed cost (C1 decision 6) and is allowed by `names-allow.json` for exactly those frames.** — Cost if wrong: one title, one allow entry.
- **R13. Ruling: the Budgets column "Nibud" becomes "Typical" (NL "Gebruikelijk", AR "المعتاد"); the Nibud profile sheet is removed; "Nibud" stays only on the budget suggestion screen.** — Cost if wrong: one column title.
- **R14. Ruling: "Wishlist" becomes "Wishes"; the "Check" sheet is titled "Can I afford it?" and its button "Save as wish".** — Cost if wrong: two titles.
- **R15. Ruling: the Dutch "Reserveringen" and "Potjes" both go: the yearly-cost screen is "Jaarlijkse vaste lasten", a goal is "Sparen".** The Dutch "beslis nu" inside the English notification (`Sneakers € 80 — beslis nu`) becomes "Sneakers € 80 — decide now" / NL "Sneakers € 80 — beslis nu" / AR "Sneakers € 80 — قرّر الآن" (the two spec-named bugs). — Cost if wrong: dictionary lines.
- **R16. Ruling: the Inbox filters are All · Payments · Recorded · Questions, replacing Alerts | E-mail. A row is a Question when it carries answer buttons; a Payment when its kind is one of `commitment_due`, `commitment_risk`, `commitment_missing`, `liability_due`, `calendar_upcoming`, `contract_expiring`, `income_missing`, `payday_save`, `savings_not_moved`; everything else (task alerts included) is Recorded. The mail-sender list moves from the Inbox to Settings → Sources → E-mail.** — Cost if wrong: one `Set` in C3.
- **R17. Ruling: Reset data leaves the Settings hub and becomes the last row of Settings → Backup** (the spec's Settings list has eight rows and no Reset) — cost if wrong: one hub row.
- **R18. Ruling: "Language & theme" becomes "Language" (the theme switch stays inside it)** — cost if wrong: one title.
- **R19. Ruling: the Shopping root carries an "Add an item" row (adds to the first open list, as the spec's "own add button") above the lists, and a two-row card Products / Shops below them. It has no + button.** — Cost if wrong: one row.
- **R20. Ruling: the toast rises to 156 px from the bottom on frames that show the + button**, so the two never overlap — cost if wrong: one CSS rule.

## Global Constraints

- English first: new text is written in English in the frame; Dutch and Arabic go in the lane's JSON (merged at the anchors by Task 11). `NL`/`AR` entries are keyed by the English; a second wording is `'<English>@2'`. Composed sentences are `RULES`/`AR_RULES` pairs (AGENTS.md section 3).
- Never edit `theme/`, `i18n/`, `design/` by hand; regenerate them (Task 11). Never take design values from `kompas-build-spec.md` section 12.2.
- No hex literals in markup outside token use; use the CSS variables the prototype already defines.
- Arabic mirrors the layout (`dir="rtl"`): the profile icon sits at the right, the + button at the left; amounts, dates, IBANs and the logo never mirror.
- Voice: calm, factual, numbers first, no exclamation marks; buttons are verbs.
- No implementation word on a screen: cycle, commitment, candidate, provision, liability, alias, coverage, carrier, CAMT, PSD2, PEM only inside the one setup step that needs them (`tools/clarity/names-allow.json`).
- Each commit: `python prototype/build.py` runs clean, `node tools/clarity/audit.mjs structure` has no error for the files the commit touched, and the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` is present.
- Visual references are captured once, in Task 11, after all lanes merged (a lane's own references would conflict).

## Names table (the spec's table, the audit's source of truth)

`tools/clarity/names-table.json` carries these 19 rows; `node tools/clarity/audit.mjs table` fails when a row is not in the prototype's `NL` and `AR` exactly.

| EN | NL | AR |
|---|---|---|
| Transaction | Transactie | معاملة |
| Receipt | Bon | إيصال |
| Shop | Winkel | متجر |
| Product | Product | منتج |
| Period | Periode | الفترة |
| Left to spend | Vrij te besteden | المتاح للإنفاق |
| Income | Inkomen | الدخل |
| Fixed cost | Vaste last | تكلفة ثابتة |
| Outstanding | Openstaand | المستحق |
| Due | Te betalen | مستحق الدفع |
| Budget | Budget | ميزانية |
| Savings | Sparen | الادخار |
| Can I afford it? | Kan ik dit betalen? | هل أقدر عليه؟ |
| Wish | Wens | أمنية |
| Agenda | Agenda | الأجندة |
| Inbox | Inbox | الوارد |
| Assistant | Assistent | المساعد |
| Household | Huishouden | الأسرة |
| Your share | Jouw deel | حصتك |

## Frame inventory (the contract between lanes)

Area files after Task 0: `prototype/parts/areas/<area>-screens.html` and `<area>-sheets.html` for areas `today, money, plan, agenda, shopping, assist, settings` (sheets also `shell`). "R" = renamed id, "N" = new, "X" = removed.

| Area | Screens (ids) | Sheets and dialogs |
|---|---|---|
| today | `today`, `today-setup`, `today-payday`, `today-negative`, `today-nopayday`, `startup-error` | `sh-explain` |
| money | `money` (R from `insights`), `transactions`, `transactions-empty`, `tx-detail`, `tx-detail-commit`, `tx-detail-pending`, `tx-detail-notfound`, `tx-detail-household`, `tx-detail-split`, `receipt-detail`, `receipt-detail-note`, `insights-category`, `insights-leaks`, `insights-movers`, `insights-compare` | `sh-category`, `sh-category-pick`, `sh-accounts`, `sh-link-receipt`, `sh-item-edit`, `sh-receipt-store`, `sh-tx-filter`, `dlg-delete-receipt` |
| plan | `plan`, `plan-empty`, `plan-income`, `plan-fixed`, `plan-fixed-shared`, `plan-fixed-detail`, `plan-fixed-detail-household`, `plan-fixed-detail-shared`, `plan-provisions`, `plan-goals`, `plan-goals-shared`, `plan-budgets`, `plan-proposal`, `plan-wishlist`, `plan-wishlist-shared`, `plan-liabilities`, `plan-liabilities-shared`, `insights-health`, `insights-health-nopayday`, `insights-health-empty`, `sharing-split`, `sharing-split-empty`, `sharing-split-owe`, `sharing-split-group`, `sharing-split-proposal`; X `plan-whatif` | `sh-income`, `sh-candidate`, `sh-decide`, `sh-provision`, `sh-goal`, `sh-budget`, `sh-liability`, `sh-purchase`, `sh-purchase-assign`, `sh-contract` (only if C1 kept it), `sh-share-split`, `sh-share-split-custom`, `sh-share-split-purchase`, `sh-share-settle`, `sh-share-settle-owe`, `sh-share-item`, `dlg-inactive`, `dlg-share-stop`; X `sh-nibud` |
| agenda | `agenda` (R), `agenda-empty` (R), `agenda-shared` (R) | `sh-task-add`, `sh-task` |
| shopping | `shopping` (R from `lists`), `shopping-empty` (R from `lists-empty`), `list-detail`, `list-detail-empty`, `list-detail-checking`, `list-detail-prices`, `list-detail-offline`, `list-detail-plan`, `list-detail-shopped`, `list-detail-closed`, `list-detail-shared`, `stores`, `stores-empty`, `store-detail`, `store-detail-shared`, `insights-groceries`, `insights-subcategory`, `insights-product` | `sh-store-rename`, `sh-store-merge`, `sh-store-split`, `sh-add-item`, `sh-pick-product`, `sh-item-prices`, `sh-item-prices-differ`, `sh-plan`, `sh-list-stores`, `sh-list-settings`, `sh-new-list`, `sh-list-item`, `dlg-list-delete` |
| assist | `inbox`, `inbox-empty`, `chat`, `chat-empty`, `chat-live`, `scan-camera`, `scan-processing`, `scan-failed`; X `review` | `dlg-chat-confirm` |
| settings | `settings`, `settings-sources` (N), `settings-banks`, `settings-bank`, `settings-bank-add`, `settings-receipts`, `settings-webview`, `settings-mail`, `settings-mail-senders` (R from `plan-confirm-mail`), `settings-ai`, `settings-import`, `settings-import-bank`, `settings-import-done`, `settings-import-error`, `bank-callback`, `settings-backup`, `settings-reset`, `settings-notifications`, `settings-language`, `settings-diagnostics`, `settings-log`, `settings-about`, `settings-sharing`, `settings-sharing-empty`, `settings-sharing-error`, `sharing-invite`, `sharing-invite-expired`, `sharing-join`, `sharing-confirm`; X `settings-server`, `settings-telegram` | `sh-quiet`, `sh-ai-test`, `sh-provider`, `sh-passphrase`, `sh-share-types`, `sh-share-carrier`, `sh-share-import`, `sh-share-import-error`, `sh-share-send`, `sh-share-member`, `sh-share-create`, `dlg-restore`, `dlg-reset`, `dlg-history`, `dlg-disconnect`, `dlg-consent`, `dlg-mail`, `dlg-mail-disconnect`, `dlg-share-leave`, `dlg-share-remove` |
| shell | none | `sh-check` (retitled), `sh-wish`, `sh-cash`, `sh-plus` (N), `sh-plus-plan` (N), `sh-menu` (rebuilt as unique links, Task 10b; owner 10 Oct 2026) |

Frames that show the + button (`data-fab="1"` on the `<section>`): `today`, `today-setup`, `today-payday`, `today-negative`, `today-nopayday`, `money`, `plan`, `plan-empty`, `agenda`, `agenda-empty`, `agenda-shared`. Area roots (they carry `.header.area`): those same eleven plus `shopping` and `shopping-empty`. Every other frame with a header has `.header.sub` (back button).

## Parallel lanes and merge order

| Lane | Tasks | Files owned | Can start |
|---|---|---|---|
| T, tooling A | 0 | `tools/clarity/split-parts.mjs`, `dom-hash.mjs`, `lane-map.json`, `prototype/build.py`, `prototype/parts/**` (the split), `tools/design-sync/extract.mjs` | now |
| T, tooling B | 1 | `tools/clarity/audit.mjs`, `names-*.json`, `merge-lane-i18n.mjs`, `__tests__/**` | now (does not touch parts) |
| S, shell | 2, 3, then 4 | `1-head.html`, `2-shell.html` (sprite), `areas/shell-sheets.html`, `5-sheets.html`, `6-ds.html`, `7-js.html` structural parts, `7b-extra-js.html` structural parts, `11-figma-export.html`, `prototype/lanes/shell.json` | 2 and 3 after Task 0; 4 after 2 and 3 |
| A, Today | 5 | `areas/today-*.html`, `lanes/today.json` | after 0, 1, 2, 3 |
| B, Money | 6 | `areas/money-*.html`, `lanes/money.json` | same |
| C, Plan | 7 | `areas/plan-*.html`, `lanes/plan.json` | same |
| D, Agenda and assistant | 8 | `areas/agenda-*.html`, `areas/assist-*.html`, `lanes/agenda.json` | same |
| E, Shopping | 9 | `areas/shopping-*.html`, `lanes/shopping.json` | same |
| F, Settings | 10 | `areas/settings-*.html`, `lanes/settings.json` | same |
| S2, shell: side menu | 10b | `areas/shell-sheets.html` (`sh-menu`), the menu button in every area-root header, the drawer CSS in `1-head.html`, `markMenu` in `7b-extra-js.html`, `tools/clarity/audit.mjs` (structure), `lanes/shell.json` | after 5 to 10 |
| I, integrate | 11, 12 | `10-extra-i18n.html`, `design/**`, `i18n/**`, `routes.json`, docs | after all lanes |

Tasks 5 to 10 and Task 4 run in parallel in separate worktrees. They edit different area files. The JS in `7-js.html` and `7b-extra-js.html` is shared: a lane edits the functions that draw its own frames (`renderToday` for A; `renderInsights`, `renderTx`, `renderReceipt`, `LEAKS` for B; `renderBudgets`, `whatIf`, `HEALTH`, `CANDIDATES` for C; the to-do helpers for D; `STORES`, `SUBCATS`, `PRODUCTS` for E; `IMPORT_BANKS` and the settings helpers for F). Git merges hunks that do not touch the same lines; a same-line conflict is resolved by the orchestrator, who reads both sides and keeps both intents. Merge order: 0, 1, 2, 3, then 4 to 10 in any order, then 10b, then 11, 12. When Tasks 0 to 3 are merged the orchestrator runs `git tag clarity-c2-base`; the lane worktrees branch from that tag, and Tasks 8 and 10 read the pre-lane markup with `git show clarity-c2-base:<path>`.

## Review Focus

1. **A frame left behind.** A frame still showing the menu button, a brand bar, or `data-tab="insights"`/`"stores"`/`"todo"`; a Settings child frame that lost its back button. Expected: `audit.mjs structure` exits 0. Pinned in Task 1 (the check) and Task 3.
2. **A banned word surviving in only one language.** The English reads "Shop" but the Dutch still says "Winkel" next to "store", or Arabic still says "منزلي". Expected: `audit.mjs names` exits 0 for en, nl and ar. Pinned in Task 1 and Tasks 5 to 10 (each lane runs it for its frames).
3. **A shared English key with two meanings.** "Plan" (the tab and a shopping plan), "Check" (afford and "check prices"), "Budget". A dictionary override for one meaning changes the other frame. Expected: `merge-lane-i18n.mjs` prints every override and the orchestrator reads the list; the "Typical", "Wishes" and "Can I afford it?" keys are new, not overrides. Pinned in Task 1 (override report) and Task 11.
4. **RTL.** Profile at the right, + button at the left, five Arabic tab labels in 360 dp. Expected: `design/reference/ar/today.png` shows the profile icon at the right and the + button at the left; no tab label wraps. Pinned in Task 3 and Task 12.
5. **The split lost or duplicated a frame, or a lane dropped one.** Expected: `dom-hash.mjs` before and after Task 0 is identical; after Task 11 the ids in `SCREENS` equal the sections in the DOM. Pinned in Tasks 0 and 1.
6. **A removed screen's script still runs.** Removing `plan-whatif`, `review`, the menu or the Inbox mail pane leaves `whatIf()`, `markMenu()` or `inboxTab()` throwing at boot, which blanks the whole prototype. Expected: the page loads with no console error. Pinned in Task 11 (audit opens the page and fails on any `pageerror`).

---

### Task 0: Split the prototype parts by area

Lane T (tooling A). Run first. Changes no frame, only where the markup lives.

**Files:**
- Create: `tools/clarity/split-parts.mjs`, `tools/clarity/lane-map.json`, `tools/clarity/dom-hash.mjs`, `tools/clarity/__tests__/split-parts.test.mjs`, `prototype/parts/areas/{today,money,plan,agenda,shopping,assist,settings}-screens.html`, `prototype/parts/areas/{shell,today,money,plan,agenda,shopping,assist,settings}-sheets.html`
- Modify: `prototype/build.py`, `tools/design-sync/extract.mjs:75-77`, `prototype/parts/2-shell.html` (the four sections move out), `prototype/parts/5-sheets.html` (the sheets of other areas move out)
- Delete: `prototype/parts/3-scan-plan.html`, `4-insights-settings.html`, `4b-extra-screens.html`, `4c-extra-screens.html`, `4d-shopping-sharing-screens.html`, `5b-extra-sheets.html`, `5c-shopping-sharing-sheets.html`

**Interfaces:**
- Produces: `extractBlocks(text, open, close, take?) -> { blocks: {id, text}[], rest: string }`; the regexes `SCREEN_OPEN`, `SCREEN_CLOSE`, `SHEET_OPEN`, `SHEET_CLOSE`; `lane-map.json` shape `{ "screens": { "<id>": "<area>" }, "sheets": { "<id>": "<area|shell>" } }`; `node tools/clarity/dom-hash.mjs [kompas.html]` printing `{ "<id>": "<12 hex>" }` for every `section.screen` and every `#sheets > .sheet|.dialog`.
- Consumes: nothing.

- [ ] **Step 1: Snapshot the DOM before touching anything**

```bash
git switch -c clarity-c23
python prototype/build.py
mkdir -p .superpowers/sdd/clarity-c2 && node -e "
const fs=require('fs'),crypto=require('crypto'),{JSDOM}=require('jsdom');
const d=new JSDOM(fs.readFileSync('prototype/kompas.html','utf8')).window.document;
const h=e=>crypto.createHash('sha1').update(e.outerHTML).digest('hex').slice(0,12);const o={};
for(const s of d.querySelectorAll('section.screen'))o[s.id]=h(s);
for(const s of d.querySelectorAll('#sheets > .sheet, #sheets > .dialog'))o[s.id]=h(s);
fs.writeFileSync('.superpowers/sdd/clarity-c2/before.json',JSON.stringify(o,null,1));console.log(Object.keys(o).length,'frames')"
```
Expected: `NNN frames` (about 105 screens plus 70 sheets and dialogs). Keep the file; it is the proof in Step 7.

- [ ] **Step 2: Write the failing test** `tools/clarity/__tests__/split-parts.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractBlocks, SCREEN_OPEN, SCREEN_CLOSE, SHEET_OPEN, SHEET_CLOSE } from '../split-parts.mjs';

const screens = [
  '      <!-- ===== A ===== -->',
  '      <section class="screen" id="s-a" data-tab="today">',
  '        <div>a</div>',
  '      </section>',
  '',
  '      <!-- multi',
  '           line -->',
  '      <section class="screen no-tabs" id="s-b">',
  '      </section>',
].join('\n');

test('screens: each block keeps its leading comment, multi-line comments included', () => {
  const { blocks, rest } = extractBlocks(screens, SCREEN_OPEN, SCREEN_CLOSE);
  assert.deepEqual(blocks.map((b) => b.id), ['a', 'b']);
  assert.match(blocks[0].text, /^ {6}<!-- ===== A ===== -->\n {6}<section/);
  assert.match(blocks[1].text, /<!-- multi\n {11}line -->\n {6}<section/);
  assert.equal(rest.trim(), '');
});

const sheets = [
  '        <div class="sheet" id="sh-one" hidden data-component="Sheet/One">',
  '          <div class="handle"></div>',
  '        </div>',
  '',
  '        <div class="dialog" id="dlg-two" hidden data-component="Dialog"><div class="t-section">x</div></div>',
  '        <div class="sheet drawer" id="sh-three" hidden>',
  '        </div>',
].join('\n');

test('sheets: a multi-line sheet and a one-line dialog are both blocks', () => {
  const { blocks } = extractBlocks(sheets, SHEET_OPEN, SHEET_CLOSE);
  assert.deepEqual(blocks.map((b) => b.id), ['sh-one', 'dlg-two', 'sh-three']);
});

test('take(): a block that is not taken stays in rest, in place', () => {
  const { blocks, rest } = extractBlocks(sheets, SHEET_OPEN, SHEET_CLOSE, (id) => id !== 'sh-one');
  assert.deepEqual(blocks.map((b) => b.id), ['dlg-two', 'sh-three']);
  assert.match(rest, /id="sh-one"/);
});

test('lines outside any block stay in rest', () => {
  const text = ['<svg>', '</svg>', screens].join('\n');
  const { rest } = extractBlocks(text, SCREEN_OPEN, SCREEN_CLOSE);
  assert.equal(rest.trim(), '<svg>\n</svg>');
});

test('an unclosed block is an error', () => {
  assert.throws(() => extractBlocks('      <section class="screen" id="s-x">\n', SCREEN_OPEN, SCREEN_CLOSE), /never closed/);
});
```

- [ ] **Step 3: Run it, see it fail**

Run: `node --test tools/clarity/__tests__/split-parts.test.mjs`
Expected: FAIL, `Cannot find module '../split-parts.mjs'`.

- [ ] **Step 4: Implement** `tools/clarity/split-parts.mjs`

```js
// Splits the prototype's screen and sheet parts into one file per area (tools/clarity/lane-map.json), so area lanes
// edit different files. Run once: node tools/clarity/split-parts.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SCREEN_OPEN = /^ {6}<section\b[^>]*\bid="s-([a-z0-9-]+)"/;
export const SCREEN_CLOSE = /^ {6}<\/section>\s*$/;
export const SHEET_OPEN = /^ {8}<div class="(?:sheet|dialog)[^"]*" id="((?:sh|dlg)-[a-z0-9-]+)"/;
export const SHEET_CLOSE = /^ {8}<\/div>\s*$/;

const oneLine = (line) => {
  const opens = (line.match(/<div\b/g) ?? []).length;
  const closes = (line.match(/<\/div>/g) ?? []).length;
  return opens > 0 && opens === closes && /<\/div>\s*$/.test(line);
};

/** Pull the top-level blocks out of a part. A block's leading comments and blank lines travel with it. */
export function extractBlocks(text, open, close, take = () => true) {
  const rest = [];
  const blocks = [];
  let pre = [];
  let cur = null;
  let inComment = false;
  const settle = (b) => { if (take(b.id)) blocks.push({ id: b.id, text: b.lines.join('\n') }); else rest.push(...b.lines); };
  for (const line of text.split('\n')) {
    if (cur) {
      cur.lines.push(line);
      if (close.test(line)) { settle(cur); cur = null; }
      continue;
    }
    const m = inComment ? null : open.exec(line);
    if (m) {
      cur = { id: m[1], lines: [...pre, line] };
      pre = [];
      if (oneLine(line)) { settle(cur); cur = null; }
      continue;
    }
    const startsComment = /^\s*<!--/.test(line);
    if (inComment || startsComment || /^\s*$/.test(line)) {
      pre.push(line);
      if (inComment || startsComment) inComment = !/-->\s*$/.test(line);
      continue;
    }
    rest.push(...pre, line);
    pre = [];
  }
  if (cur) throw new Error(`block ${cur.id} is never closed`);
  rest.push(...pre);
  return { blocks, rest: rest.join('\n') };
}

const SCREEN_AREAS = ['today', 'money', 'plan', 'agenda', 'shopping', 'assist', 'settings'];
const SHEET_AREAS = ['shell', ...SCREEN_AREAS];

function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const parts = path.resolve(here, '../../prototype/parts');
  const map = JSON.parse(fs.readFileSync(path.join(here, 'lane-map.json'), 'utf8'));
  const out = { screens: Object.fromEntries(SCREEN_AREAS.map((a) => [a, []])), sheets: Object.fromEntries(SHEET_AREAS.map((a) => [a, []])) };
  const areaOf = (kind, id) => {
    const a = map[kind][id];
    if (!a) throw new Error(`lane-map.json has no area for ${kind.slice(0, -1)} "${id}": add it`);
    return a;
  };
  const run = (file, open, close, kind, take, keepRest) => {
    const p = path.join(parts, file);
    const { blocks, rest } = extractBlocks(fs.readFileSync(p, 'utf8'), open, close, take);
    for (const b of blocks) out[kind][areaOf(kind, b.id)].push(b.text);
    if (keepRest) fs.writeFileSync(p, rest);
    else if (rest.trim()) throw new Error(`${file} has text outside its blocks: ${rest.trim().slice(0, 80)}`);
    else fs.rmSync(p);
  };
  run('2-shell.html', SCREEN_OPEN, SCREEN_CLOSE, 'screens', () => true, true);
  for (const f of ['3-scan-plan', '4-insights-settings', '4b-extra-screens', '4c-extra-screens', '4d-shopping-sharing-screens']) {
    run(`${f}.html`, SCREEN_OPEN, SCREEN_CLOSE, 'screens', () => true, false);
  }
  run('5-sheets.html', SHEET_OPEN, SHEET_CLOSE, 'sheets', (id) => areaOf('sheets', id) !== 'shell', true);
  for (const f of ['5b-extra-sheets', '5c-shopping-sharing-sheets']) run(`${f}.html`, SHEET_OPEN, SHEET_CLOSE, 'sheets', () => true, false);
  fs.mkdirSync(path.join(parts, 'areas'), { recursive: true });
  for (const kind of ['screens', 'sheets']) {
    for (const [area, texts] of Object.entries(out[kind])) {
      fs.writeFileSync(path.join(parts, 'areas', `${area}-${kind}.html`), texts.length ? texts.join('\n') + '\n' : '');
    }
  }
  console.log(`split: ${Object.values(out.screens).flat().length} screens, ${Object.values(out.sheets).flat().length} sheets and dialogs`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
```

- [ ] **Step 5: Run the test, see it pass**

Run: `node --test tools/clarity/__tests__/split-parts.test.mjs`
Expected: PASS, 5 tests.

- [ ] **Step 6: Write the lane map, `dom-hash.mjs`, `build.py`, `extract.mjs`, then split**

`tools/clarity/lane-map.json` (every id of the inventory; an id the files hold but this map lacks stops the split):

```json
{
  "screens": {
    "today": "today", "today-setup": "today", "today-payday": "today", "today-negative": "today", "today-nopayday": "today", "startup-error": "today",
    "transactions": "money", "transactions-empty": "money", "tx-detail": "money", "tx-detail-commit": "money", "tx-detail-pending": "money", "tx-detail-notfound": "money", "tx-detail-household": "money", "tx-detail-split": "money", "receipt-detail": "money", "receipt-detail-note": "money", "insights": "money", "insights-category": "money", "insights-leaks": "money", "insights-movers": "money", "insights-compare": "money",
    "plan": "plan", "plan-empty": "plan", "plan-income": "plan", "plan-fixed": "plan", "plan-fixed-shared": "plan", "plan-fixed-detail": "plan", "plan-fixed-detail-household": "plan", "plan-fixed-detail-shared": "plan", "plan-provisions": "plan", "plan-goals": "plan", "plan-goals-shared": "plan", "plan-budgets": "plan", "plan-proposal": "plan", "plan-whatif": "plan", "plan-wishlist": "plan", "plan-wishlist-shared": "plan", "plan-liabilities": "plan", "plan-liabilities-shared": "plan", "insights-health": "plan", "insights-health-nopayday": "plan", "insights-health-empty": "plan", "sharing-split": "plan", "sharing-split-empty": "plan", "sharing-split-owe": "plan", "sharing-split-group": "plan", "sharing-split-proposal": "plan",
    "todo": "agenda", "todo-empty": "agenda", "todo-shared": "agenda", "agenda": "agenda", "agenda-empty": "agenda", "agenda-shared": "agenda", "money": "money", "shopping": "shopping", "shopping-empty": "shopping", "settings-sources": "settings", "settings-mail-senders": "settings",
    "lists": "shopping", "lists-empty": "shopping", "list-detail": "shopping", "list-detail-empty": "shopping", "list-detail-checking": "shopping", "list-detail-prices": "shopping", "list-detail-offline": "shopping", "list-detail-plan": "shopping", "list-detail-shopped": "shopping", "list-detail-closed": "shopping", "list-detail-shared": "shopping", "stores": "shopping", "stores-empty": "shopping", "store-detail": "shopping", "store-detail-shared": "shopping", "insights-groceries": "shopping", "insights-subcategory": "shopping", "insights-product": "shopping",
    "inbox": "assist", "inbox-empty": "assist", "chat": "assist", "chat-empty": "assist", "chat-live": "assist", "scan-camera": "assist", "scan-processing": "assist", "scan-failed": "assist", "review": "assist",
    "settings": "settings", "settings-server": "settings", "settings-banks": "settings", "settings-bank": "settings", "settings-bank-add": "settings", "settings-receipts": "settings", "settings-webview": "settings", "settings-mail": "settings", "plan-confirm-mail": "settings", "settings-ai": "settings", "settings-import": "settings", "settings-import-bank": "settings", "settings-import-done": "settings", "settings-import-error": "settings", "bank-callback": "settings", "settings-backup": "settings", "settings-reset": "settings", "settings-notifications": "settings", "settings-telegram": "settings", "settings-language": "settings", "settings-diagnostics": "settings", "settings-log": "settings", "settings-about": "settings", "settings-sharing": "settings", "settings-sharing-empty": "settings", "settings-sharing-error": "settings", "sharing-invite": "settings", "sharing-invite-expired": "settings", "sharing-join": "settings", "sharing-confirm": "settings"
  },
  "sheets": {
    "sh-check": "shell", "sh-wish": "shell", "sh-cash": "shell", "sh-menu": "shell", "sh-plus": "shell", "sh-plus-plan": "shell",
    "sh-explain": "today",
    "sh-category": "money", "sh-category-pick": "money", "sh-accounts": "money", "sh-link-receipt": "money", "sh-item-edit": "money", "sh-receipt-store": "money", "sh-tx-filter": "money", "dlg-delete-receipt": "money",
    "sh-income": "plan", "sh-candidate": "plan", "sh-decide": "plan", "sh-provision": "plan", "sh-goal": "plan", "sh-budget": "plan", "sh-nibud": "plan", "sh-liability": "plan", "sh-purchase": "plan", "sh-purchase-assign": "plan", "sh-contract": "plan", "dlg-inactive": "plan", "sh-share-split": "plan", "sh-share-split-custom": "plan", "sh-share-split-purchase": "plan", "sh-share-settle": "plan", "sh-share-settle-owe": "plan", "sh-share-item": "plan", "dlg-share-stop": "plan",
    "sh-task-add": "agenda", "sh-task": "agenda",
    "dlg-chat-confirm": "assist",
    "sh-store-rename": "shopping", "sh-store-merge": "shopping", "sh-store-split": "shopping", "sh-add-item": "shopping", "sh-pick-product": "shopping", "sh-item-prices": "shopping", "sh-item-prices-differ": "shopping", "sh-plan": "shopping", "sh-list-stores": "shopping", "sh-list-settings": "shopping", "sh-new-list": "shopping", "sh-list-item": "shopping", "dlg-list-delete": "shopping",
    "sh-quiet": "settings", "sh-ai-test": "settings", "sh-provider": "settings", "sh-passphrase": "settings", "sh-share-types": "settings", "sh-share-carrier": "settings", "sh-share-import": "settings", "sh-share-import-error": "settings", "sh-share-send": "settings", "sh-share-member": "settings", "sh-share-create": "settings", "dlg-restore": "settings", "dlg-reset": "settings", "dlg-history": "settings", "dlg-disconnect": "settings", "dlg-consent": "settings", "dlg-mail": "settings", "dlg-mail-disconnect": "settings", "dlg-share-leave": "settings", "dlg-share-remove": "settings"
  }
}
```

`tools/clarity/dom-hash.mjs`:

```js
// node tools/clarity/dom-hash.mjs [prototype/kompas.html] > hashes.json
// A hash of every frame's static markup (no scripts run), so a refactor of where the markup lives can be proved harmless.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { JSDOM } from 'jsdom';

const file = process.argv[2] ?? 'prototype/kompas.html';
const doc = new JSDOM(fs.readFileSync(file, 'utf8')).window.document;
const h = (el) => crypto.createHash('sha1').update(el.outerHTML).digest('hex').slice(0, 12);
const out = {};
for (const s of doc.querySelectorAll('section.screen')) out[s.id] = h(s);
for (const s of doc.querySelectorAll('#sheets > .sheet, #sheets > .dialog')) out[s.id] = h(s);
console.log(JSON.stringify(out, null, 1));
```

`prototype/build.py` (replace the whole file):

```python
"""Assemble prototype/kompas.html from parts/. Run from the repo root: python prototype/build.py"""
import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
P = lambda n: open(f'parts/{n}', encoding='utf-8').read()
SCREEN_AREAS = ['today', 'money', 'plan', 'agenda', 'shopping', 'assist', 'settings']
SHEET_AREAS = ['shell'] + SCREEN_AREAS
screens = ''.join(P(f'areas/{a}-screens.html') for a in SCREEN_AREAS)
sheets = P('5-sheets.html')
marker = '      </div>\n    </div><!-- /phone -->'
assert marker in sheets, 'sheet-layer close marker not found'
sheets = sheets.replace(marker, ''.join(P(f'areas/{a}-sheets.html') for a in SHEET_AREAS) + marker)
out = ''.join([
    P('1-head.html'), P('2-shell.html'), screens, sheets, P('6-ds.html'),
    P('7-js.html'), P('7b-extra-js.html'), P('8-ar.html'), P('9-i18n.html'),
    P('10-extra-i18n.html') if os.path.exists('parts/10-extra-i18n.html') else '',
])
open('kompas.html', 'w', encoding='utf-8').write(out)
os.makedirs('figma-plugin', exist_ok=True)
open('figma-plugin/ui.html', 'w', encoding='utf-8').write(out + P('11-figma-export.html'))
print('built', len(out), 'bytes; plugin ui written')
```

`tools/design-sync/extract.mjs`: replace the part lists on lines 75 to 77 (the line numbers hold on main; find them with `grep -n "const comps = {}; for (const f of" tools/design-sync/extract.mjs`). New text:

```js
const areaDir = path.join(root, 'prototype/parts/areas');
const areaFiles = (suffix) => fs.readdirSync(areaDir).filter((f) => f.endsWith(suffix)).sort().map((f) => `areas/${f}`);
const comps = {}; for (const f of areaFiles('-screens.html')) for (const m of P(f).matchAll(/id="s-([\w-]+)"[^>]*data-component="([^"]+)"/g)) comps[m[1]] = m[2];
const sheetFiles = ['5-sheets.html', ...areaFiles('-sheets.html')];
const sheets = sheetFiles.flatMap((f) => [...P(f).matchAll(/id="(sh-[\w-]+)"[^>]*data-component="([^"]+)"/g)]).map(m => ({ id: m[1], component: m[2], file: `reference/en/${m[1]}.png` }));
const dialogs = sheetFiles.flatMap((f) => [...P(f).matchAll(/id="(dlg-[\w-]+)"/g)]).map(m => ({ id: m[1], component: 'Dialog', file: `reference/en/${m[1]}.png` }));
```
(`root` and `P` are the names the file already defines; if it calls the repo root something else, use that name. Keep the `manifest` line below them unchanged.)

Run the split, rebuild, and delete the emptied files from git:

```bash
node tools/clarity/split-parts.mjs
git rm -q --cached prototype/parts/3-scan-plan.html prototype/parts/4-insights-settings.html prototype/parts/4b-extra-screens.html prototype/parts/4c-extra-screens.html prototype/parts/4d-shopping-sharing-screens.html prototype/parts/5b-extra-sheets.html prototype/parts/5c-shopping-sharing-sheets.html
python prototype/build.py
```
Expected: `split: 1NN screens, NN sheets and dialogs` (the screen count equals the number in `before.json` that start with a screen id), then `built NNNNNN bytes`.

- [ ] **Step 7: Prove nothing was lost**

```bash
node tools/clarity/dom-hash.mjs > .superpowers/sdd/clarity-c2/after.json
diff .superpowers/sdd/clarity-c2/before.json .superpowers/sdd/clarity-c2/after.json && echo IDENTICAL
node tools/design-sync/extract.mjs && git diff --stat design/
```
Expected: `IDENTICAL`. `git diff --stat design/` shows only the `generated` line of the JSON files changed, or nothing; revert them with `git checkout design/` if only that line moved.

- [ ] **Step 8: Commit**

```bash
git add tools/clarity tools/design-sync/extract.mjs prototype/build.py prototype/parts prototype/kompas.html prototype/figma-plugin/ui.html
git commit -m "Clarity C2: split the prototype parts by area (no frame changes)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 1: The audit, the names data and the dictionary merge

Lane T (tooling B). Starts at once; touches no part file. Its three scripts are the done-test of every lane.

**Files:**
- Create: `tools/clarity/audit.mjs`, `tools/clarity/names-ban.json`, `tools/clarity/names-allow.json`, `tools/clarity/names-table.json`, `tools/clarity/merge-lane-i18n.mjs`, `tools/clarity/__tests__/merge-lane-i18n.test.mjs`, `tools/clarity/__tests__/audit.test.mjs`

**Interfaces:**
- Produces:
  - `node tools/clarity/audit.mjs names [--lane <area>] [--lang en,nl,ar]` exits 1 and prints `<lang> <frame> [<rule>] "<text>" -> <hint>` for each banned string not allowed;
  - `node tools/clarity/audit.mjs structure` exits 1 and prints one line per broken rule of the frame contract;
  - `node tools/clarity/audit.mjs table` exits 1 and lists table rows missing from `NL`/`AR`;
  - `node tools/clarity/audit.mjs i18n` scans `i18n/{en,nl,ar}.json` values with the same ban list (allow entries match by text, frames ignored);
  - `matchBan(text, rules, allow, frame) -> {rule, hint}[]` (exported, pure);
  - `mergeLanes(source, lanes) -> { text, overrides: string[] }` (exported, pure) and `node tools/clarity/merge-lane-i18n.mjs` (merges `prototype/lanes/*.json` into `prototype/parts/10-extra-i18n.html`, writes `tools/clarity/renames.json`).
- Lane JSON shape: `{ "nl": {"<EN>": "<NL>"}, "ar": {"<EN>": "<AR>"}, "rules": [{"nl": "<JS array source>", "ar": "<JS array source>"}], "renames": {"<old EN>": "<new EN>"} }`. `renames` is read by C3 to migrate string ids.

- [ ] **Step 1: Write the failing tests**

`tools/clarity/__tests__/merge-lane-i18n.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeLanes } from '../merge-lane-i18n.mjs';

const source = [
  'Object.assign(NL, {',
  "'Today':'Vandaag',",
  "/* NL anchor (English first): add above. */",
  '});',
  'RULES.push(',
  "  [/^a$/, 'b'],",
  '  /* RULES anchor (English first) */',
  ');',
  'Object.assign(AR, {',
  "'Today':'اليوم',",
  "/* AR anchor (English first): add above. */",
  '});',
  'AR_RULES.push(',
  "  [/^a$/, 'ب'],",
  '  /* AR_RULES anchor (English first) */',
  ');',
].join('\n');

test('entries land above their own anchor, in lane order', () => {
  const { text } = mergeLanes(source, [
    { name: 'a', nl: { 'Money': 'Geld' }, ar: { 'Money': 'المال' }, rules: [] },
    { name: 'b', nl: { "Don't": 'Niet' }, ar: {}, rules: [] },
  ]);
  const lines = text.split('\n');
  assert.equal(lines[lines.findIndex((l) => l.includes('NL anchor')) - 2], "'Money':'Geld',");
  assert.ok(text.includes("'Don\\'t':'Niet',"));
  assert.ok(text.indexOf("'Money':'المال'") > text.indexOf('AR anchor') - 200);
  assert.ok(text.indexOf("'Money':'المال'") < text.indexOf('AR anchor'));
});

test('a rule pair goes above both rule anchors', () => {
  const { text } = mergeLanes(source, [{ name: 'a', nl: {}, ar: {}, rules: [{ nl: "[/^x$/, 'y']", ar: "[/^x$/, 'ي']" }] }]);
  assert.ok(text.indexOf("[/^x$/, 'y'],") < text.indexOf('RULES anchor'));
  assert.ok(text.indexOf("[/^x$/, 'ي'],") < text.indexOf('AR_RULES anchor'));
});

test('a key that already exists is reported as an override', () => {
  const { overrides } = mergeLanes(source, [{ name: 'a', nl: { Today: 'Nu' }, ar: {}, rules: [] }]);
  assert.deepEqual(overrides, ["nl 'Today'"]);
});

test('bidi isolates are written as escapes', () => {
  const { text } = mergeLanes(source, [{ name: 'a', nl: { X: '\u2068Y\u2069' }, ar: {}, rules: [] }]);
  assert.ok(text.includes("'X':'\\u2068Y\\u2069',"));
});

test('a rule with only one language is refused', () => {
  assert.throws(() => mergeLanes(source, [{ name: 'a', nl: {}, ar: {}, rules: [{ nl: "[/^x$/, 'y']" }] }]), /both nl and ar/);
});

test('a missing anchor is refused', () => {
  assert.throws(() => mergeLanes('nothing', [{ name: 'a', nl: { A: 'B' }, ar: {}, rules: [] }]), /anchor not found/);
});
```

`tools/clarity/__tests__/audit.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { matchBan } from '../audit.mjs';

const rules = [
  { id: 'store', re: '\\bstores?\\b', hint: 'Shop' },
  { id: 'contract', re: '\\bcontracts?\\b', hint: 'Fixed cost' },
];
const allow = [{ re: 'contract', frames: ['plan-fixed-detail'], why: 'C1 section' }];

test('a banned word is reported with its hint', () => {
  assert.deepEqual(matchBan('Store detail', rules, allow, 'store-detail'), [{ rule: 'store', hint: 'Shop' }]);
});
test('word boundaries: "stored" is not "store"', () => {
  assert.deepEqual(matchBan('Stored on this phone', rules, allow, 'x'), []);
});
test('an allow entry works only for its frames', () => {
  assert.deepEqual(matchBan('Contract', rules, allow, 'plan-fixed-detail'), []);
  assert.equal(matchBan('Contract', rules, allow, 'plan-fixed').length, 1);
});
test('frames "*" allows everywhere', () => {
  assert.deepEqual(matchBan('Subscriptions', [{ id: 'sub', re: 'subscriptions?', hint: 'x' }], [{ re: '^Subscriptions$', frames: '*', why: 'category' }], 'any'), []);
});
```

- [ ] **Step 2: Run them, see them fail**

Run: `node --test tools/clarity/__tests__/`
Expected: FAIL, `Cannot find module` for both.

- [ ] **Step 3: Implement `merge-lane-i18n.mjs`**

```js
// node tools/clarity/merge-lane-i18n.mjs
// Merges prototype/lanes/*.json into the dictionaries of prototype/parts/10-extra-i18n.html at their anchors, and writes
// tools/clarity/renames.json (old English -> new English, read by C3). Prints every key that overrides an existing one.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const esc = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/[\u2066-\u2069]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));
const entry = (k, v) => `'${esc(k)}':'${esc(v)}',\n`;

export function mergeLanes(source, lanes) {
  const lineStart = (re) => {
    const i = source.search(re);
    if (i < 0) throw new Error(`anchor not found: ${re}`);
    return source.lastIndexOf('\n', i) + 1;
  };
  const at = {
    nl: lineStart(/\/\* NL anchor/), rules: lineStart(/\/\* RULES anchor/),
    ar: lineStart(/\/\* AR anchor/), arRules: lineStart(/\/\* AR_RULES anchor/),
  };
  const add = { nl: '', rules: '', ar: '', arRules: '' };
  const overrides = [];
  for (const lane of lanes) {
    for (const lang of ['nl', 'ar']) {
      for (const [k, v] of Object.entries(lane[lang] ?? {})) {
        if (source.includes(`'${esc(k)}':`)) overrides.push(`${lang} '${k}'`);
        add[lang] += entry(k, v);
      }
    }
    for (const r of lane.rules ?? []) {
      if (!r.nl || !r.ar) throw new Error(`lane ${lane.name}: a rule needs both nl and ar`);
      add.rules += `  ${r.nl},\n`;
      add.arRules += `  ${r.ar},\n`;
    }
  }
  let text = source;
  for (const key of Object.keys(at).sort((a, b) => at[b] - at[a])) text = text.slice(0, at[key]) + add[key] + text.slice(at[key]);
  return { text, overrides };
}

function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, '../..');
  const dir = path.join(root, 'prototype/lanes');
  const file = path.join(root, 'prototype/parts/10-extra-i18n.html');
  const lanes = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => ({ name: f.replace(/\.json$/, ''), ...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }));
  const { text, overrides } = mergeLanes(fs.readFileSync(file, 'utf8'), lanes);
  fs.writeFileSync(file, text);
  const renames = Object.assign({}, ...lanes.map((l) => l.renames ?? {}));
  fs.writeFileSync(path.join(here, 'renames.json'), JSON.stringify(Object.fromEntries(Object.entries(renames).sort()), null, 2) + '\n');
  console.log(`merged ${lanes.length} lanes: ${lanes.map((l) => `${l.name} (${Object.keys(l.nl ?? {}).length} nl, ${Object.keys(l.ar ?? {}).length} ar, ${(l.rules ?? []).length} rules)`).join(', ')}`);
  console.log(overrides.length ? `OVERRIDES (read each; a shared English key changes every frame that uses it):\n  ${overrides.join('\n  ')}` : 'no overrides');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
```

- [ ] **Step 4: Write the names data**

`tools/clarity/names-table.json`: an array of the 19 rows of the table above, each `{ "en": "Transaction", "nl": "Transactie", "ar": "معاملة" }`, in the table's order (type all 19; the values are exactly the table's).

`tools/clarity/names-ban.json` (EN, NL, AR regexes; `i` flag is applied; Arabic has no word boundaries):

```json
{
  "en": [
    { "id": "purchase", "re": "\\bpurchases?\\b", "hint": "Receipt (itemised), Transaction (bank row), Outstanding (pay later)" },
    { "id": "order", "re": "(?<!standing )\\borders?\\b", "hint": "Receipt" },
    { "id": "kassabon", "re": "kassabon", "hint": "Receipt" },
    { "id": "store", "re": "\\bstores?\\b", "hint": "Shop" },
    { "id": "merchant", "re": "\\bmerchants?\\b", "hint": "Shop" },
    { "id": "cycle", "re": "\\bcycles?\\b", "hint": "Period" },
    { "id": "rhythm", "re": "\\brhythm\\b", "hint": "Period" },
    { "id": "safe-to-spend", "re": "safe to spend", "hint": "Left to spend" },
    { "id": "daily-budget", "re": "daily (budget|allowance)", "hint": "per day of Left to spend" },
    { "id": "commitment", "re": "\\bcommitments?\\b", "hint": "Fixed cost" },
    { "id": "contract", "re": "\\bcontracts?\\b", "hint": "Fixed cost (Contract only as the optional section of a fixed cost)" },
    { "id": "provision", "re": "\\bprovisions?\\b", "hint": "Yearly fixed cost or Savings" },
    { "id": "candidate", "re": "\\bcandidates?\\b", "hint": "Fixed cost" },
    { "id": "liability", "re": "\\bliabilit(y|ies)\\b", "hint": "Outstanding" },
    { "id": "instalment-plan", "re": "instalment plan", "hint": "Outstanding" },
    { "id": "pay-later", "re": "pay later", "hint": "Outstanding" },
    { "id": "wishlist", "re": "wish ?list", "hint": "Wishes" },
    { "id": "what-if", "re": "what[- ]if", "hint": "Can I afford it?" },
    { "id": "weekly-review", "re": "weekly review", "hint": "removed" },
    { "id": "chat", "re": "\\bchat\\b", "hint": "Assistant" },
    { "id": "ai-names", "re": "\\bJev\\b|smart assistant|fast sorting", "hint": "Assistant" },
    { "id": "inbox-words", "re": "to confirm|to check|to tidy up|\\balerts?\\b", "hint": "Inbox" },
    { "id": "group", "re": "\\bgroups?\\b", "hint": "Household" },
    { "id": "alias", "re": "\\balias(es)?\\b", "hint": "plain words" },
    { "id": "portion", "re": "\\bportion\\b", "hint": "Your share" },
    { "id": "subscription", "re": "\\bsubscriptions?\\b", "hint": "Fixed cost" },
    { "id": "pot", "re": "\\bpots?\\b", "hint": "Savings" },
    { "id": "main-income", "re": "main income|\\bsalary\\b", "hint": "Income" },
    { "id": "tasks", "re": "\\btasks?\\b|to-do list", "hint": "Agenda, or to-do" },
    { "id": "calendar", "re": "calendar events?|& calendar", "hint": "Due, Agenda" },
    { "id": "sharing", "re": "^sharing$", "hint": "Household" },
    { "id": "nibud", "re": "\\bnibud\\b", "hint": "Typical (Nibud only on the budget suggestion)" },
    { "id": "setup-jargon", "re": "\\bCAMT|\\bMT940|\\bPSD2|\\bPEM\\b|\\bcarrier", "hint": "plain words, only inside the one setup step" }
  ],
  "nl": [
    { "id": "aankoop", "re": "aankoop|aankopen", "hint": "Bon, Transactie, Openstaand" },
    { "id": "bestelling", "re": "bestelling", "hint": "Bon" },
    { "id": "kassabon", "re": "kassabon", "hint": "Bon" },
    { "id": "artikel", "re": "\\bartikel(en)?\\b", "hint": "Product" },
    { "id": "cyclus", "re": "cyclus|ritme", "hint": "Periode" },
    { "id": "verplichting", "re": "verplichting", "hint": "Vaste last" },
    { "id": "kandidaat", "re": "kandida", "hint": "Vaste last" },
    { "id": "reservering", "re": "reservering|\\bpotjes?\\b", "hint": "Jaarlijkse vaste last, Sparen" },
    { "id": "achteraf", "re": "achteraf betalen", "hint": "Openstaand" },
    { "id": "wensenlijst", "re": "wensenlijst", "hint": "Wensen" },
    { "id": "watals", "re": "wat als", "hint": "Kan ik dit betalen?" },
    { "id": "dagbudget", "re": "dagbudget|veilig te besteden", "hint": "Vrij te besteden" },
    { "id": "ai", "re": "\\bchat\\b|slimme assistent|snel sorteren", "hint": "Assistent" },
    { "id": "inbox", "re": "te bevestigen|te controleren|op te ruimen|\\bmeldingen\\b", "hint": "Inbox" },
    { "id": "groep", "re": "\\bgroepen?\\b|\\bleden\\b", "hint": "Huishouden" },
    { "id": "contract", "re": "\\bcontracten?\\b", "hint": "Vaste last" },
    { "id": "taken", "re": "\\btaken\\b|takenlijst", "hint": "Agenda" },
    { "id": "abonnement", "re": "abonnement", "hint": "Vaste last" },
    { "id": "store", "re": "\\bstores?\\b", "hint": "Winkel" }
  ],
  "ar": [
    { "id": "household-old", "re": "منزلي", "hint": "الأسرة" },
    { "id": "provision", "re": "وعاء ادخار|المخصصات", "hint": "تكلفة ثابتة / الادخار" },
    { "id": "commitments", "re": "الالتزامات", "hint": "تكلفة ثابتة" },
    { "id": "purchases", "re": "مشتريات", "hint": "إيصال / معاملة / المستحق" },
    { "id": "chat", "re": "دردشة|الدردشة", "hint": "المساعد" },
    { "id": "what-if", "re": "ماذا لو", "hint": "هل أقدر عليه؟" },
    { "id": "weekly", "re": "المراجعة الأسبوعية", "hint": "removed" },
    { "id": "wishlist", "re": "قائمة الأمنيات|قائمة الرغبات", "hint": "أمنية" },
    { "id": "cycle", "re": "الدورة", "hint": "الفترة" },
    { "id": "candidate", "re": "المرشح", "hint": "تكلفة ثابتة" }
  ]
}
```

`tools/clarity/names-allow.json` (each entry carries a `why`; the orchestrator reviews every addition):

```json
[
  { "re": "contract", "frames": ["plan-fixed-detail", "plan-fixed-detail-household", "plan-fixed-detail-shared", "sh-candidate"], "why": "C1 decision 6: the optional Contract section of a fixed cost" },
  { "re": "contract", "frames": ["plan-fixed"], "why": "C1: the 'With an end date' filter may say 'contract' in its explanation" },
  { "re": "nibud", "frames": ["plan-proposal"], "why": "spec 1: Nibud remains only as the first budget suggestion" },
  { "re": "CAMT|MT940", "frames": ["settings-import", "settings-import-bank", "settings-import-done", "settings-import-error"], "why": "the one setup step that needs them" },
  { "re": "PSD2|PEM", "frames": ["settings-bank-add", "dlg-consent"], "why": "bank setup step with a plain explanation" },
  { "re": "carrier", "frames": ["sh-share-carrier", "settings-sharing", "settings-sharing-empty", "settings-sharing-error"], "why": "household setup step" },
  { "re": "^Subscriptions$", "frames": "*", "why": "a spending category name, not the idea Fixed cost" },
  { "re": "meldingen", "frames": ["settings-notifications", "sh-quiet"], "why": "NL name of Settings → Notifications" },
  { "re": "\\balerts?\\b", "frames": ["settings-notifications", "sh-quiet"], "why": "Settings → Notifications lists alert kinds" }
]
```

- [ ] **Step 5: Implement `audit.mjs`**

```js
// node tools/clarity/audit.mjs names [--lane <area>] [--lang en,nl,ar]
// node tools/clarity/audit.mjs structure | table | i18n
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const J = (f) => JSON.parse(fs.readFileSync(path.join(here, f), 'utf8'));

/** The ban rules a text breaks in a frame, minus the ones an allow entry covers. */
export function matchBan(text, rules, allow, frame) {
  const allowed = allow.some((a) => (a.frames === '*' || a.frames.includes(frame)) && new RegExp(a.re, 'i').test(text));
  if (allowed) return [];
  return rules.filter((r) => new RegExp(r.re, 'i').test(text)).map((r) => ({ rule: r.id, hint: r.hint }));
}

async function openPrototype() {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(pathToFileURL(path.join(root, 'prototype/kompas.html')).href + '?lang=en#today');
  await page.waitForFunction(() => typeof SCREENS !== 'undefined' && typeof go === 'function');
  return { browser, page, errors };
}

// Every text node of a frame, plus its aria-label, title and placeholder values (hidden text included).
const harvest = ([kind, id]) => {
  closeSheet();
  if (kind === 'screen') go(id, false); else if (kind === 'sheet') openSheet(id); else openDialog(id);
  const el = document.querySelector(kind === 'screen' ? '#s-' + id : '#' + id);
  const out = new Set();
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (['SCRIPT', 'STYLE'].includes(n.parentElement.tagName)) continue;
    const t = n.textContent.trim();
    if (t) out.add(t);
  }
  for (const n of el.querySelectorAll('[aria-label],[title],[placeholder]')) for (const a of ['aria-label', 'title', 'placeholder']) if (n.getAttribute(a)) out.add(n.getAttribute(a).trim());
  return [...out];
};

async function frames(page) {
  return page.evaluate(() => [
    ...SCREENS.flatMap((g) => g[1].map((s) => ['screen', s[0]])),
    ...[...document.querySelectorAll('#sheets > .sheet')].map((s) => ['sheet', s.id]),
    ...[...document.querySelectorAll('#sheets > .dialog')].map((s) => ['dialog', s.id]),
  ]);
}

async function names(args) {
  const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
  const langs = opt('lang', 'en,nl,ar').split(',');
  const lane = opt('lane', null);
  const ban = J('names-ban.json'); const allow = J('names-allow.json'); const map = J('lane-map.json');
  const { browser, page, errors } = await openPrototype();
  let list = await frames(page);
  if (lane) list = list.filter(([kind, id]) => (kind === 'screen' ? map.screens : map.sheets)[id] === lane || (kind !== 'screen' && lane === 'shell' && ['sh-plus', 'sh-plus-plan'].includes(id)));
  const hits = [];
  for (const lang of langs) {
    await page.evaluate((l) => setLang(l), lang);
    for (const f of list) {
      for (const text of await page.evaluate(harvest, f)) {
        for (const m of matchBan(text, ban[lang], allow, f[1])) hits.push(`${lang} ${f[1]} [${m.rule}] "${text.slice(0, 90)}" -> ${m.hint}`);
      }
    }
  }
  await browser.close();
  if (errors.length) hits.push(...errors.map((e) => `PAGE ERROR ${e}`));
  console.log(hits.join('\n') || 'names: clean');
  console.log(`${hits.length} finding(s) in ${list.length} frame(s)`);
  process.exit(hits.length ? 1 : 0);
}

async function structure() {
  const { browser, page, errors } = await openPrototype();
  const problems = await page.evaluate(() => {
    const p = [];
    const ROOTS = ['today', 'today-setup', 'today-payday', 'today-negative', 'today-nopayday', 'money', 'plan', 'plan-empty', 'agenda', 'agenda-empty', 'agenda-shared', 'shopping', 'shopping-empty'];
    const FAB = ROOTS.filter((id) => !id.startsWith('shopping'));
    const TABS = ['today', 'money', 'plan', 'agenda', 'shopping'];
    const ids = [...document.querySelectorAll('section.screen')].map((s) => s.id.slice(2));
    const listed = SCREENS.flatMap((g) => g[1].map((s) => s[0]));
    for (const id of ids) if (!listed.includes(id)) p.push(`${id}: a frame that SCREENS does not list`);
    for (const id of listed) if (!ids.includes(id)) p.push(`${id}: listed in SCREENS but no frame`);
    for (const s of document.querySelectorAll('section.screen')) {
      const id = s.id.slice(2);
      if (!s.classList.contains('no-tabs') && !TABS.includes(s.dataset.tab)) p.push(`${id}: data-tab "${s.dataset.tab}" is not an area`);
      const area = s.querySelector(':scope > .header.area');
      if (ROOTS.includes(id)) {
        if (!area) { p.push(`${id}: area root without .header.area`); continue; }
        if (!area.querySelector('.profile[aria-label="Settings"]')) p.push(`${id}: header has no profile button`);
        if (!area.querySelector('[aria-label^="Inbox"]')) p.push(`${id}: header has no Inbox button`);
        if (!area.querySelector('[aria-label="Assistant"]')) p.push(`${id}: header has no Assistant button`);
      } else if (area) p.push(`${id}: .header.area on a frame that is not an area root`);
      if (FAB.includes(id) !== (s.dataset.fab === '1')) p.push(`${id}: data-fab should be ${FAB.includes(id) ? '"1"' : 'absent'}`);
      if (s.querySelector('.menu,[onclick*="sh-menu"],.brandbar')) p.push(`${id}: still has the menu button or the brand bar`);
    }
    const tabs = [...document.querySelectorAll('#tabbar [data-tab]')].map((b) => b.dataset.tab);
    if (tabs.join() !== TABS.join()) p.push(`tab bar is ${tabs.join()}, expected ${TABS.join()}`);
    if (document.querySelector('#tabbar .fab-slot')) p.push('tab bar still has the centre slot');
    if (!document.querySelector('#fab-plus')) p.push('no #fab-plus');
    if (document.querySelector('#sh-menu')) p.push('sh-menu still exists');
    for (const [id, n] of [['sh-plus', 6], ['sh-plus-plan', 2]]) {
      const rows = document.querySelectorAll(`#${id} .row`).length;
      if (rows !== n) p.push(`${id}: ${rows} rows, expected ${n}`);
    }
    return p;
  });
  await browser.close();
  const all = [...problems, ...errors.map((e) => `PAGE ERROR ${e}`)];
  console.log(all.join('\n') || 'structure: clean');
  process.exit(all.length ? 1 : 0);
}

async function table() {
  const { browser, page } = await openPrototype();
  const rows = J('names-table.json');
  const bad = await page.evaluate((rs) => rs.filter((r) => (NL[r.en] ?? r.en) !== r.nl || (AR[r.en] ?? r.en) !== r.ar).map((r) => `${r.en}: NL ${NL[r.en] ?? '(none)'} / AR ${AR[r.en] ?? '(none)'}`), rows);
  await browser.close();
  console.log(bad.join('\n') || 'table: all 19 rows present');
  process.exit(bad.length ? 1 : 0);
}

function i18n() {
  const ban = J('names-ban.json'); const allow = J('names-allow.json');
  const hits = [];
  for (const lang of ['en', 'nl', 'ar']) {
    const strings = JSON.parse(fs.readFileSync(path.join(root, `i18n/${lang}.json`), 'utf8'));
    for (const [id, text] of Object.entries(strings)) {
      for (const m of matchBan(String(text), ban[lang], allow.map((a) => ({ ...a, frames: '*' })), '*')) hits.push(`${lang} ${id} [${m.rule}] "${String(text).slice(0, 90)}" -> ${m.hint}`);
    }
  }
  console.log(hits.join('\n') || 'i18n: clean');
  process.exit(hits.length ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...args] = process.argv.slice(2);
  ({ names, structure, table, i18n }[cmd] ?? (() => { console.error('usage: audit.mjs names|structure|table|i18n'); process.exit(2); }))(args);
}
```
- [ ] **Step 6: Run the unit tests, see them pass**

Run: `node --test tools/clarity/__tests__/`
Expected: PASS (4 audit tests, 6 merge tests, plus Task 0's 5 if present).

- [ ] **Step 7: Prove the audit sees the problem it exists for** (Task 0 has merged, the frames are old)

Run: `node tools/clarity/audit.mjs names --lane shell`
Expected: exit 1 and findings such as `en sh-check [what-if]`... or `[safe-to-spend]`; the count line `N finding(s) in M frame(s)` with N above 0. Run `node tools/clarity/audit.mjs structure`; Expected: exit 1, `tab bar is today,transactions,plan,insights, expected ...` and `no #fab-plus`. Run `node tools/clarity/audit.mjs table`; Expected: exit 1 listing at least `Fixed cost` or `Left to spend`.

- [ ] **Step 8: Commit**

```bash
git add tools/clarity
git commit -m "Clarity C2: names audit, frame-contract audit and the lane dictionary merge" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Shell lane, the area header and two icons

Lane S. After Task 0. Files: `prototype/parts/1-head.html`, `prototype/parts/2-shell.html` (the sprite), `prototype/parts/7-js.html` (the "Brand in every header" block).

**Files:**
- Modify: `prototype/parts/1-head.html`, `prototype/parts/2-shell.html`, `prototype/parts/7-js.html`

**Interfaces:**
- Produces: the CSS classes `.header.area`, `.icon-btn.profile`, `.btn.afford`, `#fab-plus` (Task 3 uses the last one); the symbols `i-user`, `i-sparkle`; **the area header markup every root frame copies**:

```html
<div class="header area" data-component="AreaHeader">
  <button class="icon-btn profile" onclick="go('settings')" aria-label="Settings"><svg class="i"><use href="#i-user"/></svg></button>
  <div class="t-title">Money</div>
  <div class="h-icons"><button class="icon-btn" onclick="go('inbox')" aria-label="Inbox, 3 unread"><svg class="i"><use href="#i-bell"/></svg><span class="count">3</span></button><button class="icon-btn" onclick="go('chat')" aria-label="Assistant"><svg class="i"><use href="#i-sparkle"/></svg></button></div>
</div>
```
  and the afford button every hub that offers it copies: `<button class="btn secondary afford" onclick="openSheet('sh-check')" data-component="Button/Afford"><svg class="i"><use href="#i-scale"/></svg>Can I afford it?</button>`.

- [ ] **Step 1: Write the failing check**

Run: `node tools/clarity/audit.mjs structure 2>&1 | head -3`
Expected: FAIL (exit 1) listing frames; this step's own pass condition is only that `grep -c "header area" prototype/parts/1-head.html` prints at least 1 after Step 2 and `grep -c "i-sparkle" prototype/parts/2-shell.html` prints 1 (the lanes make the structure audit pass frame by frame).

- [ ] **Step 2: Add the two symbols** to the sprite in `prototype/parts/2-shell.html`, directly after the `i-bell` symbol (line 2 of the file)

```html
  <symbol id="i-user" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></symbol>
  <symbol id="i-sparkle" viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z"/></symbol>
```

- [ ] **Step 3: Add the CSS** to `prototype/parts/1-head.html`, after the `.icon-btn` rules (after line 109), and remove what the area header replaces

Add:

```css
/* Clarity C2: the area root header: profile at the start, the area title, the Inbox bell and the Assistant at the end. */
.header.area{align-items:center;padding:12px var(--space-screen) 8px}
.header.area .t-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.header.area .icon-btn.profile{flex:none}
.header.area .h-icons{flex:none}
.screen.sky .header.area{padding-top:12px;padding-bottom:0}
.screen.sky .header.area .t-title{display:block;color:#fff}
.btn.afford{width:100%;margin-top:12px;gap:8px}
#fab-plus{display:none;position:absolute;inset-inline-end:16px;bottom:90px;z-index:4;border:0;padding:0;margin:0;cursor:pointer;color:#fff}
#fab-plus.fab{margin-top:0}
#phone[data-fab="1"] #fab-plus{display:flex}
#phone[data-fab="1"] .toast{bottom:156px}
```

Remove: the `.brandbar` rules (lines 116 to 120 and 126, plus line 206 `.screen.sky .brandbar + .header`), the `.header .h-left:has(> .menu)` rule (line 105), and every `.drawer` / `#sheets .sheet.drawer` rule (lines 544 to 566; find them with `grep -n "drawer" prototype/parts/1-head.html`; the section starts at the comment "Side navigation (sh-menu)"). Keep `.brand-mini` (pushed screens keep their small mark).

- [ ] **Step 4: Replace the "Brand in every header" block** in `prototype/parts/7-js.html` (starts at the comment `/* ===== Brand in every header ===== */`, about line 381; keep the `MARK` constant)

```js
$$('.screen').forEach(sec => {
  const h = sec.querySelector('.header'); if (!h) return;
  if (h.classList.contains('sub')) h.insertAdjacentHTML('beforeend', `<span class="brand-mini">${MARK}</span>`);
});
```
The area roots carry their own header (the template above), so nothing else is injected.

- [ ] **Step 5: Build and see the two symbols and the rules exist**

```bash
python prototype/build.py
grep -c 'id="i-user"' prototype/kompas.html; grep -c 'header.area' prototype/kompas.html; grep -c 'brandbar' prototype/kompas.html
```
Expected: `1`, a number above 3, and `0`. (The page still loads: the frames still carry old headers until the lanes run. Open `prototype/kompas.html` in a browser; no console error from the replaced block.)

- [ ] **Step 6: Commit**

```bash
git add prototype/parts/1-head.html prototype/parts/2-shell.html prototype/parts/7-js.html prototype/kompas.html prototype/figma-plugin/ui.html
git commit -m "Clarity C2: area header styles, profile and assistant icons, brand bar removed" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Shell lane, five tabs, the + button, the + sheets, no menu, the frame manifest

Lane S. After Task 0 (runs in parallel with Task 2 on other lines; the two touch different regions of `1-head.html` and `7-js.html`). Owns `5-sheets.html`, `areas/shell-sheets.html`, `7b-extra-js.html` (structural), `11-figma-export.html`, `tools/design-sync/extract.mjs` (the dark list).

**Files:**
- Modify: `prototype/parts/5-sheets.html` (tab bar and FAB), `prototype/parts/areas/shell-sheets.html` (remove `sh-menu`, add `sh-plus` and `sh-plus-plan`), `prototype/parts/7-js.html` (`SCREENS`, `go()`, `openSheet`), `prototype/parts/7b-extra-js.html` (the `SCREENS[...]` lines and the drawer helpers), `prototype/parts/11-figma-export.html`, `prototype/parts/1-head.html` (tab bar grid), `tools/design-sync/extract.mjs` (dark list)
- Create: `prototype/lanes/shell.json`

**Interfaces:**
- Consumes: Task 2's `#fab-plus` CSS and symbols.
- Produces: `<nav id="tabbar">` with `[data-tab]` buttons `today, money, plan, agenda, shopping`; `<button class="fab" id="fab-plus" onclick="openSheet('sh-plus')" aria-label="Add">`; sheets `sh-plus` (6 `.row`s) and `sh-plus-plan` (2 `.row`s); `go()` sets `#phone[data-fab]` from the frame's `data-fab`; the final `SCREENS` manifest.

- [ ] **Step 1: Failing check**

Run: `node tools/clarity/audit.mjs structure | grep -E "tab bar|fab-plus|sh-menu|sh-plus"`
Expected: lines `tab bar is today,transactions,plan,insights, expected ...`, `no #fab-plus`, `sh-menu still exists`, `sh-plus: 0 rows, expected 6`.

- [ ] **Step 2: The tab bar** in `prototype/parts/5-sheets.html` (the `<nav class="tabbar">` block) becomes

```html
      <nav class="tabbar" id="tabbar" data-component="TabBar" aria-label="Main navigation">
        <button data-tab="today" onclick="go('today')"><svg class="i tab"><use href="#i-sun"/></svg>Today</button>
        <button data-tab="money" onclick="go('money')"><svg class="i tab"><use href="#i-tx"/></svg>Money</button>
        <button data-tab="plan" onclick="go('plan')"><svg class="i tab"><use href="#i-plan"/></svg>Plan</button>
        <button data-tab="agenda" onclick="go('agenda')"><svg class="i tab"><use href="#i-calendar"/></svg>Agenda</button>
        <button data-tab="shopping" onclick="go('shopping')"><svg class="i tab"><use href="#i-cart"/></svg>Shopping</button>
      </nav>
      <button class="fab" id="fab-plus" onclick="openSheet('sh-plus')" aria-label="Add" data-component="Fab"><svg class="i"><use href="#i-plus"/></svg></button>
```
In `1-head.html` change line 145 `grid-template-columns:1fr 1fr 72px 1fr 1fr` to `grid-template-columns:repeat(5,1fr)`, and delete the rules `.tabbar .fab-slot` (line 150) and `.tabbar .fab` (line 153).

- [ ] **Step 3: The + sheets.** In `prototype/parts/areas/shell-sheets.html` delete the whole `sh-menu` block (`<div class="sheet drawer" id="sh-menu"` to its closing line) and add

```html
        <div class="sheet" id="sh-plus" hidden data-component="Sheet/Plus">
          <div class="handle"></div>
          <div class="sheet-body">
            <div class="t-title">Add</div>
            <div class="list" style="margin-top:12px">
              <button class="row" onclick="closeSheet();go('scan-camera')"><span class="tile" style="--c:var(--color-brand)"><svg class="i"><use href="#i-camera"/></svg></span><div class="main"><div class="l1"><span class="name">Scan a receipt</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
              <button class="row" onclick="openSheet('sh-cash')"><span class="tile" style="--c:var(--cat-inkomen)"><svg class="i"><use href="#i-cash"/></svg></span><div class="main"><div class="l1"><span class="name">Cash payment</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
              <button class="row" onclick="openSheet('sh-task-add')"><span class="tile" style="--c:var(--cat-vers)"><svg class="i"><use href="#i-calendar"/></svg></span><div class="main"><div class="l1"><span class="name">Appointment</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
              <button class="row" onclick="openSheet('sh-task-add')"><span class="tile" style="--c:var(--cat-bezorgd)"><svg class="i"><use href="#i-flag"/></svg></span><div class="main"><div class="l1"><span class="name">Reminder or to-do</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
              <button class="row" onclick="openSheet('sh-plus-plan')"><span class="tile" style="--c:var(--cat-wonen)"><svg class="i"><use href="#i-bank"/></svg></span><div class="main"><div class="l1"><span class="name">Fixed cost or income</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
              <button class="row" onclick="openSheet('sh-check')"><span class="tile" style="--c:var(--color-brand)"><svg class="i"><use href="#i-scale"/></svg></span><div class="main"><div class="l1"><span class="name">Can I afford it?</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            </div>
          </div>
        </div>

        <div class="sheet" id="sh-plus-plan" hidden data-component="Sheet/PlusPlan">
          <div class="handle"></div>
          <div class="sheet-body">
            <div class="t-title">Add to your plan</div>
            <div class="list" style="margin-top:12px">
              <button class="row two" onclick="openSheet('sh-candidate')"><span class="tile" style="--c:var(--cat-wonen)"><svg class="i"><use href="#i-bank"/></svg></span><div class="main"><div class="l1"><span class="name">Fixed cost</span></div><div class="l2">A cost that repeats, like rent</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
              <button class="row two" onclick="openSheet('sh-income')"><span class="tile" style="--c:var(--cat-inkomen)"><svg class="i"><use href="#i-cash"/></svg></span><div class="main"><div class="l1"><span class="name">Income</span></div><div class="l2">Regular money in</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            </div>
          </div>
        </div>
```

- [ ] **Step 4: Scripts.** In `prototype/parts/7-js.html`:
  - in `go()`, after the line that sets `#tabbar` display and highlights `[data-tab]`, add `$('#phone').dataset.fab = sec.dataset.fab || '';`
  - in `openSheet(id)` delete `if(id==='sh-menu') markMenu();`
  - replace the whole `const SCREENS = [ ... ];` (line 53 to the closing `];`) with the manifest below and delete every `SCREENS[...]` line from `7b-extra-js.html` (lines 33 to 42 and 141 to 143; find with `grep -n "^SCREENS" prototype/parts/7b-extra-js.html`) and the three drawer helpers `markMenu`, `setDrawerGroup`, `toggleDrawerGroup` (lines 135 to 137).

```js
const SCREENS = [
  ['Today', [['today','Today — data'],['today-setup','Today — first run'],['today-payday','Today — payday'],['today-negative','Today — negative + stale'],['today-nopayday','Today — no payday'],['startup-error','Start-up error']]],
  ['Money', [['money','Money'],['transactions','Transactions'],['transactions-empty','Transactions — empty'],['tx-detail','Transaction detail'],['tx-detail-commit','Transaction — fixed cost'],['tx-detail-pending','Transaction — pending'],['tx-detail-notfound','Transaction — not found'],['tx-detail-household','Transaction — household'],['tx-detail-split','Transaction — split'],['receipt-detail','Receipt detail'],['receipt-detail-note','Receipt — with a note'],['insights-category','Category'],['insights-leaks','Leaks'],['insights-movers','Rising'],['insights-compare','Compare']]],
  ['Plan', [['plan','Plan hub'],['plan-empty','Plan — empty'],['plan-income','Income'],['plan-fixed','Fixed costs'],['plan-fixed-shared','Fixed costs — shared'],['plan-fixed-detail','Fixed cost detail'],['plan-fixed-detail-household','Fixed cost — household'],['plan-fixed-detail-shared','Fixed cost — shared'],['plan-provisions','Yearly fixed costs'],['plan-goals','Savings'],['plan-goals-shared','Savings — shared'],['plan-budgets','Budgets'],['plan-proposal','Budget suggestion'],['plan-wishlist','Wishes'],['plan-wishlist-shared','Wishes — shared'],['plan-liabilities','Outstanding'],['plan-liabilities-shared','Outstanding — shared'],['insights-health','Health'],['insights-health-nopayday','Health — no payday'],['insights-health-empty','Health — empty'],['sharing-split','Shared'],['sharing-split-empty','Shared — empty'],['sharing-split-owe','Shared — you owe'],['sharing-split-group','Shared — household'],['sharing-split-proposal','Shared — proposal']]],
  ['Agenda', [['agenda','Agenda'],['agenda-empty','Agenda — empty'],['agenda-shared','Agenda — shared']]],
  ['Shopping', [['shopping','Shopping'],['shopping-empty','Shopping — empty'],['list-detail','List'],['list-detail-empty','List — empty'],['list-detail-checking','List — checking prices'],['list-detail-prices','List — prices'],['list-detail-offline','List — offline'],['list-detail-plan','List — plan'],['list-detail-shopped','List — shopped'],['list-detail-closed','List — closed'],['list-detail-shared','List — shared'],['stores','Shops'],['stores-empty','Shops — empty'],['store-detail','Shop detail'],['store-detail-shared','Shop detail — household'],['insights-groceries','Products'],['insights-subcategory','Product category'],['insights-product','Product']]],
  ['Inbox and Assistant', [['inbox','Inbox'],['inbox-empty','Inbox — empty'],['chat','Assistant'],['chat-empty','Assistant — empty'],['chat-live','Assistant — live'],['scan-camera','Scan — camera'],['scan-processing','Scan — processing'],['scan-failed','Scan — failed']]],
  ['Settings', [['settings','Settings'],['settings-sources','Sources'],['settings-banks','Banks'],['settings-bank','Bank'],['settings-bank-add','Add a bank'],['settings-receipts','Shop apps'],['settings-webview','Shop login'],['settings-mail','E-mail'],['settings-mail-senders','E-mail senders'],['settings-ai','Assistant settings'],['settings-import','Statement import'],['settings-import-bank','Import — bank steps'],['settings-import-done','Import — done'],['settings-import-error','Import — error'],['bank-callback','Bank callback'],['settings-backup','Backup'],['settings-reset','Reset data'],['settings-notifications','Notifications'],['settings-language','Language'],['settings-diagnostics','Diagnostics'],['settings-log','Log'],['settings-about','About'],['settings-sharing','Household'],['settings-sharing-empty','Household — none'],['settings-sharing-error','Household — error'],['sharing-invite','Invite'],['sharing-invite-expired','Invite — expired'],['sharing-join','Join'],['sharing-confirm','Confirm the code']]],
];
```
`NOTES` and the other tables keep their ids; delete the `NOTES` entries whose key is `review`, `plan-whatif`, `settings-server`, `settings-telegram`, `plan-confirm-mail` if present.

- [ ] **Step 5: The figma export and the dark list.** `grep -n "s-insights\b\|insights'" prototype/parts/11-figma-export.html` and change `#s-insights` selectors to `#s-money`; in `tools/design-sync/extract.mjs` change the `dark:` array to `['today', 'plan', 'money', 'transactions', 'settings', 'stores', 'store-detail']`.

- [ ] **Step 6: Seed the lane dictionary** `prototype/lanes/shell.json`

```json
{
  "nl": {
    "Money": "Geld", "Add": "Toevoegen", "Scan a receipt": "Bon scannen", "Cash payment": "Contante betaling",
    "Appointment": "Afspraak", "Reminder or to-do": "Herinnering of taak", "Fixed cost or income": "Vaste last of inkomen",
    "Can I afford it?": "Kan ik dit betalen?", "Add to your plan": "Aan je plan toevoegen",
    "A cost that repeats, like rent": "Een kost die terugkomt, zoals huur", "Regular money in": "Geld dat regelmatig binnenkomt",
    "Save as wish": "Bewaar als wens", "Fixed cost": "Vaste last"
  },
  "ar": {
    "Money": "المال", "Add": "إضافة", "Scan a receipt": "امسح إيصالاً", "Cash payment": "دفعة نقدية",
    "Appointment": "موعد", "Reminder or to-do": "تذكير أو مهمة", "Fixed cost or income": "تكلفة ثابتة أو دخل",
    "Can I afford it?": "هل أقدر عليه؟", "Add to your plan": "أضف إلى خطتك",
    "A cost that repeats, like rent": "تكلفة تتكرر مثل الإيجار", "Regular money in": "مال يصلك بانتظام",
    "Save as wish": "احفظها كأمنية", "Fixed cost": "تكلفة ثابتة"
  },
  "rules": [],
  "renames": { "Check": "Can I afford it?" }
}
```
Run `node tools/clarity/audit.mjs table`, copy every failing row of the names table that no lane owns into `shell.json`'s `nl`/`ar` (the lanes own: Today lane "Left to spend"; Plan lane "Fixed cost"/"Savings"/"Wish"/"Outstanding"/"Due"/"Budget"; Settings lane "Household"/"Your share" is Plan's; the rest, and any row still failing after Task 11's merge, goes here).

- [ ] **Step 7: Build, run the structure audit, expect only frame findings**

```bash
python prototype/build.py && node tools/clarity/audit.mjs structure | grep -E "tab bar|fab-plus|sh-menu|sh-plus|PAGE ERROR"
```
Expected: no output (those five rules pass). The remaining findings are per-frame (headers, `data-fab`, `data-tab`) and the lanes close them. Open `prototype/kompas.html#money` in Chromium at 412 px: five tabs in one row; set the language to Arabic (`setLang('ar')` in the console): the five labels do not wrap and the bar reads right-to-left. If a label wraps, shorten its CSS letter-spacing, never the word.

- [ ] **Step 8: Commit**

```bash
git add prototype/parts prototype/lanes tools/design-sync/extract.mjs prototype/kompas.html prototype/figma-plugin/ui.html
git commit -m "Clarity C2: five tabs, the + button and its sheets, the side menu removed, the frame manifest" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Shell lane, names in the shell-owned parts

Lane S. After Tasks 2 and 3. Files: `5-sheets.html` (the three shell sheets), `6-ds.html`, `7-js.html` and `7b-extra-js.html` strings outside any area's functions, `prototype/lanes/shell.json`.

**Files:**
- Modify: `prototype/parts/5-sheets.html`, `prototype/parts/6-ds.html`, `prototype/parts/7-js.html`, `prototype/parts/7b-extra-js.html`, `prototype/lanes/shell.json`

- [ ] **Step 1: The failing audit**

Run: `node tools/clarity/audit.mjs names --lane shell`
Expected: exit 1. Typical findings: `sh-check [what-if]`, `sh-check` title "Can I afford this?", `sh-wish [wishlist]`, `[safe-to-spend]`.

- [ ] **Step 2: Apply the names to the three shell sheets**
  - `sh-check`: title `Can I afford this?` becomes `Can I afford it?`; the sticky primary button `Add to wishlist` becomes `Save as wish`; its toast `Parked until 20 Sep` becomes `Saved as a wish until 20 Sep`; the verdict line "That's N days of your daily budget." (built in `runCheck()` in `7-js.html`) becomes "That's N days of Left to spend."; the other lines keep their wording (each is a composed sentence: add a rule pair per sentence to `shell.json`).
  - `sh-wish`: title `New wish` stays; any `Wishlist` word becomes `Wishes`.
  - `sh-cash`: any `payment`/`purchase` wording follows the table (a cash row is a Transaction).
  - `6-ds.html` and the strings of `7-js.html`/`7b-extra-js.html` that no area function draws (`NOTES`, `runProcessing`, import helpers belong to Settings and Plan lanes): rename per the audit output for the frame that shows them.

- [ ] **Step 3: For every new or changed English string add NL and AR to `prototype/lanes/shell.json`** (the `nl`/`ar` maps, or a `rules` pair for a composed sentence, e.g.

```json
{ "nl": "[/^That's (.+) days of Left to spend\\.$/, 'Dat is $1 dagen van Vrij te besteden.']", "ar": "[/^That's (.+) days of Left to spend\\.$/, 'هذا يعادل $1 أيام من المتاح للإنفاق.']" }
```
) and `renames` (`"Safe to spend": "Left to spend"` when this lane changed it).

- [ ] **Step 4: Build and re-run**

Run: `python prototype/build.py && node tools/clarity/audit.mjs names --lane shell --lang en`
Expected: `names: clean`, `0 finding(s)`. (NL and AR are checked in Task 11 after the merge, because the dictionaries are not merged yet.)

- [ ] **Step 5: Commit**

```bash
git add prototype/parts prototype/lanes prototype/kompas.html prototype/figma-plugin/ui.html
git commit -m "Clarity C2: names in the shell sheets and scripts" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Today lane

Lane A. After Tasks 0 to 3 are merged to `clarity-c23` (rebase the lane worktree on it).

**Files:**
- Modify: `prototype/parts/areas/today-screens.html`, `prototype/parts/areas/today-sheets.html`, `renderToday` in `prototype/parts/7-js.html`
- Create: `prototype/lanes/today.json`

**Interfaces:**
- Consumes: the area header and afford button markup (Task 2), `sh-check`, `settings-sources` (Task 10 builds the frame; the `go('settings-sources')` call works once merged).
- Produces: frames `today`, `today-setup`, `today-payday`, `today-negative`, `today-nopayday` with `data-fab="1"` and `.header.area` titled "Today".

- [ ] **Step 1: Failing audit**

Run: `node tools/clarity/audit.mjs names --lane today --lang en; node tools/clarity/audit.mjs structure | grep -E "^today"`
Expected: both fail; the second lists `today: area root without .header.area` and `data-fab` lines for the five frames.

- [ ] **Step 2: Header and + button.** In each of the five frames replace the `<div class="header">…</div>` that contains `openSheet('sh-menu')` with the area header (Task 2's template, title `Today`), and add `data-fab="1"` to its `<section>` tag. The `#sync` line ("updated 14:02", element `<div class="sync" id="sync" …>` inside the old `.h-left`) moves to the end of the frame's `.scroll` as a quiet line: `<div class="t-meta ink-2" id="sync" data-component="SyncStatus" style="margin-top:16px">updated 14:02</div>` (keep the id; `grep -n "#sync\|id=\"sync\"" prototype/parts/*.html prototype/parts/areas/*.html` lists every user).

- [ ] **Step 3: Quick actions become one button.** In every frame that has `<div class="quick" data-component="QuickAction">` replace that whole block (Check, Wish, Cash) with `<button class="btn secondary afford" onclick="openSheet('sh-check')" data-component="Button/Afford"><svg class="i"><use href="#i-scale"/></svg>Can I afford it?</button>` (Cash lives in the + sheet; Wish in the afford sheet).

- [ ] **Step 4: Setup and banners point at Sources.** In `today-setup` the two checklist rows whose `onclick` is `go('settings-import')` and `go('settings-banks')` become one row: `onclick="go('settings-sources')"`, title `Add a source`, sub `Bank, statement, shop apps or e-mail`; the ring changes from "1 of 4" to "1 of 3" (in `renderToday`: `ring(1/4, …)` becomes `ring(1/3, …)` and `<small>of 4</small>` becomes `<small>of 3</small>`; the markup text "Step 1 of 4" becomes "Step 1 of 3"). Any banner whose action opens `go('settings-import')` or `go('settings-banks')` says `Add a source` and opens `go('settings-sources')`.

- [ ] **Step 5: Remove what is gone.** Delete the weekly-review card in `today-payday` (find it with `grep -n "Weekly review\|go('review')" prototype/parts/areas/today-screens.html`) and any `To confirm` / `Candidate` section still left after C0. The Today list "Latest transactions" and its `All` link stay (`go('transactions')`).

- [ ] **Step 6: Names.** `Safe to spend` (the hero label and `sh-explain`) becomes `Left to spend`; `sh-explain`'s rows say `Fixed costs`, `Savings` (not Provisions), and open `plan-fixed`, `plan-goals`. Run the audit, fix each remaining finding; for every new or changed string write EN into the frame and NL/AR into `prototype/lanes/today.json`:

```json
{
  "nl": {
    "Left to spend": "Vrij te besteden", "Add a source": "Voeg een bron toe",
    "Bank, statement, shop apps or e-mail": "Bank, afschrift, winkel-apps of e-mail", "Step 1 of 3": "Stap 1 van 3", "of 3": "van 3"
  },
  "ar": {
    "Left to spend": "المتاح للإنفاق", "Add a source": "أضف مصدراً",
    "Bank, statement, shop apps or e-mail": "البنك أو كشف الحساب أو تطبيقات المتاجر أو البريد", "Step 1 of 3": "الخطوة 1 من 3", "of 3": "من 3"
  },
  "rules": [],
  "renames": { "Safe to spend": "Left to spend", "Check": "Can I afford it?" }
}
```

- [ ] **Step 7: Build and re-run, expect the Today rows clean**

Run: `python prototype/build.py && node tools/clarity/audit.mjs names --lane today --lang en && node tools/clarity/audit.mjs structure | grep -E "^today" ; echo "structure rows for today above (none expected)"`
Expected: `names: clean`; no `today…` structure line. Open `#today` and `#today-setup` in a browser at 412 px and in Arabic: the profile icon is at the right, the + button at the left, the afford button spans the width.

- [ ] **Step 8: Commit**

```bash
git add prototype/parts/areas/today-screens.html prototype/parts/areas/today-sheets.html prototype/parts/7-js.html prototype/lanes/today.json
git commit -m "Clarity C2: Today lane (area header, + button, Can I afford it?, Left to spend, Add a source)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Money lane

Lane B. Same start as Task 5.

**Files:**
- Modify: `prototype/parts/areas/money-screens.html`, `prototype/parts/areas/money-sheets.html`, `renderInsights`, `renderTx`, `renderReceipt`, `LEAKS` in `prototype/parts/7-js.html`
- Create: `prototype/lanes/money.json`

**Interfaces:**
- Produces: the Money hub frame `money` (R from `insights`), the pushed `transactions` frames, `data-tab="money"` on every frame of the area.

- [ ] **Step 1: Failing audit**

Run: `node tools/clarity/audit.mjs names --lane money --lang en; node tools/clarity/audit.mjs structure | grep -E "^(money|transactions|tx-|receipt|insights-(category|leaks|movers|compare))"`
Expected: both fail (`money: a frame that SCREENS lists but ...` until Step 2).

- [ ] **Step 2: The hub.** In `money-screens.html` rename the section `s-insights` to `s-money`: `id="s-money" data-tab="money" data-fab="1" data-component="Screen/Money"`; replace its header with the area header (title `Money`). Then restructure its `.scroll` (R6):
  1. directly under the cycle selector add the Transactions row:
     `<div class="list card" style="margin-top:14px" data-component="ListRow"><button class="row two" onclick="go('transactions')"><span class="tile" style="--c:var(--color-brand)"><svg class="i"><use href="#i-tx"/></svg></span><div class="main"><div class="l1"><span class="name">Transactions</span></div><div class="l2">Bank and cash</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button></div>`
  2. keep Breakdown, Trend, Planned vs actual and Groceries (the Groceries link `All` still opens `go('insights-groceries')`, now Products);
  3. the section `Online purchases` becomes `Receipts from e-mail` with the link `Sources` opening `go('settings-sources')`;
  4. replace the sections `Leaks` (with `#leaks-preview`), `Where did the money go?` (the Narration card) and `Health` (the whole block) by one section:
     ```html
     <div class="section-header"><span class="t-section">What changed</span></div>
     <div class="list card" data-component="ListRow">
       <button class="row" onclick="go('insights-leaks')"><span class="tile" style="--c:var(--cat-uiteten)"><svg class="i"><use href="#i-drop"/></svg></span><div class="main"><div class="l1"><span class="name">Leaks</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
       <button class="row" onclick="go('insights-movers')"><span class="tile" style="--c:var(--cat-kleding)"><svg class="i"><use href="#i-trend"/></svg></span><div class="main"><div class="l1"><span class="name">Rising</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
       <button class="row" onclick="go('insights-compare')"><span class="tile" style="--c:var(--color-brand)"><svg class="i"><use href="#i-compare"/></svg></span><div class="main"><div class="l1"><span class="name">Compare</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
     </div>
     ```
  5. in `renderInsights()` (`7-js.html`) delete the lines that fill the removed elements (`#leaks-preview`, any health or narration target) and keep the rest; reload the page and read the console: no error.

- [ ] **Step 3: Transactions become a pushed screen.** In `transactions` and `transactions-empty` replace the area header with `<div class="header sub"><button class="back" onclick="back()"><svg class="i"><use href="#i-chev-l"/></svg>Money</button></div>` and put `<div class="t-title" style="margin-top:4px">Transactions</div>` as the first child of `.scroll` (the pattern `settings` already uses). `data-tab="money"` stays.

- [ ] **Step 4: `data-tab="money"`** on `tx-detail*`, `receipt-detail*`, `insights-category`, `insights-leaks`, `insights-movers`, `insights-compare`; their back button labels read `Money` where they said `Insights`; the `insights-movers` title becomes `Rising`.

- [ ] **Step 5: Names and sheets.** Run the audit and fix every hit in `money-screens.html`, `money-sheets.html` and the JS tables this lane owns (`TX`, `LEAKS`, `RECEIPT` strings): `purchase` becomes Receipt, Transaction or Outstanding by meaning; `Pending purchase` frames say `Receipt not linked yet` where C1 left an order; `Store` becomes `Shop`. Write NL/AR for each new string into `prototype/lanes/money.json`:

```json
{
  "nl": { "Bank and cash": "Bank en contant", "What changed": "Wat er veranderde", "Rising": "Stijgers", "Receipts from e-mail": "Bonnen uit e-mail", "Sources": "Bronnen" },
  "ar": { "Bank and cash": "البنك والنقد", "What changed": "ما الذي تغيّر", "Rising": "في ارتفاع", "Receipts from e-mail": "إيصالات من البريد", "Sources": "المصادر" },
  "rules": [],
  "renames": { "Insights": "Money", "Movers up and down": "Rising", "Online purchases": "Receipts from e-mail" }
}
```

- [ ] **Step 6: Build and re-run**

Run: `python prototype/build.py && node tools/clarity/audit.mjs names --lane money --lang en && node tools/clarity/audit.mjs structure | grep -E "^(money|transactions|tx-|receipt|insights-(category|leaks|movers|compare))"; echo done`
Expected: `names: clean`, no structure line before `done`.

- [ ] **Step 7: Commit**

```bash
git add prototype/parts/areas/money-screens.html prototype/parts/areas/money-sheets.html prototype/parts/7-js.html prototype/lanes/money.json
git commit -m "Clarity C2: Money lane (hub, pushed Transactions, What changed, names)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Plan lane

Lane C. Same start as Task 5.

**Files:**
- Modify: `prototype/parts/areas/plan-screens.html`, `prototype/parts/areas/plan-sheets.html`, `renderBudgets`, `whatIf`, the boot line, `HEALTH`, `CANDIDATES` in `prototype/parts/7-js.html`
- Create: `prototype/lanes/plan.json`

**Interfaces:**
- Produces: the Plan hub (`plan`, `plan-empty`) with the area header and `data-fab="1"`; Health and Shared as Plan frames (`data-tab="plan"`); no `plan-whatif`, no `sh-nibud`.

- [ ] **Step 1: Failing audit**

Run: `node tools/clarity/audit.mjs names --lane plan --lang en; node tools/clarity/audit.mjs structure | grep -E "^(plan|insights-health|sharing-split)"`
Expected: both fail.

- [ ] **Step 2: The hub.** `plan` and `plan-empty` get the area header (title `Plan`) and `data-fab="1"`. The hub body becomes (after C0 there is no "To confirm" block; remove it if it is still there):

```html
<button class="btn secondary afford" onclick="openSheet('sh-check')" data-component="Button/Afford"><svg class="i"><use href="#i-scale"/></svg>Can I afford it?</button>
<div class="section-header"><span class="t-section">Your plan</span></div>
<div class="list card" data-component="ListRow">
  <button class="row" onclick="go('plan-income')">… Income … (unchanged)</button>
  <button class="row" onclick="go('plan-fixed')">… Fixed costs … (unchanged)</button>
  <button class="row" onclick="go('plan-provisions')">… Yearly fixed costs …</button>
  <button class="row" onclick="go('plan-goals')">… Savings …</button>
  <button class="row" onclick="go('plan-budgets')">… Budgets … (unchanged)</button>
  <button class="row" onclick="go('plan-wishlist')">… Wishes …</button>
  <button class="row" onclick="go('plan-liabilities')">… Outstanding … (unchanged)</button>
  <button class="row" onclick="go('sharing-split')"><span class="tile" style="--c:var(--cat-vers)"><svg class="i"><use href="#i-users"/></svg></span><div class="main"><div class="l1"><span class="name">Shared</span></div></div><span class="val">You owe Sara € 42</span><svg class="i chev"><use href="#i-chev-r"/></svg></button>
  <button class="row" onclick="go('insights-health')"><span class="tile" style="--c:var(--cat-inkomen)"><svg class="i"><use href="#i-heart"/></svg></span><div class="main"><div class="l1"><span class="name">Health</span></div></div><span class="val">Savings rate 6 %</span><svg class="i chev"><use href="#i-chev-r"/></svg></button>
</div>
```
Keep each existing row's tile, icon and value text; only the names in the `<span class="name">` change (`Provisions &amp; calendar` becomes `Yearly fixed costs`, `Savings goals` becomes `Savings`, `Wishlist` becomes `Wishes`) and the `Contracts` row is already gone (C1). The `plan-empty` frame's import link becomes `Add a source`, `go('settings-sources')`.

- [ ] **Step 3: Remove What-if.** Delete the `s-plan-whatif` section from `plan-screens.html`; in `7-js.html` delete `function whatIf()` (the block under `/* ===== What-if ===== */`), the `whatIf();` call in the boot line (`renderToday(); renderTx(); … whatIf();`) and any `oninput="whatIf()"` is gone with the section. The Budgets frame's "What if" button is deleted.

- [ ] **Step 4: Budgets and Nibud (R13).** In `plan-budgets`: the column header `Nibud` becomes `Typical`; the link that opens `sh-nibud` is deleted (the `Nibud € N` meta line under a budget row becomes `Typical € N`); delete the `sh-nibud` block from `plan-sheets.html`; `sh-budget`'s "Nibud € 420" line becomes `Typical € 420`. `plan-proposal` keeps the word Nibud (it is the allowed place) and its title becomes `Budget suggestion`.

- [ ] **Step 5: Re-home frames.** `insights-health`, `insights-health-nopayday`, `insights-health-empty`: `data-tab="plan"`, header `sub` with back label `Plan` (`go('plan')`). `sharing-split` and its four states: `data-tab="plan"`, title `Shared`, back label `Plan`; the words `Split`, `portion` follow the names table (`Your share`). `plan-provisions` title `Yearly fixed costs`, `plan-goals` `Savings`, `plan-wishlist` `Wishes`, `plan-liabilities` `Outstanding` (remove "Pay later" wording from its intro, say "what you still owe").

- [ ] **Step 6: Sheets and names.** In `plan-sheets.html` and the JS tables (`BUDGETS`, `CANDIDATES`, `HEALTH`): `Provision` becomes `Yearly fixed cost`, `Candidate` becomes `Fixed cost`, `Liability` becomes `Outstanding`, `Wishlist` becomes `Wishes`, `Group` becomes `Household`, `portion` becomes `Your share`. Run the audit and fix the rest; the allowed `contract` frames are in `names-allow.json`. `prototype/lanes/plan.json`:

```json
{
  "nl": {
    "Yearly fixed costs": "Jaarlijkse vaste lasten", "Yearly fixed cost": "Jaarlijkse vaste last", "Savings": "Sparen", "Wishes": "Wensen",
    "Shared": "Gedeeld", "Health": "Gezondheid", "Typical": "Gebruikelijk", "Budget suggestion": "Budgetsuggestie",
    "Fixed cost": "Vaste last", "Outstanding": "Openstaand", "Wish": "Wens", "Your share": "Jouw deel", "Due": "Te betalen",
    "Savings rate 6 %": "Spaarquote 6 %", "You owe Sara € 42": "Je bent Sara € 42 schuldig"
  },
  "ar": {
    "Yearly fixed costs": "تكاليف ثابتة سنوية", "Yearly fixed cost": "تكلفة ثابتة سنوية", "Savings": "الادخار", "Wishes": "أمنيات",
    "Shared": "مشترك", "Health": "الصحة المالية", "Typical": "المعتاد", "Budget suggestion": "اقتراح الميزانية",
    "Fixed cost": "تكلفة ثابتة", "Outstanding": "المستحق", "Wish": "أمنية", "Your share": "حصتك", "Due": "مستحق الدفع",
    "Savings rate 6 %": "معدل الادخار 6 %", "You owe Sara € 42": "تدين لسارة بـ 42 €"
  },
  "rules": [],
  "renames": { "Provisions & calendar": "Yearly fixed costs", "Savings goals": "Savings", "Wishlist": "Wishes", "Provision": "Yearly fixed cost", "Candidate": "Fixed cost", "Liability": "Outstanding", "Nibud": "Typical" }
}
```
(Keep an existing translation when the table row already has it; the merge prints the overrides for the orchestrator.)

- [ ] **Step 7: Build and re-run**

Run: `python prototype/build.py && node tools/clarity/audit.mjs names --lane plan --lang en && node tools/clarity/audit.mjs structure | grep -E "^(plan|insights-health|sharing-split)"; echo done`
Expected: `names: clean` and nothing before `done`. Open the page and press every Plan row: each opens its frame, no console error.

- [ ] **Step 8: Commit**

```bash
git add prototype/parts/areas/plan-screens.html prototype/parts/areas/plan-sheets.html prototype/parts/7-js.html prototype/lanes/plan.json
git commit -m "Clarity C2: Plan lane (hub, Shared, Health, no What-if, no Nibud profile, names)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Agenda and assistant lane

Lane D. Same start as Task 5.

**Files:**
- Modify: `prototype/parts/areas/agenda-screens.html`, `agenda-sheets.html`, `assist-screens.html`, `assist-sheets.html`, the to-do helpers and `inboxTab` in `prototype/parts/7b-extra-js.html`
- Create: `prototype/lanes/agenda.json`

**Interfaces:**
- Produces: frames `agenda`, `agenda-empty`, `agenda-shared` (R from `todo*`), the Inbox with the four filters, the Assistant frames, no `review`.

- [ ] **Step 1: Failing audit**

Run: `node tools/clarity/audit.mjs names --lane agenda --lang en; node tools/clarity/audit.mjs names --lane assist --lang en; node tools/clarity/audit.mjs structure | grep -E "^(agenda|todo|inbox|chat|scan|review)"`
Expected: fails; `structure` lists `todo…: data-tab "today"…` and the missing `agenda` ids.

- [ ] **Step 2: Agenda frames.** In `agenda-screens.html` rename `s-todo` to `s-agenda`, `s-todo-empty` to `s-agenda-empty`, `s-todo-shared` to `s-agenda-shared` (id, `data-component="Screen/Agenda…"`), `data-tab="agenda"`, `data-fab="1"`, the area header (title `Agenda`). Content stays (the groups, Done list, the add field): titles `To do` become `Agenda`; the empty text becomes `Nothing on the agenda`; the empty frame's button text keeps opening `go('settings-ai')` but says `Turn on the mail check, in Settings → Assistant`. Every `go('todo')` anywhere in `prototype/parts/**` becomes `go('agenda')` (`grep -rn "go('todo" prototype/parts`), and `toggleTodoDone` keeps its name (a helper).

- [ ] **Step 3: Inbox filters (R16).** In the `inbox` frame replace the two chips `Alerts | E-mail` by

```html
<div class="chips" id="inbox-chips" style="margin-top:12px"><button class="chip filter" data-k="all" aria-pressed="true" onclick="inboxFilter('all')">All</button><button class="chip filter" data-k="payments" aria-pressed="false" onclick="inboxFilter('payments')">Payments</button><button class="chip filter" data-k="recorded" aria-pressed="false" onclick="inboxFilter('recorded')">Recorded</button><button class="chip filter" data-k="questions" aria-pressed="false" onclick="inboxFilter('questions')">Questions</button></div>
```
Delete the whole `<div id="inbox-mail" hidden>…</div>` pane (Lane F copies it from the base commit into `settings-mail`; read it first with `git show clarity-c2-base:prototype/parts/areas/assist-screens.html`), and unwrap `<div id="inbox-alerts">` (keep its rows). Give every alert row `data-kind="payments"`, `"recorded"` or `"questions"` by R16 (a row with answer buttons is `questions`; a row about money due, paid, missing or a savings or income miss is `payments`; the rest is `recorded`). In `7b-extra-js.html` replace `inboxTab` with

```js
function inboxFilter(k){ $$('#inbox-chips .chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.k === k)); $$('#s-inbox [data-kind]').forEach(r => { r.hidden = k !== 'all' && r.dataset.kind !== k; }); }
```
`inbox-empty` shows the same chips. Alert row titles that say `Candidate`, `To confirm`, `purchase` follow the table; the English notification `Sneakers € 80 — beslis nu` becomes `Sneakers € 80 — decide now` (R15).

- [ ] **Step 4: Assistant frames.** `inbox`, `inbox-empty`, `chat`, `chat-empty`, `chat-live`: the back label (it said `Today`) becomes `Back` (they open from any area); `chat`, `chat-empty`, `chat-live`: titles say `Assistant`; the suggestions that say "Chat" or "Wishlist" follow the table; `dlg-chat-confirm` reads `Add to your wishes?` and "The Assistant only changes something if you allow it." `scan-camera`, `scan-processing`, `scan-failed`: names only. Delete the `s-review` section and its `go('review')` links (`grep -rn "go('review')" prototype/parts`), and `NOTES.review`.

- [ ] **Step 5: Names and dictionary.** Run the audit, fix the rest, then `prototype/lanes/agenda.json`:

```json
{
  "nl": {
    "Agenda": "Agenda", "Nothing on the agenda": "Niets op de agenda", "Turn on the mail check, in Settings → Assistant": "Zet de mailcontrole aan, in Instellingen → Assistent",
    "Payments": "Betalingen", "Recorded": "Vastgelegd", "Questions": "Vragen", "Add to your wishes?": "Toevoegen aan je wensen?",
    "The Assistant only changes something if you allow it.": "De assistent past alleen iets aan als je dat toestaat.",
    "Sneakers € 80 — decide now": "Sneakers € 80 — beslis nu"
  },
  "ar": {
    "Agenda": "الأجندة", "Nothing on the agenda": "لا شيء في الأجندة", "Turn on the mail check, in Settings → Assistant": "فعّل فحص البريد من الإعدادات ← المساعد",
    "Payments": "مدفوعات", "Recorded": "مسجّل", "Questions": "أسئلة", "Add to your wishes?": "هل تضيفه إلى أمنياتك؟",
    "The Assistant only changes something if you allow it.": "لا يغيّر المساعد شيئاً إلا إذا سمحت له.",
    "Sneakers € 80 — decide now": "حذاء رياضي 80 € — قرّر الآن"
  },
  "rules": [],
  "renames": { "To do": "Agenda", "Chat": "Assistant", "Alerts": "All", "To confirm": "Questions", "Sneakers € 80 — beslis nu": "Sneakers € 80 — decide now" }
}
```

- [ ] **Step 6: Build and re-run**

Run: `python prototype/build.py && node tools/clarity/audit.mjs names --lane agenda --lang en && node tools/clarity/audit.mjs names --lane assist --lang en && node tools/clarity/audit.mjs structure | grep -E "^(agenda|todo|inbox|chat|scan|review)"; echo done`
Expected: two `names: clean`, nothing before `done`. In the browser press each Inbox chip: rows hide and show, no console error.

- [ ] **Step 7: Commit**

```bash
git add prototype/parts/areas/agenda-screens.html prototype/parts/areas/agenda-sheets.html prototype/parts/areas/assist-screens.html prototype/parts/areas/assist-sheets.html prototype/parts/7b-extra-js.html prototype/lanes/agenda.json
git commit -m "Clarity C2: Agenda frames, Inbox filters, Assistant names, Weekly review removed" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Shopping lane

Lane E. Same start as Task 5.

**Files:**
- Modify: `prototype/parts/areas/shopping-screens.html`, `shopping-sheets.html`, `STORES`, `SUBCATS`, `PRODUCTS`, `SRC_LABEL` in `prototype/parts/7b-extra-js.html`
- Create: `prototype/lanes/shopping.json`

**Interfaces:**
- Produces: the Shopping hub (`shopping`, `shopping-empty`, R from `lists*`), Shopping-owned Shops and Products frames.

- [ ] **Step 1: Failing audit**

Run: `node tools/clarity/audit.mjs names --lane shopping --lang en; node tools/clarity/audit.mjs structure | grep -E "^(shopping|lists|list-detail|stores|store-detail|insights-(groceries|subcategory|product))"`
Expected: fails.

- [ ] **Step 2: The hub (R19).** Rename `s-lists` to `s-shopping` and `s-lists-empty` to `s-shopping-empty` (ids, components, every `go('lists')` and `go('lists-empty')` in `prototype/parts/**`). Give both the area header (title `Shopping`), no `data-fab`, `data-tab="shopping"`. Above the lists add the row

```html
<button class="add-field" onclick="openSheet('sh-add-item')" data-component="AddField"><svg class="i"><use href="#i-plus"/></svg>Add an item</button>
```
(only on `shopping`; use the add-field markup the `list-detail` frame already uses, copy it). Below the lists block, on both frames, add the two-row card:

```html
<div class="section-header"><span class="t-section">Browse</span></div>
<div class="list card" data-component="ListRow">
  <button class="row" onclick="go('insights-groceries')"><span class="tile" style="--c:var(--cat-boodschappen)"><svg class="i"><use href="#i-cart"/></svg></span><div class="main"><div class="l1"><span class="name">Products</span></div></div><span class="val">Cheapest shop for each</span><svg class="i chev"><use href="#i-chev-r"/></svg></button>
  <button class="row" onclick="go('stores')"><span class="tile" style="--c:var(--color-brand)"><svg class="i"><use href="#i-store"/></svg></span><div class="main"><div class="l1"><span class="name">Shops</span></div></div><span class="val">12 shops</span><svg class="i chev"><use href="#i-chev-r"/></svg></button>
</div>
```
Titles inside the Shopping lists text that say `Shopping list` become `Shopping`; "rhythm" wording (Day, Week, Month repeats) says `Repeats`, NL `Herhaalt`, AR `يتكرر`.

- [ ] **Step 3: Re-home.** `list-detail*`, `stores`, `stores-empty`, `store-detail`, `store-detail-shared`, `insights-groceries`, `insights-subcategory`, `insights-product`: `data-tab="shopping"`; back labels `Shopping` (the product screens' back goes to `go('shopping')`); the groceries title becomes `Products`; `Movers` links become `Rising`.

- [ ] **Step 4: Names and dictionary.** `Store(s)` becomes `Shop(s)`, `Purchases` in the Shop detail becomes `Receipts` (a shop's receipts list) or `Transactions` by what the rows are, `Group` becomes `Household`. Run the audit and fix the rest. `prototype/lanes/shopping.json`:

```json
{
  "nl": { "Shopping": "Winkelen", "Add an item": "Product toevoegen", "Browse": "Bladeren", "Products": "Producten", "Shops": "Winkels", "Cheapest shop for each": "Goedkoopste winkel per product", "12 shops": "12 winkels", "Repeats": "Herhaalt", "Product": "Product", "Shop": "Winkel" },
  "ar": { "Shopping": "التسوق", "Add an item": "أضف منتجاً", "Browse": "تصفّح", "Products": "المنتجات", "Shops": "المتاجر", "Cheapest shop for each": "أرخص متجر لكل منتج", "12 shops": "12 متجراً", "Repeats": "يتكرر", "Product": "منتج", "Shop": "متجر" },
  "rules": [],
  "renames": { "Shopping list": "Shopping", "Groceries": "Products", "Store": "Shop", "Stores": "Shops" }
}
```
(`Groceries` stays as the spending category name where the Money frames use it; the rename applies to the Shopping area's page title only.)

- [ ] **Step 5: Build and re-run**

Run: `python prototype/build.py && node tools/clarity/audit.mjs names --lane shopping --lang en && node tools/clarity/audit.mjs structure | grep -E "^(shopping|lists|list-detail|stores|store-detail|insights-(groceries|subcategory|product))"; echo done`
Expected: `names: clean`, nothing before `done`.

- [ ] **Step 6: Commit**

```bash
git add prototype/parts/areas/shopping-screens.html prototype/parts/areas/shopping-sheets.html prototype/parts/7b-extra-js.html prototype/lanes/shopping.json
git commit -m "Clarity C2: Shopping lane (hub with Products and Shops, area re-homing, names)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Settings lane

Lane F. Same start as Task 5.

**Files:**
- Modify: `prototype/parts/areas/settings-screens.html`, `settings-sheets.html`, the settings helpers in `prototype/parts/7-js.html` and `7b-extra-js.html` (`IMPORT_BANKS`, `openReset`, `senderTab`)
- Create: `prototype/lanes/settings.json`

**Interfaces:**
- Produces: the eight-row Settings hub, the Sources frame `settings-sources`, the renamed senders frame `settings-mail-senders`, no Server and no Telegram.

- [ ] **Step 1: Failing audit**

Run: `node tools/clarity/audit.mjs names --lane settings --lang en; node tools/clarity/audit.mjs structure | grep -E "^(settings|sharing|bank-callback|startup)"`
Expected: fails (`settings-sources: listed in SCREENS but no frame`, `settings-mail-senders: …`).

- [ ] **Step 2: The hub.** In the `settings` frame replace the 14 rows by the eight (R17, R18), keeping each row's tile and value styling:

| Row | `onclick` | Tile icon | Value |
|---|---|---|---|
| Sources | `go('settings-sources')` | `i-cloud`, `--color-brand` | `4 connected` |
| Assistant | `go('settings-ai')` | `i-zap`, `--cat-kleding` | `DeepSeek` |
| Household | `go('settings-sharing')` | `i-users`, `--cat-vers` | `2 members` |
| Notifications | `go('settings-notifications')` | `i-bell`, `--cat-potjes` | `quiet 22:00–07:00` |
| Backup | `go('settings-backup')` | `i-shield`, `--cat-inkomen` | `last: today 14:02` |
| Language | `go('settings-language')` | `i-globe`, `--cat-vervoer` | `English, light` |
| About | `go('settings-about')` | `i-kompas`, `--color-brand` | `Kompas 0.1` |
| Diagnostics | `go('settings-diagnostics')` | `i-activity`, `--cat-overig` | (empty) |

The back label says `Back`. `settings-backup` gets, as its last block, the Reset row: `<div class="list card" style="margin-top:24px"><button class="row" onclick="go('settings-reset')"><span class="tile" style="--c:var(--cat-overig)"><svg class="i"><use href="#i-trash"/></svg></span><div class="main"><div class="l1"><span class="name">Reset data</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button></div>`.

- [ ] **Step 3: The Sources frame.** Add after `settings`:

```html
      <!-- ================= SETTINGS: SOURCES ================= -->
      <section class="screen" id="s-settings-sources" data-tab="today" data-component="Screen/SettingsSources">
        <div class="header sub"><button class="back" onclick="back()"><svg class="i"><use href="#i-chev-l"/></svg>Settings</button></div>
        <div class="scroll">
          <div class="t-title" style="margin-top:4px">Sources</div>
          <div class="t-meta ink-2">Everything Kompas reads for you. Each one records at once.</div>
          <div class="list card" style="margin-top:16px" data-component="ListRow">
            <button class="row two" onclick="go('settings-banks')"><span class="tile" style="--c:var(--color-brand)"><svg class="i"><use href="#i-bank"/></svg></span><div class="main"><div class="l1"><span class="name">Bank</span><span class="chip fine sm">connected</span></div><div class="l2">Updated yesterday · 142 transactions</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            <button class="row two" onclick="go('settings-import')"><span class="tile" style="--c:var(--cat-wonen)"><svg class="i"><use href="#i-upload"/></svg></span><div class="main"><div class="l1"><span class="name">Statement import</span></div><div class="l2">Last file 12 Sep · 421 transactions</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            <button class="row two" onclick="go('settings-receipts')"><span class="tile" style="--c:var(--cat-uiteten)"><svg class="i"><use href="#i-receipt"/></svg></span><div class="main"><div class="l1"><span class="name">Shop apps</span><span class="chip fine sm">connected</span></div><div class="l2">Lidl, AH · 38 receipts this period</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            <button class="row two" onclick="go('settings-mail')"><span class="tile" style="--c:var(--cat-openstaand)"><svg class="i"><use href="#i-inbox"/></svg></span><div class="main"><div class="l1"><span class="name">E-mail</span><span class="chip fine sm">connected</span></div><div class="l2">Gmail · 12 senders · 4 receipts this period</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            <button class="row two" onclick="go('scan-camera')"><span class="tile" style="--c:var(--cat-vers)"><svg class="i"><use href="#i-camera"/></svg></span><div class="main"><div class="l1"><span class="name">Scan</span></div><div class="l2">3 receipts this period</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
          </div>
          <div class="section-header"><span class="t-section">Not placed yet</span></div>
          <div class="list card" data-component="ListRow">
            <button class="row two" onclick="go('transactions');toggleReviewFilter(true)"><span class="tile" style="--c:var(--cat-overig)"><svg class="i"><use href="#i-tag"/></svg></span><div class="main"><div class="l1"><span class="name">No category yet</span></div><div class="l2">4 transactions</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
          </div>
        </div>
      </section>
```
(The "Not linked yet" row for receipts joins this list in C5, together with the receipts list it opens.)

- [ ] **Step 4: Children and removals.** Titles and back labels: `settings-banks` back `Sources`; `settings-import` title `Statement import`, back `Sources`; `settings-receipts` title `Shop apps`, back `Sources`; `settings-mail` back `Sources` and gains the sender block moved from the Inbox (the status chips `Active · 12`, `Proposed · 2`, `Blocked`, and the `senders-active-list` and `senders-blocked-list` cards; take the exact markup from the Inbox frame at the base commit, `git show clarity-c2-base:prototype/parts/areas/assist-screens.html`, between the comment `Oct 2026 (owner): mail content lives here` and the end of `<div id="inbox-mail" hidden>`, drop its `hidden` and the wrapper), with `Proposed · 2` opening `go('settings-mail-senders')`; `settings-ai` becomes `Assistant`: the section `Fast sorting (TypeSafe Jev)` is `Sorting` ("Sorts your transactions and receipts") and `Smart assistant (your AI model)` is `Answers` ("Answers your questions in the Assistant"); `settings-sharing*` title `Household`, `sharing-*` frames say `Household` and `Your share`; `settings-language` title `Language`; `settings-diagnostics` "Copy cycle figures" becomes `Copy period figures`. Rename `s-plan-confirm-mail` to `s-settings-mail-senders` (id, `data-component="Screen/SettingsMailSenders"`, `data-tab="today"`, back label `E-mail` opening `go('settings-mail')`, and every `go('plan-confirm-mail')` in `prototype/parts/**`). Delete the sections `s-settings-server` and `s-settings-telegram`, their rows, and `SCREENS`-independent leftovers (`grep -rn "settings-server\|settings-telegram" prototype/parts`).

- [ ] **Step 5: Names and dictionary.** Run the audit and fix the rest (`Receipts` rows in settings become `Shop apps`; `Sharing` becomes `Household`; "CAMT" on the hub is gone; the import steps keep CAMT/MT940 where `names-allow.json` permits). `prototype/lanes/settings.json`:

```json
{
  "nl": {
    "Sources": "Bronnen", "Everything Kompas reads for you. Each one records at once.": "Alles wat Kompas voor je leest. Elke bron legt direct vast.",
    "Statement import": "Afschrift importeren", "Shop apps": "Winkel-apps", "Household": "Huishouden", "Language": "Taal", "Assistant": "Assistent",
    "Not placed yet": "Nog niet geplaatst", "No category yet": "Nog geen categorie", "not set up": "niet ingesteld", "4 connected": "4 verbonden",
    "Updated yesterday · 142 transactions": "Bijgewerkt gisteren · 142 transacties", "Last file 12 Sep · 421 transactions": "Laatste bestand 12 sep · 421 transacties", "Lidl, AH · 38 receipts this period": "Lidl, AH · 38 bonnen deze periode", "Gmail · 12 senders · 4 receipts this period": "Gmail · 12 afzenders · 4 bonnen deze periode", "3 receipts this period": "3 bonnen deze periode", "4 transactions": "4 transacties", "connected": "verbonden", "Sorting": "Sorteren", "Answers": "Antwoorden", "Sorts your transactions and receipts": "Sorteert je transacties en bonnen",
    "Answers your questions in the Assistant": "Beantwoordt je vragen in de assistent", "Copy period figures": "Periodecijfers kopiëren", "Back": "Terug"
  },
  "ar": {
    "Sources": "المصادر", "Everything Kompas reads for you. Each one records at once.": "كل ما يقرأه كومباس لك. كل مصدر يسجّل فوراً.",
    "Statement import": "استيراد كشف الحساب", "Shop apps": "تطبيقات المتاجر", "Household": "الأسرة", "Language": "اللغة", "Assistant": "المساعد",
    "Not placed yet": "لم يُصنَّف بعد", "No category yet": "بلا فئة بعد", "not set up": "غير مُعدّ", "4 connected": "4 متصلة",
    "Updated yesterday · 142 transactions": "حُدّث أمس · 142 معاملة", "Last file 12 Sep · 421 transactions": "آخر ملف 12 سبتمبر · 421 معاملة", "Lidl, AH · 38 receipts this period": "Lidl وAH · 38 إيصالاً في هذه الفترة", "Gmail · 12 senders · 4 receipts this period": "Gmail · 12 مرسلاً · 4 إيصالات في هذه الفترة", "3 receipts this period": "3 إيصالات في هذه الفترة", "4 transactions": "4 معاملات", "connected": "متصل", "Sorting": "الفرز", "Answers": "الإجابات", "Sorts your transactions and receipts": "يفرز معاملاتك وإيصالاتك",
    "Answers your questions in the Assistant": "يجيب عن أسئلتك في المساعد", "Copy period figures": "نسخ أرقام الفترة", "Back": "رجوع"
  },
  "rules": [
    { "nl": "[/^(\d+) connected$/, '$1 verbonden']", "ar": "[/^(\d+) connected$/, '$1 متصلة']" },
    { "nl": "[/^(\d+) transactions$/, '$1 transacties']", "ar": "[/^(\d+) transactions$/, '$1 معاملات']" },
    { "nl": "[/^(\d+) receipts this period$/, '$1 bonnen deze periode']", "ar": "[/^(\d+) receipts this period$/, '$1 إيصالات في هذه الفترة']" }
  ],
  "renames": { "Receipts": "Shop apps", "Import": "Statement import", "Sharing": "Household", "Language & theme": "Language", "AI": "Assistant", "Fast sorting (TypeSafe Jev)": "Sorting", "Smart assistant (your AI model)": "Answers", "Copy cycle figures": "Copy period figures" }
}
```

- [ ] **Step 6: Build and re-run**

Run: `python prototype/build.py && node tools/clarity/audit.mjs names --lane settings --lang en && node tools/clarity/audit.mjs structure | grep -E "^(settings|sharing|bank-callback|startup)"; echo done`
Expected: `names: clean`, nothing before `done`. Press every Settings row and every Sources row in the browser.

- [ ] **Step 7: Commit**

```bash
git add prototype/parts/areas/settings-screens.html prototype/parts/areas/settings-sheets.html prototype/parts/7-js.html prototype/parts/7b-extra-js.html prototype/lanes/settings.json
git commit -m "Clarity C2: Settings lane (eight rows, Sources, senders moved from the Inbox, no Server or Telegram, names)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10b: Shell lane, the side menu as unique links

**Owner, 10 Oct 2026** (reverses spec decision 2 for the menu only; spec section 1, Side menu): "for the side navbar i think we still need it but as planned be the unique links and not collapsed". The owner chose "only links not elsewhere": the menu holds only destinations that the tab bar and the header do not reach, each once, in groups that are plain headings and always open.

Lane S2. After Tasks 5 to 10 (it links `settings-sources` from Task 10 and the Shopping Products/Shops frames from Task 9, and it puts its button into the headers those lanes wrote).

**Files:**
- Modify: `prototype/parts/areas/shell-sheets.html` (`sh-menu`), every area-root frame's `.header.area` (the 13 ROOTS in the area files: one button each), `prototype/parts/1-head.html` (drawer CSS), `prototype/parts/7-js.html` (`openSheet` calls `markMenu`), `prototype/parts/7b-extra-js.html` (`markMenu`), `prototype/parts/11-figma-export.html` (a `Menu` entry), `tools/clarity/audit.mjs` (structure), `tools/clarity/__tests__/audit.test.mjs` if it pins the old rule, `prototype/lanes/shell.json`
- Keep: `"sh-menu"` in `tools/clarity/lane-map.json` and its `routes.json` entry (the Task 11 prune of both is cancelled)

**Interfaces:**
- Produces: `sh-menu` with exactly these rows, in this order (`data-screen` = the frame `go()` opens):

| Group | Row label | `data-screen` | icon |
|---|---|---|---|
| Money | Transactions | `transactions` | `i-tx` |
| Money | Leaks | `insights-leaks` | `i-drop` |
| Money | Rising | `insights-movers` | `i-trend` |
| Money | Compare | `insights-compare` | `i-compare` |
| Plan | Income | `plan-income` | `i-cash` |
| Plan | Fixed costs | `plan-fixed` | `i-bank` |
| Plan | Outstanding | `plan-liabilities` | `i-coins` |
| Plan | Budgets | `plan-budgets` | `i-scale` |
| Plan | Savings | `plan-goals` | `i-star` |
| Plan | Shared | `sharing-split` | `i-users` |
| Plan | Wishes | `plan-wishlist` | `i-bookmark` |
| Shopping | Products | `insights-groceries` | `i-cart` |
| Shopping | Shops | `stores` | `i-store` |
| Settings | Sources | `settings-sources` | `i-bank` |
| Settings | Household | `settings-sharing` | `i-users` |

  Leaks, Rising and Compare stand in for "What changed" until C5 builds the one `money-changed` page; C5 then replaces the three rows with one row `What changed` → `money-changed`. No row for an area root, the Inbox, the Assistant or the Settings hub (they are on the tab bar and the header). If a lane renamed a frame's title, the row label equals that title.

- [ ] **Step 1: The audit rule first.** In `tools/clarity/audit.mjs` `structure()`: an area root's header must hold `.icon-btn.menu[aria-label="Menu"]` whose `onclick` opens `sh-menu`, placed before the profile button; a frame that is not an area root must not have it; `.brandbar` stays banned everywhere. Replace `if (document.querySelector('#sh-menu')) p.push('sh-menu still exists');` with: `#sh-menu` exists; its `.drawer-row[data-screen]` values equal the table above in order; it has no `[aria-expanded]`, no `.chev`, no `[hidden]` group and no row whose `data-screen` is in `TABS` or is `inbox`, `chat` or `settings`; every `data-screen` names a frame that exists. Run `node tools/clarity/audit.mjs structure | grep -E "menu|sh-menu"` and see it fail.

- [ ] **Step 2: The sheet.** In `areas/shell-sheets.html` add `sh-menu` back after `sh-plus-plan`, from `git show 59e0d85:prototype/parts/5b-extra-sheets.html` (the `<div class="sheet drawer" id="sh-menu" …>` block) with these changes: groups are `<div class="drawer-group"><div class="drawer-group-title" role="heading" aria-level="2"><span class="lbl">Money</span></div><div class="drawer-group-rows">…</div></div>` (no button, no chevron, no badge, never `hidden`); the rows are the table above, each `<button class="drawer-row" data-screen="<id>" onclick="closeSheet();go('<id>')"><svg class="i"><use href="#<icon>"/></svg><span class="lbl"><label></span></button>`; no footer Settings row; keep the `drawer-head` (mark and wordmark).

- [ ] **Step 3: The CSS.** Restore the drawer rules from `git show 59e0d85:prototype/parts/1-head.html` (the block after `/* Side navigation (sh-menu)` up to `.drawer .drawer-foot`) minus every rule for the chevron, `[aria-expanded]` and the group badge; the group title is plain text (no hover, no pointer).

- [ ] **Step 4: The button.** In every area root's `.header.area` put `<button class="icon-btn menu" aria-label="Menu" onclick="openSheet('sh-menu')"><svg class="i"><use href="#i-menu"/></svg></button>` first, before the profile button. Check the 360 px Arabic header still fits (the title ellipsises, the buttons keep 48 px targets).

- [ ] **Step 5: The current row.** `7b-extra-js.html`: `function markMenu(){ const cur = document.querySelector('#phone .screen.on')?.id.slice(2); document.querySelectorAll('#sh-menu .drawer-row').forEach(b => b.dataset.screen === cur ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')); }`; `7-js.html` `openSheet`: `if(id==='sh-menu') markMenu();`. No `toggleDrawerGroup`, no `setDrawerGroup`.

- [ ] **Step 6: Figma and dictionary.** `11-figma-export.html`: add `['Menu', '#sh-menu', {}]` next to the other sheets (opened in the prep the way `sh-plus` is). `prototype/lanes/shell.json`: NL/AR for `Menu`, the four group titles and every row label no other lane already translates (`audit.mjs names --lane shell --lang nl|ar` lists the gaps).

- [ ] **Step 7: Build and check**

Run: `python prototype/build.py && node tools/clarity/audit.mjs structure && node tools/clarity/audit.mjs names --lane shell --lang en && node --test tools/clarity/__tests__/*.test.mjs`
Expected: `structure: clean`, `names: clean`, tests pass. In Chromium open the menu from each of the 13 area roots in EN and AR (it slides from the start edge, from the right in AR), press every row, and check the current screen's row is marked.

- [ ] **Step 8: Commit**

```bash
git add prototype/parts tools/clarity prototype/lanes/shell.json prototype/kompas.html prototype/figma-plugin/ui.html
git commit -m "Clarity C2: the side menu back as unique links, groups always open"
```

---

### Task 11: Integrate: dictionaries, regenerate, references

Lane I. After Tasks 2 to 10 and 10b are merged on `clarity-c23` (the orchestrator merges the lane branches in the order 2, 3, 4, then 5 to 10, resolving same-line conflicts in the shared JS files).

**Files:**
- Modify: `prototype/parts/10-extra-i18n.html`, `tools/design-sync/tests/routes.json`, generated `design/**`, `theme/**`, `i18n/**`, `src/components/icons.gen.ts`, `prototype/kompas.html`, `prototype/figma-plugin/ui.html`
- Create: `tools/clarity/renames.json` (by the script)
- Delete: `prototype/lanes/*.json` after the merge

**Interfaces:**
- Produces: the three languages complete for every string; `tools/clarity/renames.json` (`{"<old EN>": "<new EN>"}`, read by C3); `design/screens.json` listing the final frames; `design/reference/{en,nl,ar}/<id>.png` for every frame.

- [ ] **Step 1: Merge the dictionaries and read every override**

```bash
node tools/clarity/merge-lane-i18n.mjs
```
Expected: `merged 7 lanes: …` then either `no overrides` or an `OVERRIDES` list. For each override: open the English key in the prototype (`grep -rn "'<key>'" prototype/parts`) and confirm every frame that shows it wants the new Dutch or Arabic; if two meanings share one key, split them with `'<key>@2'` in the lane JSON and re-run from a clean `git checkout prototype/parts/10-extra-i18n.html`. Then `git rm prototype/lanes/*.json` is NOT yet run (a re-merge needs them); do it after Step 6.

- [ ] **Step 2: Build, extract, regenerate**

```bash
python prototype/build.py
node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs && node tools/design-sync/gen-icons.mjs
node tools/design-sync/gen-strings.mjs --check
```
Expected: `strings are in sync` and exit 0. If it prints `N strings have no Dutch or no Arabic entry yet: <list>`, add each to the owning lane's JSON and repeat Steps 1 to 2 from a clean dictionary file.

- [ ] **Step 3: The three audits for all frames in all languages**

```bash
node tools/clarity/audit.mjs names
node tools/clarity/audit.mjs structure
node tools/clarity/audit.mjs table
node tools/clarity/audit.mjs i18n
node --test tools/clarity/__tests__/
```
Expected: `names: clean`, `structure: clean`, `table: all 19 rows present`, `i18n: clean`, tests pass. Each finding goes to the lane that owns the frame (`lane-map.json`) as a concrete fix: file, frame id, the string, the table row it breaks.

- [ ] **Step 4: routes.json.** Frames that are new or renamed need entries, removed ones leave (the drift check requires the map to match `design/screens.json`). Run

```bash
node -e "
const fs=require('fs');const p='tools/design-sync/tests/routes.json';const r=JSON.parse(fs.readFileSync(p,'utf8'));
const known=new Set(require('./design/screens.json').screens.map(s=>s.id));
for(const id of Object.keys(r.screens)) if(!known.has(id)) delete r.screens[id];
const add={money:['/money','Money'],'agenda':['/agenda','Agenda'],'agenda-empty':['/agenda?state=empty','Agenda — empty'],'agenda-shared':['/agenda?state=shared','Agenda — shared'],shopping:['/shopping','Shopping'],'shopping-empty':['/shopping?state=empty','Shopping — empty'],'settings-sources':['/settings/sources','Sources'],'settings-mail-senders':['/settings/sources/email/senders','E-mail senders']};
for(const [id,[route,label]] of Object.entries(add)) if(known.has(id)&&!r.screens[id]) r.screens[id]={route,status:'planned',group:'Clarity',label};
for(const id of known) if(!r.screens[id]) console.log('MISSING',id);
fs.writeFileSync(p,JSON.stringify(r,null,2)+'\n');"
node -e "
const fs=require('fs');const p='tools/design-sync/tests/routes.json';const r=JSON.parse(fs.readFileSync(p,'utf8'));
const ids=new Set(require('./design/screens.json').sheets.map(s=>s.id));
for(const id of Object.keys(r.sheets)) if(!ids.has(id)) delete r.sheets[id];
for(const id of ['sh-plus','sh-plus-plan']) if(ids.has(id)&&!r.sheets[id]) r.sheets[id]={route:'/?sheet='+id,status:'planned',label:id};
for(const id of ids) if(!r.sheets[id]) console.log('MISSING sheet',id);
fs.writeFileSync(p,JSON.stringify(r,null,2)+'\n');"
node tools/design-sync/check-drift.mjs
```
Expected: no `MISSING` line; check-drift prints `routes.json complete: N of N screens done, 8 planned` (the eight new or renamed ids are `planned`; C3 sets them `done`) and exits 0.

- [ ] **Step 5: Capture the references** (three languages, about 100 screens; a few minutes)

```bash
node tools/design-sync/capture-run.mjs
```
Expected: `screenshots: NNN, screens: NNN` and files under `design/reference/{en,nl,ar}/`. Look at six PNGs by eye: `en/today.png` (profile at start, title, bell, sparkle, one afford button), `ar/today.png` (mirrored, + button at the left), `en/money.png`, `en/plan.png`, `en/settings.png` (eight rows), `en/sh-plus.png` (six rows). Delete any reference PNG whose id is no longer in `design/screens.json`: `node -e "const k=new Set(require('./design/screens.json').screens.map(s=>s.id));const fs=require('fs');for(const l of ['en','nl','ar'])for(const f of fs.readdirSync('design/reference/'+l))if(f.endsWith('.png')&&!k.has(f.slice(0,-4))&&!/^(sh|dlg)-/.test(f))fs.unlinkSync('design/reference/'+l+'/'+f)"`.

- [ ] **Step 6: Clean up and commit**

```bash
git rm -q prototype/lanes/*.json
git add -A prototype design theme i18n src/components/icons.gen.ts tools/design-sync tools/clarity
git commit -m "Clarity C2: dictionaries merged, design exports and references regenerated for the five-area prototype" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Docs and the C2 gate

Lane I, last.

**Files:**
- Modify: `kompas-ui-spec.md` (the navigation, header and tab-bar sections), `tools/design-sync/README.md` (the part files), `AGENTS.md` section 4 step 2 (area files), `docs/superpowers/plans/README.md` (add the C2 line if the file lists plans)

- [ ] **Step 1: The UI spec.** Find the sections: `grep -n -i "side navigation\|drawer\|sh-menu\|BrandBar\|brand bar\|tab bar\|Quick action" kompas-ui-spec.md`. Replace the side navigation text with the side menu of unique links (Task 10b: the menu button, the groups always open, the row table), the area header (menu, profile, title, Inbox, Assistant), the five-tab bar, the + button and its two sheets, and Settings → Sources; replace the names in every section the audit lists. Write each as the rule it is, with the frame ids from the inventory above.

- [ ] **Step 2: The workflow docs.** In `AGENTS.md` section 4 step 2 and `tools/design-sync/README.md` replace "`prototype/parts/*.html`" examples that name `4d-shopping-sharing-screens.html` or `5b-extra-sheets.html` with the area files (`prototype/parts/areas/<area>-screens.html`, `<area>-sheets.html`) and add one line on `tools/clarity/audit.mjs`.

- [ ] **Step 3: Run the whole C2 gate**

```bash
python prototype/build.py
node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs --check && node tools/design-sync/check-drift.mjs
node tools/clarity/audit.mjs names && node tools/clarity/audit.mjs structure && node tools/clarity/audit.mjs table && node tools/clarity/audit.mjs i18n
node --test tools/clarity/__tests__/
git status --short | head
```
Expected: every command exits 0 (`strings are in sync`, drift ok with 8 planned, the four audits clean, tests pass) and `git status` is clean after the commit below. The Figma re-push (`prototype/figma-plugin/README.md`) is owner-gated: note "pending" in the PR description; it does not block.

- [ ] **Step 4: Commit**

```bash
git add kompas-ui-spec.md AGENTS.md tools/design-sync/README.md docs/superpowers/plans
git commit -m "Clarity C2: UI spec and workflow docs for the five-area prototype" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Self-review

- **Spec coverage.** Five areas and the tab bar (Tasks 3, 5 to 10); header with profile, Inbox and Assistant (Task 2 template, used by Tasks 5 to 9); the + button and its sheet with the six entries (Task 3); area hubs (Tasks 5 to 9, R5 and R6 state what each shows); Settings → Sources and the eight Settings rows (Task 10); the 19-row names table in EN/NL/AR on every string (Tasks 1, 4 to 11, audit `table` and `names`); the side menu removed (Task 3) and rebuilt as unique links on the owner's word of 10 Oct (Task 10b plus the audit rule); the removed screens' frames (Tasks 7, 8, 10). Deliberately later: Coming up, period picker, Due list, afford screen, partner balance, Receipts row (R5, owned by C4 to C8). The two named bugs (Reserveringen/Potjes, "beslis nu") are R15 and the Plan and Agenda lane JSON.
- **Placeholders.** None: every script and markup block is written out; the only open-ended step is "fix every audit finding", whose objective stop condition is the audit's exit code.
- **Type consistency.** `extractBlocks`, the four regex exports, `mergeLanes`, `matchBan`, the lane JSON shape and the frame ids (inventory) are used identically in Tasks 0, 1, 3 and 5 to 11; `lane-map.json` ids equal the inventory; `SCREENS` (Task 3) equals the inventory (the structure audit asserts it).
- **Review focus.** Items 1 to 6 are pinned by the `structure`, `names`, `table`, override report, `dom-hash` and page-error checks, as listed.
