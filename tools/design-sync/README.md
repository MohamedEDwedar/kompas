# Design sync — keeping the app aligned with the prototype

The prototype (`prototype/kompas.html`) is the machine-readable source of truth. Figma is the human review surface (see `prototype/figma-plugin/README.md`). Three generated artefacts stop the code from drifting:

| Artefact | Generated from | Consumed by | Guard |
|---|---|---|---|
| `design/tokens.json` | the prototype's `:root` tokens | `theme/tokens.ts`, `theme/tokens.css` via `gen-theme.mjs` | `gen-theme.mjs --check` in CI |
| `design/strings.json` | the prototype's English source text and its `NL` / `AR` dictionaries (keyed by the English) | `i18n/*.json` via `gen-strings.mjs` | `gen-strings.mjs --check` in CI (also fails on a missing Dutch or Arabic entry; only a name on the prototype's `BRANDS` list in `9-i18n.html` whose entries read as the English is exempt) |
| `design/reference/<lang>/<id>.png` + `design/screens.json` | every prototype screen, sheet and dialog at 412 × 915 | `tests/visual.spec.ts` (Playwright `toHaveScreenshot`) | fails when a screen differs from its reference by more than its default threshold — 2 % for en/nl and EN-only sheets, 4 % for ar — or `KOMPAS_DIFF` when set (see "Tuning KOMPAS_DIFF" below) |

## Regenerate after a prototype change
1. `python prototype/build.py`
2. `node tools/design-sync/extract.mjs` → rewrites `design/tokens.json`, `design/strings.json`, `design/screens.json` from the prototype parts (no browser needed).
3. `node tools/design-sync/capture-run.mjs` → serves `prototype/` on 127.0.0.1:8765 (`python -m http.server`), launches the repo's own Playwright Chromium at `deviceScaleFactor: 1` and runs `capture.mjs`. Output: `design/reference/{en,nl,ar}/<id>.png`, sheets and dialogs under `en/`, the dark screens `capture.mjs` lists under `en-dark/` (the visual test does not compare them; check them by eye or with `?theme=dark`), each clipped to exactly 412 × 915 from the `#phone` bounding box. Run `npx playwright install chromium` once beforehand.
4. `node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`
5. `node tools/design-sync/gen-icons.mjs` → rewrites `src/components/icons.gen.ts` from the `<symbol id="i-…">` elements in `prototype/parts/2-shell.html`.
6. Commit `design/`, `theme/`, `i18n/` together with the prototype change.
7. After a prototype structure or wording change run `node tools/clarity/audit.mjs names` and `node tools/clarity/audit.mjs structure` (the menu and header rules are in `tools/clarity/menu-rules.mjs`; `audit.mjs table` and `i18n` check the name table and the dictionaries).

## Adding a string (English first)
English is the source language. New text is written in **English** in the prototype (`prototype/parts/*.html`; screens and sheets are in the area files `prototype/parts/areas/<area>-screens.html` and `<area>-sheets.html`); its
Dutch and Arabic go in the dictionaries, keyed by that English, at the anchor lines in `prototype/parts/10-extra-i18n.html`:
- `'English':'Dutch'` above the `/* NL anchor … */` line in `Object.assign(NL, {`;
- `'English':'Arabic'` above the `/* AR anchor … */` line in `Object.assign(AR, {`;
- a composed sentence ("€ 12 per day on average"): an English-anchored rule producing Dutch above the `/* RULES anchor … */`
  line in `RULES.push(`, and its Arabic partner at the same place above the `/* AR_RULES anchor … */` line in
  `AR_RULES.push(` — `extract.mjs` pairs `RULES[i]` with `AR_RULES[i]`.

Ids are slugs of the English (`tools/design-sync/ids.mjs`). A second Dutch or Arabic wording of the same English gets the key
`'<English>@2'` (the prototype shows the English without the marker; the id gets `-2`). `gen-strings.mjs` falls back to
English for a missing translation and `--check` fails on it. The prototype opens in English; `NL`, `AR`, `RULES` and
`AR_RULES` give Dutch and Arabic.

