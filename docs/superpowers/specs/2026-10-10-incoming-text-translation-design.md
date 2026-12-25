# Incoming text in the app language (design)

Owner decisions, 10 Oct 2026:
- "translate the data that comes from email, receipts and transactions into the app language if it comes in a different language, keep the original name saved, and be able to switch to the original name or original content when needed".
- Display option **a**: the app language by default, the original small underneath on detail screens, and a toggle.
- Engine, changed by the owner on 26 Dec 2026: **the owner's own AI model translates everything; Google Translate is an optional extra that is off.** This replaces the choice of 10 Oct ("use only Google Translator, then AI") and wins over every line below that puts Google first (goals 3 and 5, D5, D6, D10). The branch still has Google first; what has to change is in `docs/superpowers/handoffs/2026-12-26-translation.md` (step 10b). No DeepL: its free tier may train on texts and forbids personal data.
- No new built-in dictionary.

This document details the summary in `2026-10-05-clarity-design.md` section 8 ("Incoming text in the app language"). It is part of the Clarity programme (C9, AI on every input) and runs after C3, as plan `2026-10-10-incoming-text-translation.md`.

## Problem
- **What is translated today:**
  - **Fixed strings:** the app's own strings are translated through `i18n/<lang>.json`.
  - **Product names:** received data gets only `products.name_en` / `name_ar`, filled by the AI model (`translateProducts`, on the `itemKinds` model), and `trName`, a small fixed Dutch word list.
- **What stays as received (usually Dutch):**
  - bank descriptions and remittance text;
  - mail subjects and sender lines;
  - order and invoice lines from mail;
  - agenda items read from mail ("Tandarts — controle");
  - receipt lines with no product.

## Goals
1. Every descriptive text that arrives from outside shows in the app language (EN, NL or AR).
2. The original is never changed, and the owner can see it: small underneath on detail screens, the whole content behind a toggle, or everywhere with one setting.
3. Translation is cheap: Google Cloud Translation for everything, the AI model only where the machine result is poor.
4. Nothing sensitive leaves the phone: no amounts, IBANs, references, mail bodies or personal names.
5. It works with nothing set up: no key means no request, and the original shows.

## Non-goals
- **Translating the app's own strings.** They already come from the dictionaries.
- **Translating proper names.** Shop and brand names, people and places are identities, not text.
- **Translating whole mail bodies.** The Original toggle shows the received content as it is.
- **A translation service of our own.** Kompas has no server; the key is the owner's.

## Decisions

### D1. Originals stay where they are
Received text keeps its current columns: `transactions.description_raw`, `receipt_items.name`, `raw_json`, mail-derived task and alert text, and `store_variants.raw_name`. Nothing is rewritten. A translation lives next to it, never in it.

### D2. One translation store
A new table `text_translations`:

| Column | Meaning |
|---|---|
| `id` | primary key |
| `kind` | `tx_text`, `order_line`, `agenda_title`, `receipt_line` (no mail subject is shown anywhere yet) |
| `source` | the exact text that was sent, after masking (D4) |
| `source_lang` | detected by Google, e.g. `nl` |
| `lang` | target `en`, `nl` or `ar` |
| `text` | the translation, keeping the `⟦n⟧` placeholders; each occurrence restores its own amounts and dates on display |
| `origin` | `machine`, `ai`, `user` or `same` (source already in the target language) |
| `checked` | `ok`, `polished`, or `flagged` (a doubted machine result stored while no AI model is set up; polished later) |
| `created_at`, `updated_at` | timestamps |

- **Unique key:** `(kind, source, lang)`. One distinct text is translated once and reused wherever it appears; "Huur september" arriving fifty times is one row.
- **Product names:** they keep `products.name_en` / `name_ar`, because every product reader uses them. Their translator moves onto the same Google-then-AI flow and writes those two columns.

### D3. What is translated
Only descriptive text:
- the free-text part of a bank description (the statement's `Omschrijving:` field, or the live bank link's remittance text), after the merchant, IBAN, card and reference parts are taken out (the shop name already comes from store naming);
- an order or invoice line;
- an agenda title read from mail;
- a receipt line that has no product.

Never translated: shop and brand names, people, IBANs, references, amounts, dates, codes.

### D4. Masking before sending (privacy)
Before any text leaves the phone:
- **Removed outright and put back after translation:** amounts, IBANs, card numbers, long digit runs, e-mail addresses and dates. They are replaced by numbered tokens.
- **Wrapped so Google keeps them as written:** shop names and the owner's household member names. They are sent inside `<span translate="no">…</span>` (Google's HTML mode honours `translate="no"`).

Mail bodies are never sent, only the extracted line or title. The key travels in the `x-goog-api-key` header, never in a URL. A text that is only tokens after masking is not sent.

