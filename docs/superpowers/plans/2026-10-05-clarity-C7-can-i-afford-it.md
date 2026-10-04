# Clarity C7: Can I afford it? Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Can I afford it?" becomes a main feature: type what it is, how much and optionally when, and get yes, not yet or no with the sum shown, the date it fits and a saving plan. A shared purchase counts only your share. The saved "not yet" answers are the Wishes. The old What-if screen is folded into the Assistant. Entry points: Today, the + sheet, Plan and the Assistant.

**Architecture:** A pure engine `src/engine/afford.ts` (the answer, the saving plan, your share) and `src/engine/affordText.ts` (kind and date read from typed text) over the periods the Left to spend engine already produces. A service `src/services/afford/` loads the target period and three projected later periods (the cycle engine, C1/C6 terms), the buffer, the household split and a cheaper shop from cached prices. One sheet (`afford`) holds input and answer. `wishlist` gains `fits_on` and `kind`; the existing `wish_decide` alert is the "reminder when it fits". The Assistant's `check_purchase` tool is re-implemented on the engine, and `/plan/what-if` redirects to the Assistant with a prefilled question.

**Tech Stack:** Expo SDK 57 / React Native 0.86, expo-router, drizzle-orm + expo-sqlite, TanStack Query, zustand, Jest + better-sqlite3.

**Spec:** `docs/superpowers/specs/2026-10-05-clarity-design.md` section 6 (Can I afford it?), section 5 (Left to spend, Due list, Savings), section 1 (areas, + sheet), section 7 (your share). Depends on C6 (Left to spend with instalments, Savings goals) and, for the cheaper shop, only on cached prices that exist today.

## Rulings (the spec is silent or ambiguous; each is cheap to reverse)

- Ruling: the sum starts from the home figure Left to spend, which section 5 already makes net of fixed costs due, instalments due and set-aside. The spec's example subtracts "due before payday" again; under section 5 that would count it twice. So the sentence is `Left to spend € 480 − this € 120 = € 360 for 10 days` and the dues still to pay are a memo line `Includes € 150 still to pay before payday: Rent share, Klarna` — cost if wrong: one sentence composer (`affordDue`) and no engine change.
- Ruling: the answer rule is one constant, `KEEP_FRACTION = 0.5`, the threshold `purchaseCheck` already used for "tight". **Yes** when the purchase is at most half of that period's Left to spend (the other half stays for daily life); **Not yet** when it does not fit now but fits one of the next 3 periods (the answer carries the first such period's start, the payday, as the date it fits); **No** otherwise, with the reason `left_below_zero`, `buffer_low` (covering the deficit would take the buffer below one month of fixed costs) or `too_big` — cost if wrong: one constant.
- Ruling: later periods are projected by cloning the first loaded period's cycle inputs (recurring income, fixed costs, set-aside; nothing spent, nothing paid), which costs no extra statements; a one-off item inside a later period (a single yearly bill) is not seen — cost if wrong: load each later period with `loadCycleInputs` (3 statements each).
- Ruling: with a date, the target period is the one holding the date (`cycleContaining`); a date in the past or inside the current period is the current period; the three later periods follow the target — cost if wrong: none (engine takes `target` and `later` as given).
- Ruling: the saving plan takes at most half of the next period's Left to spend (`PLAN_SHARE = 0.5`): `n = ceil(amount / room)` periods, `ceil(amount / n)` a period, ready on the n-th payday; more than 12 periods or no room gives no plan — cost if wrong: one constant.
- Ruling: a wish saved from an answer sets `decide_after` to the date it fits, so the existing `wish_decide` alert (18:00 that day) is the reminder; its stored amount is your share; the wish row shows the live answer (Fits now, Fits on a date, Not in sight yet), never the stale one — cost if wrong: one column read.
- Ruling: the date is read deterministically (English, Dutch and Arabic weekday, month and relative words, and an ISO date), with no AI call on a tap; free text to structured arguments is the Assistant's job through the tool's `on` and `amount_cents` — cost if wrong: add words to two tables.
- Ruling: the kind (product, outing, trip) is inferred by keyword and only decides whether a cheaper shop is looked up and which icon a wish wears; it is never asked — cost if wrong: one keyword table.
- Ruling: the tool keeps the name `check_purchase` (the routing, the prefetch and the recorded wire fixtures name it) and gains `on` and `shared`; its result adds `answer`, `sum`, `fits_on` and `plan` and keeps `word` (fits, tight, notNow) for older callers — cost if wrong: C9 renames it with the rest of the Assistant.
- Ruling: What-if is not rebuilt: `simulate_plan` stays the Assistant's scenario tool, the screen and its hook go, and C3's legacy row for `/plan/what-if` is changed from `/plan` to `/assistant?ask=what-if`, which prefills the Assistant's input with "What if I cancel something?" — C9 renames the route — cost if wrong: one row of `legacyRoutes.json`.
- Ruling: routes. Wishes keep `/plan/wishlist` (C3 keeps the route and C2 keeps the frame ids `plan-wishlist`, `-shared`; C7 adds `plan-wishlist-empty`), so the stored `wish_decide` alert route does not change; the Assistant is `/assistant` (C3 renamed `/chat`; the screen file `src/screens/Chat.tsx` keeps its name until C9) — cost if wrong: renames in two files.

## Preconditions (landed before this plan runs)

- C1: `CycleQuantities` has `instalmentsDueCents: number` and `instalments: { label: string; amountCents: number; dueDate: string }[]`, and `safeCents` already subtracts the instalments (spec section 5). Task 5 step 1 verifies the names.
- C6: goals and buffer are Savings (`saveGoal`, `GoalInput`, `listGoals().isBuffer` still the way to save a goal and read the buffer); provisions are fixed costs.
- C2/C3: Today has the full-width "Can I afford it?" button, the + sheet has the entry, the Plan hub has the row and Wishes entry; each currently opens the sheet id `check`. Task 7 re-points them to `afford`.
- C2 split the prototype into `prototype/parts/areas/*.html` (the paths in Task 1 follow that split; if a file name differs, `grep -rln "id=\"sh-check\"" prototype/parts` finds the real one) and C3 added the shared components `Plus.tsx` (the + button) and `TabSectionList`; the Afford sheet and the + sheet row use C3's `Plus` and sheet entry and add no component of their own.
- C8 may run before or after: the split choices here use today's `share_members` and `engine/split.shareOf`.

## Global Constraints

