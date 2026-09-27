# English first — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** English becomes the source language of all copy (prototype, ids, composed sentences); Dutch and Arabic are full translations; numbers, amounts, currency, dates and times follow each language's own rules.

**Architecture:** A one-off conversion script turns the Dutch-source prototype into an English-source one using the existing dictionaries, and writes an old→new id mapping. A codemod rewrites the app's `t()` ids and `tr()` texts from that mapping. The tooling (`extract.mjs`, `gen-strings.mjs`) switches its source language. Per-language formatter tables replace the Dutch-only helpers.

**Tech Stack:** Node scripts (tools/design-sync), TypeScript codemod (ts-morph or jscodeshift, dev-only), jest.

**Spec:** `docs/superpowers/specs/2026-09-27-english-first-design.md`

**Runs after:** the side-nav/mail-triage implementation PR. **Before:** Winkels, Jev everywhere, Boodschappenlijst, Sharing (they are authored English-first).

## Global Constraints
- No wording changes: every language shows the same words as before. Only English and Arabic number, currency, date and time formats change.
- **Verification:**
  - Dutch reference screenshots pixel-identical;
  - English and Arabic diffs only in number, date and time regions (the reviewer checks every diff image);
  - the full jest suite green, with assertions changed only for number formats and ids.
- Internal identifiers (category keys, settings keys, enum values) unchanged.
- **Each commit:** `npx jest`, `npx tsc --noEmit` and `node tools/design-sync/check-drift.mjs` green. The usual trailers; no model ids.

## Review Focus
1. **A Dutch string with no English entry in the dictionary** (a brand or untranslated line). Expected: the script lists it, a human decides, and nothing is guessed. Task 1.
2. **Two different Dutch strings with the same English translation** ("Opslaan" / "Bewaren" → "Save"). Expected: separate ids (collision rule), both Dutch texts kept. Task 1.
3. **A composed sentence with a number inside an Arabic isolate.** Expected: after the change, the Arabic output uses Arabic-Indic digits and `يورو` inside the same isolate. Task 4.
4. **A negative amount in English** (`-€12.50`) and Arabic (`-١٢٫٥٠ يورو`) inside right-to-left text. Expected: the sign stays with the number. Task 4.
5. **An old id still referenced in a test or a string built at runtime** (`t(\`cat-${key}\`)`). Expected: the codemod reports every dynamic id and a mapping table covers them. Task 3.

---

### Task 1: Conversion script (prototype → English source)
**Files:** Create `tools/design-sync/english-first/convert.mjs` and `tools/design-sync/english-first/__tests__/convert.test.mjs` (node:test, run by jest via a small wrapper or directly), plus the output `tools/design-sync/english-first/id-map.json` (old id → new id) and `report.md` (untranslated strings, collisions).
**Interfaces:**
- `convert({ partsDir, dryRun }) → { rewrittenFiles, idMap, untranslated, collisions }`.
- Every text node, `aria-label`, `placeholder`, `title` and JS string in `prototype/parts/*.html` that has an entry in `EN` is replaced by its English text.
- `9-i18n.html` becomes `const NL = { '<English>': '<Dutch>' }`; `8-ar.html`'s `AR` is re-keyed by English; `10-extra-i18n.html` likewise.
- `RULES` are regenerated as English-anchored regexes producing Dutch (and `AR_RULES` produce Arabic) by inverting each rule pair. A rule whose inverse is ambiguous (it captures differently) goes to `report.md` for a hand-written replacement.
- [ ] **Step 1:** Failing tests on a small fixture prototype:
  - a text node, attribute and JS string are converted;
  - the dictionaries are inverted;
  - Review Focus 1: an untranslated string is listed and left as is;
  - Review Focus 2: a collision gets two ids;
  - a rule is inverted, and an ambiguous rule is reported.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Run it on the real prototype with `--dry-run` and commit the report and id-map only. Commit "English first: conversion script and dry-run report".

### Task 2: Apply to the prototype and tooling
**Files:** Run `convert.mjs` for real. Modify:
- `tools/design-sync/extract.mjs`: slugs from English, `strings.json` records `{ en, nl, ar }` with `en` as the source, and `note` updated;
- `tools/design-sync/gen-strings.mjs`: the English fallback; the check fails when Dutch or Arabic is missing;
- the prototype's default language becomes English (`7-js.html` language switch);
- `tools/design-sync/README.md`, `AGENTS.md`, `CLAUDE.md`, `kompas-ui-spec.md`: the new-string rule becomes "write English in the prototype, add Dutch and Arabic in the NL and AR dictionaries", with the new anchor lines named.

