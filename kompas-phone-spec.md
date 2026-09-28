# Kompas — Personal Finance Assistant (Phone‑Only Variant)
## Build Specification for the Implementing Agent

> **Working name:** Kompas (rename freely).
> **Audience:** an AI coding agent (Claude Code / Copilot CLI) building this from scratch.
> **Owner:** Mohamed — single user, personal use, Android.
> **Variant:** everything runs on the phone. No server, no background daemon. Sync runs when the app is opened; alerts are pre‑scheduled local notifications.
> **Stack:** Expo (React Native) · TypeScript · expo‑sqlite + Drizzle · OpenAI‑compatible LLM API (provider‑agnostic).
> **Date:** September 2026.

---

## 0. How to use this document

Read all of it before writing code. Execute the phases in §17 in order; each has acceptance criteria. Commit at the end of every phase.

Rules that apply everywhere:

1. **All money is integer cents (`number`, always whole; validate with `Number.isInteger`).** Never floats for money. Formatting to `€ 1.234,56` happens only in UI components.
2. **Every number the user sees is computed by the TypeScript engine or SQL.** The LLM categorises, parses, classifies, explains, and negotiates. It never adds, subtracts, or projects.
3. **Render first, sync second.** Every screen renders from local SQLite immediately; sync runs in the session background and updates the UI when done. No screen ever blocks on the network.
4. **No background execution is assumed.** Anything that must happen while the app is closed is a *pre‑scheduled local notification* whose content was computed at the last sync. Optional best‑effort background fetch may be added later but nothing may depend on it.
5. **Do not invent third‑party API details.** For Enable Banking, Lidl Plus, Albert Heijn, Jumbo: read the sources in §21 and implement what they actually do. If something is undocumented, stop and ask the owner.
6. **Never log secrets** — bank private key, bank session id, store refresh tokens, LLM API keys, backup passphrase. Redact IBANs in logs.
7. **Judgement calls go in `docs/DECISIONS.md`**, not in blocked work.

---

## 1. Purpose and scope

### 1.1 The problem
The owner overspends on discretionary things, has no savings, and doesn't know — on any given day — how much he can safely spend given his income, fixed commitments, and what he's already spent this cycle. Bank apps show the past. He needs the windscreen, not the mirror.

### 1.2 What Kompas does
- Imports 18 months of ABN AMRO history from a CAMT.053 export, then pulls new transactions via Enable Banking **every time the app opens** (throttled).
- Captures **line‑item purchases** from Lidl Plus and Albert Heijn (their app APIs, called from the phone), and from receipt photos via a vision model for everything else (incl. Jumbo).
- Detects recurring income and fixed commitments from history; the owner confirms them. Manual entry for what the bank can't see; provisions for irregular costs.
- Computes a **pay‑cycle budget model**: safe‑to‑spend, daily allowance, per‑category pace, projected balance vs upcoming commitments.
- Generates a **plan** (category limits anchored to actual history and Nibud reference budgets, driven by a savings target).
- Intervenes at the moment of decision: pre‑purchase check, wishlist with cooling‑off, pay‑yourself‑first on payday, weekly review, leak detection.
- Delivers **alerts as scheduled local notifications** computed at the last sync, plus an in‑app inbox.
- Provides an **AI chat** that explains the numbers using read‑only tools over the local database.

### 1.3 Explicit non‑goals
- Multi‑user, accounts, sign‑up, Play Store, GDPR tooling, AISP licensing.
- Any server component. (A server variant of this spec exists separately; do not mix them.)
- Payments or transfers.
- Investment, pension, or debt advice.
- iOS as a *primary* target. The code is kept iOS‑safe from Phase 0 (§28) and iOS ships in Phase 10 via TestFlight.
- Real‑time bank balance (bank data lags ~1 working day; receipts are the real‑time path).
- Reactive alerts while the app is closed (see §12 — they fire at next open).

### 1.4 Constraints
- Owner: Windows, PowerShell, Docker Desktop, Claude Code, Copilot CLI. Strong in C# and React. **This variant uses TypeScript throughout; the budget engine is TS, not C#.**
- ABN AMRO: PSD2 exposes current accounts only (ICS credit cards excluded); consent up to 180 days; 18 months history; roughly 4 API calls per day per account per endpoint.
- Phone is the single point of truth → **encrypted backup is mandatory** (§16).
- Lidl Plus login uses reCAPTCHA Enterprise → one‑time login is done in an in‑app WebView, not automated.

---

## 2. Feature list

| ID | Feature | Phase |
|----|---------|-------|
| F1 | CAMT.053 import (idempotent) | 1 |
| F2 | Merchant normalisation + rule categorisation + LLM fallback | 1 |
| F3 | Recurring detection → confirm queue → income sources & commitments | 2 |
| F4 | Manual income / commitments / provisions / goals / budgets | 2 |
| F5 | Pay‑cycle budget engine (safe‑to‑spend, allowance, pace, projection) | 3 |
| F6 | Screens: Today, Transactions, Plan, Insights, Settings | 3 |
| F7 | Receipt photo → vision model → items → transaction match | 4 |
| F8 | Enable Banking sync‑on‑open for ABN AMRO | 5 |
| F9 | Alerts engine + scheduled local notifications + in‑app inbox | 6 |
| F10 | Lidl Plus receipt sync (TS client) | 7 |
| F11 | Albert Heijn receipt sync (TS client) | 7 |
| F12 | AI chat with read‑only tools (on‑device tool loop) | 8 |
| F13 | Plan generator | 8 |
| F14 | Jumbo receipts (online orders first) | 9 (optional) |
| F15 | Pre‑purchase check | 6 |
| F16 | Pay‑yourself‑first prompt + standing‑order verification | 6 |
| F17 | Nibud reference budgets beside actuals | 3 |
| F18 | Leak detection | 3 |
| F19 | Wishlist with cooling‑off | 6 |
| F20 | Weekly review + housekeeping micro‑tasks | 6 |
| F21 | Buffer‑first default goal | 2 |
| F22 | NL financial calendar → provisions | 2 |
| F23 | BNPL / credit liabilities | 4 |
| F24 | Contract expiry reminders | 6 |
| F25 | Financial health score | 8 |
| F26 | What‑if scenarios | 8 |
| F27 | Basket price comparison + item price history | 9 |
| F28 | Cash logging | 6 |
| F29 | Encrypted backup & restore | 1 (export) / 4 (auto) |
| F30 | Optional best‑effort background fetch (off by default) | 9 |
| F31 | Multiple banks/accounts via the aggregator's live ASPSP list; pluggable description parsers and statement importers | 5 |
| F32 | Pluggable receipt sources (registry + interface), incl. a generic Mail source | 4 / 7 |
| F33 | Klarna and other liability sources (bank inference + mail + manual; PSD2 when available) | 6 |
| F34 | Mail integration: purchase/receipt/invoice e‑mails → purchases, pending until bank match; intermediary (Mollie/Adyen/PayPal) merchant upgrade; subscription price‑change detection | 6 |
| F35 | Hierarchical spend analysis: category → subcategory → product, ranked, compared to previous cycles and 6‑cycle median, trends, movers, patterns, narrated "where did the money go" | 3 (category) / 4 (items) / 8 (narration) |
| F36 | AI accuracy playbook: versioned prompts with Dutch few‑shot examples, validation ladder, calibrated confidence, corrections‑to‑golden‑set feedback loop, drift alarm | all phases |
| F37 | iOS readiness: platform adapters, 64‑notification cap planner, iCloud backup destination, scheme‑based OAuth, EAS/TestFlight distribution | 0 (rules) / 10 (build & test) |

Extensibility rules for F31–F33 are in **§24**.

---

## 3. Architecture (everything on the device)

```
┌──────────────────────────── Kompas (Expo / React Native, TypeScript) ────────────────────────────┐
│                                                                                                   │
│  UI (expo-router screens)                                                                         │
│   Today · Transactions · Scan · Plan · Insights · Chat · Inbox · Settings                          │
│        │ TanStack Query (reads local repos)        ▲ invalidate on sync / mutation                 │
│        ▼                                            │                                              │
│  Application layer                                                                                 │
│   SyncOrchestrator (§7)  ·  NotificationScheduler (§12)  ·  BackupService (§16)                    │
│        │                                                                                           │
│  Domain (pure TS, no I/O, 100% unit-tested)                                                        │
│   engine/cycle · engine/budget · engine/recurring · engine/leaks · engine/plan · engine/health      │
│   normalise/merchant · match/receipt                                                              │
│        │                                                                                           │
│  Data (expo-sqlite + Drizzle)                                                                      │
│   repositories · migrations · money as integer cents                                              │
│        │                                                                                           │
│  Integrations (I/O)                                                                                │
│   camt/parser · bank/enableBanking · receipts/lidl · receipts/ah · receipts/jumbo · receipts/vision │
│   model (generate → providers/*) · notifications/local · secrets/secureStore · files/backup        │
└──────────────┬──────────────────────┬────────────────────────────┬────────────────────────────────┘
               ▼                      ▼                            ▼
       Enable Banking API      Lidl Plus / AH / Jumbo         Any OpenAI-compatible LLM API
       (→ ABN AMRO PSD2)       (unofficial app APIs)          (DeepSeek / OpenRouter / Ollama on LAN / …)
```

### 3.1 Key design decisions

| Decision | Choice | Why |
|----------|--------|-----|
| Where things run | 100% on the phone | Zero ops, no network dependency, data stays on device except LLM calls |
| Sync trigger | On app open / foreground + pull‑to‑refresh, throttled | No background reliability problems; bank data lags a day anyway |
| Alerts | Pre‑scheduled local notifications for known future facts; in‑app inbox for the rest | Works without background execution |
| Cycle boundary | Payday to payday | Budget questions are "until next salary" |
| Fixed costs | Detected from history, then confirmed | Faster, surfaces forgotten subscriptions |
| Categorisation | Rule table keyed on normalised merchant; LLM only for unknown merchants; cached as rules | Near‑zero LLM cost after month one |
| Receipts | Photo → vision is universal; store APIs are accelerators | Never blocked by an app update |
| Numbers | TS engine / SQL only; LLM explains | Trust |
| LLM access | OpenAI‑compatible Chat Completions, per‑task `base_url/model/key` | Swap DeepSeek / OpenRouter / Ollama by config |
| Money | integer cents | SQLite has no decimal; floats drift |
| Frontend | Expo (RN) over MAUI / PWA | Owner's React strength; camera, notifications, secure storage, WebView all first‑class; PWA has no scheduled notifications |

---

## 4. Technology stack

### 4.1 Core
- **Expo** (latest stable SDK) with **development builds** (not Expo Go — WebView, crypto, and SQLite need native modules). **TypeScript strict.**
- **expo-router** (file‑based navigation, tabs + stacks).
- **expo-sqlite** + **Drizzle ORM** (typed schema, migrations checked in, `drizzle-kit generate`).
- **TanStack Query** for reads from repositories (query keys per resource; invalidate after sync/mutations). **Zustand** for small UI state.
- **expo-secure-store** for small secrets (API keys, session ids, refresh tokens). Note the ~2 KB per‑value limit: the Enable Banking RSA private key is stored in app‑private storage (`expo-file-system`, `documentDirectory`) **encrypted** with a random AES key held in SecureStore (§16.3).
- **expo-notifications** — scheduled local notifications only (no push service).
- **expo-camera**, **expo-image-picker**, **expo-image-manipulator** (resize to 1600 px longest edge, JPEG q85).
- **expo-document-picker** + **fast-xml-parser** for CAMT.053.
- **react-native-webview** for one‑time Lidl / AH logins (intercept redirect to capture code/token).
- **expo-web-browser** (`openAuthSessionAsync`) + **expo-linking** deep link `kompas://bank/callback` for Enable Banking consent.
- Crypto: **react-native-quick-crypto** (RS256 JWT signing for Enable Banking, AES‑GCM for backups, SHA‑256 for dedupe). Fallback if it causes build trouble: `jsrsasign` (pure JS) for RS256 and `@noble/ciphers` for AES.
- **expo-file-system** (incl. Storage Access Framework on Android) for backups to a user‑chosen folder (Drive/Nextcloud‑synced).
- Charts: **victory-native** (or **react-native-gifted-charts**); keep it minimal.
- i18n: single `i18n/nl.ts` + `en.ts`; default follows device.
- Logging: small in‑app logger writing to a rolling file in `documentDirectory/logs/`; viewable in Settings → Diagnostics.

### 4.2 AI — provider‑agnostic
- **One adapter: OpenAI‑compatible Chat Completions** (`POST {base_url}/chat/completions`) via `fetch`. Initial presets: **DeepSeek, Google Gemini (OpenAI‑compatible endpoint), OpenAI** + custom (§4.2a); the owner supplies the key. Per‑task config stored in `settings` + keys in SecureStore:
  ```
  ai.categorise   { base_url, model }      -- text
  ai.itemKinds    { base_url, model }      -- text
  ai.receiptVision{ base_url, model }      -- must accept images (image_url data URLs)
  ai.chat         { base_url, model }      -- must support function calling
  ai.explain      { base_url, model }      -- text
  ```
- Lowest common denominator only: JSON via instruction + schema validation (zod) + one retry; `response_format: json_object` used when the provider accepts it, never required; tools via OpenAI function‑calling format. No provider‑specific features.
- Vision caveat: DeepSeek added image input to its Flash line in August 2026 with a per‑image token cap that downscales images; long receipts may lose lines. Validate with the fixture (§18) before adopting; keep `ai.receiptVision` separately routable.
- **Data minimisation contract:** Categorise → merchant strings + ≤2 truncated descriptions with IBANs/names stripped; ItemKinds → item names; ReceiptVision → the image; Chat/Explain → tool results (aggregates, category totals, merchant display names, receipt items). **Never** IBANs, account‑holder names, or raw transaction dumps.
- Ollama on the owner's LAN is a valid provider (`base_url: http://<host>:11434/v1`) when the phone is at home; the app must handle it being unreachable (skip categorisation, retry next sync).


