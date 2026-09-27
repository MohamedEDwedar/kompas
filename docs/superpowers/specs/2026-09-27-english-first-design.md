# English first — English as the source language, full Dutch and Arabic — design

Date: 27 Sep 2026 · Status: approved in chat, awaiting written-spec review · Owner request of 27 Sep

## 1. Intent

Kompas is an **English-first** app with **full Dutch and Arabic** support. The app already opens in English
(`src/state/session.ts`, `lang: 'en'`), but its *source* language is Dutch: the prototype's copy is written in
Dutch, the ~1 060 text ids in code are Dutch slugs (`t('bekijk-logboek')`), ~220 composed sentences are built from
Dutch (`tr('Laatste sync: 2,8 s')`), and English and Arabic are translations of that Dutch source. Every new
feature therefore starts in Dutch.

Success: every piece of user-facing text is authored in English first; Dutch and Arabic are complete translations
of it; every language formats numbers, amounts, dates and times by its own rules; no wording changes.

### Decisions taken with the owner (27 Sep)

| Question | Answer |
|---|---|
| Source language | English. Dutch and Arabic are full translations. |
| Number and date format | Each language follows its own rules: English `€1.19`, `€1,284.50`, `24 Sep 2026`, `14:02`; Dutch `€ 1,19`, `€ 1.284,50`, `24 sep 2026` (today's output — unchanged); Arabic: Arabic-Indic digits and Arabic separators by default, with the currency in Arabic after the amount (`١٬٢٨٤٫٥٠ يورو`, `٢٤ سبتمبر ٢٠٢٦`), amounts kept intact inside right-to-left text; the currency sign `€` stays in English and Dutch; the existing digits setting still lets a user choose Latin digits in Arabic. |
| Internal identifiers | Unchanged: category keys (`boodschappen`), setting keys, database values are never shown to users; renaming them would need migrations for no visible gain. |
| When | Right after the side-nav/mail-triage plan's implementation PR; before Winkels and Boodschappenlijst, so those are written English-first. Own plan, own PR. |

## 2. What changes

### 2.1 Prototype (the design source of truth)
- The copy inside `prototype/parts/*.html` becomes **English**. `9-i18n.html` changes from an `EN` dictionary
  keyed by Dutch to an **`NL` dictionary keyed by English**; `8-ar.html`'s `AR` dictionary is re-keyed by English;
  `10-extra-i18n.html` likewise. The prototype's default display language becomes English; the language switch
  shows Dutch and Arabic from the dictionaries.
- The anchored regex rules (`RULES`, `AR_RULES`) are rewritten to match **English** composed sentences and produce
  Dutch and Arabic.
- The prototype's English frames show English number and date formats; Dutch and Arabic frames are unchanged.
- Conversion is **automatic**: a one-off script uses the existing English dictionary (Dutch → English) to rewrite
  every text node, attribute (`aria-label`, `placeholder`, `title`) and JS string that has a translation, and
  inverts the dictionaries. Strings with no English entry are listed for a human decision; none are guessed.

### 2.2 Tooling
- `extract.mjs`: ids become slugs of the **English** source; `design/strings.json` records `{ en, nl, ar }` with
  `en` as the source; the same collision rule for duplicate slugs.
- `gen-strings.mjs`: English is the fallback language; the check fails when a string has no Dutch or no Arabic entry
  (brand names identical in all three are exempt, as today).
- `check-drift.mjs` and the visual tooling unchanged apart from the default language.

### 2.3 App code
- A generated mapping `old Dutch id → new English id` drives a codemod over `src/` and `app/`: every `t('…')`
  call site gets the English id. `tr('Dutch text')` / `` tr(`Dutch ${x}`) `` become their English source text.
- `src/i18n/index.ts`: the dictionaries are keyed by English ids; `tr()` translates from English; `DICT.en` is the
  source and final fallback.
- **Formatting per language, each by its own rules**, in `src/lib/money.ts` and `src/lib/dates.ts`
  (`formatCents(cents, { lang, digits })`, `formatDay`, `formatTime`, month names), implemented as our own
  per-language tables with tests — not the runtime's `Intl`, which Hermes on Android supports unevenly:
  - English: `€1.19`, `-€12.50`, `€1,284.50`, `24 Sep 2026`, `14:02`;
  - Dutch: `€ 1,19`, `-€ 12,50`, `€ 1.284,50`, `24 sep 2026`, `14:02` (unchanged);
  - Arabic: Arabic-Indic digits (`٠١٢٣٤٥٦٧٨٩`), decimal `٫`, grouping `٬`, the amount then the Arabic currency
    word `يورو` (`١٫١٩ يورو`, `-١٢٫٥٠ يورو`), Arabic month names; with the digits setting on Latin: the same layout
    with Latin digits (`1٫19 يورو`). Amount and currency word stay together in one isolate (LRI/PDI), so
    right-to-left text never splits them; `isolateAmounts` matches the per-language amount shapes.
  - The currency label per language lives in the formatter tables (`€` for English and Dutch, `يورو` for Arabic),
    so a later currency or language is one table entry.
  Composed sentences take already-formatted values; each language's regex rules match its own number shapes.
- LLM prompts that produce user-facing text (narration, explanations, chat, insights, mail task titles) already
  take the app's language; their few-shot examples switch to English with Dutch/Arabic variants where they exist.

### 2.4 Rules and docs
- AGENTS.md, CLAUDE.md, `kompas-ui-spec.md`, `tools/design-sync/README.md`: "new text is written in English in the
  prototype; add its Dutch and Arabic in the dictionaries". The EN/AR anchor lines used by the plans change to the
  NL/AR dictionaries' anchors (named in the plan).
- The remaining plans (Winkels, Boodschappenlijst) get a one-line note: author strings in English.

## 3. Verification (the proof nothing broke)
- Full jest suite green; tests that assert English text with Dutch number formats are updated to the English
  formats — no other test assertion changes.
- **Dutch reference screenshots pixel-identical before and after** (captured with the repo's capture workflow).
- English and Arabic reference screenshots differ **only** in number, date and time formatting; a reviewer checks
  every diff image, and a script confirms the changed regions contain only numbers and dates.
- A generated report lists every string id change (old → new) and any string without a translation.

## 4. Out of scope
- Renaming internal identifiers (category keys, settings keys, enum values).
- New languages.
- Changing any wording (this is a source-language switch, not a copy edit).
