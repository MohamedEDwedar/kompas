# Kompas redesign in code — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every implemented screen and sheet match the redesigned prototype references (`design/reference/<lang>/<id>.png`, regenerated 24 Sep 2026) in en, nl and ar.

**Architecture:** Global changes flow through tokens and shared components (fonts by text role, pill chips, radii, hairline icon buttons, tab-bar north index), so most screens follow without screen edits. Five screen families change structure and get new components named after the prototype `data-component` values: `CompassRing`, `CategoryTile`, `DayBars`, `FigureTile`, `PeriodBar`, `Breakdown`, `MiniBars`. Prototype-only demo numbers live in `src/data/demo/analytics.ts` like the existing `groceries12`.

**Tech Stack:** Expo 57 / React Native 0.86 / react-native-svg / expo-linear-gradient / @expo-google-fonts, jest-expo, Playwright visual gate.

**Spec:** `kompas-ui-spec.md` §1.3, §2.1–2.3, §4 (Sky, CompassRing, CategoryTile, DayBars, FigureTile, PeriodBar, StackBar, Breakdown, MiniBars, HeroNumber flat, PaceRuler, TransactionRow, Chip, QuickAction, CycleSelector, BarPair, ChatBubble), §5.2, §5.3, §5.18, §5.19a, §5.23; `docs/design-audit-2026-09-24.md` §1–§1h.

## Global Constraints

- `AGENTS.md` §3: no hex/rgb literals outside `theme/`/`design/`; colours only from `@theme` via `useTheme()`/`categoryColor()`/`tint()`.
- No inline user-facing text; every string by id from `i18n/*.json` (`t(id, lang)`), composed text via `src/i18n/compose.ts`.
- Component names = prototype `data-component` values; screens compose, never restyle.
- Never hand-edit `theme/`, `i18n/`, `design/`; never edit references or lower thresholds.
- Fonts: display role (`hero`, `amount-xl`, `amount-l`, `figure`, `title`) → Fraunces; everything else → Manrope; Arabic words → Noto Naskh Arabic (title) / Noto Sans Arabic (UI); figures stay Fraunces in Arabic.
- Visual thresholds: en/nl 0.02, ar 0.04 (`tools/design-sync/tests/visual.spec.ts`).

## Review Focus

- Arabic: every new chart and ring must mirror layout but never mirror amounts; check `ar` for Today, Transactions, Insights, Chat.
- Dark mode: new components use tokens only, so dark renders without extra code; spot-check `en-dark` references.
- Real (non-demo) database: DayBars, CategoryTile and Breakdown must render from real data or show nothing, never demo literals outside `demo`.
- Font loading failure: `AppProviders` must still render (existing `fontError` path) with the new families.
- Over-budget states: CategoryTile ring and chip switch to `over`; BarPair shows the `+ € n` chip.

---

### Task 1: Fonts by text role
**Files:** Modify `tools/design-sync/gen-theme.mjs` (text entries carry `role`), `src/lib/theme.ts` (`fontFamily(lang, weight, role = 'sans', numeric = false)`), `src/components/primitives/Txt.tsx`, `src/components/MoneyText.tsx`, `src/components/AppProviders.tsx`, `src/components/Table.tsx` comment only. Test: `src/components/primitives/__tests__/Txt.test.tsx`.
- [ ] Failing tests: `hero` → `Fraunces_600SemiBold`; `body` → `Manrope_400Regular`; `title` in ar → `NotoNaskhArabic_600SemiBold`; numeric `figure` in ar → `Fraunces_600SemiBold`; `meta` in ar → `NotoSansArabic_400Regular`.
- [ ] Implement; load 16 faces in `AppProviders`; regenerate theme; tests pass; commit.

### Task 2: Shared components to the new language
**Files:** `Chip.tsx` (filter pill radius 18/h36, `review` variant dashed), `IconButton.tsx` (hairline, radius 13, `glass` variant for the sky), `TabBar.tsx` (3-px north index), `Avatar.tsx` (radius 14, label ink-mix), `SearchField.tsx` (`search` pill), `QuickAction.tsx` (one segmented card, brand icons), `PaceRuler.tsx` (10-px track, round dot, diamond needle), `SectionHeader.tsx` (`note`), `TransactionRow.tsx` (one category + one status chip, `via e-mail`/plan on l3, receipt icon 16 ink-3), `CycleSelector.tsx` (pill), `charts/BarPair.tsx` (full width, over chip), `charts/Donut.tsx` (bezel), `charts/CycleBars.tsx` (median label chip, neutral dashed reference), `ChatBubble.tsx` (mark + figure card + provenance + action), `SuggestList.tsx` (pills / stacked rows), `HeroNumber.tsx` (`flat` variant). Tests: existing suites under `src/components/__tests__` updated where they pin old values to token values.
- [ ] Update each component; update pinned tests to tokens; `npm run typecheck && npx jest`; commit.

### Task 3: New components
**Files:** Create `src/components/CompassRing.tsx`, `CategoryTile.tsx`, `DayBars.tsx`, `FigureTile.tsx`, `PeriodBar.tsx`, `Breakdown.tsx`, `MiniBars.tsx`, `charts/StackBar.tsx`, `Sky.tsx`; demo series in `src/data/demo/analytics.ts` (`daily`, `balance7`, `variable12`). Test: `src/components/__tests__/redesign.test.tsx`.
- [ ] Failing tests: CompassRing draws fill dash = `C × pct` and a needle at `tick`; CategoryTile shows `+ € 6` over chip for 96/90; DayBars marks days above allowance; StackBar legend shows top three by amount.
- [ ] Implement with `react-native-svg`, tokens only; tests pass; commit.

### Task 4: Screens
**Files:** `src/screens/Today.tsx` (+ `TabScreen.tsx` sky option), `Transactions.tsx`, `Insights.tsx`, `InsightsCategory.tsx`, `Chat.tsx`; hooks `useToday.ts`, `useInsights.ts`, `useChat.ts` for the new fields.
- [ ] Rebuild each against its reference; commit per screen family.

### Task 5: Verify
- [ ] `npm run typecheck`, `npx jest --ci`, `node tools/design-sync/check-drift.mjs`.
- [ ] `npx expo export -p web`, serve `dist/` on :8090, `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts`; fix screens over threshold; commit and push.