### 4.2a Provider presets — bring your own key
The app ships **no API key**. The owner picks a provider in Settings → AI and pastes their own key. Three presets cover the common consumer tools; a fourth is the escape hatch.

| Preset | `base_url` | Key format hint | Vision | Function calling | Notes |
|---|---|---|---|---|---|
| **DeepSeek** | `https://api.deepseek.com/v1` | `sk-…` | yes (Flash line, Aug 2026; per‑image token cap) | yes | cheapest; servers in China — show the data‑policy link |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta/openai/` | `AIza…` | yes | yes | Google's OpenAI‑compatible endpoint; free tier exists |
| **OpenAI (GPT)** | `https://api.openai.com/v1` | `sk-…` | yes | yes | |
| **Anders (OpenAI‑compatible)** | user‑entered | any | depends | depends | OpenRouter, Ollama on LAN, Anthropic via a compatible gateway, etc. |

Rules:
- **Model IDs are not hardcoded in code or in this spec.** Presets live in `config/providers.json` (`id`, `displayName`, `base_url`, `key_hint`, `policy_url`, `models_endpoint: true|false`, `recommended: { text: [...], vision: [...] }`). On key entry the app calls `GET {base_url}/models`, validates the key, and populates the model pickers; the `recommended` lists are name **patterns** (e.g. `"flash"`, `"mini"`) used to pre‑select a sensible default, verified by the agent against each vendor's docs at build time and easy to update later without a release.
- **Simple mode (default):** one provider, one key, one model for text tasks and one for vision — chosen automatically from `recommended`, editable. **Advanced mode:** per‑task provider/model as in the table above.
- **Capability check:** when the chosen vision model is missing or the provider rejects images, receipt parsing is disabled with an inline message ("Kies een model dat afbeeldingen ondersteunt") — never a silent failure.
- **Test button:** validates the key (`/models`), then runs the eval fixture (§18) for the selected models and shows accuracy per task.
- **Privacy line under the picker** (verbatim): "Kompas stuurt alleen winkelnamen, artikelnamen en bonfoto's naar de AI‑aanbieder — nooit rekeningnummers, namen of saldo's." plus the provider's policy link.
- Keys: server variant → `/data/secrets/` per provider; phone variant → SecureStore per provider. Switching preset keeps the other keys stored.
- Cost is negligible for one user (a few cents per month after the first categorisation pass); show a rough call counter in Diagnostics anyway.

### 4.3 Build & distribution
- `npx expo prebuild` + `npx expo run:android` locally, or EAS Build. Output: signed APK sideloaded to the phone. Keep a `keystore` outside the repo.
- Android permissions: camera, notifications (Android 13+ runtime), `SCHEDULE_EXACT_ALARM` **not** required — inexact scheduled notifications are fine. Request battery‑optimisation exemption only if F30 is enabled.

### 4.4 Why not the alternatives