### D5. The flow
Per text, oldest first, batched:
1. **Cache.** A row for `(kind, source, lang)` ends the work.
2. **Same-language check.** Google detects the source language. Text already in the target language is stored with origin `same` and shown as it is.
3. **Machine translation.** Google Cloud Translation (Basic, v2 REST, `POST /language/translate/v2`, the owner's API key, `format=html`, up to 100 texts per request).
4. **Quality check, free rules.** The result is flagged when any of these holds:
   - the output equals the input;
   - an all-caps abbreviation or a word with digits and letters (codes, units such as "2L", "500G") survives untranslated;
   - a token is cut short, i.e. ends in a consonant cluster typical of till printing ("HALFV", "KIPFIL");
   - the source is a receipt line of three words or fewer.
5. **Meaning check with Jev** (when the TypeSafe classifier is set up). Jev classifies the original and the translation into categories.
   - Same category, both in Jev's confident band: the meaning survived, and the result is `ok`.
   - Different categories, or either one unconfident: flagged.

   Without Jev, a borderline text (step 4 nearly flagged it) counts as flagged.
6. **AI polish** for flagged texts only. The configured model (task `translate`, same provider choice as the other AI tasks) gets the original, the machine result, the kind and context (shop, category), and returns one clear, natural name or sentence in the target language. The tokens and `translate="no"` parts stay as given.
7. **Store** with `origin` `machine`, or `ai` with `checked = polished`.

Runs as a sync step after receipts and mail are read, at most 3 batches per sync, so a big backlog never holds a sync. It also runs lazily for a text shown in a language that has no row yet. When the app language changes, texts translate as they are shown, not all at once.

### D6. Cost guard
Google's free tier is about 500,000 characters a month.
- Kompas counts the characters it sends per calendar month (setting `translate.chars.<yyyy-mm>`).
- It stops calling Google at 450,000 and falls back to the AI-only path (if set up) or to the original.
- Settings shows the month's usage.

### D7. Showing it
- **Lists** (transactions, receipts, Agenda, Inbox): the translation.
- **Detail screens** (transaction, receipt, an agenda item, an inbox item from mail): the translation, with the original small underneath in the meta style. An "Original" toggle in the header switches the whole screen's received content to exactly what was received.
- **Global setting,** Settings → Language → "Incoming text": "In my language" (default) or "As received". "As received" shows originals everywhere and sends nothing.
- **Search** matches the translation and the original.
- **Arabic:** a translated text is Arabic and mirrors normally. A kept original or a `translate="no"` name is isolated (`⁨…⁩`), as `trName` does today.
- **Not translated yet:** the original shows with no placeholder and no flash. The translation appears on the next render after it is stored.

### D8. Corrections
- On a detail screen the owner can edit a translated text. It is stored with origin `user` and wins from then on, for that source text and language, everywhere.
- "Restore automatic" deletes the `user` row so the flow runs again.
- The original never changes.

### D9. Sharing
`text_translations` is never shared. Partners exchange originals, and each phone translates into its own language, including to-dos a partner typed.

### D10. Settings
- **Settings → Assistant gains a "Translation" row:**
  - Google key entry, kept in the OS keystore like the other keys (`llm.key.google-translate`), never in settings, logs or backups;
  - a "Test" button that translates one sample;
  - the month's character usage.
- **Settings → Language gains "Incoming text"** (D7).

### D11. Prototype first
These C9-area frames change first, in `prototype/parts/areas/`, with EN, NL and AR:
- `tx-detail-commit` (the rent row with remittance text; `tx-detail` is a card payment with no free text), `receipt-detail`, `receipt-detail-mail`: the original line and the "Original" toggle;
- a new sheet `sh-translation-edit` for corrections (D8): the text field, Save, and "Restore automatic";
- an agenda item sheet (`sh-task`): the original line;
- `settings-language`: the "Incoming text" row;
- `settings-ai`: the "Translation" row and its sheet (key, test, usage).

The app follows the frames (AGENTS.md).

## Errors and edge cases
- **No key, key rejected (401/403), quota exceeded (429), network down:** nothing is stored and the original shows. A 401 or 403 also adds a quiet Settings note ("Translation key not accepted").
- **Google returns HTML entities:** decoded before storing.
- **A text that grows past 500 characters after masking:** not sent. Mail bodies never reach this path anyway.
- **The owner switches language mid-sync:** the step reads the language once per run; the next run handles the new one.
- **A product with both an old AI name and a new flow result:** a `user` edit wins, then the stored value. Existing names are not redone.
- **Backup and restore:** the table is in the backup (it is cache-like but cheap to keep); the key is not.

## Testing
- **Unit:**
  - masking and unmasking (amounts, IBANs, dates, names; Arabic digits);
  - each quality rule;
  - the Jev agreement rule;
  - the cost guard;
  - the HTML decode;
  - the unique-key reuse.
- **Integration (fake fetch):**
  - a batch through Google, the flagged ones through the AI, rows stored with the right origin;
  - no key means no request;
  - 429 means nothing stored;
  - a `user` row is never overwritten.
- **Screens:**
  - the detail screens show the translation, the original line and the toggle;
  - "As received" shows originals everywhere;
  - the Language and Assistant rows render in three languages and match their frames.
- **Performance:** a detail screen's read of its translations is one indexed statement (perf pin). The list screens add no per-row query (the translation joins in the list query).

## Open points for the owner
- Google Cloud Translation's data terms: Kompas sends only masked short text either way. Confirm Google's API terms say customer content is not used for training before turning it on.
