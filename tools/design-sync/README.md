# Design sync — keeping the app aligned with the prototype

The prototype (`prototype/kompas.html`) is the machine-readable source of truth. Figma is the human review surface (see `prototype/figma-plugin/README.md`). Three generated artefacts stop the code from drifting:

| Artefact | Generated from | Consumed by | Guard |
|---|---|---|---|
| `design/tokens.json` | the prototype's `:root` tokens | `theme/tokens.ts`, `theme/tokens.css` via `gen-theme.mjs` | `gen-theme.mjs --check` in CI |
| `design/strings.json` | the prototype's EN/NL/AR dictionaries | `i18n/*.json` via `gen-strings.mjs` | `gen-strings.mjs --check` in CI (also fails on missing Arabic) |
| `design/reference/<lang>/<id>.png` + `design/screens.json` | every prototype screen, sheet and dialog at 412 × 915 | `tests/visual.spec.ts` (Playwright `toHaveScreenshot`) | fails when a screen differs from its reference by more than its default threshold — 2 % for en/nl and EN-only sheets, 4 % for ar — or `KOMPAS_DIFF` when set (see "Tuning KOMPAS_DIFF" below) |

## Regenerate after a prototype change
1. `python prototype/build.py`
2. `node tools/design-sync/extract.mjs` → rewrites `design/tokens.json`, `design/strings.json`, `design/screens.json` from the prototype parts (no browser needed).
3. `node tools/design-sync/capture-run.mjs` → serves `prototype/` on 127.0.0.1:8765 (`python -m http.server`), launches the repo's own Playwright Chromium at `deviceScaleFactor: 1` and runs `capture.mjs`. Output: `design/reference/{en,nl,ar}/<id>.png`, sheets and dialogs under `en/`, five dark screens under `en-dark/` — 214 files, each clipped to exactly 412 × 915 from the `#phone` bounding box. Run `npx playwright install chromium` once beforehand.
4. `node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`
5. `node tools/design-sync/gen-icons.mjs` → rewrites `src/components/icons.gen.ts` from the `<symbol id="i-…">` elements in `prototype/parts/2-shell.html`.
6. Commit `design/`, `theme/`, `i18n/` together with the prototype change.

## Wire into the app
- **Theme:** import from `theme/tokens.ts` only. Lint rule idea: forbid `#[0-9a-f]{6}` literals outside `theme/`.
- **Strings:** `i18n/<lang>.json` keyed by the slugs in `design/strings.json`; runtime sentences use `i18n/patterns.json` (the prototype's regex rules) so composed copy stays identical.
- **Visual tests:** the app must render the spec's demo dataset when `?demo=1` is present and switch language with `?lang=`. `tests/routes.json` already lists all 61 screens with their intended route and `"status": "planned"`; flip a screen to `"done"` when it is implemented and the visual test starts guarding it. The drift check fails if any screen is missing from the map, so the map doubles as the implementation checklist (`KOMPAS_ALL=1` runs planned screens too, to see what is still missing).
  ```
  npm run web
  KOMPAS_APP_URL=http://localhost:8081 npx playwright test -c tools/design-sync/playwright.config.ts visual
  ```
  Demo mode seeds `kompas-demo.db` from `src/data/demo/`; `?state=` selects an overlay from `src/data/demo/states.ts`.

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
`better-sqlite3` (a devDependency, used by the fixture seeding test) has a native build step; `npm ci` needs Python and build tools for it, which the `ubuntu-latest` GitHub-hosted runner provides out of the box, so no extra setup step is required in the workflow.

## Review ritual
A design change goes **prototype → Figma (plugin re-push) → code**, never code first. A pull request that changes a screen includes the screen next to its Figma frame (frames are named `Screen/<id>` like the prototype), and the visual test must pass or its reference must be updated in the same PR with the prototype change that justifies it.