Every rule the app runs is anchored to a whole sentence (`^…$`): a rule that rewrites a word wherever it stands would
mangle plain English copy (`src/i18n/__tests__/fragmentRules.test.ts`). The app's `tr()` takes the first rule that
matches, the prototype's `t()` runs them all in turn, so a rule for a sentence shape goes above any broader rule it
would otherwise fall under.

## Numbers, amounts and dates
Each language shows its own notation: English `€1,234.56`, Dutch `€ 1.234,56`, Arabic `١٬٢٣٤٫٥٦ يورو` (Arabic-Indic
digits unless the owner chose Latin). Text in the prototype, the dictionaries and the rules writes every number in one
**source notation**, Dutch's own (`€ 1.234,56`, `2,8 s`), also in a new English rule or entry; the prototype's `t()`
and the app's `t()` / `tr()` show it in the language's own. The table is `NUMBER_FORMATS` in
`prototype/parts/9-i18n.html` (decimal and group marks, currency label and its place, sign spacing and bidi mark,
default digits); `gen-strings.mjs` writes it to `i18n/numbers.json` (month names to `i18n/months.json`), and
`src/lib/format.ts` reads it (`src/lib/__tests__/formatParity.test.ts` keeps both sides equal). A new currency or
language is one entry there.

## Wire into the app
- **Theme:** import from `theme/tokens.ts` only. Lint rule idea: forbid `#[0-9a-f]{6}` literals outside `theme/`.
- **Strings:** `i18n/<lang>.json` keyed by the slugs in `design/strings.json`; runtime sentences use `i18n/patterns.json` (the prototype's regex rules) so composed copy stays identical.
- **Routes:** `tests/routes.json` holds the new addresses. Old addresses live in `src/navigation/legacyTable.json` (one row per moved or removed route); `LegacyRedirect` sends a tap or an in-app link there. A cold link is rewritten before the router mounts: `index.js` imports `src/navigation/rewriteLegacyUrl` ahead of `expo-router/entry` on the web, and `app/+native-intent.tsx` does the same on native, so a cold old link equals a cold new link.
- **Visual tests:** the app must render the spec's demo dataset when `?demo=1` is present and switch language with `?lang=`. `tests/routes.json` maps every prototype screen and sheet to its route, and **the map is complete: every entry is `"done"`**, so the visual test guards all of them. The drift check fails if any prototype screen or sheet is missing from the map, and CI (`design-drift.yml`, drift job) fails if any entry is not `"done"`. So a new prototype screen, sheet or state must be added to `routes.json` **and implemented in the same PR** as the prototype change that introduces it; there is no `"planned"` backlog any more. (`KOMPAS_ALL=1` still runs `planned` entries locally, for a screen that is mid-build on a branch.)

  **Preferred: static web export.** Metro degrades under load — the dev server's `/assets/` font requests hang and every route blanks with no console error after enough load. `npx expo export -p web` produces `dist/` (a single-page app: one `index.html`, expo-router does client-side routing, so the static server needs SPA fallback — `serve@14.2.6 -s`, pinned so the gate doesn't move under an
  unrelated `serve` release). `npm run visual:static` does both (export + serve on :8090):
  ```
  npm run visual:static
  # in another terminal
  KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts visual
  ```
  Verified equal to a fresh dev server (task-12a, same commit — 8038590, 15 screens + 9 sheets `"done"`):
  identical suite result both ways (115 passed, 0 failed, 56 skipped) and all 54 per-test diff ratios
  (en/nl/ar screens + the EN-only sheets) matched to 4 decimal places — exact, not just inside the
  ±0.002 bar. sql.js's wasm is included in the export (`dist/assets/.../sql-wasm.*.wasm`); `?demo=1&lang=&state=&sheet=`,
  every done deep route (`/transactions/<id>`, `/receipts/<id>`, `/purchases/<id>`, `/receipts/1`)
  and every done `?sheet=` route resolve via the SPA fallback with no console errors.

  Dev server still works when you need HMR while building a screen:
  ```
  npm run web
  KOMPAS_APP_URL=http://localhost:8081 npx playwright test -c tools/design-sync/playwright.config.ts visual
  ```
  Demo mode seeds `kompas-demo.db` from `src/data/demo/`; `?state=` selects an overlay from `src/data/demo/states.ts`.

  Set `KOMPAS_CHROMIUM=<path>` when the Chromium build Playwright pins is not installed (a sandbox with a preinstalled
  browser, e.g. `/opt/pw-browsers/chromium`): `capture-run.mjs` and `playwright.config.ts` both launch that binary. Use
  it only to check a screen against the prototype locally. The committed references come from Windows Chromium
  (`capture-references.yml`), so throw away locally captured PNGs (`git checkout -- design/reference && git clean -fd
  design/reference`). Also expect a few percent of font-only difference when Google Fonts is unreachable and the
  prototype falls back to system fonts.

  Set `KOMPAS_RATIO_LOG=1` to print each test's actual pixel-diff ratio (`RATIO <lang> <id> <ratio>`) to the console — a diagnostic added for the static-export comparison (own pixel-compare, not Playwright's internal algorithm, so it's for comparing runs to each other, not a substitute for the `maxDiffPixelRatio` gate itself).

  Font rendering differs slightly between the prototype (Chrome) and a device — but only for Arabic. `visual.spec.ts`'s
  default threshold is **per language**: `en`/`nl` (and every EN-only sheet) 0.02, `ar` 0.04 — a correct en/nl screen
  measures ≤ 0.017, so 0.02 already has headroom without letting a real content/layout bug hide under it (task-9-fix-round-1:
  0.04 across the board let a missing chip and a missing section through on en/nl). Setting the `KOMPAS_DIFF` env var
  overrides every language unconditionally, for one-off local tuning — don't lower the per-language default in code for
  a single screen; if a `done` id can't get under its default for a reason that's demonstrably rendering noise rather
  than a content difference, leave it failing and say so (with the ratio and evidence) rather than loosening the gate.

  **References show the app only (2026-09-19):** `capture.mjs` strips the prototype's device chrome before shooting (the
  `#phone` 1px frame, rounded corners and shadow, and the fake `.statusbar`), screenshots with `animations: 'disabled'`,
  and both the capture and the visual test launch Chromium with `--disable-lcd-text`. Before this, every reference was
  offset by 1px and used a different text antialiasing than the app, which read as a diffuse 3–6 % diff on every screen.
  The app does not draw a status bar; on a device the OS does.