Regenerate `design/`, `theme/` and `i18n/`.
- [ ] **Step 1:** Resolve every `report.md` item by hand, in the prototype, with the same words as before.
- [ ] **Step 2:** Regenerate. Check that `i18n/nl.json` and `i18n/ar.json` values are unchanged by value (a script compares old and new value sets per language: identical apart from the id changes).
- [ ] **Step 3:** Capture the references through the capture workflow (Dutch must be pixel-identical; English/Arabic unchanged at this step, because formats change in Task 4).
- [ ] **Step 4:** Commit "English first: prototype and tooling use English as the source".

### Task 3: Codemod the app's ids and composed sentences
**Files:** Create `tools/english-first/codemod.ts` (dev-only); run it over `src/` and `app/`; update the tests. Modify `src/i18n/index.ts` (dictionaries keyed by the English ids, `tr()` translates from English, `DICT.en` is the source and final fallback).
**Interfaces:**
- `t('<old>')` becomes `t('<new>')` from `id-map.json`.
- The literal and template texts of `tr(...)` are replaced by their English source (from the dictionaries, or the inverted rule output for templates).
- The codemod lists every dynamic id (`t(\`…${}\`)`, ids in maps and arrays) in `dynamic-ids.md`, and each one is converted by hand.
- [ ] **Step 1:** Failing tests for `src/i18n/index.ts`:
  - `t('bekijk-logboek')` replaced by `t('view-log')` returns "View log" / "Bekijk logboek" / its Arabic;
  - `tr('Last sync: 2.8 s', 'nl')` returns the Dutch text (rule inverted).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Run the codemod; convert the dynamic ids by hand (Review Focus 5); update `index.ts`.
- [ ] **Step 4:** Full jest suite. Only id and English-text assertions change; list any other failing test and fix its cause.
- [ ] **Step 5:** Commit "English first: app ids and composed sentences".

### Task 4: Per-language number, currency, date and time formats
**Files:** Modify `src/lib/money.ts` (`formatCents(cents, { lang, digits, sign, whole })`), `src/lib/dates.ts` (`formatDay`, `formatDayWithWeekday`, `formatTime`, month names per language), `src/i18n/index.ts` (`isolateAmounts` matches the per-language amount shapes: `€1.19`, `€ 1,19`, `١٫١٩ يورو`, and Latin-digit Arabic `1٫19 يورو`), `src/state/session.ts` (Arabic defaults to Arabic-Indic digits unless the owner chose Latin), and every call site (pass `lang`/`digits`; a codemod-assisted sweep). Prototype: the English and Arabic number/date rendering functions follow the same tables. Tests in `src/lib/__tests__/format.test.ts`.
**Interfaces:**
```ts
export interface NumberRules { decimal: string; group: string; currency: { symbol: string; position: 'before' | 'after'; space: boolean }; digits: 'latn' | 'arab' }
export const RULES: Record<Lang, NumberRules>; // en: '.', ',', € before, no space; nl: ',', '.', € before, space; ar: '٫', '٬', 'يورو' after, space, digits 'arab'
export function formatCents(cents: number, o: { lang: Lang; digits?: 'latn' | 'arab'; sign?: 'none' | 'plus' | 'auto'; whole?: boolean }): string;
```
- [ ] **Step 1:** Failing tests (`format.test.ts`):
  - en `€1.19`, `€1,284.50`, `-€12.50`, `+€3.00`;
  - nl `€ 1,19`, `€ 1.284,50`, `-€ 12,50`;
  - ar `١٫١٩ يورو`, `١٬٢٨٤٫٥٠ يورو`, `-١٢٫٥٠ يورو`;
  - Latin-digit ar `1٫19 يورو`;
  - dates: en `24 Sep 2026`, nl `24 sep 2026`, ar `٢٤ سبتمبر ٢٠٢٦`;
  - times: en/nl `14:02`, ar `١٤:٠٢`;
  - Review Focus 3 and 4 through `isolateAmounts`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement the tables and helpers; sweep the call sites; update the prototype renderers; regenerate.
- [ ] **Step 4:** Full suite; capture references: Dutch pixel-identical; English and Arabic diffs checked region by region (the numbers and dates only).
- [ ] **Step 5:** Commit "English first: numbers, currency, dates and times per language".

### Task 5: Docs and the remaining plans
**Files:** `docs/DECISIONS.md` (English source; the per-language formats; internal keys stay Dutch), and a one-line note in each later plan (Winkels, Jev everywhere, Boodschappenlijst, Sharing S1/S2): "copy is authored in English; add Dutch and Arabic; the anchors are the NL/AR dictionaries". Delete `tools/english-first/` and `tools/design-sync/english-first/` after the conversion (kept in git history).
- [ ] **Step 1:** Update the docs.
- [ ] **Step 2:** Full gate.
- [ ] **Step 3:** Commit "Docs: English first".