- Prototype first: edit `prototype/parts/*.html`, `python prototype/build.py`, `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`, update `tools/design-sync/tests/routes.json`, build the screen, capture references, `node tools/design-sync/check-drift.mjs`.
- Never hand-edit `theme/`, `i18n/` or `design/`. No hex or rgb outside `theme/`. No inline user-facing text: strings by id from `i18n/<lang>.json`; composed sentences through `src/i18n/compose.ts` (English source into `tr()`, a rule in the prototype's `RULES` and its Arabic partner in `AR_RULES`, paired by index).
- One name per idea (spec section 2): **Can I afford it?**, **Wish**, **Left to spend**, **Savings**, **Fixed cost**, **Outstanding**, **Your share**. Never "check", "what-if", "provision", "commitment", "goal" (a goal is shown as a savings goal) or "liability" on a screen.
- Status colours (`fine`, `tight`, `over`) only mean budget status: the answer words use them because the answer is a budget verdict; nothing else does.
- Drizzle migrations: `npx drizzle-kit generate --name <name>`, hand-edit the data part, add to `src/data/migrations/migrations.js`, `npx jest --clearCache`, verify with `npx drizzle-kit generate --name verify_noop` (no new file).
- Engine files import only other engine files and `src/lib/dateMath` (`src/engine/__tests__/boundary.test.ts`). Repos import nothing above them.
- Performance (AGENTS.md 7): the sheet's data is one query (at most 10 ms and 15 statements on the perf seed); typing recomputes the answer in a memo with no database access; the cheaper shop reads the price cache only, never the network.
- Security and privacy: never log a wish label, an amount typed, a note or a share; the tool result passes `assertMinimised`. A shared purchase never writes the partner's income anywhere.
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Left to spend already below zero, or nothing set up.** The sum must read "Left to spend is already € X below zero" and never divide by zero days or show a negative per-day; a phone with no income yet must say "Add your income first" instead of answering No to everything. Pinned in Tasks 2, 5 and 7.
2. **A date in the past, today, or far ahead.** A past or current-period date is this period; a date a year out is clamped to the loaded horizon and answers for the last known period, never throws. Pinned in Tasks 3 and 5.
3. **Shared purchases.** Only your share counts; unpaired is the full amount; "by income" with a missing income falls back to half; the shares sum to the full amount to the cent. Pinned in Task 2.
4. **Rounding and month ends.** The plan's `ceil` never undershoots the amount (periods × per-period ≥ amount); a payday on the 31st gives a ready date on the 30th or 28th, not an invalid date. Pinned in Task 2.
5. **A wish whose answer changed.** A wish saved as "fits on 24 Sep" shows the live answer today, and its reminder is the existing alert at the saved date; deleting or buying it drops the pending alert. Pinned in Tasks 4 and 8.

## File Structure

| File | Responsibility |
|---|---|
| `src/engine/afford.ts` (create) | `affordAnswer`, `fitsWithin`, saving plan, `yourShare`, `monthlyFixedCents`, `addMonths` |
| `src/engine/affordText.ts` (create) | `inferKind`, `parseWhen` |
| `src/engine/wishlist.ts` (modify) | `WishRow.fitsOn` |
| `src/data/schema.ts`, `src/data/migrations/00NN_wishlist_fits_on.sql`, `migrations.js` | `wishlist.fits_on`, `wishlist.kind` |
| `src/data/repos/wishlist.ts`, `src/data/repos/shareMembers.ts` (modify) | wish fields, `listActiveMembers` |
| `src/services/afford/context.ts`, `cheaper.ts` (create) | periods, buffer, split; cheaper shop |
| `src/services/alerts/context.ts` (modify) | wish `fits` from the engine |
| `src/i18n/compose.ts` (modify) | the afford sentences |
| `src/hooks/queryKeys.ts`, `src/hooks/useAfford.ts` (create), `src/hooks/usePlanWrites.ts`, `src/hooks/useWishlist.ts` (modify) | hooks |
| `src/components/sheets/Afford.tsx` (create); `Verdict.tsx`, `WishDecide.tsx` (modify); `index.ts`, `src/state/overlay.ts` (modify) | the sheet |
| `src/screens/PlanWishlist.tsx`, `app/(tabs)/plan/wishlist.tsx` (modify in place), `src/navigation/legacyRoutes.json` (one row) | screens and routes |
| `src/integrations/llm/tools/read.ts`, `src/screens/Chat.tsx` (modify) | the Assistant |
| `prototype/parts/*`, `tools/design-sync/tests/routes.json` | frames (Task 1) |

---

### Task 1: Prototype frames, strings and references

**Files:**
- Modify: `prototype/parts/areas/shell-sheets.html` (replace `sh-check` by `sh-afford`, `sh-afford-notyet`, `sh-afford-no`, `sh-afford-shared`)
- Modify: `prototype/parts/areas/plan-sheets.html` (edit `sh-decide`)
- Modify: `prototype/parts/areas/plan-screens.html` (rewrite `s-plan-wishlist`, add `s-plan-wishlist-empty`; delete `s-plan-what-if` if C2 left it)
- Modify: `prototype/parts/areas/plan-screens.html` (`s-plan-wishlist-shared`: new statuses)
- Modify: `prototype/parts/7-js.html` (delete `runCheck()` and `whatIf()`; SCREENS entries; every `openSheet('sh-check')`), `prototype/parts/7b-extra-js.html:142`
- Modify: `prototype/parts/10-extra-i18n.html`, `tools/design-sync/tests/routes.json`
- Regenerated, never hand-edited: `design/`, `theme/`, `i18n/`

**Interfaces:**
- Produces: sheet ids `sh-afford`, `sh-afford-notyet`, `sh-afford-no`, `sh-afford-shared`; screen ids `plan-wishlist`, `plan-wishlist-empty`, `plan-wishlist-shared`; string ids used by Tasks 6-9 (slugs of the English): `what-is-it`, `how-much`, `when-optional`, `this-saturday-in-march`, `shared-with-my-partner`, `half`, `by-income`, `yes-you-can`, `not-yet`, `no-not-now`, `it-leaves-less-than-half-of-your-left-to-spend-for-the-days-ahead`, `left-to-spend-would-go-below-zero-this-period`, `it-is-more-than-half-of-what-you-have-left-to-spend`, `left-to-spend-would-go-below-zero`, `it-would-take-your-buffer-below-one-month-of-fixed-costs`, `save-as-wish`, `we-remind-you-when-it-fits`, `save-as-a-savings-goal`, `saved-as-a-wish`, `saved-as-a-savings-goal`, `we-could-not-read-that-date-using-this-period`, `wishes`, `fits-now`, `not-in-sight-yet`, `nothing-saved-yet-check-what-you-want-to-buy-and-save-what-is-not-possible-yet`, `check-something`, `add-your-income-first-then-kompas-can-check-this`, `what-if-i-cancel-something`.

- [ ] **Step 1: Which strings exist already**

Run: `for k in "Can I afford it?" "Wishes" "Wish" "Half" "By income" "Your share" "Yes" "No" "Bought" "Save" "Close"; do printf "%s: " "$k"; grep -c "'$k':" prototype/parts/10-extra-i18n.html; done`
Expected: a count per key; a key with 1 or more is not repeated in Step 5 (use the wording already there).

- [ ] **Step 2: The four sheet frames**

In `prototype/parts/areas/shell-sheets.html` delete the `sh-check` sheet (lines 16-25) and insert the four sheets below. The numbers are the demo's (Left to spend € 480, 10 days, € 150 still to pay: Rent share and Klarna; payday on the 24th; buffer short): the app's demo data (Task 7) must produce exactly these lines.

```html
        <!-- Can I afford it? (spec 2026-10-05 §6): what, how much, when (optional), then yes / not yet / no with the sum, the date it
             fits and a saving plan. The answer word uses the budget-status colours (fine, tight, over): it is a budget verdict. -->
        <div class="sheet" id="sh-afford" hidden data-component="Sheet/Afford">
          <div class="handle"></div>
          <div class="sheet-body">
            <div class="t-title">Can I afford it?</div>
            <div class="field"><label>What is it?</label><label class="input"><input value="Sneakers"></label></div>
            <div class="field"><label>How much?</label><div class="amount-input" data-component="AmountInput"><span class="euro">€</span><input inputmode="decimal" value="120"></div></div>
            <div class="field"><label>When? (optional)</label><label class="input"><input placeholder="This Saturday, in March"></label></div>
            <div class="verdict" data-component="Verdict"><div class="word c-fine">Yes, you can.</div>
              <p>Left to spend € 480 − this € 120 = € 360 for 10 days</p>
              <p>Includes € 150 still to pay before payday: <span translate="no">Rent share, Klarna</span></p>
              <p>Then € 36 per day until payday.</p>
              <p class="ink-2">Cheaper at <span translate="no">Lidl</span> for € 99</p></div>
          </div>
          <div class="sticky"><button class="btn secondary" onclick="closeSheet()">Close</button></div>
        </div>

        <div class="sheet" id="sh-afford-notyet" hidden data-component="Sheet/Afford-NotYet">
          <div class="handle"></div>
          <div class="sheet-body">
            <div class="t-title">Can I afford it?</div>
            <div class="field"><label>What is it?</label><label class="input"><input value="Headphones"></label></div>
            <div class="field"><label>How much?</label><div class="amount-input"><span class="euro">€</span><input inputmode="decimal" value="350"></div></div>
            <div class="field"><label>When? (optional)</label><label class="input"><input placeholder="This Saturday, in March"></label></div>
            <div class="verdict" data-component="Verdict"><div class="word c-tight">Not yet.</div>
              <p>Left to spend € 480 − this € 350 = € 130 for 10 days</p>
              <p>Includes € 150 still to pay before payday: <span translate="no">Rent share, Klarna</span></p>
              <p>It leaves less than half of your Left to spend for the days ahead.</p>
              <p>Then € 13 per day until payday.</p>
              <p class="ink-2">Fits on 24 Sep</p></div>
            <div class="t-meta ink-2" style="margin-top:12px">We remind you when it fits.</div>
          </div>
          <div class="sticky btn-row"><button class="btn primary" onclick="closeSheet();toast('Saved as a wish')">Save as wish</button><button class="btn secondary" onclick="closeSheet()">Close</button></div>
        </div>

        <div class="sheet" id="sh-afford-no" hidden data-component="Sheet/Afford-No">
          <div class="handle"></div>
          <div class="sheet-body">
            <div class="t-title">Can I afford it?</div>
            <div class="field"><label>What is it?</label><label class="input"><input value="Weekend in Rome"></label></div>
            <div class="field"><label>How much?</label><div class="amount-input"><span class="euro">€</span><input inputmode="decimal" value="2.000"></div></div>
            <div class="field"><label>When? (optional)</label><label class="input"><input placeholder="This Saturday, in March"></label></div>
            <div class="verdict" data-component="Verdict"><div class="word c-over">No, not now.</div>
              <p>Left to spend € 480 − this € 2.000 = € 1.520 below zero</p>
              <p>Includes € 150 still to pay before payday: <span translate="no">Rent share, Klarna</span></p>
              <p>It would take your buffer below one month of fixed costs.</p>
              <p class="ink-2">€ 667 a period for 3 periods</p></div>
          </div>
          <div class="sticky btn-row"><button class="btn primary" onclick="closeSheet();toast('Saved as a savings goal')">Save as a savings goal</button><button class="btn secondary" onclick="closeSheet()">Close</button></div>
        </div>

        <div class="sheet" id="sh-afford-shared" hidden data-component="Sheet/Afford-Shared">
          <div class="handle"></div>
          <div class="sheet-body">
            <div class="t-title">Can I afford it?</div>
            <div class="field"><label>What is it?</label><label class="input"><input value="Sofa"></label></div>
            <div class="field"><label>How much?</label><div class="amount-input"><span class="euro">€</span><input inputmode="decimal" value="120"></div></div>
            <div class="toggle" style="margin-top:8px"><span>Shared with my partner</span><span class="switch" role="switch" aria-checked="true"></span></div>
            <div class="chips" style="margin-top:8px"><button class="chip filter" aria-pressed="true">Half</button><button class="chip filter" aria-pressed="false">By income</button><button class="chip filter" aria-pressed="false">Your share</button></div>
            <div class="verdict" data-component="Verdict"><div class="word c-fine">Yes, you can.</div>
              <p>Left to spend € 480 − this € 60 = € 420 for 10 days</p>
              <p>Includes € 150 still to pay before payday: <span translate="no">Rent share, Klarna</span></p>
              <p>Your share is € 60 of € 120</p>
              <p class="ink-2">Then € 42 per day until payday.</p></div>
          </div>
          <div class="sticky"><button class="btn secondary" onclick="closeSheet()">Close</button></div>
        </div>
```

In the `sh-decide` sheet (`grep -n 'id="sh-decide"' prototype/parts/areas/plan-sheets.html`) replace its three static verdict lines (the "3,5 days of your daily budget" block) with the lines of `sh-afford` (yes) so a wish opened today shows the live answer: `Yes, you can.` and the two sum lines of the yes frame.

- [ ] **Step 3: The Wishes frames; remove What-if and the old check**

In `prototype/parts/areas/plan-screens.html` replace the `s-plan-wishlist` section with:

```html
      <section class="screen" id="s-plan-wishlist" data-tab="plan" data-component="Screen/PlanWishlist">
        <div class="header sub"><button class="back" onclick="back()"><svg class="i"><use href="#i-chev-l"/></svg>Plan</button></div>
        <div class="scroll">
          <div class="t-title" style="margin-top:4px">Wishes</div>
          <div class="t-meta ink-2">€ 599 saved</div>
          <div class="list card" style="margin-top:20px">
            <button class="row two" onclick="openSheet('sh-decide')"><span class="tile" style="--c:var(--cat-kleding)"><svg class="i"><use href="#i-bookmark"/></svg></span><div class="main"><div class="l1"><span class="name" translate="no">Sneakers</span></div><div class="l2 c-fine">Fits now</div></div><span class="t-amount">€ 80,00</span><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            <button class="row two" onclick="openSheet('sh-decide')"><span class="tile" style="--c:var(--cat-kleding)"><svg class="i"><use href="#i-bookmark"/></svg></span><div class="main"><div class="l1"><span class="name" translate="no">Headphones</span></div><div class="l2 c-tight">Fits on 24 Sep</div></div><span class="t-amount">€ 349,00</span><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            <button class="row two" onclick="openSheet('sh-decide')"><span class="tile" style="--c:var(--cat-vakantie)"><svg class="i"><use href="#i-bookmark"/></svg></span><div class="main"><div class="l1"><span class="name" translate="no">Weekend in Rome</span></div><div class="l2 ink-2">Not in sight yet</div></div><span class="t-amount">€ 170,00</span><svg class="i chev"><use href="#i-chev-r"/></svg></button>
          </div>
          <button class="btn secondary" style="margin-top:16px;width:100%" onclick="openSheet('sh-afford')">Can I afford it?</button>
        </div>
      </section>

      <section class="screen" id="s-plan-wishlist-empty" data-tab="plan" data-component="Screen/PlanWishlist-Empty">
        <div class="header sub"><button class="back" onclick="back()"><svg class="i"><use href="#i-chev-l"/></svg>Plan</button></div>
        <div class="scroll">
          <div class="t-title" style="margin-top:4px">Wishes</div>
          <div class="empty" data-component="EmptyState"><svg class="i"><use href="#i-bookmark"/></svg><div>Nothing saved yet. Check what you want to buy and save what is not possible yet.</div><button class="btn primary" onclick="openSheet('sh-afford')">Check something</button></div>
        </div>
      </section>
```

Check that the icons and category hue tokens exist: `grep -c 'id="i-bookmark"' prototype/parts/2-shell.html` and `grep -c -- '--cat-kleding\|--cat-vakantie' prototype/parts/1-head.html`. Expected: 1 and at least 2. If a hue name is missing, use one that exists in that grep output.

Delete the `s-plan-what-if` section if one remains (`grep -rn 'id="s-plan-what-if"' prototype/parts`, through its closing `</section>`). In `prototype/parts/areas/plan-screens.html` keep `s-plan-wishlist-shared` (id and `data-component="Screen/PlanWishlist-Shared"`), set its title to `Wishes` and make its rows use the `Fits now` / `Fits on 24 Sep` statuses with the sharing marker the frame already has.

In `prototype/parts/7-js.html`: delete the functions `runCheck()` and `whatIf()` and every call to them; replace `openSheet('sh-check')` by `openSheet('sh-afford')` everywhere in `prototype/parts` (`grep -rn "sh-check" prototype/parts`, then edit each hit; the Today button, the + sheet entry and the Plan hub row are among them); remove `go('plan-what-if')` rows (C2 already dropped the Plan hub What-if row; if one remains, delete it). In the `SCREENS` lists: `plan-wishlist` gets `['plan-wishlist','Wishes'],['plan-wishlist-empty','Wishes — empty']`, `plan-what-if` is removed, and in `7b-extra-js.html:142` `['plan-wishlist-shared', 'Wishlist — shared markers']` becomes `['plan-wishlist-shared', 'Wishes — shared markers']`.

- [ ] **Step 4: routes.json**

In `tools/design-sync/tests/routes.json`: delete `plan-what-if` (and any `plan-what-if-*`) from `screens` and `sh-check` from `sheets`; change `plan-wishlist` and `plan-wishlist-shared` to the rows below and add the rest

```json
    "plan-wishlist": { "route": "/plan/wishlist", "status": "planned", "group": "Plan", "label": "Wishes" },
    "plan-wishlist-empty": { "route": "/plan/wishlist?state=empty", "status": "planned", "group": "Plan", "label": "Wishes — empty" },
    "plan-wishlist-shared": { "route": "/plan/wishlist?state=shared", "status": "planned", "group": "Delen", "label": "Wishes — shared markers" },
```
and in `sheets`
```json
    "sh-afford": { "route": "/?sheet=sh-afford", "status": "planned", "label": "Afford" },
    "sh-afford-notyet": { "route": "/?sheet=sh-afford-notyet", "status": "planned", "label": "Afford (not yet)" },
    "sh-afford-no": { "route": "/?sheet=sh-afford-no", "status": "planned", "label": "Afford (no)" },
    "sh-afford-shared": { "route": "/?sheet=sh-afford-shared", "status": "planned", "label": "Afford (shared)" },
```

- [ ] **Step 5: Strings**

Above `/* NL anchor … */` in `prototype/parts/10-extra-i18n.html` (skip keys Step 1 found):

```js
  'What is it?':'Wat is het?','How much?':'Hoeveel?','When? (optional)':'Wanneer? (optioneel)','This Saturday, in March':'Aanstaande zaterdag, in maart',
  'Shared with my partner':'Gedeeld met mijn partner','Half':'De helft','By income':'Naar inkomen',
  'Yes, you can.':'Ja, dat kan.','Not yet.':'Nog niet.','No, not now.':'Nee, nu niet.',
  'It leaves less than half of your Left to spend for the days ahead.':'Er blijft minder dan de helft van je vrij te besteden over voor de komende dagen.',
  'Left to spend would go below zero this period.':'Vrij te besteden komt deze periode onder nul.',
  'It is more than half of what you have left to spend.':'Het is meer dan de helft van wat je nog vrij te besteden hebt.',
  'Left to spend would go below zero.':'Vrij te besteden komt onder nul.',
  'It would take your buffer below one month of fixed costs.':'Je buffer zakt dan onder één maand vaste lasten.',
  'Save as wish':'Bewaar als wens','We remind you when it fits.':'We herinneren je eraan als het past.','Save as a savings goal':'Bewaar als spaardoel',
  'Saved as a wish':'Bewaard als wens','Saved as a savings goal':'Bewaard als spaardoel',
  'We could not read that date. Using this period.':'We konden die datum niet lezen. We gebruiken deze periode.',
  'Wishes':'Wensen','Fits now':'Past nu','Not in sight yet':'Nog niet in zicht',
  'Nothing saved yet. Check what you want to buy and save what is not possible yet.':'Nog niets bewaard. Check wat je wilt kopen en bewaar wat nog niet kan.',
  'Check something':'Check iets','Add your income first, then Kompas can check this.':'Voeg eerst je inkomen toe, dan kan Kompas dit checken.',
  'What if I cancel something?':'Wat als ik iets opzeg?',
```

Above `/* AR anchor … */`:

```js
  'What is it?':'ما هو؟','How much?':'كم السعر؟','When? (optional)':'متى؟ (اختياري)','This Saturday, in March':'هذا السبت، في مارس',
  'Shared with my partner':'مشتركة مع شريكي','Half':'النصف','By income':'حسب الدخل',
  'Yes, you can.':'نعم، يمكنك ذلك.','Not yet.':'ليس بعد.','No, not now.':'لا، ليس الآن.',
  'It leaves less than half of your Left to spend for the days ahead.':'يتبقى أقل من نصف المتاح للإنفاق للأيام القادمة.',
  'Left to spend would go below zero this period.':'سينخفض المتاح للإنفاق إلى ما دون الصفر في هذه الفترة.',
  'It is more than half of what you have left to spend.':'إنه أكثر من نصف ما تبقّى لك للإنفاق.',
  'Left to spend would go below zero.':'سينخفض المتاح للإنفاق إلى ما دون الصفر.',
  'It would take your buffer below one month of fixed costs.':'سينخفض احتياطيك إلى أقل من شهر من التكاليف الثابتة.',
  'Save as wish':'احفظ كأمنية','We remind you when it fits.':'سنذكّرك عندما يناسب.','Save as a savings goal':'احفظ كهدف ادخار',
  'Saved as a wish':'تم الحفظ كأمنية','Saved as a savings goal':'تم الحفظ كهدف ادخار',
  'We could not read that date. Using this period.':'تعذّرت قراءة هذا التاريخ. سيتم استخدام هذه الفترة.',
  'Wishes':'الأمنيات','Fits now':'يناسب الآن','Not in sight yet':'ليس في الأفق بعد',
  'Nothing saved yet. Check what you want to buy and save what is not possible yet.':'لا شيء محفوظ بعد. افحص ما تريد شراءه واحفظ ما لا يمكن الآن.',
  'Check something':'افحص شيئًا','Add your income first, then Kompas can check this.':'أضف دخلك أولًا ليتمكن كومباس من الفحص.',
  'What if I cancel something?':'ماذا لو ألغيت شيئًا؟',
```

The composed sentences (rules; each Dutch rule above `/* RULES anchor … */` in `RULES.push(`, the partner at the same index above `/* AR_RULES anchor … */` in `AR_RULES.push(`; the two lists get the same number of rules in the same order):

```js
  [/^Left to spend is already (€ [\d.,]+) below zero$/, 'Vrij te besteden is al $1 onder nul'],
  [/^Left to spend (€ [\d.,]+) − this (€ [\d.,]+) = (€ [\d.,]+) below zero$/, 'Vrij te besteden $1 − dit $2 = $3 onder nul'],
  [/^Left to spend (€ [\d.,]+) − this (€ [\d.,]+) = (€ [\d.,]+) for 1 day$/, 'Vrij te besteden $1 − dit $2 = $3 voor 1 dag'],
  [/^Left to spend (€ [\d.,]+) − this (€ [\d.,]+) = (€ [\d.,]+) for (\d+) days$/, 'Vrij te besteden $1 − dit $2 = $3 voor $4 dagen'],
  [/^Includes (€ [\d.,]+) still to pay before payday: VALUE$/, 'Inclusief $1 dat nog betaald moet worden voor je salaris: VALUE'],
  [/^Your share is (€ [\d.,]+) of (€ [\d.,]+)$/, 'Jouw deel is $1 van $2'],
  [/^Fits on (\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))$/, 'Past op $1'],
  [/^(€ [\d.,]+) a period for 1 period$/, '$1 per periode voor 1 periode'],
  [/^(€ [\d.,]+) a period for (\d+) periods$/, '$1 per periode voor $2 periodes'],
  [/^Cheaper at VALUE for (€ [\d.,]+)$/, 'Goedkoper bij VALUE voor $1'],
```
```js
  [/^Left to spend is already (€ [\d.,]+) below zero$/, 'المتاح للإنفاق أقل من الصفر بالفعل بمقدار $1'],
  [/^Left to spend (€ [\d.,]+) − this (€ [\d.,]+) = (€ [\d.,]+) below zero$/, 'المتاح للإنفاق $1 − هذا $2 = $3 دون الصفر'],
  [/^Left to spend (€ [\d.,]+) − this (€ [\d.,]+) = (€ [\d.,]+) for 1 day$/, 'المتاح للإنفاق $1 − هذا $2 = $3 ليوم واحد'],
  [/^Left to spend (€ [\d.,]+) − this (€ [\d.,]+) = (€ [\d.,]+) for (\d+) days$/, 'المتاح للإنفاق $1 − هذا $2 = $3 لمدة $4 يومًا'],
  [/^Includes (€ [\d.,]+) still to pay before payday: VALUE$/, 'يشمل $1 لا يزال مستحق الدفع قبل يوم الراتب: VALUE'],
  [/^Your share is (€ [\d.,]+) of (€ [\d.,]+)$/, 'حصتك $1 من $2'],
  [/^Fits on (\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))$/, 'يناسب في $1'],
  [/^(€ [\d.,]+) a period for 1 period$/, '$1 كل فترة لمدة فترة واحدة'],
  [/^(€ [\d.,]+) a period for (\d+) periods$/, '$1 كل فترة لمدة $2 فترات'],
  [/^Cheaper at VALUE for (€ [\d.,]+)$/, 'أرخص في VALUE بسعر $1'],
```

The existing sentence `Then € 36 per day until payday.` is already a rule (`thenPerDay`).

- [ ] **Step 6: Build, regenerate, capture, drift**

Run:
```
python prototype/build.py
node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs
node tools/design-sync/capture-run.mjs
node tools/design-sync/check-drift.mjs
```
Expected: no build error; `gen-strings.mjs --check` clean (every key has Dutch and Arabic; every rule has its Arabic partner at the same index); drift 0 problems; `design/reference/{en,nl,ar}/plan-wishlist.png`, `plan-wishlist-empty.png`, `plan-wishlist-shared.png` and `design/reference/en/sh-afford*.png` exist. Look at `design/reference/ar/plan-wishlist.png`: amounts and the dates do not mirror; at `design/reference/nl/sh-afford.png`: the sentence reads in Dutch with the amounts in Dutch notation.

- [ ] **Step 7: Print the generated ids this plan's code uses**

Run: `node -e "const e=require('./i18n/en.json');for(const k of ['yes-you-can','not-yet','no-not-now','fits-now','not-in-sight-yet','save-as-wish','save-as-a-savings-goal','wishes','what-is-it','how-much','half','by-income'])console.log(k, k in e)"`
Expected: every line ends in `true`. A `false` means the id has a suffix (`-2`) because the same slug already existed; use the id the generator wrote in Tasks 6-9 (look it up with `grep -o '"yes-you-can[^"]*"' i18n/en.json`).

- [ ] **Step 8: Commit**

```bash
git add prototype tools/design-sync/tests/routes.json design theme i18n
git commit -m "feat(afford): prototype frames, strings and references for Can I afford it? and Wishes" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Engine: the answer, the plan and your share

**Files:**
- Create: `src/engine/afford.ts`
- Test: `src/engine/__tests__/afford.test.ts`

**Interfaces:**
- Consumes: `shareOf`, `Split` from `./split`; `monthlyOn` from `@/lib/dateMath`.
- Produces (exported from `src/engine/afford.ts`):
  - constants `KEEP_FRACTION = 0.5`, `LATER_PERIODS = 3`, `PLAN_MAX_PERIODS = 12`, `PLAN_SHARE = 0.5`
  - `type AffordAnswer = 'yes' | 'notYet' | 'no'`, `type AffordReason = 'fits' | 'tight' | 'wait' | 'too_big' | 'left_below_zero' | 'buffer_low'`, `type AffordKind = 'product' | 'outing' | 'trip'`
  - `interface AffordPeriod { start: string; end: string; days: number; leftCents: number; dueCents: number; dueLabels: string[] }`
  - `interface AffordBuffer { balanceCents: number; monthlyFixedCents: number }`
  - `interface AffordInput { amountCents: number; fullCents?: number; target: AffordPeriod; later: AffordPeriod[]; buffer: AffordBuffer | null }`
  - `interface AffordSum { leftCents: number; thisCents: number; fullCents: number; remainingCents: number; days: number; perDayBeforeCents: number; perDayAfterCents: number; dueCents: number; dueLabels: string[] }`
  - `interface SavingPlan { perPeriodCents: number; periods: number; readyOn: string }`
  - `interface AffordResult { answer: AffordAnswer; reason: AffordReason; period: { start: string; end: string }; sum: AffordSum; fitsOn: string | null; plan: SavingPlan | null }`
  - `fitsWithin(leftCents: number, amountCents: number): boolean`
  - `affordAnswer(i: AffordInput): AffordResult`
  - `addMonths(iso: string, n: number): string`
  - `type SplitChoice = { mode: 'equal' } | { mode: 'income' } | { mode: 'custom'; yourCents: number }`
  - `interface AffordSplit { me: string; members: { id: string; splitIncomeCents: number | null }[] }`
  - `yourShare(fullCents: number, choice: SplitChoice | null, split: AffordSplit | null): number`
  - `monthlyFixedCents(commitments: { amountCents: number; cadence: 'monthly' | 'quarterly' | 'yearly' }[]): number`

- [ ] **Step 1: Write the failing tests**

`src/engine/__tests__/afford.test.ts`:

```ts
import { addMonths, affordAnswer, fitsWithin, monthlyFixedCents, yourShare, type AffordPeriod } from '../afford';

const P = (o: Partial<AffordPeriod> = {}): AffordPeriod => ({ start: '2026-09-24', end: '2026-10-23', days: 10, leftCents: 48000, dueCents: 15000, dueLabels: ['Rent share', 'Klarna'], ...o });
const later = (left: number, start = '2026-10-24'): AffordPeriod => P({ start, end: '2026-11-23', days: 31, leftCents: left, dueCents: 0, dueLabels: [] });

describe('fitsWithin', () => {
  test('at most half of Left to spend', () => {
    expect(fitsWithin(48000, 12000)).toBe(true);
    expect(fitsWithin(48000, 24000)).toBe(true);
    expect(fitsWithin(48000, 24001)).toBe(false);
  });
  test('nothing left never fits a purchase; a free one always does', () => {
    expect(fitsWithin(0, 1)).toBe(false);
    expect(fitsWithin(-500, 1)).toBe(false);
    expect(fitsWithin(-500, 0)).toBe(true);
  });
});

describe('affordAnswer', () => {
  test('yes: the sum, the days and the per-day after', () => {
    const r = affordAnswer({ amountCents: 12000, target: P(), later: [later(180000)], buffer: null });
    expect(r).toMatchObject({ answer: 'yes', reason: 'fits', fitsOn: null, plan: null });
    expect(r.sum).toEqual({ leftCents: 48000, thisCents: 12000, fullCents: 12000, remainingCents: 36000, days: 10, perDayBeforeCents: 4800, perDayAfterCents: 3600, dueCents: 15000, dueLabels: ['Rent share', 'Klarna'] });
  });

  test('not yet: it leaves less than half now but fits the next payday', () => {
    const r = affordAnswer({ amountCents: 35000, target: P(), later: [later(180000), later(180000, '2026-11-24')], buffer: null });
    expect(r).toMatchObject({ answer: 'notYet', reason: 'tight', fitsOn: '2026-10-24', plan: null });
  });

  test('not yet because Left to spend would go below zero now but a later period fits', () => {
    const r = affordAnswer({ amountCents: 60000, target: P(), later: [later(180000)], buffer: null });
    expect(r).toMatchObject({ answer: 'notYet', reason: 'wait', fitsOn: '2026-10-24' });
  });

  test('no: nothing in the next three periods fits; the plan takes at most half of the next period', () => {
    const r = affordAnswer({ amountCents: 200000, target: P(), later: [later(180000), later(180000, '2026-11-24'), later(180000, '2026-12-24')], buffer: null });
    expect(r).toMatchObject({ answer: 'no', reason: 'left_below_zero', fitsOn: null });
    expect(r.plan).toEqual({ perPeriodCents: 66667, periods: 3, readyOn: '2026-12-24' });
    expect(r.sum.remainingCents).toBe(-152000);
  });

  test('the reason is buffer_low when covering the deficit would take the buffer under one month of fixed costs', () => {
    const buffer = { balanceCents: 120000, monthlyFixedCents: 183000 };
    expect(affordAnswer({ amountCents: 200000, target: P(), later: [later(180000)], buffer }).reason).toBe('buffer_low');
    expect(affordAnswer({ amountCents: 200000, target: P(), later: [later(180000)], buffer: { balanceCents: 900000, monthlyFixedCents: 183000 } }).reason).toBe('left_below_zero');
  });

  test('too_big: it fits the money but is more than half, in every period', () => {
    const r = affordAnswer({ amountCents: 30000, target: P({ leftCents: 40000 }), later: [later(50000), later(50000, '2026-11-24'), later(50000, '2026-12-24')], buffer: null });
    expect(r).toMatchObject({ answer: 'no', reason: 'too_big' });
  });

  test('Left to spend already below zero: no, no per-day, and no division by zero days', () => {
    const r = affordAnswer({ amountCents: 1000, target: P({ leftCents: -5000, days: 0 }), later: [], buffer: null });
    expect(r.answer).toBe('no');
    expect(r.sum).toMatchObject({ leftCents: -5000, remainingCents: -6000, perDayBeforeCents: 0, perDayAfterCents: 0 });
    expect(r.plan).toBeNull();
  });

  test('no plan when nothing is left in the next period, or it would take more than 12 periods', () => {
    expect(affordAnswer({ amountCents: 900000, target: P(), later: [later(0)], buffer: null }).plan).toBeNull();
    expect(affordAnswer({ amountCents: 9_000_000, target: P(), later: [later(180000)], buffer: null }).plan).toBeNull();
  });

  test('a shared purchase keeps the full amount for display and counts the share', () => {
    const r = affordAnswer({ amountCents: 6000, fullCents: 12000, target: P(), later: [], buffer: null });
    expect(r.sum).toMatchObject({ thisCents: 6000, fullCents: 12000, remainingCents: 42000 });
  });

  test('a free purchase is a yes', () => {
    expect(affordAnswer({ amountCents: 0, target: P({ leftCents: -100 }), later: [], buffer: null }).answer).toBe('yes');
  });

  test('the plan never undershoots: periods x per period is at least the amount', () => {
    for (const amount of [100001, 123457, 999999]) {
      const plan = affordAnswer({ amountCents: amount * 10, target: P({ leftCents: 1 }), later: [later(1_800_000)], buffer: null }).plan;
      if (plan) expect(plan.perPeriodCents * plan.periods).toBeGreaterThanOrEqual(amount * 10);
    }
  });
});

test('addMonths clamps to the end of a shorter month and rolls the year', () => {
  expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
  expect(addMonths('2026-11-24', 2)).toBe('2027-01-24');
  expect(addMonths('2026-10-31', 0)).toBe('2026-10-31');
});

describe('yourShare', () => {
  const split = { me: 'me', members: [{ id: 'me', splitIncomeCents: 300000 }, { id: 'sara', splitIncomeCents: 100000 }] };
  test('half: the payer (you) takes the odd cent', () => {
    expect(yourShare(12001, { mode: 'equal' }, split)).toBe(6001);
  });
  test('by income', () => {
    expect(yourShare(12000, { mode: 'income' }, split)).toBe(9000);
  });
  test('by income with a missing income falls back to half', () => {
    expect(yourShare(12000, { mode: 'income' }, { me: 'me', members: [{ id: 'me', splitIncomeCents: 300000 }, { id: 'sara', splitIncomeCents: null }] })).toBe(6000);
  });
  test('your own amount, never more than the full cost; unpaired or no choice is the full amount', () => {
    expect(yourShare(12000, { mode: 'custom', yourCents: 2500 }, split)).toBe(2500);
    expect(yourShare(12000, { mode: 'custom', yourCents: 99999 }, split)).toBe(12000);
    expect(yourShare(12000, { mode: 'equal' }, null)).toBe(12000);
    expect(yourShare(12000, null, split)).toBe(12000);
  });
});

test('monthlyFixedCents normalises quarterly and yearly costs', () => {
  expect(monthlyFixedCents([{ amountCents: 100000, cadence: 'monthly' }, { amountCents: 30000, cadence: 'quarterly' }, { amountCents: 12000, cadence: 'yearly' }])).toBe(111000);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/engine/__tests__/afford.test.ts`
Expected: FAIL, `Cannot find module '../afford'`.

- [ ] **Step 3: Implement**

`src/engine/afford.ts`:

```ts
import { monthlyOn } from '@/lib/dateMath';
import { shareOf } from './split';

// Can I afford it? (spec 2026-10-05 §6). Pure, integer cents. The periods are the Left to spend engine's (section 5): the
// home figure is already net of fixed costs, instalments and set-aside, so the sum starts from it.
/** The share of a period's Left to spend that must stay for daily life; the threshold purchaseCheck used for "tight". */
export const KEEP_FRACTION = 0.5;
/** How many later periods "not yet" looks at. */
export const LATER_PERIODS = 3;
export const PLAN_MAX_PERIODS = 12;
/** The most of the next period's Left to spend a saving plan takes. */
export const PLAN_SHARE = 0.5;

export type AffordAnswer = 'yes' | 'notYet' | 'no';
export type AffordReason = 'fits' | 'tight' | 'wait' | 'too_big' | 'left_below_zero' | 'buffer_low';
export type AffordKind = 'product' | 'outing' | 'trip';

export interface AffordPeriod { start: string; end: string; days: number; leftCents: number; dueCents: number; dueLabels: string[] }
export interface AffordBuffer { balanceCents: number; monthlyFixedCents: number }
export interface AffordInput { amountCents: number; fullCents?: number; target: AffordPeriod; later: AffordPeriod[]; buffer: AffordBuffer | null }
export interface AffordSum {
  leftCents: number; thisCents: number; fullCents: number; remainingCents: number; days: number;
  perDayBeforeCents: number; perDayAfterCents: number; dueCents: number; dueLabels: string[];
}
export interface SavingPlan { perPeriodCents: number; periods: number; readyOn: string }
export interface AffordResult { answer: AffordAnswer; reason: AffordReason; period: { start: string; end: string }; sum: AffordSum; fitsOn: string | null; plan: SavingPlan | null }

/** The one rule for "fits": the purchase leaves at least KEEP_FRACTION of the period's Left to spend. A free one always fits. */
export const fitsWithin = (leftCents: number, amountCents: number): boolean =>
  amountCents <= 0 || (leftCents > 0 && amountCents <= Math.floor(leftCents * (1 - KEEP_FRACTION)));

/** The same day-of-month `n` months on, clamped to the end of a shorter month (31 Jan + 1 = 28 Feb). */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return monthlyOn(y, m + n, d);
}

function savingPlan(amount: number, next: AffordPeriod): SavingPlan | null {
  const room = Math.floor(Math.max(0, next.leftCents) * PLAN_SHARE);
  if (room <= 0 || amount <= 0) return null;
  const periods = Math.ceil(amount / room);
  if (periods > PLAN_MAX_PERIODS) return null;
  return { perPeriodCents: Math.ceil(amount / periods), periods, readyOn: addMonths(next.start, periods - 1) };
}

export function affordAnswer(i: AffordInput): AffordResult {
  const amount = Math.max(0, i.amountCents);
  const p = i.target;
  const remaining = p.leftCents - amount;
  const perDay = (c: number) => Math.floor(Math.max(0, c) / Math.max(1, p.days));
  const base = {
    period: { start: p.start, end: p.end },
    sum: {
      leftCents: p.leftCents, thisCents: amount, fullCents: Math.max(amount, i.fullCents ?? amount), remainingCents: remaining, days: p.days,
      perDayBeforeCents: perDay(p.leftCents), perDayAfterCents: perDay(remaining), dueCents: p.dueCents, dueLabels: p.dueLabels,
    },
  };
  if (fitsWithin(p.leftCents, amount)) return { ...base, answer: 'yes', reason: 'fits', fitsOn: null, plan: null };
  const next = i.later.slice(0, LATER_PERIODS).find((q) => fitsWithin(q.leftCents, amount));
  if (next) return { ...base, answer: 'notYet', reason: remaining >= 0 ? 'tight' : 'wait', fitsOn: next.start, plan: null };
  const deficit = Math.max(0, -remaining);
  const reason: AffordReason = remaining >= 0 ? 'too_big'
    : i.buffer && i.buffer.balanceCents - deficit < i.buffer.monthlyFixedCents ? 'buffer_low' : 'left_below_zero';
  return { ...base, answer: 'no', reason, fitsOn: null, plan: savingPlan(amount, i.later[0] ?? p) };
}

export type SplitChoice = { mode: 'equal' } | { mode: 'income' } | { mode: 'custom'; yourCents: number };
export interface AffordSplit { me: string; members: { id: string; splitIncomeCents: number | null }[] }

/** Your part of a shared purchase. Unpaired, or not shared: the whole amount. You are the payer, so you take an odd cent. */
export function yourShare(fullCents: number, choice: SplitChoice | null, split: AffordSplit | null): number {
  if (!choice || !split || split.members.length < 2) return fullCents;
  if (choice.mode === 'custom') return Math.min(fullCents, Math.max(0, Math.round(choice.yourCents)));
  const ids = split.members.map((m) => m.id);
  const incomes = Object.fromEntries(split.members.map((m) => [m.id, m.splitIncomeCents]));
  return shareOf(fullCents, { mode: choice.mode }, ids, incomes, split.me).shares.get(split.me) ?? fullCents;
}

/** The monthly cost of the fixed costs (quarterly ÷ 3, yearly ÷ 12): the buffer's yardstick, as ensureBufferGoal counts it. */
export function monthlyFixedCents(commitments: { amountCents: number; cadence: 'monthly' | 'quarterly' | 'yearly' }[]): number {
  return Math.round(commitments.reduce((a, c) => a + (c.cadence === 'monthly' ? c.amountCents : c.cadence === 'quarterly' ? c.amountCents / 3 : c.amountCents / 12), 0));
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx jest src/engine/__tests__/afford.test.ts src/engine/__tests__/boundary.test.ts`
Expected: PASS. (If the by-income test fails on rounding, check `shareOf` apportions 12000 at weights 300000:100000 to 9000/3000: it does by exact integers.)

- [ ] **Step 5: Commit**

```bash
git add src/engine/afford.ts src/engine/__tests__/afford.test.ts
git commit -m "feat(afford): engine for the answer, the saving plan and your share" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Engine: the kind and the date read from typed text

**Files:**
- Create: `src/engine/affordText.ts`
- Test: `src/engine/__tests__/affordText.test.ts`

**Interfaces:**
- Consumes: `addDays`, `monthlyOn` from `@/lib/dateMath`; `AffordKind` from `./afford`.
- Produces: `inferKind(text: string): AffordKind`; `parseWhen(text: string, today: string): { on: string | null; understood: boolean }` (`today` is an Amsterdam day).

- [ ] **Step 1: Write the failing tests**

`src/engine/__tests__/affordText.test.ts`:

```ts
import { inferKind, parseWhen } from '../affordText';

const today = '2026-10-05'; // a Monday

describe('inferKind', () => {
  test('trips, outings and products, in English, Dutch and Arabic', () => {
    expect(inferKind('weekend away')).toBe('trip');
    expect(inferKind('Vakantie Spanje')).toBe('trip');
    expect(inferKind('رحلة إلى روما')).toBe('trip');
    expect(inferKind('dinner at Bar Italia')).toBe('outing');
    expect(inferKind('bioscoop')).toBe('outing');
    expect(inferKind('حفلة')).toBe('outing');
    expect(inferKind('Sneakers')).toBe('product');
    expect(inferKind('')).toBe('product');
  });
});

describe('parseWhen', () => {
  const on = (s: string) => parseWhen(s, today).on;
  test('empty is understood and has no date', () => {
    expect(parseWhen('', today)).toEqual({ on: null, understood: true });
    expect(parseWhen('   ', today)).toEqual({ on: null, understood: true });
  });
  test('today and tomorrow', () => {
    expect(on('tomorrow')).toBe('2026-10-06');
    expect(on('vandaag')).toBe('2026-10-05');
    expect(on('غدا')).toBe('2026-10-06');
  });
  test('a weekday is the next one on or after today; next adds a week', () => {
    expect(on('this Saturday')).toBe('2026-10-10');
    expect(on('saturday')).toBe('2026-10-10');
    expect(on('Monday')).toBe('2026-10-05');
    expect(on('next monday')).toBe('2026-10-12');
    expect(on('zaterdag')).toBe('2026-10-10');
    expect(on('السبت')).toBe('2026-10-10');
  });
  test('next week and this weekend', () => {
    expect(on('next week')).toBe('2026-10-12');
    expect(on('volgende week')).toBe('2026-10-12');
    expect(on('this weekend')).toBe('2026-10-10');
  });
  test('a month is its first day, the next time it comes; the current month is today', () => {
    expect(on('in March')).toBe('2027-03-01');
    expect(on('maart')).toBe('2027-03-01');
    expect(on('مارس')).toBe('2027-03-01');
    expect(on('in October')).toBe('2026-10-05');
  });
  test('a day and a month, either order', () => {
    expect(on('12 december')).toBe('2026-12-12');
    expect(on('december 12')).toBe('2026-12-12');
    expect(on('3 januari')).toBe('2027-01-03');
    expect(on('1 October')).toBe('2027-10-01'); // already past this year
  });
  test('an ISO date', () => {
    expect(on('2026-11-03')).toBe('2026-11-03');
  });
  test('words it cannot read are not understood', () => {
    expect(parseWhen('blah', today)).toEqual({ on: null, understood: false });
    expect(parseWhen('31 february', today)).toEqual({ on: null, understood: false });
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/engine/__tests__/affordText.test.ts`
Expected: FAIL, `Cannot find module '../affordText'`.

- [ ] **Step 3: Implement**

`src/engine/affordText.ts`:

```ts
import { addDays, monthlyOn } from '@/lib/dateMath';
import type { AffordKind } from './afford';

// The two things "Can I afford it?" reads from what the owner types (spec §6): the kind (product, outing, trip) and an optional
// date. Deterministic word tables for English, Dutch and Arabic: no AI call on a tap. Pure.
const TRIP = ['weekend', 'trip', 'holiday', 'vacation', 'flight', 'hotel', 'camping', 'vakantie', 'vlucht', 'stedentrip', 'kamperen', 'reis', 'رحلة', 'عطلة', 'إجازة', 'فندق', 'طيران', 'سفر'];
const OUTING = ['dinner', 'restaurant', 'cinema', 'concert', 'movie', 'theatre', 'party', 'drinks', 'lunch', 'festival', 'museum', 'bowling', 'diner', 'bioscoop', 'film', 'theater', 'feest', 'borrel', 'uitje', 'pretpark', 'عشاء', 'مطعم', 'سينما', 'حفلة', 'حفل', 'غداء', 'مسرح', 'متحف'];

export function inferKind(text: string): AffordKind {
  const s = text.toLowerCase();
  if (TRIP.some((w) => s.includes(w))) return 'trip';
  if (OUTING.some((w) => s.includes(w))) return 'outing';
  return 'product';
}

const WEEKDAYS: Record<string, number> = { // JS getUTCDay: 0 Sunday … 6 Saturday
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  zondag: 0, maandag: 1, dinsdag: 2, woensdag: 3, donderdag: 4, vrijdag: 5, zaterdag: 6,
  'الأحد': 0, 'الاثنين': 1, 'الإثنين': 1, 'الثلاثاء': 2, 'الأربعاء': 3, 'الخميس': 4, 'الجمعة': 5, 'السبت': 6,
};
const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, sept: 9, october: 10, november: 11, december: 12,
  januari: 1, februari: 2, maart: 3, mrt: 3, mei: 5, juni: 6, juli: 7, augustus: 8, oktober: 10,
  'يناير': 1, 'فبراير': 2, 'مارس': 3, 'أبريل': 4, 'مايو': 5, 'يونيو': 6, 'يوليو': 7, 'أغسطس': 8, 'سبتمبر': 9, 'أكتوبر': 10, 'نوفمبر': 11, 'ديسمبر': 12,
};
const TODAY = ['today', 'vandaag', 'اليوم'];
const TOMORROW = ['tomorrow', 'morgen', 'غدا', 'غدًا'];
const NEXT = ['next', 'volgende', 'القادم', 'القادمة'];
const WEEK = ['week', 'الأسبوع'];
const WEEKEND = ['weekend'];
const FILLER = new Set(['this', 'on', 'in', 'op', 'dit', 'deze', 'aanstaande', 'هذا', 'يوم', 'في', 'the', 'of']);

const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const valid = (y: number, m: number, d: number) => monthlyOn(y, m, d) === `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** The date typed, if it can be read. Empty is understood with no date; words it cannot read are not understood. */
export function parseWhen(text: string, today: string): { on: string | null; understood: boolean } {
  const tokens = text.toLowerCase().replace(/[,.]/g, ' ').split(/\s+/).filter(Boolean);
  if (!tokens.length) return { on: null, understood: true };
  const ok = (on: string) => ({ on, understood: true });
  const bad = { on: null, understood: false };
  if (tokens.length === 1 && /^\d{4}-\d{2}-\d{2}$/.test(tokens[0])) return valid(+tokens[0].slice(0, 4), +tokens[0].slice(5, 7), +tokens[0].slice(8, 10)) ? ok(tokens[0]) : bad;

  const words = tokens.filter((t) => !FILLER.has(t));
  const next = words.some((t) => NEXT.includes(t));
  const core = words.filter((t) => !NEXT.includes(t));
  const [y, m] = today.split('-').map(Number);

  if (core.length === 1 && TODAY.includes(core[0])) return ok(today);
  if (core.length === 1 && TOMORROW.includes(core[0])) return ok(addDays(today, 1));
  if (next && core.length === 1 && WEEK.includes(core[0])) return ok(addDays(today, 7));
  if (core.length === 1 && WEEKEND.includes(core[0])) return ok(addDays(today, (6 - weekdayOf(today) + 7) % 7));
  if (core.length === 1 && core[0] in WEEKDAYS) {
    const ahead = (WEEKDAYS[core[0]] - weekdayOf(today) + 7) % 7;
    return ok(addDays(today, ahead + (next ? 7 : 0)));
  }

  const month = core.find((t) => t in MONTHS);
  const day = core.find((t) => /^\d{1,2}$/.test(t));
  if (month && core.length === (day ? 2 : 1)) {
    const mo = MONTHS[month];
    if (!day) return ok(mo === m ? today : mo > m ? monthlyOn(y, mo, 1) : monthlyOn(y + 1, mo, 1));
    const d = Number(day);
    if (!valid(y, mo, d) && !valid(y + 1, mo, d)) return bad;
    const here = monthlyOn(y, mo, d);
    return ok(valid(y, mo, d) && here >= today ? here : monthlyOn(y + 1, mo, d));
  }
  return bad;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx jest src/engine/__tests__/affordText.test.ts src/engine/__tests__/boundary.test.ts`
Expected: PASS. Reading the failing case if any: `'1 October'` on 5 Oct is already past, so it rolls to next year; `'31 february'` is invalid in both years.

- [ ] **Step 5: Commit**

```bash
git add src/engine/affordText.ts src/engine/__tests__/affordText.test.ts
git commit -m "feat(afford): read the kind and the date from typed text (EN, NL, AR)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Wishes: schema, repo and alert wiring

**Files:**
- Modify: `src/data/schema.ts:319-333` (`wishlist`)
- Create: `src/data/migrations/00NN_wishlist_fits_on.sql` (generated), meta; modify `src/data/migrations/migrations.js`
- Modify: `src/engine/wishlist.ts` (`WishRow`)
- Modify: `src/data/repos/wishlist.ts` (`addWish`, `listWishes`, `listWishlist`, `WishlistRow`)
- Modify: `src/services/alerts/context.ts:97`, `src/services/alerts/rules.ts:46`
- Test: `src/data/repos/__tests__/wishlistAfford.test.ts`, `src/services/alerts/__tests__/wishFits.test.ts`

**Interfaces:**
- Consumes: `fitsWithin` (Task 2).
- Produces: `wishlist.fitsOn: string | null`, `wishlist.kind: 'product' | 'outing' | 'trip' | null`; `addWish(db, w: { label; amountCents; categoryId?; url?; fitsOn?: string | null; kind?: AffordKind | null }, now): Promise<number>` — with `fitsOn`, `decide_after` is that day; `WishlistRow.fitsOn`, `WishlistRow.kind`; the alert context's wish `fits` is `fitsWithin(safeCents, amountCents)`; the `wish_decide` alert route is `/plan/wishlist`.

- [ ] **Step 1: Write the failing tests**

`src/data/repos/__tests__/wishlistAfford.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { addWish, listWishes, listWishlist } from '../wishlist';

const NOW = new Date('2026-10-05T08:00:00Z');

test('a wish saved from an answer keeps the date it fits as its decide day and its kind', async () => {
  const { db } = makeTestDb();
  const id = await addWish(db, { label: 'Headphones', amountCents: 35000, fitsOn: '2026-10-24', kind: 'product' }, NOW);
  const [w] = (await listWishes(db)).filter((x) => x.id === id);
  expect(w).toMatchObject({ decideAfter: '2026-10-24', fitsOn: '2026-10-24', status: 'parked' });
  expect((await listWishlist(db))[0]).toMatchObject({ fitsOn: '2026-10-24', kind: 'product' });
});

test('a wish typed by hand keeps the cooling-off date and no fit date', async () => {
  const { db } = makeTestDb();
  const id = await addWish(db, { label: 'Sneakers', amountCents: 8000 }, NOW);
  expect((await listWishes(db)).find((x) => x.id === id)).toMatchObject({ decideAfter: '2026-10-12', fitsOn: null });
});
```

`src/services/alerts/__tests__/wishFits.test.ts`:

```ts
import { evaluate } from '../evaluate';
import { buildAlertContext } from '../context';
import { makeTestDb } from '@/data/__tests__/testDb';
import { addWish } from '@/data/repos/wishlist';
import { setSetting } from '@/data/repos/settings';

test('the wish_decide alert routes to Wishes and says whether it fits by the engine rule', async () => {
  const { db } = makeTestDb();
  await setSetting(db, 'payday', 25);
  const now = new Date('2026-10-05T10:00:00+02:00');
  await addWish(db, { label: 'Sneakers', amountCents: 8000, fitsOn: '2026-10-05' }, now);
  const ctx = await buildAlertContext(db, now);
  expect(ctx.wishes[0]).toMatchObject({ label: 'Sneakers', decideAfter: '2026-10-05' });
  const drafts = evaluate(ctx);
  expect(drafts.find((d) => d.kind === 'wish_decide')?.route).toBe('/plan/wishlist'); // unchanged
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest src/data/repos/__tests__/wishlistAfford.test.ts src/services/alerts/__tests__/wishFits.test.ts`
Expected: FAIL (`fitsOn` is not a column).

- [ ] **Step 3: Implement**

`src/data/schema.ts`, in `wishlist` after `transactionId`:

```ts
  fitsOn: text('fits_on'),                                                   // the payday the "not yet" answer said it fits ('YYYY-MM-DD'); null for a wish typed by hand
  kind: text('kind', { enum: ['product', 'outing', 'trip'] }),               // inferred from the text (engine/affordText); only picks the icon and the cheaper-shop look-up
```

Run `npx drizzle-kit generate --name wishlist_fits_on`; the `.sql` must hold two `ALTER TABLE wishlist ADD ...` statements only. Add its import and entry to `src/data/migrations/migrations.js` as the previous migration is.

`src/engine/wishlist.ts`: add `fitsOn: string | null;` to `WishRow`.

`src/data/repos/wishlist.ts`:
- `WishlistRow` gains `fitsOn: string | null; kind: 'product' | 'outing' | 'trip' | null;`
- `listWishlist`: add `fitsOn: wishlist.fitsOn, kind: wishlist.kind` to the select.
- `listWishes`: add `fitsOn: w.fitsOn` to the mapped row.
- `addWish` becomes:

```ts
export async function addWish(db: Db, w: { label: string; amountCents: number; categoryId?: number | null; url?: string | null; fitsOn?: string | null; kind?: 'product' | 'outing' | 'trip' | null }, now: Date): Promise<number> {
  const cooloff = (await getSetting<number>(db, 'wishlist.cooloff_days')) ?? COOLOFF_DAYS;
  // A wish saved from "Can I afford it?" comes up on the day it fits (the reminder); a typed one after its cooling-off.
  const decide = w.fitsOn ?? decideAfter(w.amountCents, amsterdamDay(now), cooloff);
  const [row] = await db.insert(wishlist).values({
    label: w.label, amountCents: w.amountCents, categoryId: w.categoryId ?? null, url: w.url ?? null, fitsOn: w.fitsOn ?? null, kind: w.kind ?? null,
    createdAt: now.toISOString(), decideAfter: decide, status: 'parked', updatedAt: now.toISOString(),
  }).returning({ id: wishlist.id });
  await recordLocalChange(db, 'wish', row.id, 'created', now);
  return row.id;
}
```

`src/services/alerts/context.ts:97`: add `import { fitsWithin } from '@/engine/afford';` and change `fits: q.safeCents >= w.amountCents` to `fits: fitsWithin(q.safeCents, w.amountCents)`.

- [ ] **Step 4: Run to verify they pass**

Run: `npx jest --clearCache && npx jest src/data/repos/__tests__/wishlistAfford.test.ts src/services/alerts src/data/repos/__tests__/wishlist.test.ts src/sharing && npx drizzle-kit generate --name verify_noop`
Expected: PASS (the alert route is unchanged); the last command creates no file.

- [ ] **Step 5: Commit**

```bash
git add src/data src/engine/wishlist.ts src/services/alerts
git commit -m "feat(afford): a wish carries the date it fits and its kind; the reminder routes to Wishes" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Services: the periods, the household split and a cheaper shop

**Files:**
- Modify: `src/data/repos/shareMembers.ts` (add `listActiveMembers`)
- Create: `src/services/afford/context.ts`, `src/services/afford/cheaper.ts`
- Test: `src/services/afford/__tests__/context.test.ts`, `src/services/afford/__tests__/cheaper.test.ts`

**Interfaces:**
- Consumes: `affordAnswer` types (Task 2); `currentCycle`, `loadCycleInputs` from `@/data/repos/engineInputs`; `cycleQuantities` from `@/engine/budget`; `cycleContaining` from `@/engine/cycle`; `listGoals` (`isBuffer`, `savedCents`); `getHousehold` from `@/sharing/repo`; `cachedQuotesFor`, `toQuote`, `pickPerSource`, `itemNorm`.
- Produces:
  - `interface AffordContext { today: string; ready: boolean; target: AffordPeriod; later: AffordPeriod[]; buffer: AffordBuffer | null; split: AffordSplit | null }`
  - `loadAffordContext(db: Db, now: Date, o?: { on?: string | null; payday?: number | null; salaryDates?: string[] }): Promise<AffordContext>`
  - `listActiveMembers(db: Db): Promise<{ id: string; splitIncomeCents: number | null }[]>`
  - `cheaperShop(db: Db, text: string, amountCents: number, now: Date): Promise<{ store: string; cents: number } | null>`

- [ ] **Step 1: Verify the C1 names**

Run: `grep -n "instalmentsDueCents\|instalments" src/engine/budget.ts | head`
Expected: `instalmentsDueCents: number` in `CycleQuantities` and an `instalments` list with `label`, `amountCents` and `dueDate`. If the list has another name, change only the `dueLabels` line in `periodOf` below; if `instalmentsDueCents` is missing, stop: C1 has not landed and the sum would ignore instalments.

- [ ] **Step 2: Write the failing tests**

`src/services/afford/__tests__/context.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { cashLog, categories, commitments, incomeSources } from '@/data/schema';
import { setSetting } from '@/data/repos/settings';
import { affordAnswer } from '@/engine/afford';
import { loadAffordContext } from '../context';

const NOW = new Date('2026-10-05T10:00:00+02:00'); // payday 25: the period is 25 Sep - 24 Oct

async function setup(opts: { spentCents?: number } = {}) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 25);
  const [cat] = await db.select().from(categories).limit(1);
  await db.insert(incomeSources).values({ label: 'Salary', amountCents: 300000, cadence: 'monthly', dayOfMonth: 25, isPrimary: 1, confirmed: 1, active: 1 });
  await db.insert(commitments).values({ label: 'Rent', amountCents: 100000, cadence: 'monthly', dueDay: 1, categoryId: cat.id, confirmed: 1, active: 1 });
  if (opts.spentCents) await db.insert(cashLog).values({ spentAt: '2026-10-03T10:00:00.000Z', amountCents: opts.spentCents, categoryId: cat.id, source: 'manual' });
  return db;
}

test('the target is this period and three later ones are projected from the same income and fixed costs', async () => {
  const db = await setup();
  const c = await loadAffordContext(db, NOW);
  expect(c.ready).toBe(true);
  expect(c.target).toMatchObject({ start: '2026-09-25', end: '2026-10-24', leftCents: 200000 });
  expect(c.later.map((p) => [p.start, p.leftCents])).toEqual([['2026-10-25', 200000], ['2026-11-25', 200000], ['2026-12-25', 200000]]);
  expect(c.target.days).toBeGreaterThan(0);
});

test('the answers the engine gives on it: yes, not yet with the payday, no with a plan', async () => {
  const spent = await setup({ spentCents: 150000 });
  const c = await loadAffordContext(spent, NOW);
  expect(c.target.leftCents).toBe(50000);
  const input = { target: c.target, later: c.later, buffer: c.buffer };
  expect(affordAnswer({ ...input, amountCents: 20000 }).answer).toBe('yes');
  expect(affordAnswer({ ...input, amountCents: 40000 })).toMatchObject({ answer: 'notYet', fitsOn: '2026-10-25' });
  expect(affordAnswer({ ...input, amountCents: 300000 })).toMatchObject({ answer: 'no', plan: { periods: 3, readyOn: '2026-12-25' } });
});

test('a date in a later period makes that period the target, with its own later ones; a past date is this period', async () => {
  const db = await setup();
  const future = await loadAffordContext(db, NOW, { on: '2026-12-10' });
  expect(future.target.start).toBe('2026-11-25');
  expect(future.later[0].start).toBe('2026-12-25');
  expect((await loadAffordContext(db, NOW, { on: '2026-09-01' })).target.start).toBe('2026-09-25');
});

test('a phone without income is not ready', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 25);
  expect((await loadAffordContext(db, NOW)).ready).toBe(false);
});