## Web database
On web the app has no native SQLite, so it uses [sql.js](https://sql.js.org/) (SQLite compiled to WebAssembly) behind drizzle's `sqlite-proxy` driver — see `src/data/db.web.ts`. Every query is proxied through that WASM instance instead of `expo-sqlite`, so the same drizzle schema and queries work unchanged on web and native.

## CI notes
The `visual` job runs on `windows-latest` against the static export (`visual:static`, above), not
`ubuntu-latest` against the Metro dev server: Linux Chromium's font rasterisation differs enough
from the Windows Chromium the references were captured on to push text-heavy screens over their
diff threshold with no real regression, and Metro wedges under CI load. `npm ci` there uses
`--ignore-scripts` — `better-sqlite3` (a devDependency, used by the fixture seeding test) tries to
build from source on that runner and fails; it ships win32 prebuilds, so skipping install scripts
is the fix, same as in local worktrees. References therefore come from Windows Chromium too: the
`Capture references` workflow (`.github/workflows/capture-references.yml`) runs `npm run capture` on
`windows-latest` for every pull request that touches `prototype/` (or on demand) and uploads
`design/reference` as the `references-windows` artifact; commit those files rather than a Linux or
macOS capture. Started by hand on a branch (Actions → Capture references → Run workflow), it commits the
changed references to that branch itself. The `drift` job still runs on `ubuntu-latest`, which builds
`better-sqlite3` from source fine (Python and build tools are preinstalled there).

## Review ritual
A design change goes **prototype → Figma (plugin re-push) → code**, never code first. A pull request that changes a screen includes the screen next to its Figma frame (frames are named `Screen/<id>` like the prototype), and the visual test must pass or its reference must be updated in the same PR with the prototype change that justifies it.