| Option | Verdict |
|--------|---------|
| .NET MAUI (C# engine reused) | Valid; better engine reuse, but UI in an unfamiliar framework, weaker camera/WebView/notification ergonomics. Choose only if the owner insists on C#. |
| React PWA, fully local | No scheduled local notifications, no reliable file/WebView/secure storage → cannot deliver §12 or §9.2. Rejected. |
| Capacitor | Same React, but weaker native module ecosystem than Expo for this feature set. Rejected. |
| Kotlin | Best Android background story, but F30 is optional here and the owner doesn't know Kotlin. Rejected. |

---

## 5. Repository layout

```
kompas/
├── README.md
├── app.json · eas.json · package.json · tsconfig.json · drizzle.config.ts
├── docs/
│   ├── BUILD-SPEC.md            ← this file
│   └── DECISIONS.md
├── app/                         ← expo-router
│   ├── _layout.tsx
│   ├── (tabs)/                  index (Today) · transactions · scan · plan · insights
│   ├── chat.tsx · inbox.tsx
│   ├── settings/                index · bank · sources · ai · backup · diagnostics
│   ├── transactions/[id].tsx · receipts/[id].tsx · plan/proposal.tsx · plan/whatif.tsx
│   └── auth/                    bank-callback.tsx (deep link target)
├── src/
│   ├── engine/                  ← PURE. No imports from data/ or integrations/.
│   │   ├── cycle.ts · budget.ts · recurring.ts · leaks.ts · plan.ts · health.ts · purchaseCheck.ts
│   │   └── __tests__/
│   ├── normalise/merchant.ts · match/receipt.ts
│   ├── data/
│   │   ├── schema.ts            ← Drizzle schema (§6)
│   │   ├── migrations/
│   │   ├── db.ts
│   │   └── repos/               transactions · receipts · plan · alerts · settings · …
│   ├── app/
│   │   ├── sync/SyncOrchestrator.ts (§7)
│   │   ├── notifications/Scheduler.ts (§12)
│   │   └── backup/BackupService.ts (§16)
│   ├── integrations/
│   │   ├── camt/parser.ts
│   │   ├── bank/enableBanking.ts · bank/jwt.ts
│   │   ├── receipts/vision.ts · lidl.ts · ah.ts · jumbo.ts
│   │   ├── model/index.ts (generate) · model/providers/openaiCompatible.ts
│   │   ├── llm/tools.ts · llm/prompts/
│   │   └── secrets/secureStore.ts
│   ├── i18n/ · theme/tokens.ts · lib/money.ts · lib/dates.ts · lib/log.ts
│   └── components/
├── tools/
│   └── llm-eval.ts              ← runs fixtures against configured providers (node script)
└── tests/fixtures/              camt/ · receipts/ · llm/
```

---

## 6. Data model (Drizzle over expo‑sqlite)

All amounts integer cents (`integer`). Dates `yyyy-MM-dd` text; timestamps ISO‑8601 UTC text. Booleans integer 0/1. Define in `src/data/schema.ts`; the SQL below is the reference.

```sql
accounts        (id PK, provider TEXT, external_id TEXT, iban TEXT UNIQUE, name TEXT,
                 currency TEXT DEFAULT 'EUR', role TEXT DEFAULT 'current',   -- 'current'|'savings'
                 created_at TEXT)

categories      (id PK, name TEXT, parent_id INT NULL,
                 kind TEXT)                    -- 'income'|'fixed'|'variable'|'savings'|'transfer'|'ignore'

transactions    (id PK, account_id INT, booking_date TEXT, value_date TEXT NULL,
                 amount_cents INT,             -- negative = debit
                 currency TEXT, counterparty_name TEXT NULL, counterparty_iban TEXT NULL,
                 description_raw TEXT, merchant_key TEXT,
                 category_id INT NULL, category_source TEXT NULL,   -- 'rule'|'llm'|'manual'|'commitment'
                 commitment_id INT NULL, income_source_id INT NULL, receipt_id INT NULL,
                 source TEXT,                  -- 'camt'|'enablebanking'|'manual'
                 external_ref TEXT NULL, dedupe_hash TEXT UNIQUE, needs_review INT DEFAULT 0,
                 created_at TEXT)

merchant_rules  (id PK, merchant_key TEXT UNIQUE, display_name TEXT, category_id INT,
                 confidence REAL, source TEXT,  -- 'seed'|'llm'|'manual'
                 created_at TEXT, updated_at TEXT)

receipts        (id PK, source TEXT,           -- 'photo'|'lidl'|'ah'|'jumbo'
                 external_id TEXT NULL,        -- UNIQUE(source, external_id)
                 merchant TEXT, store TEXT NULL, purchased_at TEXT,
                 total_cents INT, currency TEXT DEFAULT 'EUR',
                 image_path TEXT NULL, raw_json TEXT NULL,
                 transaction_id INT NULL, match_confidence REAL NULL,
                 status TEXT,                  -- 'parsed'|'needs_review'|'confirmed'
                 created_at TEXT)

receipt_items   (id PK, receipt_id INT, name TEXT, canonical_name TEXT NULL, qty REAL DEFAULT 1,
                 unit_price_cents INT NULL, line_total_cents INT, discount_cents INT DEFAULT 0,
                 item_kind TEXT NULL,          -- 'staple'|'fresh'|'snack'|'drink'|'alcohol'|'ready_meal'|'household'|'personal_care'|'nonfood'|'other'
                 category_id INT NULL, kind_source TEXT NULL)

item_kind_cache (name_norm TEXT PK, item_kind TEXT, canonical_name TEXT NULL, updated_at TEXT)

income_sources  (id PK, label TEXT, amount_cents INT, cadence TEXT,   -- 'monthly'|'yearly'|'once'
                 day_of_month INT NULL, month INT NULL, merchant_rule_id INT NULL,
                 is_primary INT DEFAULT 0, confirmed INT DEFAULT 0, active INT DEFAULT 1,
                 detected_json TEXT NULL)

commitments     (id PK, label TEXT, amount_cents INT, cadence TEXT,   -- 'monthly'|'quarterly'|'yearly'
                 due_day INT NULL, due_month INT NULL, category_id INT, merchant_rule_id INT NULL,
                 confirmed INT DEFAULT 0, active INT DEFAULT 1, detected_json TEXT NULL)

provisions      (id PK, label TEXT, annual_amount_cents INT, monthly_set_aside_cents INT,
                 next_due TEXT NULL, category_id INT, active INT DEFAULT 1)

budgets         (id PK, category_id INT, cycle_limit_cents INT, effective_from TEXT)

goals           (id PK, label TEXT, target_cents INT, monthly_contribution_cents INT,
                 deadline TEXT NULL, savings_account_id INT NULL, manual_balance_cents INT NULL,
                 is_buffer INT DEFAULT 0, active INT DEFAULT 1)

cycles          (id PK, start_date TEXT, end_date TEXT, expected_income_cents INT,
                 actual_income_cents INT NULL, closed INT DEFAULT 0, summary_json TEXT NULL, note TEXT NULL)

bank_sessions   (id PK, provider TEXT, session_id TEXT, valid_until TEXT,
                 account_uids_json TEXT, created_at TEXT, revoked INT DEFAULT 0)

sync_runs       (id PK, job TEXT, started_at TEXT, finished_at TEXT NULL, status TEXT,
                 inserted INT, skipped INT, error TEXT NULL)

alerts          (id PK, kind TEXT, dedupe_key TEXT, payload_json TEXT, severity TEXT,
                 created_at TEXT, scheduled_for TEXT NULL, notification_id TEXT NULL,
                 delivered_at TEXT NULL, acknowledged_at TEXT NULL)

wishlist        (id PK, label TEXT, amount_cents INT, category_id INT NULL, url TEXT NULL,
                 created_at TEXT, decide_after TEXT, status TEXT,   -- 'parked'|'bought'|'dropped'
                 decided_at TEXT NULL, transaction_id INT NULL)

liabilities     (id PK, label TEXT, provider TEXT, opening_balance_cents INT, current_balance_cents INT,
                 instalment_cents INT NULL, due_day INT NULL, apr_bps INT NULL,
                 merchant_rule_id INT NULL, active INT DEFAULT 1, updated_at TEXT)

contracts       (id PK, label TEXT, kind TEXT, provider TEXT, commitment_id INT NULL,
                 start_date TEXT NULL, end_date TEXT NULL, notice_days INT DEFAULT 30,
                 notes TEXT NULL, active INT DEFAULT 1)

reference_budgets(id PK, household_type TEXT, category_id INT, monthly_cents INT, source TEXT, valid_year INT)

calendar_events (id PK, label TEXT, month INT, day INT NULL, typical_amount_cents INT NULL,
                 provision_id INT NULL, kind TEXT, seeded INT DEFAULT 0)   -- 'cost'|'income'|'admin'

health_scores   (id PK, cycle_id INT, savings_rate_bps INT, buffer_months_x100 INT,
                 fixed_ratio_bps INT, discretionary_ratio_bps INT, computed_at TEXT)

cash_log        (id PK, spent_at TEXT, amount_cents INT, category_id INT, note TEXT NULL, source TEXT)

settings        (key TEXT PK, value TEXT)
```

Indexes: `transactions(booking_date)`, `transactions(merchant_key)`, `transactions(category_id, booking_date)`, `receipts(purchased_at)`, `receipt_items(receipt_id)`, `alerts(dedupe_key)`, `alerts(scheduled_for)`.

---

## 7. Sync‑on‑open orchestration (`SyncOrchestrator`)

This replaces every scheduled job of a server design. It runs on: **cold start**, **app returns to foreground** (AppState `active`), and **pull‑to‑refresh** (forced). It never blocks rendering.

```
async runSync(trigger: 'open' | 'foreground' | 'manual'):
  if (running) return
  const now = Date.now()
  const force = trigger === 'manual'

  // 1. Cycle rollover (always, cheap)
  await rolloverCyclesIfNeeded()               // close cycles whose end < today; compute summary + health score

  // 2. Bank (throttled: min 3 h since last success unless forced; hard cap 4/day)
  if (bankConnected && (force || sinceLast('bank') > 3h) && callsToday('bank') < 4)
      await syncBank()                          // §8.2

  // 3. Store receipts (throttled: min 6 h unless forced)
  for src of ['lidl','ah'] if configured && (force || sinceLast(src) > 6h): await syncReceipts(src)

  // 3b. Mail (throttled: min 2 h unless forced) — headers for allow-listed senders, then classify/extract new ones
  for acct of mailAccounts if (force || sinceLast('mail:'+acct.id) > 2h): await syncMail(acct)

  // 4. Post-processing on NEW rows only
  await normaliseAndCategorise(newTransactionIds)   // rules first, LLM for unknown merchant keys
  await matchCommitmentsAndIncome(newTransactionIds)
  await detectRecurringCandidates()                 // proposes only new candidates
  await rematchReceipts()                           // receipts with transaction_id NULL
  await updateLiabilitiesFromInstalments()
  await verifyPaydaySavings()                       // §15.2

  // 5. Evaluate alert rules → inbox rows (§12.2)
  await evaluateAlerts()

  // 6. Reschedule local notifications for the next 7 days (idempotent) (§12.3)
  await NotificationScheduler.reschedule()

  // 7. Backup if due (§16)
  await BackupService.maybeBackup()

  invalidate all TanStack queries; record sync_runs; update header "bijgewerkt hh:mm"
```

Rules:
- Each step is isolated with try/catch; a failing step logs, writes `sync_runs.error`, and the rest continues. Store API failures degrade to the photo path with one inbox alert after 3 consecutive failures.
- LLM steps skip silently if the provider is unreachable (e.g. Ollama at home only); unknown merchants stay `needs_review` and are retried next sync.
- Header shows a small spinner and the last successful sync time. Pull‑to‑refresh forces bank + receipts (subject to the daily cap; if the cap is hit, show "bank limiet bereikt, morgen weer").
- A sync that finds a crossed cycle boundary must close the old cycle **before** evaluating alerts, so the payday message and cycle summary are correct.

---

## 8. Bank transactions

### 8.1 CAMT.053 import (Phase 1)
Owner: ABN AMRO Internet Bankieren → *Bij- en afschrijvingen downloaden* → **CAMT.053**, up to 18 months (one file per period is fine). Transfer to the phone (Drive, USB, share) → Settings → Import → pick file(s) with `expo-document-picker`.

Parser (`integrations/camt/parser.ts`, fast‑xml‑parser):
- Detect namespace from the root (`camt.053.001.02`/`.08`…); don't hardcode.
- Per `Stmt`: `Acct/Id/IBAN` → upsert account.
- Per `Ntry`: `Amt` + `CdtDbtInd` (DBIT → negative) → `amount_cents` (parse as string, split on `.`, never `parseFloat`); `BookgDt/Dt`, `ValDt/Dt`; `AcctSvcrRef` → `external_ref`; `NtryDtls/TxDtls/RltdPties/{Cdtr|Dbtr}/Nm` (Cdtr for debits, Dbtr for credits), `{CdtrAcct|DbtrAcct}/Id/IBAN`; `RmtInf/Ustrd` joined + `AddtlNtryInf` → `description_raw`. Multiple `TxDtls` → one row each if amounts present, else one row + `needs_review`.
- `dedupe_hash` = SHA‑256 of `iban | booking_date | amount_cents | external_ref ?? (counterparty_iban | first 80 chars of normalised description)`. `INSERT OR IGNORE`. Re‑import must insert 0.
- Post‑process new rows via §7 step 4 (run `runSync('manual')` after import).

### 8.2 Enable Banking on the device (Phase 5)
**Read https://enablebanking.com/docs/ before implementing** — verify every step below.

Setup (once, by the owner): Enable Banking account → **Restricted Production** application (free; own accounts only) → download the app's private key → paste key + application id into Settings → Bank. Key stored encrypted (§16.3). Register `kompas://bank/callback` as the application's redirect URL in the Enable Banking control panel.

Connect flow (Settings → Bank → "Connect ABN AMRO"):
1. Mint an RS256 JWT with the app key (`bank/jwt.ts`, react‑native‑quick‑crypto), short expiry, per Enable Banking's documented claims.
2. `POST /auth` with ASPSP `{name:"ABN AMRO", country:"NL"}`, `psu_type:"personal"`, `redirect_url:"kompas://bank/callback"`, `valid_until = now + 180 days`.
3. Open the returned URL with `WebBrowser.openAuthSessionAsync(url, "kompas://bank/callback")`. The owner approves in ABN AMRO.
4. Callback route `app/auth/bank-callback.tsx` reads `code` → `POST /sessions` → store `session_id`, `valid_until`, account UIDs in `bank_sessions`; SecureStore holds `session_id`.
5. Immediately run `syncBank()`.

`syncBank()`:
- For each account UID: `GET /accounts/{uid}/transactions?date_from=<last booking date − 7 d>`; follow `continuation_key`. Map to `transactions` with the same `dedupe_hash` scheme as CAMT (`source='enablebanking'`, `external_ref` = provider's `entry_reference`/id). Fetch balance → `settings.balance.<iban>.cents` + `.as_of`.
- Count calls per day in `settings.bank.calls.<date>`; respect the 4/day guidance; on 429 back off and mark the run `throttled`.
- Expiry: inbox + scheduled notification 14 d and 3 d before `valid_until`; Settings shows status and "Reconnect".

---

## 9. Receipts

### 9.1 Photo → vision model (Phase 4) — the universal path
Scan tab: camera with a receipt guide (or gallery). Pipeline (on device):
1. Resize (1600 px, q85) → save `documentDirectory/receipts/yyyy/<uuid>.jpg`.
2. Vision call (`ai.receiptVision`) with the image as an `image_url` data URL and a strict JSON schema:
   ```json
   { "merchant":"", "store":null, "purchased_at":null, "currency":"EUR", "total_cents":0,
     "items":[{"name":"","qty":1,"unit_price_cents":null,"line_total_cents":0,"discount_cents":0}],
     "confidence":0.0 }
   ```
   Prompt notes for NL receipts: comma decimals; `Bonus`/`Korting`/`Extra` are discounts; `Statiegeld` is a deposit (item_kind `other`); `Totaal`/`Te betalen` is the total.
3. Validate with zod; `Σ items ± 5 cents == total` else `needs_review`.
4. Item kinds via `ai.itemKinds` (batched; cached in `item_kind_cache` by normalised name).
5. Match to transaction (`match/receipt.ts`): debits within ±3 days, fuzzy merchant match, amount ±1 cent. One → link (1.0); several → nearest date (0.6); none → null, retried by `rematchReceipts()` after each bank sync.
6. Review screen → confirm/edit → `confirmed`.

### 9.2 Lidl Plus (Phase 7) — TypeScript client on device
Source of truth: `ilidl` (https://pypi.org/project/ilidl) and `Andre0512/lidl-plus` (https://github.com/Andre0512/lidl-plus). **Port only the token‑refresh and receipt‑list/detail calls to TS**, mirroring their endpoints and headers exactly (incl. a realistic `App-Version`, kept in `settings.lidl.appVersion` so the owner can bump it without a rebuild).
- **Login**: Settings → Sources → Lidl opens a `react-native-webview` on the Lidl Plus OAuth page as `ilidl` documents it; intercept the final redirect in `onShouldStartLoadWithRequest` to capture the authorization code → exchange for a refresh token (in TS) → SecureStore. reCAPTCHA works inside a WebView because it is a real browser.
- Country `NL`, language `nl`. Check whether NL receipt detail is JSON or HTML (UK is HTML) and parse accordingly.
- `syncReceipts('lidl')`: list since last sync → detail → upsert `receipts`(`source='lidl'`, `external_id`) + items → kinds → match.

### 9.3 Albert Heijn (Phase 7) — TypeScript client on device
Sources: the community gist (https://gist.github.com/jabbink/8bfa44bdfc535d696b340c46d228fdd1) and Home Assistant AH integrations with receipt sensors. **Read them; don't guess endpoints.**
- **Login**: WebView on `login.ah.nl` with `client_id=appie`, redirect `appie://login-exit`; intercept the redirect to capture `code` → exchange at the mobile‑auth token endpoint (TS) → refresh token in SecureStore.
- Receipts list → detail. Items have names and prices, **no barcodes** — name‑based matching only.
- Precondition: Bonuskaart linked to the AH account and scanned at checkout.

### 9.4 Jumbo (Phase 9, optional)
Online orders via the endpoints documented by `python-jumbo-api` (https://github.com/peternijssen/python-jumbo-api), ported to TS if the owner orders online. In‑store receipts: photo path only unless the owner explicitly asks to reverse the Extra's app.

### 9.5 Consistency
Spend totals always come from `transactions`; receipts add detail and never double count. Grocery insights use receipt items where present, transaction totals otherwise.

---

## 10. Merchant normalisation, categorisation, recurring detection

### 10.1 Merchant key (`normalise/merchant.ts`)
Priority: (1) `counterparty_iban` not owned by the owner → `iban:<IBAN>`; (2) structured counterparty name; (3) ABN AMRO description patterns:
- `BEA, Betaalpas   <MERCHANT> <store>,PAS<nnn>   NR:<terminal>, <dd.mm.yy>/<hh:mm>   <CITY>` → text between `Betaalpas` and `,PAS`.
- `GEA, Betaalpas …` → `atm`.
- `SEPA Incasso … Naam: <NAME> …`, `SEPA Overboeking … Naam: <NAME>`, `iDEAL … Naam: <NAME>` → `Naam:`.
- Apple Pay / Google Pay prefixes stripped, then as BEA.
Then uppercase, strip digit‑only tokens and 3–5‑digit store numbers, strip trailing NL city names (small list), collapse whitespace → `name:<NORMALISED>`. `display_name` kept on the rule; alias seed (`AH`, `ALBERT HEIJN 1234`, `AH TO GO` → "Albert Heijn").

### 10.2 Categorisation
Rule hit → assign (`rule`). Miss → batch ≤50 unknown keys to `ai.categorise` with the taxonomy (§10.4) and ≤2 stripped samples each → JSON `[{merchant_key, display_name, category, confidence}]` → store rules (`llm`), assign; confidence < 0.7 → `needs_review`. Manual change in the app updates the rule (`manual`) and re‑applies to all `rule`/`llm` rows with that key, never `manual` ones. Own‑account transfers → `transfer`; transfers to a goal's savings account → `savings`; both excluded from spend.

### 10.3 Recurring detection (`engine/recurring.ts`, pure)
Group debits (and credits separately) by `merchant_key`; ≥3 occurrences; median interval 26–34 d → monthly, 84–98 → quarterly, 350–380 → yearly (also: same day‑of‑month ±3 with one skipped month → monthly). Amount stable: `|a − median| / median ≤ 0.15` for ≥80% of occurrences; if the last 3 are stable and earlier differ (energy step‑change), use the recent value. Emit `{merchant_key, display_name, cadence, median_amount_cents, typical_day, occurrences, first_seen, last_seen, suggested_category}`. Largest monthly credit → proposed primary income; yearly credits in May/December → vakantiegeld / 13e maand candidates. Confirm → `commitments`/`income_sources`; dismiss → `settings.recurring.dismissed.<key>`. Confirmed commitment absent 2 cycles → inbox `commitment_missing`.

### 10.4 Seed taxonomy
```
income:   Salary · Vakantiegeld · 13e maand · Toeslagen · Other income · Refund
fixed:    Rent/Mortgage · Energy · Water · Internet/TV · Phone · Health insurance · Other insurance ·
          Subscriptions · Gym · Childcare · Loan repayment · Taxes/Municipal
variable: Groceries · Eating out · Takeaway/Delivery · Coffee/Snacks · Transport/Fuel · Public transport ·
          Parking · Clothing · Personal care · Health/Pharmacy · Household/Home · Electronics ·
          Entertainment · Hobbies · Gifts · Travel/Holiday · Cash withdrawal · Other
savings:  Savings transfer        transfer: Internal transfer        ignore: Reversal/Correction
```
Seed ~80 merchant rules for common NL merchants (AH, Jumbo, Lidl, Aldi, Plus, Dirk, Kruidvat, Etos, Action, HEMA, NS, Shell, TinQ, bol, Zalando, Thuisbezorgd, Uber Eats, Netflix, Spotify, Ziggo, KPN, Odido, Eneco, Vattenfall, Essent, zorgverzekeraars, Belastingdienst, gemeente, Klarna, Riverty, ICS…).

---

## 11. Budget engine (`src/engine/`, pure TypeScript, 100% tested)

### 11.1 Pay cycle (`cycle.ts`)
Primary income (`is_primary=1`, monthly, `day_of_month = D`). Cycle containing `t`: start = most recent occurrence of day `D` ≤ `t` (clamped to month length; if a matching salary credit exists within `D−3..D`, use its actual date), end = next occurrence (exclusive). No primary income → calendar month + Today banner "Stel je salarisdag in".

### 11.2 Current‑cycle quantities (`budget.ts`)
```
income_expected     = Σ income sources due in cycle (monthly + yearly-in-this-month + once)
income_received     = Σ credits in cycle with income_source_id
fixed_due           = Σ commitments due in cycle (monthly; quarterly/yearly if due in cycle)
fixed_paid          = Σ debits in cycle with commitment_id
fixed_remaining     = fixed_due − fixed_paid (per commitment, unmatched ones)
provisions_monthly  = Σ active provisions.monthly_set_aside
savings_target      = Σ active goals.monthly_contribution
variable_spent      = Σ |debits| in cycle where category.kind='variable' AND commitment_id IS NULL
                      + Σ cash_log in cycle (then exclude 'Cash withdrawal' category for that cycle)
                      + Σ purchases in cycle with status='pending' (mail/manual, not yet matched to a bank row)
liabilities_total   = Σ active liabilities.current_balance

safe_to_spend       = income_expected − fixed_due − provisions_monthly − savings_target − variable_spent
days_left           = cycle.end − today
daily_allowance     = max(0, safe_to_spend) / days_left
```
Use `income_expected` so the number is stable; on day 3 without the primary credit → alert `income_missing`.

### 11.3 Pace
Per budgeted variable category: `spent/limit` vs `elapsed = (today − start)/cycle_length`. `ok` ≤ elapsed+0.10; `warn` above; `over` if spent > limit.

### 11.4 Projection
`projected_end_balance = balance_now − fixed_remaining − daily_allowance × days_left`. Per upcoming commitment c: risk if `balance_now − Σ fixed_remaining due before c − expected variable spend until c < c.amount`.

### 11.5 Pre‑purchase check (`purchaseCheck.ts`)
```
allowance_days_cost = amount / daily_allowance
category_after      = (spent + amount) / limit         (if budgeted)
safe_after          = safe_to_spend − amount
daily_after         = max(0, safe_after) / days_left
verdict, evaluated in this order (resolved 18 Sep 2026, ruling L):
  'over'  if safe_after < 0 ∨ new commitment risk
  'tight' if category_after > 1 ∨ daily_after < 0.5 × daily_allowance
  'fine'  otherwise
```
A BNPL purchase is checked at full price now, never as the first instalment.

### 11.6 Cycle close
On rollover: planned vs actual per category, income variance, savings moved, health score (§11.8) → `summary_json`; alert `cycle_summary`.

### 11.7 Plan generator (`plan.ts`)
Baseline per category = median of last 6 cycles. `gap = Σ baseline_variable + fixed_due + provisions − income + savings_target`. If `gap ≤ 0` → propose baselines. Else cut discretionary categories (Eating out, Takeaway, Coffee/Snacks, Entertainment, Clothing, Electronics, Hobbies, Other) proportionally, ≤30% each; then Groceries ≤15% using the snack/drink/alcohol/ready‑meal share from receipts; never below 80% of the Nibud reference in one step; never cut Health or Transport in the first pass. Buffer goal gets savings before other goals. Output = proposed budgets + explanation object (LLM turns it into prose). Owner accepts/edits; nothing auto‑applies.

### 11.8 Health score (`health.ts`)
`savings_rate = savings transfers / income_received`; `buffer_months = savings balance / (fixed_due + median variable)`; `fixed_ratio = fixed_due / income`; `discretionary_ratio = discretionary spend / income`. Four numbers, 12‑cycle sparklines, trend arrows. No composite score.

### 11.9 What‑if (`plan.ts:simulate`)
Input `changes: [{category_id, delta_cents}]`, `commitment_removals: [ids]` → recompute §11.2 and the plan gap. Pure; used by the What‑if screen and the chat tool.

### 11.10 Leaks (`leaks.ts`)
Per cycle per merchant in variable categories: count, total, median ticket. Leak = count ≥ 6 and median ≤ €15, or count ≥ 3 in {Takeaway, Coffee/Snacks, Eating out}. Plus receipt kinds {snack, drink, alcohol, ready_meal} aggregated. Top 5 with 6‑cycle sparklines.

---

## 12. Alerts and notifications (no background execution)

### 12.1 Two delivery paths
- **In‑app inbox** (`alerts` rows, Inbox screen, badge on Today): everything, evaluated at every sync.
- **Scheduled local notifications** (`expo-notifications`): only alerts whose content is knowable in advance. Scheduled at every sync for the next 7 days; previous Kompas schedules are cancelled and rebuilt (idempotent via `notification_id` stored on the alert row).

### 12.2 Rules evaluated at sync (→ inbox; some also scheduled)

| kind | trigger | severity | schedule? |
|------|---------|----------|-----------|
| `daily_allowance` | every day 07:30 | info | **yes** — next 7 mornings, each with the projected allowance assuming no further spend |
| `commitment_due` | commitment due in ≤ 3 days | info | **yes** — at 19:00 two days before |
| `commitment_risk` | §11.4 risk for a commitment ≤ 7 days | critical | **yes** — immediately if app open, else next morning 07:30 |
| `payday_save` | primary income expected today / received | info | **yes** — payday 08:00 "Salaris verwacht. Open Kompas om € X apart te zetten" |
| `savings_not_moved` | 3 days after payday, no transfer ≥ target to goal account | warn | inbox (computed at sync) |
| `income_missing` | day 3 of cycle, no primary credit | critical | inbox |
| `pace_warn` / `over_budget` | §11.3 | warn | inbox |
| `leak_summary` | mid‑cycle, top leak > €75 | info | inbox |
| `new_recurring` / `commitment_missing` | §10.3 | info | inbox |
| `unusual_transaction` | debit > 2× merchant median and > €50 | info | inbox |
| `large_transaction` | debit > €250, no commitment | info | inbox |
| `wish_decide` | wishlist cooling‑off elapsed | info | **yes** — at `decide_after` 18:00 |
| `weekly_review` | Sunday 18:00 | info | **yes** |
| `contract_expiring` | `end_date − notice_days − 14 d`, and at the notice deadline | warn | **yes** |
| `liability_due` | instalment ≤ 3 days and projected short | critical | **yes** |
| `calendar_upcoming` | calendar cost in 30 days without funded provision | info | inbox |
| `bank_session_expiring` | 14 d / 3 d before `valid_until`; expired | warn/critical | **yes** |
| `receipt_needs_review` / `receipt_source_failing` | parse failure / 3 consecutive sync failures | info/warn | inbox |
| `cycle_summary` | cycle closed | info | inbox |
| `stale_data` | last successful bank sync > 3 days ago | info | **yes** — one nudge "Open Kompas om bij te werken" |

### 12.3 Scheduler (`NotificationScheduler.reschedule()`)
1. Cancel all scheduled notifications with `data.app === 'kompas'`.
2. Compute the next 7 days of schedulable alerts from the current engine state (allowance projections, commitments, payday, wishlist, weekly review, contracts, liabilities, session expiry, stale‑data nudge on day 3).
3. Schedule each with `Notifications.scheduleNotificationAsync({content, trigger:{date}})`; store `notification_id` and `scheduled_for` on the alert row.
4. Tapping a notification deep‑links to the relevant screen (`data.route`).
Android channels: `kompas-info`, `kompas-warn`, `kompas-critical` (critical bypasses quiet hours). Quiet hours 22:00–07:00 for non‑critical. `/mute` (Settings toggle) suppresses non‑critical scheduling for 24 h.

**Tone rules:** facts and the owner's own targets; no exclamation marks; no "again/still/only"; no comparisons to others.

### 12.4 What is *not* possible here
Reactive alerts while the app is closed ("you just went over budget"). They appear in the inbox at next open. This is accepted; bank data lags a day anyway.

---

## 13. AI layer

### 13.1 Adapter (`integrations/model/`, see `docs/model.md`)
`generate(db, {task, promptVersion, messages, output, tools?})` → the preset's adapter (`model/providers/openaiCompatible.ts`: OpenAI Chat Completions). Per‑task `base_url/model` from `settings`, API key from SecureStore. JSON: instruct + zod validate + one retry. Tools: function‑calling format. Streaming via SSE for chat if the provider supports it; fall back to non‑streaming.

### 13.2 Tasks
| Task | Input | Output | Requirement |
|------|-------|--------|-------------|
| Categorise merchants | ≤50 keys + samples + taxonomy | JSON | text |
| Parse receipt | image + schema | JSON | **vision** |
| Item kinds / canonical names | ≤100 names | JSON | text |
| Explain plan / cycle summary | numbers | prose | text |
| Chat | question + tool loop | prose | **function calling** |

### 13.3 Chat tools (`integrations/llm/tools.ts`) — executed on device against SQLite
Read‑only: `get_cycle_summary(cycle_offset)`, `query_transactions(from,to,category?,merchant?,min?,max?,limit)`, `get_category_history(category,cycles)`, `get_receipt_items(from,to,merchant?,item_kind?,limit)`, `get_grocery_breakdown(cycles)`, `get_commitments()`, `get_upcoming(days)`, `get_goals()`, `get_recurring_candidates()`, `check_purchase(amount_cents,category?,label?)`, `get_reference_budgets()`, `get_leaks(cycle_offset)`, `get_liabilities()`, `get_contracts()`, `get_health_score(cycles)`, `get_calendar(months)`, `simulate_plan(changes)`, and spend analysis (§26.5): `get_spend_tree`, `get_ranked`, `compare_cycles`, `get_movers`, `get_patterns`, `get_receipt_coverage`.
Write (only these, confirmable): `add_to_wishlist(label,amount_cents)`, `log_cash(amount_cents,category,note?)`, `acknowledge_alert(id)`.
Tool loop: max 6 iterations; each tool result is JSON with amounts in cents; no free‑form SQL tool.

### 13.4 Chat system prompt (essentials)
Private finance assistant for one owner; answer in the owner's language (nl/en); **always call tools for numbers, never compute**; be concrete (categories, merchants, amounts, dates); no generic advice, no moralising; "what should I do" → restate the owner's targets and the plan generator's proposals; format cents as euros.

---

## 14. Screens and design

### 14.1 Screens
- **Today** — hero `safe_to_spend` (40 pt, tabular nums) + "€ 23 / dag · 11 dagen tot salaris"; row: balance (as of) · fixed remaining · next commitment with risk badge; liabilities line if any; pace chips; "To confirm"/inbox badges; weekly‑review card on Sundays; last 5 transactions; pull‑to‑refresh; sync status in header. Quick actions: **Check** (pre‑purchase), **Wish**, **Cash**.
- **Transactions** — infinite list grouped by date; filters; search; detail: raw description, category picker (saves rule), receipt link, mark as commitment.
- **Scan** (centre FAB) — camera → review → confirm; gallery import.
- **Plan** — To confirm (swipe confirm/dismiss, tap to edit) · Income · Commitments · Provisions & Calendar · Goals (Buffer first) · Budgets (Reference · Median · Limit) · Wishlist · Liabilities · Contracts. Sub‑screens: Proposal, What‑if (sliders/toggles, live result).
- **Insights** — cycle selector; planned vs actual; variable spend per cycle; grocery breakdown by kind; leaks; basket comparison (F27); health (4 sparklines).
- **Inbox** — alerts, acknowledge, deep links.
- **Chat** — thread; tool calls as small chips ("looked up: cycle summary").
- **Settings** — Bank (connect/reconnect/status), Sources (Lidl/AH/Jumbo login via WebView, status), AI (per‑task provider/model/key, test button), Import CAMT, Backup (folder, passphrase, now/restore), Notifications (quiet hours, mute), Diagnostics (logs, sync runs).

### 14.2 Design tokens (`theme/tokens.ts`)
Dark default, light supported. bg `#0F1115` / surface `#171A21` / elevated `#1F2330` (light `#FAFAF7`/`#FFFFFF`/`#F1F1EC`); text `#F2F3F5` / secondary `#9AA0AA`; accent `#4F8CFF`; positive `#3DD68C`; warn `#F5B547`; over `#FF5A5F` — colour only for budget status, not debit/credit. System font, scale 12/14/16/20/28/40, hero tabular. 4‑pt grid, radius 12, hairline borders. Money `nl-NL` `€ 1.234,56`. Dates relative < 7 d. Empty states state the next action. No onboarding wizard: a Today banner walks through import → payday → confirm commitments.

---

## 15. Behavioural features (condensed specs)

15.1 **Pre‑purchase check** (F15): Today quick action + chat tool + share‑sheet target (share a product page URL/price into Kompas → prefilled check). Response ≤ 4 lines: verdict, allowance‑days, category state, daily allowance after, optional "park it".
15.2 **Pay‑yourself‑first** (F16): payday notification with Σ goal contributions and a deep link that opens the ABN AMRO app (`intent://` / package launch if installed). Recommend one periodieke overboeking (payday+1) once in Plan → Goals. Verify at sync: transfers to the goal account within 3 days ≥ target → progress; else `savings_not_moved`. If the savings account isn't reachable via PSD2, goal progress = outgoing transfers; `manual_balance_cents` editable.
15.3 **Reference budgets** (F17): seed from Nibud for the owner's household type (§20 Q7); `source='nibud'`, editable; three columns in Plan/Insights; plan generator floor 80% of reference. Labelled "Nibud‑referentie". Benchmark, not advice.
15.4 **Leaks** (F18): §11.10; Insights section; mid‑cycle inbox alert.
15.5 **Wishlist** (F19): quick action / chat; cooling‑off 7 d (14 d ≥ €250); scheduled `wish_decide` with a fresh check; auto‑mark bought on matching transaction; Plan shows parked total.
15.6 **Weekly review** (F20): Sunday 18:00 notification → Today card: this week vs weekly share of limits, top 3 merchants; next 7 days commitments + projected balance; housekeeping counts (needs_review transactions/receipts, candidates, wishes); one free‑text "anything unusual this week?" stored on the cycle. Two lines if nothing to do.
15.7 **Buffer first** (F21): default goal `Buffer` (`is_buffer=1`) when payday is set; target from Nibud BufferBerekenaar logic if reproducible else `3 × fixed_due` (flagged); contribution default 10% of income; other goals marked "after buffer".
15.8 **Financial calendar** (F22): idempotent seed of NL defaults (Jan zorgpremie change; Feb–Mar gemeentelijke belastingen/waterschap; Mar–Apr belastingaangifte [admin]; May vakantiegeld [income]; energie jaarafrekening [month from energy commitment or prompt]; wegenbelasting quarterly; APK/verzekering yearly; Dec Sinterklaas/Kerst, 13e maand [income if confirmed]). Costs link to provisions; funded vs unfunded; `calendar_upcoming`.
15.9 **Liabilities** (F23): seed rules Klarna, Riverty, in3, ICS, loan providers → `Loan repayment`; first match creates a liability with `needs_review` and asks for the balance; instalments reduce balance; Today shows total; `liability_due`.
15.10 **Contracts** (F24): energy, zorgverzekering (end always 31 Dec; switch window 12 Nov–31 Dec), phone, internet, insurances; scheduled `contract_expiring`; "compare offers before <date>", no provider recommendations.
15.11 **Health score** (F25): §11.8.
15.12 **What‑if** (F26): §11.9; Plan → What‑if screen; chat tool.
15.13 **Basket comparison & item prices** (F27, Phase 9): canonical item names via LLM cached in `item_kind_cache`; 12‑month unit price history per store; top‑30 staples basket per store with coverage %, shown at ≥ 60% coverage.
15.14 **Cash logging** (F28): quick action / chat `log_cash`; included in variable spend; ATM withdrawals excluded from variable spend in cycles with any cash log.
15.15 **Guardrails:** no shaming language anywhere; mute toggle; every alert acknowledgeable.

---

## 16. Backup, restore, secrets, security

### 16.1 Backup (F29) — mandatory; the phone is the only copy
- `BackupService.maybeBackup()` runs at the end of every sync if the last backup is > 24 h old, and on demand from Settings.
- Content: the SQLite file (via `SQLite.backup` / a checkpointed copy), the `receipts/` images (optional toggle; default on), and `settings` (not secrets). Packed as a single archive → **AES‑256‑GCM** with a key derived (PBKDF2/scrypt via quick‑crypto) from an owner passphrase set once in Settings → Backup. Filename `kompas-backup-yyyyMMdd-HHmm.enc`.
- Destination: a folder the owner picks via Android Storage Access Framework (`expo-file-system` SAF), typically a Drive‑ or Nextcloud‑synced folder. Keep the last 14; delete older.
- **Restore**: Settings → Backup → Restore → pick file → passphrase → replaces the DB and images after confirmation. Secrets are **not** in the backup; after restore the owner re‑enters LLM keys and reconnects bank/store sources.
- First‑run banner until a backup destination and passphrase are set.

### 16.2 Secrets
SecureStore (Android Keystore‑backed): LLM API keys, Enable Banking `session_id` + application id, Lidl/AH refresh tokens, the AES key for §16.3, the backup passphrase (optional "remember"). Never written to logs, backups, or `settings`.

### 16.3 Large secrets
Enable Banking RSA private key (> SecureStore's ~2 KB limit for 4096‑bit keys): stored at `documentDirectory/secrets/eb.key.enc`, AES‑GCM encrypted with a random key in SecureStore. Decrypted only in memory when minting a JWT.

### 16.4 Device loss
Owner uses Android's Find My Device to wipe. Bank consent can also be revoked from ABN AMRO Internet Bankieren. Document both in README.

### 16.5 Network
All calls HTTPS; certificate pinning not required. Enable Banking, store APIs, and the LLM provider are the only outbound destinations; list them in README. No analytics, crash SDKs, or trackers.

### 16.6 Unofficial store APIs
Violate the retailers' terms; single user, low frequency, degrade gracefully to the photo path. Never retry aggressively (max 1 retry per sync).

---

## 17. Implementation phases and acceptance criteria

**Phase 0 — Scaffold (½ day)**
Expo dev build with router, Drizzle + expo‑sqlite + first migration, tokens, i18n, logger, Settings skeleton (AI provider config + "test" button). Ask the owner the open questions in §20.
*Accept:* app installs on the phone as an APK; a test LLM call succeeds against the configured provider.

**Phase 1 — CAMT import, categorisation, manual backup (F1, F2, F29‑export)**
Parser + dedupe; merchant normalisation; seed taxonomy + ~80 rules; LLM categorisation; Transactions screen with category editing; Settings → Backup export/restore (manual).
*Accept:* 18 months imported; re‑import inserts 0; ≥ 90% categorised without review; category change re‑applies to matching rows; an encrypted backup restores on a wiped install.

**Phase 2 — Recurring + plan inputs (F3, F4, F21, F22)**
`engine/recurring` + tests; Plan screen with confirm queue; CRUD income/commitments/provisions/goals/budgets; payday; Buffer goal; calendar seed + provisions.
*Accept:* salary, rent, energy, insurance, phone, subscriptions confirmed in < 10 minutes; queue empties; calendar shows 12 months with provisions.

**Phase 3 — Budget engine + Today/Insights (F5, F6, F17, F18)**
`engine/cycle`, `budget`, `leaks` + tests (weekend paydays, February, yearly commitments, no payday); Today, Insights; Nibud reference seeded; leaks.
*Accept:* Today's safe‑to‑spend matches a hand calculation on real data; engine tests green; Insights shows reference vs actual and top 5 leaks.

**Phase 4 — Receipt photos, liabilities, auto‑backup, item taxonomy (F7, F23, F29‑auto, F35‑items)**
Includes `subcategories`/`products`/`product_aliases`, the classification pipeline (§26.2), `engine/analytics` with tests, and Insights → category explorer down to product level with ranking and previous‑cycle comparison.

Scan flow, vision parsing, kinds, matching, receipt detail, grocery breakdown; liabilities; backup after sync.
*Accept:* 10 real receipts (Lidl, AH, Jumbo, one other) parse with totals matching; ≥ 8 auto‑link; a Klarna instalment updates a liability; a backup file appears in the chosen folder after sync.

**Phase 5 — Enable Banking sync‑on‑open, multi‑bank (F8, F31)**
JWT signing, generic connect flow with live ASPSP picker (ABN AMRO pinned first) + auth session + deep link, `bank_connections` with per‑connection sessions and throttles, `syncBank()` over all connections, balances, expiry alerts, Settings → Banken, account filter in Transactions, `IDescriptionParser` + `IStatementImporter` registries (`abnamro`, `camt053`, `mt940`), `SyncOrchestrator` wired to open/foreground/pull.
*Accept:* after connecting, opening the app the next day pulls new transactions; duplicates vs CAMT = 0; opening five times in an hour makes one bank call per connection; a second bank (Enable Banking mock ASPSP or bunq) connects with no code change.

**Phase 6 — Alerts, notifications, behavioural loop, Klarna, Mail (F9, F15, F16, F19, F20, F24, F28, F33, F34)**
Includes the `LiabilitySource` registry with Klarna (bank inference + manual) and the full Mail integration (§25) via Gmail API and Microsoft Graph (REST only; no IMAP on the phone), sender allow‑list, classification/extraction pipeline, purchase matching and the intermediary merchant upgrade. Mail sync joins the `SyncOrchestrator` (throttle 2 h, forced on pull‑to‑refresh).
*Accept (mail):* connecting Gmail and confirming three senders yields purchases for the last 90 days; a bol.com order placed today shows as pending in Transactions and lowers safe‑to‑spend before the bank posts; when the bank row (via Mollie/Adyen) arrives it merges into one row with the real merchant name; a Netflix invoice with a changed price raises `commitment_amount_changed`.

Alert rules, inbox, `NotificationScheduler`, channels, quiet hours, mute; pre‑purchase check (quick action + share target); payday save + verification; wishlist; weekly review; contracts; cash log.
*Accept:* tomorrow's 07:30 allowance notification is scheduled after a sync and fires with the app closed; a wish reminds after cooling‑off; Sunday review arrives; a contract 40 days from its notice deadline schedules `contract_expiring`; rescheduling twice leaves exactly one notification per event.

**Phase 7 — Lidl Plus + AH clients, source registry (F10, F11, F32)**
`ReceiptSource` interface + registry (`photo`, `lidl`, `ah`, `mail`), WebView logins, TS clients, `syncReceipts` iterating the registry; Settings → Bonnen rendered from the registry.
*Accept:* a Lidl Plus / Bonuskaart purchase appears with items at the next open, linked once the bank posts; a broken client produces one inbox alert and no crash.

**Phase 8 — Chat, plan generator, health, what‑if, narration (F12, F13, F25, F26, F35‑narration)**
*Accept:* "hoeveel gaf ik vorige maand uit aan snacks?" answers via `get_grocery_breakdown`; proposal matches §11.7 on a fixture; What‑if updates live; health score for last 6 closed cycles.

**Phase 9 — Optional: Jumbo online orders (F14), basket comparison (F27), best‑effort background fetch (F30: `expo-background-fetch` calling `runSync('open')`, off by default, never relied upon), polish.**

**Phase 10 — iOS (F37)**
EAS iOS build, `platform/` adapters verified, iCloud backup, TestFlight internal distribution, the checklist in §28.3.
*Accept:* a TestFlight build on an iPhone passes the §28.3 checklist; the notification planner never schedules more than 56.

---

## 18. Testing

- `src/engine/__tests__` (vitest/jest): cycle math, safe‑to‑spend, pace, projection, purchase check, recurring detection on synthetic series (stable monthly, stepped energy, skipped month, quarterly, yearly, noise), plan generator gap distribution, health score, what‑if.
- CAMT parser fixtures: BEA card payment, incasso, overboeking in/out, GEA ATM, batch entry, no counterparty; namespace `.02` and `.08`; idempotency.
- Receipt matcher fixtures.
- LLM adapter with recorded responses; **eval fixture** (`tests/fixtures/llm/`): 20 merchant strings → categories, 10 anonymised receipts → totals/item counts, 10 item names → kinds. `node tools/llm-eval.ts --task all` prints accuracy per configured provider; switching provider = config + this run.
- Notification scheduler: pure "plan" function tested for the next‑7‑days set; the scheduling side effect is thin.
- Manual QA per phase on the device; optional Maestro flows for Scan and Plan confirm.

---

## 19. Performance and storage notes
- 18 months ≈ 3–5k transactions; SQLite handles everything instantly. Keep queries indexed per §6; avoid loading all transactions into JS — paginate.
- Receipt images ~200–400 KB each; ~150/year → fine. Backup includes them by default; toggle available.
- LLM calls per sync after month one: usually 0–2. Vision call per photo.
- Sync must complete typical runs in < 5 s on Wi‑Fi; the UI never waits for it.

---

## 20. Open questions for the owner (ask in Phase 0)
1. Payday day‑of‑month; does it move on weekends?
2. Savings account at ABN AMRO to link to the Buffer goal? Reachable via PSD2 or manual balance?
3. Any ICS/credit card spending (invisible to PSD2)?
4. Shared household costs to model partially?
5. Which AI provider will you start with (DeepSeek, Gemini, or OpenAI) and do you already have a key? Is sending merchant names / receipt images to that provider acceptable?
6. Backup destination folder (Drive / Nextcloud / local) and whether images are included.
7. Household type for Nibud reference budgets; net monthly income band.
8. Active BNPL or credit balances to seed as liabilities.
9. Current contracts and end dates (energy, zorgverzekering, phone, internet).
10. Jumbo usage: online orders, in‑store, both?
11. Should the ABN AMRO app be launched from the payday notification (deep link) or just a reminder?
12. Other banks/accounts to connect now or later (bunq, ING, Revolut…)? Any joint accounts to include in the budget?
13. Mail integration: which mailbox(es) (Gmail / Outlook), and is read‑only access for purchase e‑mails acceptable? Any senders to block from the start?
14. Other stores/webshops you buy from often (Plus, Aldi, bol.com, Amazon…) to prioritise as receipt sources?

---

## 21. External references the agent must read
- ABN AMRO export: https://www.abnamro.nl/nl/prive/betalen/bij-en-afschrijvingen/downloaden.html
- ABN AMRO PSD2 (180‑day consent, 18‑month history): https://www.abnamro.nl/en/commercialbanking/about-abnamro/psd2.html
- Enable Banking docs (auth JWT, sessions, transactions, NL): https://enablebanking.com/docs/ · https://enablebanking.com/docs/markets/nl/
- ISO 20022 camt.053 field paths (§8.1).
- Lidl Plus: https://pypi.org/project/ilidl · https://github.com/Andre0512/lidl-plus
- Albert Heijn receipts gist: https://gist.github.com/jabbink/8bfa44bdfc535d696b340c46d228fdd1
- Jumbo online orders: https://github.com/peternijssen/python-jumbo-api
- OpenAI Chat Completions format: https://platform.openai.com/docs/api-reference/chat
- DeepSeek API (incl. vision): https://api-docs.deepseek.com · OpenRouter: https://openrouter.ai/docs · Ollama OpenAI‑compatible endpoint: https://github.com/ollama/ollama/blob/main/docs/openai.md
- Expo: router, sqlite, notifications, secure‑store, camera, image‑manipulator, file‑system (SAF), web‑browser, linking: https://docs.expo.dev
- react-native-webview · react-native-quick-crypto · Drizzle ORM (expo‑sqlite driver) docs.
- Nibud reference budgets & BufferBerekenaar: https://www.nibud.nl

---

## 22. Considered and not adopted
- **Server variant** (ASP.NET Core API + Python sidecar + MCP): strictly more capable (reactive alerts, Claude app/Claude Code access via MCP, `pip install -U` maintenance for store clients). Not chosen here because the owner prefers everything on the phone with sync‑on‑open. A separate spec exists; do not mix.
- **.NET MAUI**: keeps the engine in C#, but UI/camera/WebView/notification ergonomics are worse and the owner's React strength is unused.
- **Fully local PWA**: no scheduled local notifications → cannot deliver §12. 
- **Gamification**: excluded; weekly review and wishlist are the engagement mechanics.

## 23. Glossary (NL ↔ EN)
Bij- en afschrijvingen — transactions · Kassabon — receipt · Vaste lasten — fixed costs · Termijnbedrag — monthly energy instalment · Jaarafrekening — annual settlement · Vakantiegeld — holiday allowance (May) · 13e maand — 13th month (Dec) · Toeslagen — government allowances · Eigen risico — health deductible · Incasso — direct debit · Overboeking — credit transfer · Periodieke overboeking — standing order · Statiegeld — deposit · Bonus/Korting — discount

---

## 24. Extensibility: multiple banks, pluggable stores, Klarna and other liabilities

The first release targets one ABN AMRO account, three supermarkets, and Klarna. The architecture must make adding a bank, a store, or a credit provider a **new module plus a registry entry**, never a change to the engine, the schema, or the screens.

### 24.1 Multiple banks and accounts (F31)

**Principle:** the app talks to banks only through the aggregator (Enable Banking), which normalises every PSD2 bank into one API. So "supporting another bank" is not an integration — it is letting the owner pick another ASPSP in the connect flow. Bank‑specific knowledge is confined to two small pluggable pieces: description parsing and statement‑file import.

Data model changes:
```
bank_connections (id PK, aggregator TEXT,          -- 'enablebanking'
                  aspsp_name TEXT, aspsp_country TEXT, psu_type TEXT DEFAULT 'personal',
                  session_id_ref TEXT,               -- key of the secret holding the session id
                  valid_until TEXT, status TEXT,     -- 'active'|'expiring'|'expired'|'revoked'|'error'
                  last_sync TEXT NULL, last_error TEXT NULL, created_at TEXT)
accounts += connection_id INT NULL FK, include_in_budget INT DEFAULT 1,
            account_kind TEXT DEFAULT 'current'     -- 'current'|'savings'|'card'|'credit'|'other'
```
`bank_sessions` is superseded by `bank_connections` (migrate). Every account belongs to at most one connection; imported‑only accounts (CAMT) have `connection_id NULL`.

Connect flow becomes generic: **Settings → Banken → Voeg bank toe** → `GET /aspsps?country=NL&psu_type=personal` (cache 24 h) → searchable picker (logo, name; ABN AMRO pinned first) → `POST /auth` with the chosen ASPSP → consent → `POST /sessions` → accounts listed with a per‑account toggle "Meetellen in budget" and kind (current/savings/credit). Supports several connections at once (e.g. ABN AMRO + bunq + a Revolut account), each with its own expiry and daily call budget. The ASPSP list is live: when a provider appears in it for NL, it is automatically connectable with no code change.

Engine impact:
- `balance_now` = Σ cached balances of accounts with `include_in_budget=1` and `account_kind='current'`. Savings accounts feed goals; credit/card accounts feed liabilities (see 24.3), never spend.
- Own‑account transfers are detected across **all** owned IBANs (any account in `accounts`), so moving money between ABN AMRO and bunq is `transfer`, not spend.
- `dedupe_hash` already includes the IBAN — no change.
- Daily sync iterates connections; throttle and the ~4 calls/day cap are **per connection per account**.

Bank‑specific plugins:
- `IDescriptionParser` — keyed by ASPSP name/BIC. ABN AMRO's `BEA, Betaalpas …` / `SEPA Incasso … Naam:` patterns live in `parsers/abnamro`. A generic parser (structured counterparty fields only) is the default for any bank without a specific one; Enable Banking supplies structured `creditor`/`debtor` fields for most banks, so the specific parser is an optimisation, not a requirement. Adding a bank with odd descriptions = one parser file + one registry line.
- `IStatementImporter` — keyed by file format: `camt053` (generic ISO 20022, works for every NL bank), `mt940`, and per‑bank CSV/XLS importers when the owner needs them (`abnamro_txt`, `ing_csv`, `rabobank_csv`). Import UI auto‑detects by content sniffing, falls back to a format picker.
- Seed data: merchant aliases are bank‑agnostic; nothing to add per bank.

UI impact: Settings → Banken lists connections; Transactions gets an account filter chip; Today's balance row opens a per‑account sheet when more than one account is included.

### 24.2 Pluggable receipt sources (F32)

**Principle:** every source implements one interface and emits one normalised receipt shape; the app knows nothing about Lidl beyond a registry entry.

```
interface ReceiptSource {
  id: string                       // 'lidl' | 'ah' | 'jumbo' | 'plus' | 'aldi' | 'dirk' | 'bol' | 'mail' | …
  displayName: string
  auth: 'webview_oauth' | 'token_paste' | 'email_imap' | 'none'
  login(ctx): Promise<void>        // opens WebView / prompts for token / asks IMAP creds
  logout(): Promise<void>
  health(): Promise<SourceHealth>  // token valid? last error?
  listReceipts(since: Date): Promise<ReceiptSummary[]>
  getReceipt(externalId): Promise<NormalisedReceipt>   // §9.1 shape + source + external_id + store
  merchantAliases: string[]        // seed for merchant_rules display-name matching
  countries?: string[]; notes?: string
}
```
Registry: `receiptSources: ReceiptSource[]` (server: one sidecar module per source under `sidecar/app/sources/<id>.py` exposing the same shape over HTTP; phone: `src/integrations/receipts/<id>.ts`). Settings → Bonnen renders the registry; a source not yet logged in shows `Inloggen`. `receipt_sources` table: `(source_id PK, status, last_sync, last_error, config_json)`.

Adding a store = implement the interface (typically: port an existing community client, or reverse the app once), add a registry line, add merchant aliases. No schema, engine, or screen changes. Candidates for later: Plus, Aldi (Aldi Nord app), Dirk, Coop, Etos/Kruidvat (receipts in app), bol.com and other webshops (orders = receipts), Amazon.

Two generic sources ship in the registry from the start:
- **Photo** (`auth: none`) — the universal fallback, always enabled.
- **Mail** (`auth: email_imap`, optional) — reads the owner's mailbox (IMAP with an app password, or Gmail API) for order/receipt emails and turns them into receipts via the LLM (structured extraction). Configured by sender allow‑list (e.g. `noreply@bol.com`, `no-reply@klarna.com`, `bestellingen@jumbo.com`). This is the cheapest way to cover every webshop and is also the primary Klarna path (see below). It must be opt‑in, read‑only, and only fetch messages from the allow‑listed senders.

Matching, kinds, and insights are source‑agnostic; a receipt from a new source appears everywhere immediately.

### 24.3 Klarna and pluggable liability sources (F33)

**What is and isn't possible.** Klarna Bank AB is a PSD2 ASPSP with an AIS API, but only for licensed TPPs directly, and via Enable Banking it is currently listed for **DE and SE personal accounts only** — not NL. Dutch "Betaal later / in 3 termijnen" balances are credit, not payment accounts, so there is no official consumer‑readable API for them today. There is no maintained community client for the Klarna app API either. Therefore Klarna support is built as a **liability source** with three data paths, and it automatically upgrades to PSD2 if Klarna ever appears in the NL ASPSP list.

```
interface LiabilitySource {
  id: string                       // 'klarna' | 'riverty' | 'in3' | 'ics' | 'manual'
  displayName: string
  paths: ('psd2' | 'mail' | 'bank_inference' | 'manual')[]
  fetchStatement(since): Promise<{ purchases: Purchase[], payments: Payment[], outstanding_cents?: number, next_due?: Date }>
}
```

Klarna implementation (`liabilities/klarna`):
1. **Bank inference** (always on): debits to Klarna in any connected account (merchant rule `Klarna` → `Loan repayment`, iDEAL and incasso variants) are recorded as **payments** against the Klarna liability and reduce `current_balance_cents`.
2. **Mail** (recommended): Klarna sends a purchase confirmation ("Je bestelling bij X"), a payment plan ("Betaal in 3 delen"), reminders with due date, and "Betaling ontvangen" emails. The Mail source parses these into **purchases** (merchant, amount, plan type, instalments, due dates) and **statements** (outstanding balance when stated). This is the only path that knows about a new Klarna purchase *before* the first payment leaves the bank, which matters for the pre‑purchase check and for `liability_due` alerts.
3. **Manual**: the owner enters/corrects the outstanding balance; a Klarna purchase can be added from the Today quick action ("Klarna‑aankoop") and from a receipt/transaction.
4. **PSD2** (future, no code): if `GET /aspsps?country=NL` returns Klarna, the connection flow in 24.1 links it; its accounts get `account_kind='credit'`, transactions become purchases/payments, and balances feed `current_balance_cents` directly.

Reconciliation: a purchase from mail + a later payment from the bank must not double count: purchases increase the liability, payments decrease it; spend for the budget is recognised **at purchase time** (category from the merchant), and the bank repayment is `Loan repayment` (excluded from variable spend). If mail is not configured, spend is recognised at repayment time and tagged "Klarna (aankoop onbekend)" until the owner assigns it.

Same interface covers Riverty/AfterPay and in3 (mail + bank inference), and ICS credit card (**statement import**: ICS offers a monthly statement download; add an `IStatementImporter` for it, since PSD2 excludes it at ABN AMRO).

UI: Plan → Openstaand lists providers with their active paths ("bank ✓, e‑mail ✓") and a `Koppel e‑mail` action; a Klarna purchase from mail shows in Transactions as a purchase row with a "Klarna" chip and its plan ("3 × € 34,33, volgende 5 okt").

### 24.4 Registry summary
| Kind | Interface | Registry | Add a new one by |
|---|---|---|---|
| Bank (PSD2) | — (aggregator) | live `GET /aspsps` | picking it in the UI |
| Bank description parsing | `IDescriptionParser` | `parsers/` | one file + one line |
| Statement file import | `IStatementImporter` | `importers/` | one file + one line |
| Receipt source | `ReceiptSource` | `receiptSources` | one module + aliases + one line |
| Liability source | `LiabilitySource` | `liabilitySources` | one module + one line |
| LLM provider | OpenAI‑compatible config | settings | config only |

---

## 25. Mail integration — purchase confirmations from e‑mail (F34)

The Mail source introduced in §24.2 becomes a first‑class integration: **any purchase, order, invoice, or payment confirmation that lands in the owner's mailbox is turned into a purchase record**, listed with the transactions, matched to the bank, and — for Klarna and other BNPL — tracked as a liability. It is the only path that sees a purchase *before* the bank does, so the budget reacts the moment an order is placed.

### 25.1 What it covers
| E‑mail type | Examples | Becomes |
|---|---|---|
| Order confirmation | bol.com, Coolblue, Zalando, Amazon, Jumbo/AH online, Thuisbezorgd | `purchase` (pending until bank match) with items when listed |
| Payment / receipt | iDEAL/Tikkie confirmations, PayPal receipts, digital kassabon e‑mails | `purchase` or `receipt` (if line items) |
| BNPL | Klarna, Riverty, in3 confirmations, plans, reminders, "betaling ontvangen" | `purchase` + liability events (§24.3) |
| Subscription invoice | Netflix, Spotify, Odido, Ziggo, energy monthly invoice | `invoice` → confirms/updates a commitment amount (detects price changes) |
| Refund | "Je geld is teruggestort" | `refund` → offsets the original purchase |
| Shipping / marketing / other | | ignored (classified, not stored) |

### 25.2 Connecting a mailbox
| Mailbox | Server variant | Phone variant |
|---|---|---|
| Gmail | IMAP with an app password (simplest, no OAuth) **or** Gmail API | **Gmail API** (REST, `gmail.readonly`). Note: an OAuth client left in "testing" status expires refresh tokens after 7 days — set the consent screen to production status for personal use (the "unverified app" warning is acceptable). |
| Outlook / Microsoft 365 | Microsoft Graph (`Mail.Read`) — basic IMAP auth is retired | Microsoft Graph |
| iCloud / other IMAP | IMAP + app password (MailKit) | not supported on phone in v1 (no reliable RN IMAP client) — use the server variant or forward to Gmail |

Multiple mailboxes allowed (`mail_accounts`). Read‑only scopes only. The app never sends, moves, labels, or deletes mail.

### 25.3 Scope control — what gets read
Three layers, all required, so the app never reads the whole mailbox:
1. **Sender allow‑list** (`mail_senders`): seeded with common NL senders (bol.com, Coolblue, Zalando, Amazon, Klarna, Riverty, in3, Thuisbezorgd, Jumbo, AH, PayPal, Tikkie, Netflix, Spotify, Odido, Ziggo, KPN, Eneco, Vattenfall, Essent…). Status `active` / `proposed` / `blocked`.
2. **Subject/keyword filter** for discovery of *new* senders: `bestelling`, `bestelbevestiging`, `order`, `orderbevestiging`, `betaling`, `betaalbevestiging`, `factuur`, `kassabon`, `bon`, `receipt`, `invoice`, `je aankoop`, `bedankt voor je bestelling`. Messages from unknown senders that match are **not parsed**; only `(sender, subject, date)` is shown in Plan → Te bevestigen as "Afzender toevoegen? bol.com — 'Je bestelling 12345'". Confirming adds the sender to the allow‑list and parses its history.
3. **Time window**: on connect, the last 90 days; afterwards only since the last sync.

### 25.4 Pipeline (`integrations/mail/`)
1. **Fetch** headers for allow‑listed senders since last sync; skip message ids already in `mail_messages`.
2. **Classify** cheaply first: rules on sender + subject; if ambiguous, LLM classification on `(sender, subject, first 600 chars of text)` → `purchase | receipt | bnpl | invoice | refund | shipping | other`. Only `purchase/receipt/bnpl/invoice/refund` continue.
3. **Extract**: HTML → text (strip tracking, quoted replies, footers); LLM structured extraction with a strict schema:
   ```json
   { "kind":"purchase|receipt|bnpl|invoice|refund", "merchant":"", "order_id":null, "purchased_at":null,
     "total_cents":0, "currency":"EUR", "payment_method":"ideal|card|paypal|klarna|riverty|in3|giftcard|unknown",
     "items":[{"name":"","qty":1,"line_total_cents":0}], "bnpl":{"plan":"pay_later_30|pay_in_3|financing","instalments":[{"due":"","amount_cents":0}]},
     "subscription":{"period_start":null,"period_end":null}, "refund_of_order_id":null, "confidence":0.0 }
   ```
   PDF attachments (invoices, kassabon PDFs) are text‑extracted (or sent to the vision model if scanned) and included; attachments are discarded after extraction.
4. **Store** a `purchases` row (and `receipt` + `receipt_items` when items are present) with `source='mail'`, `message_ref` (message id, mailbox id), `status='pending'`. **Bodies are never stored**; only the extracted fields and the message reference.
5. **Match**: to a bank transaction (±5 days, amount ±1 cent, merchant fuzzy — and via the **payment‑intermediary map**: bank counterparties like Mollie, Adyen, Buckaroo, Pay.nl, PayPal, Stripe, Multisafepay are matched to the e‑mail merchant by amount/date, and the transaction's `merchant_key`/display name is **upgraded to the real merchant**); to a Klarna/BNPL liability (creates the purchase and instalment schedule); to a store receipt (online Jumbo/AH orders: the mail purchase and the store receipt dedupe into one record); an `invoice` to its commitment (updates `amount_cents` if changed by > 2% → inbox `commitment_amount_changed`).
6. **Engine effect**: a `pending` purchase (no bank match yet) counts in `variable_spent` for its cycle immediately, categorised by merchant. On match it merges with the transaction (no double count). Pending purchases older than 30 days without a match are flagged `needs_review` ("Niet gezien op je bankrekening — betaald met cadeaukaart of contant?") and excluded until confirmed.

### 25.5 Data model additions
```
mail_accounts   (id PK, provider TEXT,            -- 'gmail_api'|'graph'|'imap'
                 address TEXT, display TEXT, status TEXT, last_sync TEXT NULL, last_error TEXT NULL,
                 secret_ref TEXT, created_at TEXT)
mail_senders    (id PK, mail_account_id INT NULL, address_pattern TEXT,   -- 'noreply@bol.com' or '*@klarna.com'
                 display_name TEXT, kind_hint TEXT NULL, status TEXT,     -- 'active'|'proposed'|'blocked'
                 seeded INT DEFAULT 0, created_at TEXT)
mail_messages   (id PK, mail_account_id INT, message_id TEXT, sender TEXT, subject TEXT, received_at TEXT,
                 classification TEXT, processed_at TEXT, purchase_id INT NULL,
                 UNIQUE(mail_account_id, message_id))
purchases       (id PK, source TEXT,              -- 'mail'|'manual'|'store'
                 merchant TEXT, merchant_key TEXT, order_id TEXT NULL, purchased_at TEXT,
                 total_cents INT, currency TEXT, payment_method TEXT, category_id INT NULL,
                 status TEXT,                     -- 'pending'|'matched'|'refunded'|'needs_review'|'dismissed'
                 transaction_id INT NULL, receipt_id INT NULL, liability_id INT NULL,
                 message_ref TEXT NULL, raw_json TEXT NULL, created_at TEXT)
purchase_items  (id PK, purchase_id INT, name TEXT, qty REAL, line_total_cents INT, item_kind TEXT NULL)
```
`transactions.purchase_id INT NULL` added for the reverse link. The unified timeline the UI shows = `transactions ∪ purchases WHERE status='pending'`.

### 25.6 Privacy contract (mail)
- Only messages from allow‑listed senders are fetched in full; discovery reads headers only.
- Only the stripped text of a candidate message (and extracted attachment text) is sent to the LLM; addresses, phone numbers, and IBAN‑like strings are redacted first.
- Bodies and attachments are never persisted; `raw_json` holds the extracted fields only.
- Read‑only scopes; tokens in SecureStore / `/data/secrets`; "Verbinding verbreken" revokes the token and deletes `mail_messages` for that account.
- Nothing from mail is ever included in backups beyond the `purchases`/`mail_senders` tables.

### 25.7 UI touchpoints (details in the UI spec)
Settings → E‑mail (accounts, senders, discovery queue); Transactions shows pending purchases with an "e‑mail" chip and "in afwachting"; Plan → Te bevestigen lists proposed senders; Openstaand shows BNPL purchases with plans; Insights → Online aankopen share; alerts `purchase_pending_stale`, `commitment_amount_changed`, `refund_received`.

---

## 26. Hierarchical spend analysis — category → subcategory → product (F35)

Answers "where does the money actually go each month, and what is the pattern?" at three levels, ranked, and compared over time. Category level works from bank transactions alone; subcategory and product levels need receipt items (store APIs, photos, or e‑mail orders) and show a "zonder bon" (no receipt) remainder so the tree always sums to the bank total.

### 26.1 Three‑level taxonomy
```
Level 1  category      Groceries · Eating out · Transport · Clothing · … (existing taxonomy)
Level 2  subcategory   Groceries → Fruit · Vegetables · Dairy & eggs · Meat & fish · Bread & bakery · Pantry/dry goods ·
                        Frozen · Snacks & sweets · Soft drinks & coffee/tea · Alcohol · Ready meals · Household ·
                        Personal care · Baby & pet · Non‑food · Deposit (statiegeld) · Unknown
                        Eating out → Restaurant · Café · Fast food · Delivery
                        Transport → Fuel · Public transport · Parking · Taxi/ride
                        (other categories: one default subcategory "General" until needed)
Level 3  product       canonical, brand‑ and size‑free: "banana", "eggs", "semi‑skimmed milk", "paprika chips",
                        "cola", "oat bread" — many receipt item names map to one product
```
Each subcategory carries `discretionary INT` (Snacks & sweets, Soft drinks, Alcohol, Ready meals, Fast food, Delivery = 1). `item_kind` from earlier sections is **derived** from the subcategory (staple/fresh/snack/drink/alcohol/ready_meal/household/personal_care/nonfood) — one source of truth.

Data model:
```
subcategories   (id PK, category_id INT, name TEXT, discretionary INT DEFAULT 0, seeded INT DEFAULT 1)
products        (id PK, subcategory_id INT, canonical_name TEXT UNIQUE, unit TEXT NULL,   -- 'kg'|'l'|'pc'|null
                 created_at TEXT)
product_aliases (id PK, product_id INT, name_norm TEXT UNIQUE, store TEXT NULL, source TEXT)   -- 'llm'|'manual'
receipt_items  += product_id INT NULL, subcategory_id INT NULL, quantity_norm REAL NULL, unit_norm TEXT NULL
purchase_items += product_id INT NULL, subcategory_id INT NULL
transactions   += subcategory_id INT NULL      -- for categories without receipts (e.g. Eating out → Delivery)
```
`item_kind_cache` is superseded by `product_aliases` (migrate).

### 26.2 Classification pipeline
1. Normalise the receipt item name (lowercase, strip sizes/units/brands where obvious, collapse whitespace) → `name_norm`.
2. Alias hit in `product_aliases` → product + subcategory. No LLM call.
3. Miss → batch ≤100 unknown names (with store and price as hints) to the LLM with the subcategory list and the **existing product names** for that subcategory (so it reuses "banana" instead of inventing "bananas") → JSON `[{name_norm, product_canonical, subcategory, unit?, quantity?, confidence}]`. Store alias (`llm`), create the product if new. Confidence < 0.7 → `needs_review` on the item.
4. Quantity normalisation when the name or line carries it ("1 kg", "6 stuks", "1,5 l") → `quantity_norm`/`unit_norm`, enabling unit‑price trends.
5. Manual correction in the app (tap an item → pick product/subcategory) updates the alias (`manual`) and re‑applies to all items with that `name_norm`.
6. Transactions in categories that have subcategories but no receipt (Eating out, Transport) get a subcategory from the merchant rule (`merchant_rules += subcategory_id`), e.g. Thuisbezorgd → Delivery, NS → Public transport.

### 26.3 Analytics engine (`engine/analytics`, pure)
Inputs: cycles, transactions, receipt/purchase items with product/subcategory. All outputs are cents and counts; the LLM only narrates.

- `spend_tree(cycle)` → nested totals: category → subcategory → product, each with `total`, `share_of_parent`, `count` (lines/visits), plus a `no_receipt` node per category = category total − Σ receipt‑covered transaction totals.
- `ranked(level, parent, cycle, limit)` → items at one level ordered by `total` desc, each with: `total`, `count`, `avg_unit_price` (if units known), `prev_total`, `median_6`, `delta_prev`, `delta_median_pct`, `trend` (`rising | stable | falling` from a linear fit over the last 6 cycles, ±10% band), `first_seen`, `last_seen`, `sparkline[12]`.
- `compare(cycle_a, cycle_b, level, parent)` → side‑by‑side with deltas.
- `movers(cycle)` → top 10 absolute increases and decreases vs previous cycle at subcategory and product level.
- `patterns(product | subcategory)` → cadence (buys per cycle, typical weekday), typical basket size, store split (Lidl vs AH vs Jumbo total and unit price), seasonality (same month last year if ≥ 13 months of data), price drift (unit price now vs 6 cycles ago).
- `discretionary_split(cycle)` → Groceries and Eating out split into discretionary vs staple totals (feeds the plan generator and leak detection).
- Coverage: `receipt_coverage(cycle)` = share of Groceries spend that has line items; shown in the UI so the owner knows how much of the tree is "zonder bon".

### 26.4 Narration
`explain_where_money_went(cycle)` = LLM prose over `spend_tree` + `movers` + `patterns` for the top 3 movers, in the owner's language, ≤ 8 sentences, numbers verbatim from the input, no advice. Delivered on cycle close (Inbox + Weekly review) and on demand in Insights.

### 26.5 Chat tools (added to the tool set)
`get_spend_tree(cycle_offset, depth)` · `get_ranked(level, parent, cycle_offset, limit)` · `compare_cycles(offset_a, offset_b, level, parent)` · `get_movers(cycle_offset)` · `get_patterns(product|subcategory)` · `get_receipt_coverage(cycle_offset)`.

### 26.6 Acceptance
On the demo dataset: Insights → Groceries shows Fruit / Dairy & eggs / Snacks & sweets ranked with totals summing (with "zonder bon") to the Groceries bank total; drilling into Fruit lists banana first with 6 buys, € 14,20, "+ € 3,10 vs vorige periode", trend rising; Eggs appear under Dairy & eggs with a unit price trend; chat answers "what did I spend most on in groceries last month and how does it compare?" via `get_ranked` + `compare_cycles`.

---

## 27. AI accuracy playbook — prompts, validation, and the feedback loop (F36)

This section is normative for every LLM call in the app. The agent must implement the prompts below (stored as versioned files under `prompts/`, not inline strings), the validation ladder, and the feedback loop. Accuracy is a system property — prompt + examples + caching + validation + human correction — not a model property.

### 27.1 Rules for every call
1. **Deterministic settings**: `temperature: 0`, `top_p: 1`, a fixed `seed` where the provider supports it, `max_tokens` sized to the schema. Never sampling for classification or extraction.
2. **One task per call.** Never combine categorisation and explanation in one prompt.
3. **Schema in the prompt and validation after.** Every structured call includes the exact JSON schema, one valid example, and the sentence "Return only JSON. No prose, no markdown fences." Output is parsed and validated (zod / System.Text.Json + schema); on failure, one retry with the validator's error message appended ("Your previous output failed: <error>. Return corrected JSON only."). On second failure, mark `needs_review` — never guess.
4. **Closed vocabularies.** Categories, subcategories, and product names are passed as the *only* allowed values, each with a one‑line definition. The model may return `"unknown"` and must do so rather than invent a value; unknowns go to review.
5. **Batch with context, not alone.** Ambiguous inputs (a merchant string, an item name) are far more accurate when the model sees the batch plus hints (store, price, other items on the same receipt). Batches: ≤50 merchants, ≤100 items, ≤1 receipt image, ≤1 e‑mail.
6. **Few‑shot examples are real, local, and versioned.** Each prompt ships with 8–15 examples drawn from Dutch data (ABN AMRO descriptions, Lidl/AH/Jumbo item names, bol.com mails). Examples are updated from the owner's own corrections (see 27.6), never invented on the fly.
7. **Language**: instructions in English (models follow them most reliably), data and output values in the source language (Dutch item names stay Dutch; canonical product names are Dutch, lowercase, singular: "banaan", "ei", "halfvolle melk").
8. **Confidence is required and calibrated.** The model returns `confidence` 0–1 with the instruction "0.9+ only when the mapping is unambiguous; 0.5–0.7 when a reasonable person could disagree." Thresholds: ≥0.85 auto‑apply; 0.7–0.85 auto‑apply but show a small "?" until the owner has seen it once; <0.7 review queue.
9. **Prompt versioning.** Every stored result carries `prompt_version` (`categorise@v3`). Changing a prompt triggers a background re‑run of the eval fixture; results are only re‑applied to rows that were `llm`‑sourced and never manually corrected.
10. **Log inputs and outputs (redacted)** to `/data/logs/llm/` (server) or the diagnostics log (phone) with token counts, so bad outputs can be turned into eval cases.

### 27.2 Merchant categorisation — prompt
```
SYSTEM
You classify Dutch bank transaction counterparties into a fixed category list for a personal budgeting app.
You will receive a JSON array of merchants. For each, choose exactly one category from CATEGORIES.
Rules:
- Use the merchant's business, not the payment method. "iDEAL", "Mollie", "Adyen", "PayPal", "Buckaroo" are intermediaries: if the real merchant is not evident, return "unknown".
- Supermarkets (Albert Heijn, Jumbo, Lidl, Aldi, Plus, Dirk, Coop, Spar, Vomar, Hoogvliet) → "Groceries" even for small amounts.
- "Kruidvat", "Etos", "Trekpleister" → "Personal care" unless the sample says pharmacy → "Health/Pharmacy".
- Fuel brands (Shell, BP, TinQ, Tango, Esso, Total) → "Transport/Fuel". NS, GVB, RET, HTM, OV‑chipkaart → "Public transport".
- Direct debits from insurers with "zorg" → "Health insurance"; other insurers → "Other insurance".
- Energy: Eneco, Vattenfall, Essent, Greenchoice, Budget Energie → "Energy". Water: Brabant Water, Vitens, Evides → "Water".
- Government: Belastingdienst, gemeente, waterschap, CJIB → "Taxes/Municipal". DUO → "Loan repayment".
- Klarna, Riverty, AfterPay, in3, ICS → "Loan repayment".
- Transfers to the owner's own IBANs are pre‑filtered; if a counterparty is a person's name, return "Other" with confidence ≤ 0.6.
- display_name: the brand as a customer would say it ("Albert Heijn", not "ALBERT HEIJN 1234 VEGHEL").
Return only JSON matching the schema.

USER
CATEGORIES: [ {"name":"Groceries","definition":"supermarkets and food shops for home"}, … ]
MERCHANTS: [ {"merchant_key":"name:ALBERT HEIJN","samples":["BEA, Betaalpas ALBERT HEIJN 1234,PAS123 NR:… VEGHEL"],"typical_amount_cents":4210,"count":37}, … ]
EXAMPLES: [ {"merchant_key":"name:COFFEE COMPANY","display_name":"Coffee Company","category":"Coffee/Snacks","confidence":0.95}, … 12 more ]
SCHEMA: [{"merchant_key":string,"display_name":string,"category":string,"subcategory":string|null,"confidence":number}]
```
Validation: category ∈ list; one row per input key; display_name ≤ 40 chars. Post‑rule: if the samples contain "SEPA Incasso" and category is variable, lower confidence by 0.2 (recurring debits are usually fixed costs).

### 27.3 Receipt image → JSON — prompt and preprocessing
Preprocessing before the call (this matters as much as the prompt): auto‑rotate by EXIF, deskew, convert to greyscale, increase contrast, crop to the receipt bounds if detectable, resize longest edge to 1600 px (2000 px for receipts longer than 30 lines), JPEG q85. Long receipts: split into overlapping halves (15% overlap) and send as two images in one call, instructing the model to merge and dedupe the overlap.
```
SYSTEM
You transcribe Dutch supermarket and shop receipts into structured JSON. Be literal: copy item names as printed (keep abbreviations), copy prices exactly.
Conventions:
- Decimal comma: "2,29" = 229 cents. Prices with a trailing "B" or "*" are bonus/discounted items.
- Lines containing "Bonus", "Korting", "Extra", "Actie", "Voordeel", "2e halve prijs", "Lidl Plus" with a negative or bracketed amount are discounts: emit them as items with negative line_total_cents and discount_cents = the same absolute value, name = the discount line text.
- "Statiegeld" is a deposit: emit as an item; "Emballage"/"Retour" negative lines are returned deposits.
- Quantity lines ("3 x 1,29") produce qty=3, unit_price_cents=129, line_total_cents=387.
- Weighed items ("0,842 kg x 2,49") produce qty=0.842, unit="kg".
- Total: use "Totaal", "Te betalen", "TOTAL", "Bedrag"; ignore "Subtotaal", "Betaald", "Wisselgeld", card lines, VAT ("BTW") tables and "Besparing"/"U bespaart" summaries.
- purchased_at: from the printed date/time (dd-mm-yyyy or dd/mm/yy); null if absent.
- merchant: the chain name as printed at the top; store: city or branch if printed.
- If any line is unreadable, still include it with name "<onleesbaar>" and your best price guess, and lower confidence.
Return only JSON matching the schema.
```
Validation ladder: (a) Σ(line_total) − Σ(returned deposits) == total ± 5 cents → `parsed`; (b) else if off by exactly one line's amount → mark that line `needs_review`, receipt `needs_review`; (c) else retry once with "The items you returned sum to X but the total is Y; re‑read the receipt and fix"; (d) else `needs_review`. Never auto‑adjust a price to force the sum.

### 27.4 Item → product/subcategory — prompt
```
SYSTEM
You map Dutch receipt item names to canonical products and subcategories for grocery analysis.
- canonical product names are Dutch, lowercase, singular, brand‑free, size‑free: "banaan", "ei", "halfvolle melk", "paprika chips", "cola", "volkoren brood".
- REUSE an existing product from KNOWN_PRODUCTS when the item is the same thing; only create a new name when none fits.
- Subcategory must be one of SUBCATEGORIES. Chips, chocolate, koek, snoep, ijs → "Snacks & zoet". Frisdrank, sap, koffie, thee → "Frisdrank & koffie". Bier, wijn, sterke drank → "Alcohol". Maaltijdsalade, pizza, kant‑en‑klaar → "Kant‑en‑klaar".
- Use the store and the other items on the same receipt as context (e.g. "BIO HV MELK" at AH is "halfvolle melk").
- Abbreviations: HV = halfvolle, VV = volle, MV = magere, BIO = biologisch, VRS = vers, KG = kilogram, ST = stuks, ZK = zak, FL = fles, PK = pak.
- Extract quantity/unit when present in the name ("1KG", "6ST", "1,5L").
- Discount and deposit lines → subcategory "Statiegeld & korting", product null.
- If unsure, return subcategory "Onbekend" and confidence ≤ 0.6.
Return only JSON matching the schema.
```
Validation: subcategory ∈ list; product reused when normalised‑equal to a known one (the app enforces this even if the model creates a near‑duplicate: Levenshtein ≤ 2 on `name_norm` merges).

### 27.5 E‑mail classification and extraction — prompts
Classification (cheap; sender + subject + first 600 chars): closed set `purchase | receipt | bnpl | invoice | refund | shipping | marketing | other`, with rules: "order confirmed / bestelbevestiging / je bestelling" → purchase; "betaalverzoek / Tikkie / iDEAL betaling geslaagd" → receipt; Klarna/Riverty/in3 → bnpl unless it is marketing; "factuur / invoice / je maandoverzicht" from a known subscription sender → invoice; "terugbetaling / refund / geld teruggestort" → refund; "verzonden / onderweg / bezorgd" → shipping.
Extraction: the schema in §25.4, with rules: amounts are the order total including shipping and after discounts; if a mail lists multiple orders, return an array; for BNPL, extract the instalment table verbatim (dates and amounts); for invoices, extract the period; never infer a payment method not stated. Attachments: extracted text is appended under `ATTACHMENT_TEXT:`.

### 27.6 The feedback loop — corrections become training data
- **Every manual correction is captured**: category change on a transaction, product/subcategory change on an item, sender kind change, receipt line edit. Each writes a row to `corrections (task, input, wrong_output, right_output, created_at)`.
- **Golden set grows automatically**: corrections are appended to the eval fixture for their task (deduped). The eval therefore measures the model on exactly the cases the owner cared about.
- **Few‑shot refresh**: monthly (or on demand from Diagnostics), the app rebuilds each prompt's EXAMPLES block from the golden set — most recent corrections first, capped at 15, balanced across categories — and bumps `prompt_version`.
- **Drift alarm**: if the correction rate for a task over the last 200 outputs exceeds 8%, inbox alert `ai_accuracy_dropped` with the task and a "Voer test uit" action. Typical causes: a store changed receipt layout, a provider silently swapped the model.
- **Never re‑ask the model what the owner already decided**: manual rules/aliases win permanently; LLM outputs never overwrite them.

### 27.7 Chat and narration — accuracy rules
- Tool descriptions state units (cents), cycle semantics, and limits, and each tool's result includes `as_of` and `cycle` so the model can cite them.
- The system prompt includes: "If a question needs a number, call a tool. If no tool returns it, say you cannot compute it." and "Quote amounts exactly as returned; format cents as euros; never round differently than the app."
- Narration prompts receive only the analytics JSON and the instruction "Use only numbers present in the input. Do not add causes, advice, or judgement. Max 8 sentences." Output is checked: every euro amount in the prose must appear in the input (regex extraction and set comparison); a mismatch discards the narration and shows the numbers as a list instead.

### 27.8 Testing accuracy (extends §18)
- Eval fixture per task with a target: merchants ≥ 95% category accuracy; receipts ≥ 90% total‑match and ≥ 85% line accuracy on the 10 fixture images; items ≥ 90% subcategory, ≥ 80% product reuse; e‑mail classification ≥ 95%, extraction total ≥ 95%.
- The "Sleutel testen" button and `tools/llm-eval` run the same fixture; results are stored per `provider+model+prompt_version` so the owner can compare DeepSeek vs Gemini on their own data.
- CI (server) or a dev script (phone) fails if a prompt change drops any task below its target on the fixture.

---

## 28. iOS readiness (F37)

Android is the primary target, but the app must be **built iOS‑safe from Phase 0** so that adding iPhone support later is a testing exercise, not a retrofit. Everything below is required now, even before any iOS build is made.

### 28.1 Rules that apply from Phase 0
1. **No Android‑only APIs in shared code.** Anything platform‑specific goes behind a small adapter with an Android and an iOS implementation: `platform/backupDestination`, `platform/notifications`, `platform/openBankApp`, `platform/share`. `Platform.OS` checks are allowed only inside `platform/`.
2. **Local notifications: hard cap of 64 pending on iOS.** The scheduler (§12.3 phone / §15 server) must plan at most **56** notifications per reschedule (headroom of 8), prioritising by severity and proximity: critical first, then commitments due, payday, wish deadlines, weekly review, then daily allowance mornings, then contract/bank/stale nudges. Anything beyond the cap is dropped from scheduling but still lands in the inbox. Unit‑test the planner with a synthetic week that would produce 90 candidates.
3. **Backup destination abstraction.** Android: Storage Access Framework folder with silent writes. iOS: no persistent folder grants — write the encrypted backup to the app's iCloud Drive container (`expo-file-system` + iCloud entitlement) when enabled, else prompt a share sheet on manual backup. Auto‑backup on iOS = iCloud container only. Restore uses the document picker on both.
4. **Secrets**: `expo-secure-store` maps to Keychain on iOS with the same size limit; the large‑secret encryption scheme (§16.3) is unchanged. Set `keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY` so secrets don't migrate via iCloud backup.
5. **Deep links**: custom scheme `kompas://` works on both. Do not depend on universal links; if added later, they need a hosted `apple-app-site-association` file.
6. **OAuth sessions** (`expo-web-browser.openAuthSessionAsync`) use `ASWebAuthenticationSession` on iOS; the redirect scheme must be declared in `app.json` (`scheme: "kompas"`). Enable Banking, Gmail, Microsoft Graph, Lidl, and AH flows all go through this one path.
7. **Camera / photos**: declare `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription` in `app.json` (`ios.infoPlist`) with plain Dutch/English strings explaining receipts.
8. **Open the bank app** (payday action): Android package launch; iOS via the bank's URL scheme if known, else the App Store link. Abstracted in `platform/openBankApp`.
9. **Background fetch (F30, optional)**: if enabled, iOS uses `BGAppRefreshTask` with no timing guarantees — it must remain best‑effort and never load‑bearing (already the rule).
10. **Sharing a product page into the Check sheet** (§15.1 phone / §21.1 server): Android share target; iOS requires a Share Extension — out of scope for v1; on iOS the Check sheet is opened from Today only.
11. **Typography**: the UI faces are bundled via `expo-font` on both platforms (don't rely on system fonts for tabular figures). Since the 24 Sep 2026 identity refresh these are Fraunces (display) + Manrope (UI) + Noto Sans / Noto Naskh Arabic, read from `theme/tokens.ts` `font`; IBM Plex Sans before that.
12. **Design**: the centre Scan FAB stays; on iOS it renders as a raised centre tab item (iOS tab bars can't overflow). All other screens are identical.

### 28.2 Build and distribution
- **Builds**: EAS Build (cloud) produces iOS binaries without a Mac. Keep `eas.json` profiles `development`, `preview` (internal), `production`.
- **Account**: Apple Developer Program (paid) is required for anything beyond a 7‑day personal signing. Without it, iOS is not viable as a daily app.
- **Distribution to a few users**: **TestFlight** — internal testers (no review, 90‑day builds, re‑upload before expiry) or external testers (light review). This is the intended channel for interested iPhone users; App Store submission is a separate product decision (see 28.4).
- **Versioning**: `ios.buildNumber` and `android.versionCode` bumped by EAS auto‑increment; one `version` string for both.

### 28.3 Testing checklist for the iOS phase
Camera scan and gallery import · receipt review edits · Enable Banking consent round‑trip via the scheme · Lidl/AH WebView logins · Gmail OAuth · scheduled notifications fire with the app closed and respect the 56 cap · quiet hours · iCloud backup written and restored on a second device · SecureStore survives app update · dark/light theme · Dynamic Type at 130% · VoiceOver reads amounts and the PaceRuler · deep link from a notification opens the right screen.

### 28.4 Note on distributing to other people
Building for iOS is technical; shipping to others is not. The moment a second person uses the app: Enable Banking's own‑accounts tier no longer applies (commercial tier and a contract; agent‑of‑AISP considerations in NL), a privacy policy is required, Google OAuth verification is needed for the `gmail.readonly` scope, and App Store review will scrutinise unofficial supermarket APIs (make Lidl/AH sources an opt‑in module or exclude them from a store build; photo and e‑mail paths are fine). Keep these out of scope until the owner explicitly decides to distribute; the BYO‑key, on‑device design keeps that door open.