test('unpaired: no split; paired: the members with their incomes, never anything else', async () => {
  const db = await setup();
  expect((await loadAffordContext(db, NOW)).split).toBeNull();
});
```

`src/services/afford/__tests__/cheaper.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { saveQuotes } from '@/data/repos/shopping';
import { itemNorm } from '@/normalise/item';
import { cheaperShop } from '../cheaper';

const NOW = new Date('2026-10-05T10:00:00Z');
const quote = (store: string, priceCents: number, over: object = {}) => ({
  queryNorm: itemNorm('sneakers'), storeKey: store, sourceId: 'checkjebon', kind: 'file' as const, title: 'Sneakers', sizeNorm: null, unit: null,
  priceCents, unitPriceCents: null, offerJson: null, url: null, fetchedAt: NOW.toISOString(), cachedAt: NOW.toISOString(), ...over,
});

test('a cheaper shop is named when the cached prices know one at least 3 % lower', async () => {
  const { db } = makeTestDb();
  await saveQuotes(db, [quote('ah', 12000), quote('lidl', 9900)]);
  expect(await cheaperShop(db, 'Sneakers', 12000, NOW)).toEqual({ store: 'lidl', cents: 9900 });
});

test('nothing when the typed price is already the lowest, within 3 %, or no price is known', async () => {
  const { db } = makeTestDb();
  await saveQuotes(db, [quote('ah', 12000), quote('lidl', 11800)]);
  expect(await cheaperShop(db, 'Sneakers', 12000, NOW)).toBeNull();
  expect(await cheaperShop(db, 'Something else', 12000, NOW)).toBeNull();
});

test('old quotes (older than the cache time to live) are not used', async () => {
  const { db } = makeTestDb();
  const old = '2026-09-01T10:00:00.000Z';
  await saveQuotes(db, [quote('lidl', 5000, { fetchedAt: old, cachedAt: old })]);
  expect(await cheaperShop(db, 'Sneakers', 12000, NOW)).toBeNull();
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `npx jest src/services/afford`
Expected: FAIL, `Cannot find module '../context'` and `'../cheaper'`.

- [ ] **Step 4: Implement**

`src/data/repos/shareMembers.ts`: change the drizzle import to `import { count, isNull } from 'drizzle-orm';` (already) and append:

```ts
/** Household members still in the share, oldest first, with the income used for splitting by income. */
export async function listActiveMembers(db: Db): Promise<{ id: string; splitIncomeCents: number | null }[]> {
  return db.select({ id: shareMembers.id, splitIncomeCents: shareMembers.splitIncomeCents }).from(shareMembers)
    .where(isNull(shareMembers.removedAt)).orderBy(shareMembers.joinedAt);
}
```

`src/services/afford/context.ts`:

```ts
import type { Db } from '@/data/db';
import { currentCycle, loadCycleInputs } from '@/data/repos/engineInputs';
import { listGoals } from '@/data/repos/goals';
import { listActiveMembers } from '@/data/repos/shareMembers';
import { monthlyFixedCents, LATER_PERIODS, type AffordBuffer, type AffordPeriod, type AffordSplit } from '@/engine/afford';
import { cycleQuantities, type CycleInputs } from '@/engine/budget';
import { cycleContaining, type Cycle } from '@/engine/cycle';
import { addDays } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';
import { getHousehold } from '@/sharing/repo';

// What "Can I afford it?" is computed from: the target period (this one, or the one holding the wanted date), three later periods
// projected from the same recurring money, the buffer, and the household split. One read; typing recomputes in memory.
export interface AffordContext { today: string; ready: boolean; target: AffordPeriod; later: AffordPeriod[]; buffer: AffordBuffer | null; split: AffordSplit | null }

function periodOf(inputs: CycleInputs, daysLeft: number): AffordPeriod {
  const q = cycleQuantities(inputs);
  return {
    start: inputs.cycle.start, end: inputs.cycle.end, days: Math.max(0, daysLeft), leftCents: q.safeCents,
    // Still to pay in the period, already inside Left to spend: unpaid fixed costs and the instalments due.
    dueCents: q.fixedRemainingCents + q.instalmentsDueCents,
    dueLabels: [...q.remaining.map((r) => r.label), ...q.instalments.map((i) => i.label)],
  };
}

/** The next period's inputs: the same recurring income, fixed costs and set-aside; nothing paid yet, nothing spent. */
const projected = (base: CycleInputs, cycle: Cycle): CycleInputs => ({
  ...base, cycle, paidCommitmentIds: [], receivedIncomeCents: 0, variableSpentCents: 0, cashCents: 0, pendingPurchasesCents: 0,
});

export async function loadAffordContext(db: Db, now: Date, o: { on?: string | null; payday?: number | null; salaryDates?: string[] } = {}): Promise<AffordContext> {
  const today = amsterdamDay(now);
  const { cycle: current, payday, salaryDates } = await currentCycle(db, now, o.payday !== undefined ? { payday: o.payday } : {});
  const dates = o.salaryDates ?? salaryDates;
  // A date in the past or in this period is this period; a later date is the period that holds it.
  const target: Cycle = o.on && o.on > current.end ? cycleContaining(payday, o.on, dates) : current;
  const inputs = await loadCycleInputs(db, target);
  const later: AffordPeriod[] = [];
  let prev = target;
  for (let n = 0; n < LATER_PERIODS; n++) {
    prev = cycleContaining(payday, addDays(prev.end, 1), dates);
    later.push(periodOf(projected(inputs, prev), prev.days));
  }
  const buffer = (await listGoals(db)).find((g) => g.isBuffer);
  const household = await getHousehold(db);
  const members = household ? await listActiveMembers(db) : [];
  return {
    today,
    ready: inputs.incomes.length > 0,
    target: periodOf(inputs, target === current ? target.left : target.days),
    later,
    buffer: buffer ? { balanceCents: buffer.savedCents, monthlyFixedCents: monthlyFixedCents(inputs.commitments) } : null,
    split: household && members.length >= 2 ? { me: household.myMemberId, members } : null,
  };
}
```

(The `cycle.left` of the current cycle is the days still to live in it; a later target has all its days.)

`src/services/afford/cheaper.ts`:

```ts
import type { Db } from '@/data/db';
import { cachedQuotesFor } from '@/data/repos/shopping';
import { toQuote } from '@/services/shopping/priceCheck';
import { pickPerSource } from '@/services/shopping/prices';
import { itemNorm } from '@/normalise/item';
import { priceStoreOf } from '@/integrations/prices';
import config from '../../../config/prices.json';

/** A shop must be at least this much cheaper (3 %) than the typed price to be named: price files differ by pennies. */
const CHEAPER_BY = 0.97;

/**
 * "For a product it adds the cheaper shop when price data knows it" (spec §6). Reads only the quote cache (what a price check
 * fetched within the time to live); it never asks the network, so a tap never waits. The cheapest store's own pick for the product.
 */
export async function cheaperShop(db: Db, text: string, amountCents: number, now: Date): Promise<{ store: string; cents: number } | null> {
  const norm = itemNorm(text);
  if (!norm || amountCents <= 0) return null;
  const since = new Date(now.getTime() - config.limits.quoteTtlHours * 3_600_000).toISOString();
  const quotes = (await cachedQuotesFor(db, [norm], since)).map(toQuote);
  const byStore = new Map<string, typeof quotes>();
  for (const q of quotes) byStore.set(q.store, [...(byStore.get(q.store) ?? []), q]);
  let best: { store: string; cents: number } | null = null;
  for (const [store, list] of byStore) {
    const cents = Math.min(...pickPerSource(list).map((q) => q.priceCents));
    if (cents < amountCents * CHEAPER_BY && (best === null || cents < best.cents)) best = { store: priceStoreOf(store) ?? store, cents };
  }
  return best;
}
```

- [ ] **Step 5: Run to verify they pass**

Run: `npx jest src/services/afford src/data/repos/__tests__/layering.test.ts`
Expected: PASS. If the context test's first expectation fails on `leftCents` because the C1/C6 engine subtracts something this test's data has (for example a provision default), print `cycleQuantities(await loadCycleInputs(db, c))` once and change only the expected figure, never the code.

- [ ] **Step 6: Commit**

```bash
git add src/data/repos/shareMembers.ts src/services/afford
git commit -m "feat(afford): periods, household split and cheaper shop from cached prices" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Sentences, query keys and hooks

**Files:**
- Modify: `src/i18n/compose.ts` (append the afford composers)
- Modify: `src/hooks/queryKeys.ts` (`QUERY_READS`, `WRITE_AREAS`)
- Create: `src/hooks/useAfford.ts`, `src/data/demo/afford.ts`
- Modify: `src/hooks/usePlanWrites.ts` (add `useAddAffordWish`), `src/hooks/useWishlist.ts` (live answer)
- Test: `src/i18n/__tests__/affordCompose.test.ts`, `src/hooks/__tests__/useAfford.test.ts`, `src/hooks/__tests__/wishlistLive.test.ts`, `src/hooks/__tests__/hooks.perf.test.ts` (extended)

**Interfaces:**
- Consumes: Tasks 2, 3, 5; `tr`, `verbatim`, `formatCents`, `formatDay`; `thenPerDay` (existing).
- Produces:
  - composers (all `(…, lang?: Lang) => string`): `affordSumLine(s: Pick<AffordSum, 'leftCents' | 'thisCents' | 'remainingCents' | 'days'>)`, `affordDue(dueCents: number, labels: string[])`, `affordShare(shareCents: number, fullCents: number)`, `affordFitsOn(iso: string)`, `affordPlan(plan: SavingPlan)`, `affordCheaper(store: string, cents: number)`
  - `QUERY_READS.afford = ['plan', 'transactions', 'settings', 'sharing', 'accounts', 'cycles']`, `QUERY_READS.affordCheaper = ['prices']`
  - `useAffordContext(on: string | null): { data: AffordContext | undefined }`
  - `useAffordOutcome(req: { amountCents: number | null; on: string | null; choice: SplitChoice | null }): { context: AffordContext | undefined; result: AffordResult | null; yourCents: number }`
  - `useCheaperShop(text: string, amountCents: number | null, kind: AffordKind): { store: string; cents: number } | null`
  - `affordLines(r: AffordResult, o: { lang: Lang; cheaper: { store: string; cents: number } | null }): string[]` (the verdict's lines in order)
  - `useAddAffordWish(): UseMutationResult<number, unknown, { label: string; amountCents: number; fitsOn: string | null; kind: AffordKind }>`
  - `DEMO_AFFORD: AffordContext`
  - `WishlistItemModel.status` is now the live answer: `{ text: string; tone: 'fine' | 'tight' | 'ink-2' }`, and `buildWishlist` takes `answers?: Map<number, AffordResult>`

- [ ] **Step 1: Write the failing composer test**

`src/i18n/__tests__/affordCompose.test.ts`:

```ts
import { affordCheaper, affordDue, affordFitsOn, affordPlan, affordShare, affordSumLine } from '../compose';

test('the sum in the three languages', () => {
  const s = { leftCents: 48000, thisCents: 12000, remainingCents: 36000, days: 10 };
  expect(affordSumLine(s, 'en')).toBe('Left to spend €480 − this €120 = €360 for 10 days');
  expect(affordSumLine(s, 'nl')).toBe('Vrij te besteden € 480 − dit € 120 = € 360 voor 10 dagen');
  expect(affordSumLine(s, 'ar')).toContain('المتاح للإنفاق');
  expect(affordSumLine({ ...s, days: 1 }, 'en')).toBe('Left to spend €480 − this €120 = €360 for 1 day');
});

test('below zero, and already below zero', () => {
  expect(affordSumLine({ leftCents: 48000, thisCents: 200000, remainingCents: -152000, days: 10 }, 'en')).toBe('Left to spend €480 − this €2,000 = €1,520 below zero');
  expect(affordSumLine({ leftCents: -5000, thisCents: 1000, remainingCents: -6000, days: 10 }, 'nl')).toBe('Vrij te besteden is al € 50 onder nul');
});

test('the due memo keeps the names as written; share, date, plan and cheaper shop', () => {
  expect(affordDue(15000, ['Rent share', 'Klarna'], 'en')).toBe('Includes €150 still to pay before payday: Rent share, Klarna');
  expect(affordDue(15000, ['Huur', 'Klarna'], 'nl')).toBe('Inclusief € 150 dat nog betaald moet worden voor je salaris: Huur, Klarna');
  expect(affordShare(6000, 12000, 'nl')).toBe('Jouw deel is € 60 van € 120');
  expect(affordFitsOn('2026-09-24', 'en')).toBe('Fits on 24 Sep');
  expect(affordFitsOn('2026-09-24', 'nl')).toBe('Past op 24 sep');
  expect(affordPlan({ perPeriodCents: 66667, periods: 3, readyOn: '2026-11-24' }, 'en')).toBe('€667 a period for 3 periods');
  expect(affordPlan({ perPeriodCents: 4000, periods: 1, readyOn: '2026-11-24' }, 'nl')).toBe('€ 40 per periode voor 1 periode');
  expect(affordCheaper('Lidl', 9900, 'nl')).toBe('Goedkoper bij Lidl voor € 99');
});
```

If an expectation differs only in the thin spacing or the digit style (`formatCents` and `tr` decide it), run the test, copy the received string into the expected one after reading it for correctness against `docs/brand-guidelines.md` voice rules, and keep the structure. The Arabic expectation is `toContain` because its digits depend on the owner's digits choice.

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/i18n/__tests__/affordCompose.test.ts`
Expected: FAIL (`affordSumLine` is not exported).

- [ ] **Step 3: Implement the composers**

Append to `src/i18n/compose.ts` (the file already imports `tr`, `verbatim`, `formatCents`, `Lang`, `L`, `plural`; `formatDay` is imported from `@/lib/dates` at the top of that file: if it is not, add `import { formatDay } from '@/lib/dates';`):

```ts
// Can I afford it? (spec 2026-10-05 §6). Amounts go in formatted for the language, whole euros; the rules are in the prototype.
const euro = (cents: number, lang?: Lang) => formatCents(cents, { lang: L(lang), whole: true });
export const affordSumLine = (s: { leftCents: number; thisCents: number; remainingCents: number; days: number }, lang?: Lang) => {
  if (s.leftCents < 0) return tr(`Left to spend is already ${euro(-s.leftCents, lang)} below zero`, lang);
  if (s.remainingCents < 0) return tr(`Left to spend ${euro(s.leftCents, lang)} − this ${euro(s.thisCents, lang)} = ${euro(-s.remainingCents, lang)} below zero`, lang);
  return tr(`Left to spend ${euro(s.leftCents, lang)} − this ${euro(s.thisCents, lang)} = ${euro(s.remainingCents, lang)} for ${s.days} ${plural(s.days, 'day', 'days')}`, lang);
};
export const affordDue = (dueCents: number, labels: string[], lang?: Lang) => verbatim(`Includes ${euro(dueCents, lang)} still to pay before payday: VALUE`, labels.join(', '), L(lang));
export const affordShare = (shareCents: number, fullCents: number, lang?: Lang) => tr(`Your share is ${euro(shareCents, lang)} of ${euro(fullCents, lang)}`, lang);
export const affordFitsOn = (iso: string, lang?: Lang) => tr(`Fits on ${formatDay(iso, 'en')}`, lang);
export const affordPlan = (p: { perPeriodCents: number; periods: number }, lang?: Lang) => tr(`${euro(p.perPeriodCents, lang)} a period for ${p.periods} ${plural(p.periods, 'period', 'periods')}`, lang);
export const affordCheaper = (store: string, cents: number, lang?: Lang) => verbatim(`Cheaper at VALUE for ${euro(cents, lang)}`, store, L(lang));
```

- [ ] **Step 4: Run to verify it passes; the strings audit**

Run: `npx jest src/i18n`
Expected: PASS, including the audit that every composer's English meets a rule in the generated `patterns.json`.

- [ ] **Step 5: Query keys and the demo context**

`src/hooks/queryKeys.ts`: in `QUERY_READS` after `whatIf` (the What-if root is removed in Task 9; leave it until then) add

```ts
  afford: ['plan', 'transactions', 'settings', 'sharing', 'accounts', 'cycles'],
  affordCheaper: ['prices'],
```

`src/data/demo/afford.ts`:

```ts
import type { AffordContext } from '@/services/afford/context';

// The prototype's sheets (prototype/parts/areas/shell-sheets.html sh-afford …): Left to spend € 480 for 10 days, € 150 still to pay before
// payday (Rent share, Klarna), payday on the 24th, a buffer a little short of a month of fixed costs, a partner on half.
const later = (start: string, end: string) => ({ start, end, days: 31, leftCents: 180000, dueCents: 0, dueLabels: [] as string[] });
export const DEMO_AFFORD: AffordContext = {
  today: '2026-09-13', ready: true,
  target: { start: '2026-08-24', end: '2026-09-23', days: 10, leftCents: 48000, dueCents: 15000, dueLabels: ['Rent share', 'Klarna'] },
  later: [later('2026-09-24', '2026-10-23'), later('2026-10-24', '2026-11-23'), later('2026-11-24', '2026-12-23')],
  buffer: { balanceCents: 120000, monthlyFixedCents: 183000 },
  split: { me: 'me', members: [{ id: 'me', splitIncomeCents: 285000 }, { id: 'sara', splitIncomeCents: 285000 }] },
};
export const DEMO_CHEAPER = { store: 'Lidl', cents: 9900 };
```

(`2026-09-13` is the demo clock's day: confirm with `grep -n "DEMO_NOW" src/lib/clock.ts`; set `today` and the period dates to it and to the demo payday of the 24th if they differ.)

- [ ] **Step 6: Write the failing hook tests**

`src/hooks/__tests__/useAfford.test.ts`:

```ts
import { affordLines } from '../useAfford';
import { affordAnswer } from '@/engine/afford';
import { DEMO_AFFORD } from '@/data/demo/afford';

const run = (amountCents: number, fullCents?: number) => affordAnswer({ amountCents, fullCents, target: DEMO_AFFORD.target, later: DEMO_AFFORD.later, buffer: DEMO_AFFORD.buffer });

test('yes: the sum, what is still to pay, the per-day, and the cheaper shop last', () => {
  expect(affordLines(run(12000), { lang: 'en', cheaper: { store: 'Lidl', cents: 9900 } })).toEqual([
    'Left to spend €480 − this €120 = €360 for 10 days',
    'Includes €150 still to pay before payday: Rent share, Klarna',
    'Then €36 per day until payday.',
    'Cheaper at Lidl for €99',
  ]);
});

test('not yet: the reason, the per-day and the date it fits', () => {
  expect(affordLines(run(35000), { lang: 'en', cheaper: null })).toEqual([
    'Left to spend €480 − this €350 = €130 for 10 days',
    'Includes €150 still to pay before payday: Rent share, Klarna',
    'It leaves less than half of your Left to spend for the days ahead.',
    'Then €13 per day until payday.',
    'Fits on 24 Sep',
  ]);
});

test('no: below zero, the buffer reason and the plan; no per-day line', () => {
  expect(affordLines(run(200000), { lang: 'en', cheaper: null })).toEqual([
    'Left to spend €480 − this €2,000 = €1,520 below zero',
    'Includes €150 still to pay before payday: Rent share, Klarna',
    'It would take your buffer below one month of fixed costs.',
    '€667 a period for 3 periods',
  ]);
});

test('a shared purchase says your share between the dues and the reason', () => {
  expect(affordLines(run(6000, 12000), { lang: 'en', cheaper: null })).toEqual([
    'Left to spend €480 − this €60 = €420 for 10 days',
    'Includes €150 still to pay before payday: Rent share, Klarna',
    'Your share is €60 of €120',
    'Then €42 per day until payday.',
  ]);
});

test('nothing is due: no memo line', () => {
  const r = affordAnswer({ amountCents: 1000, target: { ...DEMO_AFFORD.target, dueCents: 0, dueLabels: [] }, later: [], buffer: null });
  expect(affordLines(r, { lang: 'en', cheaper: null }).some((l) => l.startsWith('Includes'))).toBe(false);
});
```

`src/hooks/__tests__/wishlistLive.test.ts`:

```ts
import { buildWishlist } from '../useWishlist';
import { affordAnswer } from '@/engine/afford';
import { DEMO_AFFORD } from '@/data/demo/afford';
import type { WishlistRow } from '@/data/repos/wishlist';

const w = (id: number, label: string, amountCents: number): WishlistRow => ({ id, label, amountCents, categoryKey: null, decideAfter: '2026-09-20', status: 'parked', createdAt: '2026-09-01T00:00:00Z', fitsOn: null, kind: null });
const answer = (c: number) => affordAnswer({ amountCents: c, target: DEMO_AFFORD.target, later: DEMO_AFFORD.later, buffer: DEMO_AFFORD.buffer });

test('each wish shows its live answer: fits now, fits on a date, not in sight yet', () => {
  const wishes = [w(1, 'Sneakers', 8000), w(2, 'Headphones', 34900), w(3, 'Rome', 600000)];
  const answers = new Map(wishes.map((x) => [x.id, answer(x.amountCents)]));
  const m = buildWishlist({ now: new Date('2026-09-13T10:00:00Z'), lang: 'en', wishlist: wishes, answers });
  expect(m.items.map((i) => [i.label, i.status.text, i.status.tone])).toEqual([
    ['Sneakers', 'Fits now', 'fine'], ['Headphones', 'Fits on 24 Sep', 'tight'], ['Rome', 'Not in sight yet', 'ink-2'],
  ]);
});

test('without answers (not ready) every wish says nothing is known yet', () => {
  const m = buildWishlist({ now: new Date('2026-09-13T10:00:00Z'), lang: 'en', wishlist: [w(1, 'Sneakers', 8000)] });
  expect(m.items[0].status.text).toBe('Not in sight yet');
});
```

- [ ] **Step 7: Run to verify they fail**

Run: `npx jest src/hooks/__tests__/useAfford.test.ts src/hooks/__tests__/wishlistLive.test.ts`
Expected: FAIL (`affordLines` and the new `buildWishlist` shape do not exist).

- [ ] **Step 8: Implement the hooks**

`src/hooks/useAfford.ts`:

```ts
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { DEMO_AFFORD, DEMO_CHEAPER } from '@/data/demo/afford';
import { affordAnswer, yourShare, type AffordKind, type AffordResult, type SplitChoice } from '@/engine/afford';
import { affordCheaper, affordDue, affordFitsOn, affordPlan, affordShare, affordSumLine, thenPerDay } from '@/i18n/compose';
import { t } from '@/i18n';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { cheaperShop } from '@/services/afford/cheaper';
import { loadAffordContext, type AffordContext } from '@/services/afford/context';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';

const REASON: Partial<Record<AffordResult['reason'], string>> = {
  tight: 'it-leaves-less-than-half-of-your-left-to-spend-for-the-days-ahead',
  wait: 'left-to-spend-would-go-below-zero-this-period',
  too_big: 'it-is-more-than-half-of-what-you-have-left-to-spend',
  left_below_zero: 'left-to-spend-would-go-below-zero',
  buffer_low: 'it-would-take-your-buffer-below-one-month-of-fixed-costs',
};

/** The verdict's lines in the order the frames show them; the last one is drawn quiet (ink-2). */
export function affordLines(r: AffordResult, o: { lang: Lang; cheaper: { store: string; cents: number } | null }): string[] {
  const { lang } = o;
  const s = r.sum;
  const lines = [affordSumLine(s, lang)];
  if (s.dueCents > 0) lines.push(affordDue(s.dueCents, s.dueLabels, lang));
  if (s.fullCents !== s.thisCents) lines.push(affordShare(s.thisCents, s.fullCents, lang));
  const reason = REASON[r.reason];
  if (reason) lines.push(t(reason, lang));
  if (s.remainingCents >= 0 && s.leftCents >= 0) lines.push(thenPerDay(formatCents(s.perDayAfterCents, { lang, whole: true }), lang));
  if (r.answer === 'notYet' && r.fitsOn) lines.push(affordFitsOn(r.fitsOn, lang));
  if (r.answer === 'no' && r.plan) lines.push(affordPlan(r.plan, lang));
  if (o.cheaper) lines.push(affordCheaper(o.cheaper.store, o.cheaper.cents, lang));
  return lines;
}

/** One read per wanted date; typing the name or the amount recomputes in memory (useAffordOutcome). */
export function useAffordContext(on: string | null): { data: AffordContext | undefined } {
  const demo = useSession((s) => s.demo);
  const q = useQuery({ queryKey: [qk.afford, demo, on], enabled: !demo, queryFn: () => loadAffordContext(getDb(), new Date(), { on }) });
  return { data: demo ? DEMO_AFFORD : q.data };
}

export function useAffordOutcome(req: { amountCents: number | null; on: string | null; choice: SplitChoice | null }): { context: AffordContext | undefined; result: AffordResult | null; yourCents: number } {
  const { data: context } = useAffordContext(req.on);
  return useMemo(() => {
    const full = req.amountCents ?? 0;
    const yourCents = context ? yourShare(full, req.choice, context.split) : full;
    if (!context || !context.ready || req.amountCents == null || req.amountCents <= 0) return { context, result: null, yourCents };
    return { context, yourCents, result: affordAnswer({ amountCents: yourCents, fullCents: full, target: context.target, later: context.later, buffer: context.buffer }) };
  }, [context, req.amountCents, req.choice]);
}

/** A product's cheaper shop from cached prices, once the name and the amount are in; nothing for an outing or a trip. */
export function useCheaperShop(text: string, amountCents: number | null, kind: AffordKind): { store: string; cents: number } | null {
  const demo = useSession((s) => s.demo);
  const name = text.trim();
  const on = kind === 'product' && name.length >= 3 && amountCents != null && amountCents > 0;
  const now = useClock();
  const q = useQuery({
    queryKey: [qk.affordCheaper, name.toLowerCase(), amountCents], enabled: on && !demo, staleTime: 60_000,
    queryFn: () => cheaperShop(getDb(), name, amountCents!, now),
  });
  if (demo) return on ? DEMO_CHEAPER : null;
  return on ? q.data ?? null : null;
}
```

`src/hooks/usePlanWrites.ts`: below `useAddWish` add

```ts
// Can I afford it?: "Save as wish" on a not-yet answer. It comes up on the day it fits (the wish_decide alert is the reminder).
export const useAddAffordWish = () => usePlanWrite(async (db, v: { label: string; amountCents: number; fitsOn: string | null; kind: 'product' | 'outing' | 'trip' }) => {
  const id = await addWish(db, { label: v.label, amountCents: v.amountCents, fitsOn: v.fitsOn, kind: v.kind }, new Date());
  await afterAlertInputChange(db);
  return id;
}, 'planAlerts');
```

`src/hooks/useWishlist.ts`: change `WishlistItemModel.status` to `{ text: string; tone: 'fine' | 'tight' | 'ink-2' }`; add `answers?: Map<number, AffordResult>` to `WishlistInput`; replace the status construction in `buildWishlist` by:

```ts
    const a = i.answers?.get(w.id);
    const status: WishlistItemModel['status'] = a?.answer === 'yes' ? { text: t('fits-now', i.lang), tone: 'fine' }
      : a?.answer === 'notYet' && a.fitsOn ? { text: affordFitsOn(a.fitsOn, i.lang), tone: 'tight' }
      : { text: t('not-in-sight-yet', i.lang), tone: 'ink-2' };
```

(drop `daysLeft`, `decideNow`, `decideInDays`, `daysBetween`, `toIso` and `parkedAmount` meta use only if unused; keep `meta: parkedAmount(...)` and rename its English via the prototype: the frame's meta is `€ 599 saved`, so change the composer `parkedAmount` call's string: `grep -n "parkedAmount" src/i18n/compose.ts` and make it `tr(\`${amount} saved\`, lang)` with its rules renamed in the prototype (`'€ N parked'` to `'€ N saved'`, NL `€ N bewaard`, AR `N محفوظ`) in Task 1's strings; add that rule pair there if the grep shows the old rule `parked`.) In `useWishlist()`'s `queryFn`, after `listWishlist`, load answers once:

```ts
      const ctx = demo ? DEMO_AFFORD : await loadAffordContext(db, new Date());
      const answers = ctx.ready ? new Map(wishlist.filter((w) => w.status === 'parked').map((w) => [w.id, affordAnswer({ amountCents: w.amountCents, target: ctx.target, later: ctx.later, buffer: ctx.buffer })])) : undefined;
```
and pass `answers` to `buildWishlist`. Add the imports (`affordAnswer`, `loadAffordContext`, `DEMO_AFFORD`, `affordFitsOn`) and add `'accounts', 'cycles'`... to the `wishlist` query root: `QUERY_READS.wishlist` becomes `['plan', 'sharing', 'transactions', 'settings', 'accounts', 'cycles']`.

- [ ] **Step 9: Run to verify they pass; the perf budget**

Run: `npx jest src/hooks/__tests__/useAfford.test.ts src/hooks/__tests__/wishlistLive.test.ts src/hooks/__tests__/queryKeys.test.ts`
Expected: PASS.

Register the new reads in `src/hooks/__tests__/hooks.perf.test.ts` the way `useWishlist` is registered (`grep -n "useWishlist" src/hooks/__tests__/hooks.perf.test.ts`): add `useAfford`-side `useAffordContext` to the imports, to `H`, to the timed list as `{ name: 'useAffordContext', hook: () => H.useAffordContext(null), langs: undefined }`, and to the name list. Then run `npx jest --runInBand --testPathIgnorePatterns=/node_modules/ src/hooks/__tests__/hooks.perf.test.ts`.
Expected: PASS: each at most 10 ms and 15 statements (`useAffordContext` is `currentCycle` 2 + `loadCycleInputs` 3 + goals 1 + household 1 + members 1 = 8), `useWishlist` unchanged in kind, no statement scans transactions, receipts, receipt_items or alerts without an index.

- [ ] **Step 10: Commit**

```bash
git add src/i18n src/hooks src/data/demo/afford.ts
git commit -m "feat(afford): sentences, query keys and hooks; wishes show their live answer" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: The sheet and the entry points

**Files:**
- Create: `src/components/sheets/Afford.tsx`
- Modify: `src/components/Verdict.tsx` (words yes, notYet, no), `src/components/sheets/index.ts`, `src/state/overlay.ts:3` and `:42` (add `afford`, remove `check`)
- Modify: every caller of `openSheet('check'` (`grep -rn "openSheet('check'" src`)
- Delete: `src/components/sheets/Check.tsx`; its cases in `src/components/sheets/__tests__/sheets.test.tsx`
- Test: `src/components/sheets/__tests__/Afford.test.tsx`, `src/components/__tests__/Verdict.test.tsx` (adapt the existing one if present)

**Interfaces:**
- Consumes: `useAffordOutcome`, `useCheaperShop`, `affordLines`, `useAddAffordWish` (Task 6), `useSaveGoal` (existing), `parseWhen`, `inferKind` (Task 3), `AmountInput`, `TextField`, `Chip`, `Switch`, `Verdict`, `useSheetSticky`.
- Produces: sheet `afford` with props `{ label?: string; amountText?: string }` (a product title shared into Kompas pre-fills the name, as `Check` did); `Verdict({ word: 'yes' | 'notYet' | 'no', lines: string[] })`.

- [ ] **Step 1: Write the failing sheet test**

`src/components/sheets/__tests__/Afford.test.tsx` (harness copied from `src/components/sheets/__tests__/wishSheets.test.tsx`: `renderSheet`, the session reset with `demo: true`, the overlay store; read it first with `sed -n 1,60p src/components/sheets/__tests__/wishSheets.test.tsx`):

```tsx
import { fireEvent, screen } from '@testing-library/react-native';
import { Afford } from '../Afford';
import { renderSheet } from './sheetHarness'; // the harness wishSheets.test.tsx builds on; copy its local helpers here if it has no shared file

// Spec §6: the answer follows what is typed; a not-yet offers a wish, a no offers a savings goal.
const mockAddWish = jest.fn(async (..._a: unknown[]) => 7);
const mockSaveGoal = jest.fn(async (..._a: unknown[]) => 1);
jest.mock('@/hooks/usePlanWrites', () => ({ ...jest.requireActual('@/hooks/usePlanWrites'), useAddAffordWish: () => ({ mutateAsync: mockAddWish }), useSaveGoal: () => ({ mutateAsync: mockSaveGoal }) }));

beforeEach(() => { mockAddWish.mockClear(); mockSaveGoal.mockClear(); });

test('the demo opens on the yes frame: sum, what is still to pay, the cheaper shop', async () => {
  renderSheet(<Afford label="Sneakers" amountText="120" />, { demo: true });
  expect(await screen.findByText('Yes, you can.')).toBeTruthy();
  expect(screen.getByText('Left to spend €480 − this €120 = €360 for 10 days')).toBeTruthy();
  expect(screen.getByText('Includes €150 still to pay before payday: Rent share, Klarna')).toBeTruthy();
  expect(screen.getByText('Cheaper at Lidl for €99')).toBeTruthy();
});

test('a bigger amount turns it into not yet, and Save as wish saves your share and the date it fits', async () => {
  renderSheet(<Afford label="Headphones" amountText="350" />, { demo: false, afford: 'demoContext' });
  expect(await screen.findByText('Not yet.')).toBeTruthy();
  fireEvent.press(screen.getByText('Save as wish'));
  expect(mockAddWish).toHaveBeenCalledWith({ label: 'Headphones', amountCents: 35000, fitsOn: '2026-09-24', kind: 'product' });
});

test('a very big amount is a no with a plan, and the plan is saved as a savings goal', async () => {
  renderSheet(<Afford label="Weekend in Rome" amountText="2000" />, { demo: false, afford: 'demoContext' });
  expect(await screen.findByText('No, not now.')).toBeTruthy();
  fireEvent.press(screen.getByText('Save as a savings goal'));
  expect(mockSaveGoal).toHaveBeenCalledWith(expect.objectContaining({ label: 'Weekend in Rome', targetCents: 200000, monthlyContributionCents: 66667, deadline: '2026-11-24', manualBalanceCents: 0 }));
});

test('an empty name is refused with the quiet error and nothing is saved', async () => {
  renderSheet(<Afford amountText="350" />, { demo: false, afford: 'demoContext' });
  fireEvent.press(await screen.findByText('Save as wish'));
  expect(screen.getByText('Enter a name')).toBeTruthy();
  expect(mockAddWish).not.toHaveBeenCalled();
});

test('a date it cannot read says so and uses this period', async () => {
  renderSheet(<Afford label="x" amountText="120" />, { demo: false, afford: 'demoContext' });
  fireEvent.changeText(await screen.findByLabelText('When? (optional)'), 'blah');
  expect(screen.getByText('We could not read that date. Using this period.')).toBeTruthy();
});

test('no income yet: one instruction, no answer', async () => {
  renderSheet(<Afford label="x" amountText="120" />, { demo: false, afford: 'notReady' });
  expect(await screen.findByText('Add your income first, then Kompas can check this.')).toBeTruthy();
  expect(screen.queryByText('Yes, you can.')).toBeNull();
});
```

(The harness's `afford: 'demoContext' | 'notReady'` option mocks `@/hooks/useAfford`'s `useAffordContext` to return `DEMO_AFFORD` or `{ ...DEMO_AFFORD, ready: false }`; add that one option to the helper the way its `demo` option is written. The exact English strings come from `i18n/en.json`: `Enter a name` is the existing `enter-a-name` string; check the generated text with `node -e "console.log(require('./i18n/en.json')['enter-a-name'])"` and use it.)

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/components/sheets/__tests__/Afford.test.tsx`
Expected: FAIL, `Cannot find module '../Afford'`.

- [ ] **Step 3: Implement the Verdict change and the sheet**

`src/components/Verdict.tsx`: replace the two maps and the prop type:

```tsx
// prototype/parts/1-head.html `.verdict`, with the three answers of "Can I afford it?" (spec §6): the budget-status colours, because
// the answer is a budget verdict (yes = fine, not yet = tight, no = over).
type Word = 'yes' | 'notYet' | 'no';
const WORD_ID: Record<Word, string> = { yes: 'yes-you-can', notYet: 'not-yet', no: 'no-not-now' };
const WORD_STATUS: Record<Word, 'fine' | 'tight' | 'over'> = { yes: 'fine', notYet: 'tight', no: 'over' };

export function Verdict({ word, lines }: { word: Word; lines: string[] }) {
```
(the body is unchanged.) If the generated ids carry a suffix (Task 1 step 7), use the generated ones in `WORD_ID`.

`src/components/sheets/Afford.tsx`:

```tsx
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { Switch } from '../Switch';
import { AmountInput, textToCents } from '../AmountInput';
import { Verdict } from '../Verdict';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { inferKind, parseWhen } from '@/engine/affordText';
import type { SplitChoice } from '@/engine/afford';
import { affordLines, useAffordOutcome, useCheaperShop } from '@/hooks/useAfford';
import { useAddAffordWish, useSaveGoal } from '@/hooks/usePlanWrites';
import { log, safeErr } from '@/lib/log';
import { t } from '@/i18n';

// prototype/parts/areas/shell-sheets.html Sheet/Afford (+ -NotYet, -No, -Shared) (spec 2026-10-05 §6): what, how much, when (optional), then
// the answer. The answer is computed in memory from one read (useAffordOutcome); a shared purchase counts only your share. Not yet
// offers a wish (it comes up on the day it fits); no offers the saving plan as a savings goal. Demo: the frames' own figures, writes nothing.
type Mode = 'equal' | 'income' | 'custom';

export function Afford({ label, amountText: amountProp }: { label?: string; amountText?: string } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const today = amsterdamDay(useClock());
  const addWish = useAddAffordWish();
  const saveGoal = useSaveGoal();
  const [what, setWhat] = useState(label ?? '');
  const [amountCents, setAmountCents] = useState<number | null>(() => (amountProp ? textToCents(amountProp, lang) : null));
  const [whenText, setWhenText] = useState('');
  const [shared, setShared] = useState(false);
  const [mode, setMode] = useState<Mode>('equal');
  const [mine, setMine] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const when = useMemo(() => parseWhen(whenText, today), [whenText, today]);
  const kind = useMemo(() => inferKind(what), [what]);
  const choice = useMemo<SplitChoice | null>(() => (!shared ? null : mode === 'custom' ? { mode: 'custom', yourCents: mine ?? 0 } : { mode }), [shared, mode, mine]);
  const { context, result, yourCents } = useAffordOutcome({ amountCents, on: when.on, choice });
  const cheaper = useCheaperShop(what, amountCents, kind);
  const lines = useMemo(() => (result ? affordLines(result, { lang, cheaper }) : []), [result, lang, cheaper]);

  async function saveWish() {
    const name = what.trim();
    if (!name) return setError(t('enter-a-name', lang));
    if (!result || result.answer !== 'notYet') return;
    if (demo) { closeSheet(); return showToast(t('saved-as-a-wish', lang)); }
    try {
      await addWish.mutateAsync({ label: name, amountCents: yourCents, fitsOn: result.fitsOn, kind });
      closeSheet();
      showToast(t('saved-as-a-wish', lang));
    } catch (e) { log.error('afford wish failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); }
  }
  async function saveAsGoal() {
    const name = what.trim();
    if (!name) return setError(t('enter-a-name', lang));
    if (!result?.plan) return;
    if (demo) { closeSheet(); return showToast(t('saved-as-a-savings-goal', lang)); }
    try {
      await saveGoal.mutateAsync({ label: name, targetCents: yourCents, monthlyContributionCents: result.plan.perPeriodCents, deadline: result.plan.readyOn, manualBalanceCents: 0 });
      closeSheet();
      showToast(t('saved-as-a-savings-goal', lang));
    } catch (e) { log.error('afford goal failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); }
  }

  useSheetSticky(
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
      {result?.answer === 'notYet' ? <View style={{ flex: 1 }}><Button label={t('save-as-wish', lang)} variant="primary" onPress={() => { void saveWish(); }} /></View> : null}
      {result?.answer === 'no' && result.plan ? <View style={{ flex: 1 }}><Button label={t('save-as-a-savings-goal', lang)} variant="primary" onPress={() => { void saveAsGoal(); }} /></View> : null}
      <View style={{ flex: 1 }}><Button label={t('close', lang)} variant="secondary" onPress={closeSheet} /></View>
    </View>,
  );

  if (!context) return null;
  return (
    <>
      <Txt style="title">{t('can-i-afford-it', lang)}</Txt>
      <TextField label={t('what-is-it', lang)} value={what} onChangeText={(v) => { setWhat(v); setError(null); }} autoFocus={!label} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('how-much', lang)}</Txt>
        <AmountInput valueCents={amountCents} initialText={amountProp} onChange={(c) => setAmountCents(c)} />
      </View>
      <TextField label={t('when-optional', lang)} value={whenText} onChangeText={setWhenText} placeholder={t('this-saturday-in-march', lang)} />
      {!when.understood ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 6 }}>{t('we-could-not-read-that-date-using-this-period', lang)}</Txt> : null}
      {context.split ? (
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 48, marginTop: 8 }}>
            <Txt>{t('shared-with-my-partner', lang)}</Txt>
            <Switch value={shared} onValueChange={setShared} />
          </View>
          {shared ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Chip filter pressed={mode === 'equal'} label={t('half', lang)} onPress={() => setMode('equal')} />
              <Chip filter pressed={mode === 'income'} label={t('by-income', lang)} onPress={() => setMode('income')} />
              <Chip filter pressed={mode === 'custom'} label={t('your-share', lang)} onPress={() => setMode('custom')} />
            </View>
          ) : null}
          {shared && mode === 'custom' ? <View style={{ marginTop: 12 }}><AmountInput valueCents={mine} onChange={(c) => setMine(c)} /></View> : null}
        </>
      ) : null}
      {!context.ready ? (
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 20 }}>{t('add-your-income-first-then-kompas-can-check-this', lang)}</Txt>
      ) : result ? <Verdict word={result.answer} lines={lines} /> : null}
      {result?.answer === 'notYet' ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('we-remind-you-when-it-fits', lang)}</Txt> : null}
      {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
    </>
  );
}
```

(`Chip` with `filter` and `pressed` and `Switch` with `value` / `onValueChange` are used as in `Transactions` and the Settings rows: check their prop names with `grep -n "export function Chip\|export function Switch" -A6 src/components/Chip.tsx src/components/Switch.tsx` and adapt the three call sites if they differ. `useSaveGoal` is the existing `usePlanWrites` export; its `GoalInput` carries exactly these fields.)

Registry and ids: in `src/components/sheets/index.ts` replace the `'check'` line with `'afford': () => require('./Afford').Afford,`; in `src/state/overlay.ts` replace `'check'` by `'afford'` in the `SheetId` union and in `SHEET_IDS`. The `wish` sheet keeps being opened from the Wishes screen; remove the `label`/`amountText`/`categoryKey` hand-off from `Check` only (the `Wish` sheet's props are optional).

Entry points: run `grep -rn "openSheet('check'" src app` and replace each with `openSheet('afford'` (the Today button, the + sheet entry and the Plan hub row from C3, and the shared-product share intent that passed `{ label }`); keep the props. Delete `src/components/sheets/Check.tsx` and the `Check` cases of `sheets.test.tsx` (`grep -n "Check" src/components/sheets/__tests__/sheets.test.tsx`).

- [ ] **Step 4: Run to verify it passes**

Run: `npx tsc --noEmit && npx jest src/components src/state`
Expected: PASS (the registry test confirms `afford` has an entry and a prototype frame).

- [ ] **Step 5: Visual check of the four frames**

Run: `npm run visual:static` (one terminal) and `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "sh-afford"` (another).
Expected: PASS for `sh-afford`, `sh-afford-notyet`, `sh-afford-no`, `sh-afford-shared` in en (the sheets are EN-only references). The four sheet routes open `Afford` with the frame's own inputs: map the sheet id to props in the sheet route glue the way `sh-decide` and `sh-wish` are mapped (`grep -rn "sh-decide" src app | head`): `sh-afford` to `{ label: 'Sneakers', amountText: '120' }`, `sh-afford-notyet` to `{ label: 'Headphones', amountText: '350' }`, `sh-afford-no` to `{ label: 'Weekend in Rome', amountText: '2000' }`, `sh-afford-shared` to `{ label: 'Sofa', amountText: '120', demoShared: true }` (the last prop turns the switch on with the half split, demo only). Set the four `sh-afford*` entries in `routes.json` to `done`.

- [ ] **Step 6: Commit**

```bash
git add -A src tools/design-sync/tests/routes.json
git commit -m "feat(afford): the Can I afford it? sheet; entry points open it" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Wishes screen, the decide sheet, routes

**Files:**
- Modify: `src/screens/PlanWishlist.tsx`, `src/components/sheets/WishDecide.tsx` (the route file `app/(tabs)/plan/wishlist.tsx` already renders `PlanWishlist` and does not change)
- Modify: `src/hooks/usePurchaseCheck.ts` (deleted in Task 10)
- Test: `src/screens/__tests__/PlanWishlist.test.tsx` (adapted), `src/components/sheets/__tests__/wishSheets.test.tsx` (adapted)

**Interfaces:**
- Consumes: `useWishlist` (Task 6), `useAffordOutcome` (Task 6), `affordLines`, `useDecideWish`.
- Produces: route `/plan/wishlist` (`?state=empty|shared` in demo); `WishDecide` shows the live answer lines.

- [ ] **Step 1: Write the failing tests**

`src/screens/__tests__/PlanWishlist.test.tsx` (copy the harness of the existing `PlanWishlist.test.tsx`: `sed -n 1,40p src/screens/__tests__/PlanWishlist.test.tsx`):

```tsx
import { fireEvent, screen } from '@testing-library/react-native';
import { PlanWishlist } from '../PlanWishlist';
import { renderScreen } from '@/test-utils/renderScreen'; // the helper PlanWishlist.test.tsx builds on

const openSheet = jest.fn();
jest.mock('@/state/overlay', () => ({ ...jest.requireActual('@/state/overlay'), useOverlay: (sel: (s: unknown) => unknown) => sel({ openSheet }) }));
beforeEach(() => openSheet.mockClear());

test('the demo wishes show their live answers and the saved total', async () => {
  renderScreen(<PlanWishlist />, { demo: true });
  expect(await screen.findByText('Wishes')).toBeTruthy();
  expect(screen.getByText('Fits now')).toBeTruthy();
  expect(screen.getByText('Fits on 24 Sep')).toBeTruthy();
  expect(screen.getByText('Not in sight yet')).toBeTruthy();
});

test('a wish opens its decide sheet; the button opens Can I afford it?', async () => {
  renderScreen(<PlanWishlist />, { demo: true });
  fireEvent.press(await screen.findByText('Sneakers'));
  expect(openSheet).toHaveBeenCalledWith('decide', expect.objectContaining({ label: 'Sneakers' }));
  fireEvent.press(screen.getByText('Can I afford it?'));
  expect(openSheet).toHaveBeenCalledWith('afford');
});

test('the empty state is one instruction with one button', async () => {
  renderScreen(<PlanWishlist />, { demo: true, state: 'empty' });
  expect(await screen.findByText('Nothing saved yet. Check what you want to buy and save what is not possible yet.')).toBeTruthy();
  fireEvent.press(screen.getByText('Check something'));
  expect(openSheet).toHaveBeenCalledWith('afford');
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest src/screens/__tests__/PlanWishlist.test.tsx`
Expected: FAIL (the screen still shows the old verdict words and has no empty state).

- [ ] **Step 3: Implement**

`src/screens/PlanWishlist.tsx`: change: the `testID` to `screen-plan-wishlist${…-shared}` (and `-empty` when the list is empty); the title to `t('wishes', lang)`; the row's `tone` colours from `item.status.tone` (`'fine'` uses `color.fine`); the tile to a `bookmark` tile coloured by kind (`categoryColor` of the wish's `categoryKey` when set, else `color.brand`); when `model.items.length === 0` render the `EmptyState` (`icon="bookmark"`, text `nothing-saved-yet-check-what-you-want-to-buy-and-save-what-is-not-possible-yet`, action `check-something` opening `openSheet('afford')`); after the list a secondary `Button` `can-i-afford-it` opening `openSheet('afford')`. The row `onPress` is unchanged (`openSheet('decide', item.decide)`).

`src/components/sheets/WishDecide.tsx`: replace the `checkVerdict` use with the live answer: remove the imports of `Verdict`'s old words, `useToday`, `useCategories` (keep `useCategories` for the bought toast label), `checkVerdict`; add

```tsx
  const { result } = useAffordOutcome({ amountCents: demo ? null : amountCents ?? null, on: null, choice: null });
  const lines = result ? affordLines(result, { lang, cheaper: null }) : [];
```
and render `{demo ? <static frame lines as today, now the yes frame text via t() ids> : result ? <Verdict word={result.answer} lines={lines} /> : null}`. The demo static block uses the frame's text: the word `yes-you-can`, the line composed by `affordSumLine(DEMO_AFFORD sums)`; simplest: in demo call `useAffordOutcome` with `amountCents: 8000` (the demo wish) so the same code path draws it (`DEMO_AFFORD` is what `useAffordContext` returns in demo). Delete the `verdict` and `categoryLabel`-only code paths that read `checkVerdict`.

Adapt `src/components/sheets/__tests__/wishSheets.test.tsx`: the WishDecide cases that expect `checkVerdict` text now expect `Yes, you can.` for a small amount and `Not yet.` for an amount above half of Left to spend, with `useAffordContext` mocked as in Task 7's harness option.

- [ ] **Step 4: Run to verify they pass**

Run: `npx tsc --noEmit && npx jest src/screens src/components/sheets`
Expected: PASS.

- [ ] **Step 5: Visual check**

Run: `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "plan-wishlist|sh-decide"`
Expected: PASS in en, nl and ar. Set `plan-wishlist`, `plan-wishlist-empty`, `plan-wishlist-shared` to `done` in `routes.json`.

- [ ] **Step 6: Commit**

```bash
git add -A src app tools/design-sync/tests/routes.json
git commit -m "feat(afford): the Wishes screen with live answers" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: The Assistant: the tool and the prefilled question

**Files:**
- Modify: `src/integrations/llm/tools/read.ts:173-190` (`check_purchase`), the `simulate_plan` description
- Modify: `src/screens/Chat.tsx:43` (prefill from `?ask=`), `src/navigation/legacyRoutes.json` (`/plan/what-if` to `/assistant?ask=what-if`), `src/navigation/__tests__/legacyRoutes.test.ts` (its row)
- Delete: `src/screens/PlanWhatIf.tsx`, `src/screens/__tests__/PlanWhatIf.test.tsx`, `src/hooks/useWhatIf.ts`, `src/hooks/__tests__/useWhatIf.test.ts`, `src/hooks/__tests__/useWhatIfSave.test.ts`
- Modify: `src/hooks/queryKeys.ts` (remove the `whatIf` root and `whatIfSave` write if nothing else uses them), `src/hooks/__tests__/hooks.perf.test.ts`, `src/hooks/__tests__/plan.test.ts`, `src/hooks/__tests__/realEmpty.test.ts` (drop their What-if cases)
- Test: `src/integrations/llm/__tests__/read-tools.test.ts` (extended), `src/screens/__tests__/ChatPrefill.test.tsx`

**Interfaces:**
- Consumes: `loadAffordContext`, `affordAnswer`, `yourShare` (Tasks 2, 5).
- Produces: tool `check_purchase` with input `{ amount_cents: int > 0, on?: 'yyyy-MM-dd', shared?: 'equal' | 'income', category?: string, label?: string }` and result `{ word, answer, reason, amount_cents, your_share_cents, sum: { left_cents, this_cents, remaining_cents, days, per_day_after_cents, due_cents }, fits_on, plan: { per_period_cents, periods, ready_on } | null, as_of, cycle }`; the Assistant's input starts with "What if I cancel something?" for `/chat?ask=what-if`.

- [ ] **Step 1: Write the failing tests**

Add to `src/integrations/llm/__tests__/read-tools.test.ts` after the existing `check_purchase` test:

```ts
test('check_purchase answers yes, not yet or no with the sum, the date it fits and a plan', async () => {
  const yes = await call('check_purchase', { amount_cents: 2000 });
  expect(yes).toMatchObject({ answer: 'yes', word: 'fits', plan: null });
  expect(yes.sum).toEqual(expect.objectContaining({ this_cents: 2000, left_cents: expect.any(Number), remaining_cents: expect.any(Number), days: expect.any(Number) }));
  const no = await call('check_purchase', { amount_cents: 5_000_000 });
  expect(no).toMatchObject({ answer: 'no', word: 'notNow', fits_on: null });
  const later = await call('check_purchase', { amount_cents: 2000, on: '2026-11-20' });
  expect(later.cycle).toBeDefined();
  expect(['yes', 'notYet', 'no']).toContain(later.answer);
});

test('check_purchase refuses a date that is not yyyy-MM-dd', async () => {
  const r = await runTool('check_purchase', JSON.stringify({ amount_cents: 2000, on: 'next saturday' }), ctx);
  expect(r).toEqual({ ok: false, error: expect.stringContaining('invalid arguments') });
});
```

`src/screens/__tests__/ChatPrefill.test.tsx` (harness copied from `Chat.test.tsx`):

```tsx
import { screen } from '@testing-library/react-native';
import { Chat } from '../Chat';
import { renderScreen } from '@/test-utils/renderScreen';

let params: Record<string, string> = {};
jest.mock('expo-router', () => ({ ...jest.requireActual('expo-router'), useLocalSearchParams: () => params }));

test('ask=what-if opens the Assistant with the what-if question in the input, not sent', async () => {
  params = { ask: 'what-if' };
  renderScreen(<Chat />, { demo: true });
  expect((await screen.findByDisplayValue('What if I cancel something?'))).toBeTruthy();
});

test('without ask the input starts empty', async () => {
  params = {};
  renderScreen(<Chat />, { demo: true });
  expect(screen.queryByDisplayValue('What if I cancel something?')).toBeNull();
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest src/integrations/llm/__tests__/read-tools.test.ts src/screens/__tests__/ChatPrefill.test.tsx`
Expected: FAIL (no `answer`, no `on` argument; the input starts empty).

- [ ] **Step 3: Implement the tool**

In `src/integrations/llm/tools/read.ts` replace the `check_purchase` definition with:

```ts
defineTool({
  name: 'check_purchase',
  description: 'Can the owner afford a purchase of amount_cents (integer cents), optionally on a date (on, yyyy-MM-dd) and shared with their partner (shared: equal or income; only the owner\'s share counts)? Read-only. answer is yes|notYet|no. sum has left_cents (Left to spend of the period the purchase falls in, already after fixed costs, instalments and set-aside), this_cents (the owner\'s share), remaining_cents (negative = below zero), days and per_day_after_cents; due_cents is what is still to pay before payday and is already inside left_cents. fits_on is the payday a notYet fits; plan is a saving plan { per_period_cents, periods, ready_on } for a no. word (fits|tight|notNow) is the same answer for older callers. For "what if I cancel X" or "what if I cut Y" use simulate_plan instead.',
  input: z.object({
    amount_cents: z.number().int().positive(),
    on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    shared: z.enum(['equal', 'income']).optional(),
    category: z.string().optional(), // accepted for older callers; the answer no longer depends on it
    label: z.string().max(80).optional(),
  }).strip(),
  run: async (a, ctx) => {
    const c = await loadAffordContext(ctx.db, ctx.now, { on: a.on ?? null, payday: ctx.payday, salaryDates: ctx.salaryDates });
    const mine = yourShare(a.amount_cents, a.shared ? { mode: a.shared } : null, c.split);
    const r = affordAnswer({ amountCents: mine, fullCents: a.amount_cents, target: c.target, later: c.later, buffer: c.buffer });
    return envelope(ctx, 0, {
      word: { yes: 'fits', notYet: 'tight', no: 'notNow' }[r.answer], answer: r.answer, reason: r.reason, amount_cents: a.amount_cents, your_share_cents: mine,
      sum: { left_cents: r.sum.leftCents, this_cents: r.sum.thisCents, remaining_cents: r.sum.remainingCents, days: r.sum.days, per_day_after_cents: r.sum.perDayAfterCents, due_cents: r.sum.dueCents },
      fits_on: r.fitsOn, plan: r.plan && { per_period_cents: r.plan.perPeriodCents, periods: r.plan.periods, ready_on: r.plan.readyOn },
    });
  },
});
```

Add the imports at the top of the file: `import { affordAnswer, yourShare } from '@/engine/afford';` and `import { loadAffordContext } from '@/services/afford/context';`; remove the now-unused `purchaseCheck` import. In the `simulate_plan` description start with `What-if for the current pay cycle (what if I cancel a fixed cost, cut a budget or save more), without saving anything:` and keep the rest.

(The ToolCtx-supplied `payday` and `salaryDates` reach `loadAffordContext` so the tool and the screens agree. `envelope` adds `as_of` and the current cycle, and the result passes `assertMinimised`: it holds numbers and dates only.)

- [ ] **Step 4: Implement the prefill and remove What-if**

`src/screens/Chat.tsx`: add `import { useLocalSearchParams } from 'expo-router';` next to the existing `useRouter` import, and replace `const [value, setValue] = useState('');` with:

```tsx
  const { ask: askParam } = useLocalSearchParams<{ ask?: string }>();
  // /assistant?ask=what-if (the old What-if route, through C3's legacy table) opens the Assistant with the question ready to send.
  const [value, setValue] = useState(() => (askParam === 'what-if' ? t('what-if-i-cancel-something', lang) : ''));
```
(`lang` is declared above this line in the component; the `ask` function declared below keeps its own name, so the param is named `askParam`.)

In `src/navigation/legacyRoutes.json` change `{ "from": "/plan/what-if", "to": "/plan" }` to `{ "to": "/assistant?ask=what-if" }` with the same `from`, change the matching pair in `legacyRoutes.test.ts` (`['/plan/what-if', '/assistant?ask=what-if']`), and run `node tools/clarity/gen-legacy-stubs.mjs` (the generated stub in `app/(legacy)/` is rewritten; never hand-edit it). Delete the What-if files listed above. Run `grep -rn "useWhatIf\|PlanWhatIf\|whatIfSave\|'whatIf'" src app tools --include=*.ts --include=*.tsx --include=*.mjs --include=*.json` and remove every remaining reference: the hooks perf registrations (`useWhatIf` in `H`, the timed list and both name lists), the `QUERY_READS.whatIf` root, `WRITE_AREAS.whatIfSave`, the `plan.test.ts` and `realEmpty.test.ts` cases, and the What-if row of the Plan hub (C2 removed it from the frame; remove the component row if it remains). The `simulate` engine in `src/engine/whatIf.ts` stays: `src/engine/plan.ts` uses it.

- [ ] **Step 5: Run to verify they pass**

Run: `npx tsc --noEmit && npx jest src/integrations/llm src/screens/__tests__/ChatPrefill.test.tsx src/hooks`
Expected: PASS (`chatRouting` still prefetches `check_purchase` with `{ amount_cents }`, the recorded wire fixtures still name the tool).

- [ ] **Step 6: Commit**

```bash
git add -A src app
git commit -m "feat(afford): the Assistant answers Can I afford it?; What-if folds into the Assistant" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Remove the superseded check, and the gates

**Files:**
- Delete: `src/engine/purchaseCheck.ts`, `src/engine/__tests__/purchaseCheck.test.ts`, `src/hooks/usePurchaseCheck.ts`
- Modify: `src/components/sheets/__tests__/sheets.test.tsx` (any remaining `purchaseCheck` import)
- Test: the full gates

**Interfaces:** none new.

- [ ] **Step 1: Confirm nothing still uses the old check**

Run: `grep -rn "purchaseCheck\|usePurchaseCheck\|checkVerdict\|daysOfAllowance\|categoryAfter\|thenBelowZero" src app tools --include=*.ts --include=*.tsx -l`
Expected: only the files about to be deleted, `src/i18n/compose.ts` (the composers `daysOfAllowance`, `categoryAfter`, `thenBelowZero` stay until C12's string clean-up because their rules are still in the dictionaries; leave them), and their own tests. Any other hit is a caller to migrate to `affordAnswer` first.

- [ ] **Step 2: Delete**

Run: `git rm src/engine/purchaseCheck.ts src/engine/__tests__/purchaseCheck.test.ts src/hooks/usePurchaseCheck.ts`
Then fix the import errors `npx tsc --noEmit` reports.

- [ ] **Step 3: Types, drift, routes**

Run: `npx tsc --noEmit && node tools/design-sync/check-drift.mjs && node tools/design-sync/gen-strings.mjs --check`
Expected: no type errors; drift 0 problems; strings clean. Every `plan-wishlist*` and `sh-afford*` entry in `routes.json` is `done` (the routes check in `tools/design-sync/tests/routes-smoke.spec.ts` fails on a `planned` one).

- [ ] **Step 4: Unit and perf tests**

Run: `npx jest --clearCache && npm test -- --ci`
Expected: PASS, including the serial perf suites (`useAffordContext` and `useWishlist` within budget).

- [ ] **Step 5: Visual suite on a static export**

Run: `npm run visual:static` and, in another terminal, `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts`
Expected: PASS for every screen and sheet in en, nl and ar, and the back-nav spec extended with: `/plan/what-if` lands on `/assistant` with the question in the input; the Today button opens the sheet and Back closes it. Add those two cases to `tools/design-sync/tests/back-nav.spec.ts` in the shape of its existing cases.

- [ ] **Step 6: Emulator pass on the AVD kompas-p8**

Check by hand with real data: (1) Today's "Can I afford it?" button, the + sheet entry and Plan's row all open the sheet; (2) type "Sneakers", € 80: Yes with the sum equal to the figure on Today (open Today's Left to spend explanation and compare the first term); (3) a bigger amount gives Not yet with "Fits on" the payday, Save as wish adds a row on Wishes with "Fits on …", and `adb shell dumpsys alarm | grep kompas` shows one alert for that day at 18:00; (4) a very big amount gives No and "Save as a savings goal" adds a Savings goal with the monthly amount and deadline shown in the answer; (5) type "in March" in When: the sentence's Left to spend is that period's; type "blah": the quiet note appears; (6) with a household paired, switch "Shared with my partner" on: "Your share is … of …" and the sum use your share, and Half and By income differ when incomes differ; (7) ask the Assistant "can I afford a € 350 weekend?": it answers with the same yes/not yet/no and the same sum, and `/plan/what-if` (via `adb shell am start -a android.intent.action.VIEW -d "kompas:///plan/what-if"`) opens the Assistant with the what-if question in the input; (8) Arabic: the sum sentence reads right to left, amounts and dates stay left to right; (9) a phone with no income set shows "Add your income first" in the sheet.

- [ ] **Step 7: Hand-off note**

In the PR description record the Rulings that affect others: the `check_purchase` name kept (C9 renames it), C3's legacy row for `/plan/what-if` now points to `/assistant?ask=what-if`, the migration number, and that C11's `cheapestShopFor` should replace `src/services/afford/cheaper.ts`'s body.

---

## Self-review

**Spec coverage (section 6):** entry points (Today button, + sheet, Plan, Assistant): Tasks 7 and 9 (the three UI entries are re-pointed, the Assistant tool and prefill). Input of a free text or name, an amount and an optional date, kind inferred and not asked: Tasks 3 and 7. Answer yes / not yet / no with the sum shown, "fits on" date: Tasks 2, 6, 7. "Not yet" offers Save as wish with a reminder when it fits: Tasks 4 (alert wiring), 7. "No" with the two reasons (buffer below one month of fixed costs, left below 0) offers a saving plan as a Savings goal: Tasks 2, 7. For a product the cheaper shop when price data knows it: Tasks 5, 6, 7. A shared purchase counts only your share: Tasks 2, 5, 7. Wishes as the saved not-yet answers, each showing when it fits, can be bought (recorded as a planned purchase through the existing `decideWish('bought')`, counted in the cycle until its debit arrives) or dropped: Tasks 4, 8. What-if folded into the Assistant: Task 9. Pure engine in `src/engine/afford.ts` tested on the Left to spend terms and the Due list: Task 2 (terms), Task 5 (the real cycle engine's figures and the dues from `q.remaining` and `q.instalments`).

**Placeholder scan:** no TBD. Three steps defer to a name the repo decides: the harness helper (`renderScreen`, `renderSheet`, `sheetHarness`) is the one the neighbouring test file already defines, with its path found by a stated `sed`; `Chip` and `Switch` prop names are checked by a stated `grep` with the fallback; the Task 1 icon and hue names are checked by a stated `grep`. The expected English strings that depend on `formatCents` spacing are read from a first run, with the structure fixed by the test.

**Type consistency:** `AffordPeriod`, `AffordResult`, `SplitChoice`, `AffordSplit` are defined once in `src/engine/afford.ts` (Task 2) and used unchanged by Tasks 5, 6, 7, 9. `AffordContext` is defined in Task 5 and consumed by Tasks 6, 7, 9. `addWish`'s new fields (Task 4) are the ones `useAddAffordWish` passes (Task 6). `Verdict`'s words `yes | notYet | no` equal `AffordAnswer` so Task 7 passes `result.answer` directly.

**Review Focus coverage:** below-zero and not-ready: Task 2 (`left -5000, days 0`), Task 5 (`ready: false`), Task 7 (the instruction line). Dates in the past or far ahead: Task 3 (parse), Task 5 (past date is this period, a later date is its period; `loadAffordContext` never loads more than the target plus three). Shared purchases: Task 2 (`yourShare` tests: odd cent, by income fallback, custom clamp, unpaired). Rounding and month ends: Task 2 (`addMonths` clamp, the plan never undershoots). A wish whose answer changed: Task 4 (alert route and `fits` by the engine rule), Task 6 (`wishlistLive`), Task 8 (the row shows the live answer).
