# Kompas — Personal Finance Assistant
## Build Specification for the Implementing Agent

> **Working name:** Kompas (rename freely).
> **Audience:** an AI coding agent (Claude Code / Copilot CLI) building this from scratch.
> **Owner:** Mohamed — single user, personal use only.
> **Stack:** C# / ASP.NET Core backend · React Native (Expo) Android app · SQLite · Claude (or Ollama) for AI.
> **Date:** September 2026.

---

## 0. How to use this document

Read all of it before writing code. Then execute the phases in §14 in order. Each phase has acceptance criteria; do not start the next phase until the current one passes. Commit at the end of every phase.

Rules that apply to every phase:

1. **All money is stored as integer cents (`long`)**, never `double`/`float`, and never `decimal` mapped to SQLite text. Display formatting happens only in the mobile app.
2. **Every number the user sees is computed in C# or SQL.** The LLM categorises, parses, explains, and negotiates. It never adds, subtracts, or projects.
3. **Do not invent third-party API details.** For Enable Banking, Lidl Plus, Albert Heijn, and Jumbo: read the linked docs / source in §16 and implement what they actually do. If something is undocumented, stop and ask the owner.
4. **Never log or commit secrets** — bank session tokens, refresh tokens, API keys, Telegram bot token.
5. **When in doubt about a domain decision** (category taxonomy, alert thresholds, cycle logic), implement what this document says and flag the doubt in `docs/DECISIONS.md` rather than blocking.

---

## 1. Purpose and scope

### 1.1 The problem
The owner overspends on discretionary things, has no savings, and doesn't know — on any given day — how much he can safely spend given his income, fixed commitments, and what he's already spent this cycle. Bank apps show the past. He needs the windscreen, not the mirror.

### 1.2 What Kompas does
- Pulls ABN AMRO transactions automatically (daily), bootstrapped from an 18‑month CAMT.053 export.
- Captures **line‑item purchases** from Lidl Plus, Albert Heijn, and Jumbo (via their app APIs where possible, receipt photo + vision model everywhere else).
- Detects recurring income and fixed commitments from history; owner confirms them. Manual entry for what the bank can't see.
- Computes a **pay‑cycle budget model**: safe‑to‑spend, daily allowance, per‑category pace, projected balance vs upcoming commitments.
- Generates a **plan** (category limits anchored to actual history, driven by a savings target) and sends **alerts**.
- Provides an **AI chat** that explains the numbers in plain language using read‑only tools over the database.

### 1.3 Explicit non‑goals
- Multi‑user, accounts, sign‑up, App Store / Play Store distribution, GDPR tooling, AISP licensing. **One user, private network.**
- Payments, transfers, or anything that moves money.
- Investment, pension, or debt advice. The app reports and projects; it does not advise.
- iOS as a *primary* target. The code is kept iOS‑safe from Phase 0 (§28) and iOS ships in Phase 10 via TestFlight.
- Real‑time balance. Bank data lags ~1 working day; receipts are the real‑time path.

### 1.4 Constraints
- Owner's environment: Windows, PowerShell, Docker Desktop, Claude Code, GitHub Copilot CLI. Strong in C# and React.
- Backend runs on the owner's existing always‑on hosting infrastructure (Docker). The phone reaches it over Tailscale or the owner's private network — **no public exposure**. The agent asks the owner for the target host, reverse‑proxy/TLS setup, and volume paths in Phase 0 rather than assuming.
- ABN AMRO specifics: PSD2 covers current accounts only; ICS credit cards are **not** exposed. Consent lasts up to 180 days. History via API: 18 months. CAMT.053 export runs one working day behind.

---

## 2. Agreed feature list

| ID | Feature | Phase |
|----|---------|-------|
| F1 | Import ABN AMRO CAMT.053 export → transactions (idempotent) | 1 |
| F2 | Merchant normalisation + rule‑based categorisation + LLM fallback for unknown merchants | 1 |
| F3 | Recurring detection → candidate income sources & commitments → owner confirms in app | 2 |
| F4 | Manual income / commitments / provisions (annual costs spread monthly) / goals | 2 |
| F5 | Pay‑cycle budget engine: safe‑to‑spend, daily allowance, pace, projection | 3 |
| F6 | Mobile app core: Today, Transactions, Plan, Insights, Settings | 3 |
| F7 | Receipt photo → vision model → structured items → match to transaction | 4 |
| F8 | Enable Banking daily sync for ABN AMRO (restricted production, personal use) | 5 |
| F9 | Alerts engine + Telegram delivery (Expo push later) | 6 |
| F10 | Lidl Plus receipt sync | 7 |
| F11 | Albert Heijn receipt sync | 7 |
| F12 | AI chat with read‑only SQL tools | 8 |
| F13 | Plan generator: propose category limits from history + savings target | 8 |
| F14 | Jumbo receipts (online orders first; in‑store only if reverse‑engineered) | 9 (optional) |
| F15 | Pre‑purchase check ("can I afford X?") via chat/Telegram | 6 |
| F16 | Pay‑yourself‑first: payday savings prompt + verification of the standing order | 6 |
| F17 | Reference budgets (Nibud) shown next to actuals | 3 |
| F18 | Leak detection: small‑frequent‑purchase aggregation per cycle | 3 |
| F19 | Wishlist with cooling‑off period | 6 |
| F20 | Weekly review ritual (Sunday chat/Telegram) + unclassified‑transaction micro‑tasks | 6 |
| F21 | Buffer‑first default goal | 2 |
| F22 | Financial calendar of NL annual costs → pre‑seeded provisions | 2 |
| F23 | BNPL / credit tracking (Klarna, Riverty, ICS) as liabilities | 4 |
| F24 | Contract expiry alerts (energy, insurance, phone) | 6 |
| F25 | Financial health score (4 indicators, trended) | 8 |
| F26 | What‑if scenarios on the plan engine | 8 |
| F27 | Basket price comparison + item price history from receipt items | 9 |
| F28 | Cash logging via chat against ATM withdrawals | 6 |
| F29 | MCP server exposing read‑only finance tools (chat via Claude app / Claude Code) | 8 |
| F30 | Python sidecar for unofficial store APIs (replaces C# ports) | 7 |
| F31 | Multiple banks/accounts via the aggregator's live ASPSP list; pluggable description parsers and statement importers | 5 |
| F32 | Pluggable receipt sources (registry + interface), incl. a generic Mail source | 4 / 7 |
| F33 | Klarna and other liability sources (bank inference + mail + manual; PSD2 when available) | 6 |
| F34 | Mail integration: purchase/receipt/invoice e‑mails → purchases, pending until bank match; intermediary (Mollie/Adyen/PayPal) merchant upgrade; subscription price‑change detection | 6 |
| F35 | Hierarchical spend analysis: category → subcategory → product, ranked, compared to previous cycles and 6‑cycle median, trends, movers, patterns, narrated "where did the money go" | 3 (category) / 4 (items) / 8 (narration) |
| F36 | AI accuracy playbook: versioned prompts with Dutch few‑shot examples, validation ladder, calibrated confidence, corrections‑to‑golden‑set feedback loop, drift alarm | all phases |
| F37 | iOS readiness: platform adapters, 64‑notification cap planner, iCloud backup destination, scheme‑based OAuth, EAS/TestFlight distribution | 0 (rules) / 10 (build & test) |

Extensibility rules for F31–F33 are in **§24**.

Full specs for F15–F30 are in **§21**.

---

## 3. Architecture

```
┌───────────────────────────── Owner's phone (Android) ─────────────────────────────┐
│  Kompas app (Expo / React Native / TypeScript)                                    │
│  Today · Transactions · Scan · Plan · Insights · Chat · Settings                  │
└───────────────┬──────────────────────────────────────────────────┬───────────────┘
                │ HTTPS over Tailscale, X-Api-Key                  │ Telegram (alerts)
                ▼                                                  ▼
┌───────────────────────── Always-on host (Docker) ──────────────────────────────────┐
│  Kompas.Api (ASP.NET Core minimal API)                                            │
│   ├── Kompas.Core        pure domain: cycles, budget engine, recurring detection   │
│   ├── Kompas.Data        EF Core + SQLite (money as long cents)                    │
│   ├── Kompas.Ingest.Camt CAMT.053 parser                                          │
│   ├── Kompas.Ingest.Bank Enable Banking client + daily sync job                    │
│   ├── Kompas.Ingest.Receipts  vision parser · Lidl Plus · Albert Heijn · Jumbo     │
│   ├── Kompas.Ai          ILlmProvider (Anthropic | Ollama), categoriser, chat tools │
│   └── Kompas.Alerts      rule evaluation + Telegram sender (+ Expo push later)     │
│  Scheduled jobs (Quartz.NET): bank sync, receipt sync, alert evaluation           │
│  /data/kompas.db  /data/receipts/*.jpg  /data/secrets (mounted volume)            │
└─────────────┬───────────────────────┬────────────────────────┬────────────────────┘
              ▼                       ▼                        ▼
      Enable Banking API        Lidl Plus / AH / Jumbo     Anthropic API or Ollama
      (→ ABN AMRO PSD2)         (unofficial app APIs)      (categorise / parse / chat)
```

### 3.1 Key design decisions

| Decision | Choice | Why |
|----------|--------|-----|
| Cycle boundary | **Payday to payday**, not calendar month | Budget questions are "until next salary", not "until the 31st" |
| Fixed costs | **Detected from history, then confirmed** — manual entry only for invisible costs | Faster, and surfaces forgotten subscriptions |
| Categorisation | Rule table keyed on normalised merchant; LLM only for unknown merchants; result cached as a rule | Near‑zero LLM cost after first month; owner can override any rule |
| Receipts | Photo→vision is the **universal path**; store APIs are accelerators layered on top | Never blocked by an app update; covers every shop |
| Numbers | SQL/C# only; LLM explains | Trust. A wrong balance kills the app instantly |
| Alerts channel | Telegram bot first, Expo push in a later phase | Zero infra; works day one |
| Auth | Single static API key + Tailscale network | One user; no login screens |
| Money type | `long` cents | SQLite has no decimal; floats drift |

---

## 4. Technology stack

### 4.1 Backend
- **.NET 10 (LTS)** — or the current LTS at build time. Minimal APIs.
- **EF Core** with **SQLite** provider. Migrations checked in.
- **Quartz.NET** for scheduled jobs (or `BackgroundService` + `PeriodicTimer` if Quartz feels heavy — agent's call, but jobs must survive restarts and not double‑run).
- **Serilog** → console + rolling file in `/data/logs`.
- **System.Text.Json** everywhere. Source‑generated where convenient.
- **Polly** for retries on external HTTP.
- **xUnit** + **FluentAssertions** for tests.
- HTTP clients via `IHttpClientFactory`; one typed client per external service.
- Config via `appsettings.json` + environment variables; secrets via env vars / `.env` (Docker) or `dotnet user-secrets` (local).

### 4.2 Mobile
- **Expo** (latest stable SDK) with **React Native**, **TypeScript**, **expo-router** (file‑based navigation).
- **TanStack Query** for server state; **Zustand** for small client state.
- **expo-camera** / **expo-image-picker** for receipts; **expo-secure-store** for the API key and server URL; **expo-notifications** (Phase 6+, optional).
- Styling: plain `StyleSheet` with a tokens file (§12.2). NativeWind is acceptable if the agent prefers; don't add a component library.
- Charts: **victory-native** or **react-native-svg** hand‑rolled. Keep it simple.
- Android build via **EAS Build** or local `expo run:android`. Dev via Expo Go where possible.

**Frontend decision — resolve in Phase 0 (see §19 Q8):**

| | Option A — Expo / React Native (default above) | Option B — React PWA |
|--|--|--|
| Build/distribute | EAS or local Android build, sideload APK | `npm run build`, serve from the API container, "Add to home screen" |
| Camera | expo-camera | `<input type="file" accept="image/*" capture="environment">` |
| Push | expo-notifications + FCM (Phase 6+) | Web Push (Chrome on Android) — or rely on Telegram |
| Background work | Some | None (Telegram covers it) |
| Feel | Native | Web‑app; fine for a dashboard |
| Time to first usable version | ~1 week longer | Fastest |
| Shared code | — | Same React skills; Vite + React + TypeScript + TanStack Query |

Recommendation for a one‑user tool: **start with B**, because the only thing the app must do well is show numbers and take a photo, and Telegram already handles reach. Move to A only if the PWA feels wrong in daily use. If B is chosen: replace `mobile/` with `web/` (Vite), keep the same screen list (§12.1), same tokens (§12.2), and serve the built assets from `Kompas.Api` at `/app`.

### 4.3 AI — provider‑agnostic by design
- **One primary adapter: OpenAI‑compatible Chat Completions** (`POST {base_url}/chat/completions`), configured per task with `base_url`, `model`, `api_key`. This covers DeepSeek, Google Gemini (via its OpenAI‑compatible endpoint), OpenAI, OpenRouter, Ollama, Groq, Mistral, and most other hosted or local models. Initial presets: **DeepSeek, Gemini, OpenAI** + custom (§4.3a). A second adapter for the **Anthropic Messages format** is optional (DeepSeek also exposes an Anthropic‑compatible endpoint, so both adapters reach it).
- **Per‑task configuration** (`appsettings` / env):
  ```
  Ai:Categorise   { base_url, model, api_key }   -- text only
  Ai:ItemKinds    { ... }                        -- text only
  Ai:ReceiptVision{ ... }                        -- must accept images
  Ai:Chat         { ... }                        -- must support tool calling
  Ai:Explain      { ... }                        -- text only
  ```
- **Lowest common denominator only:** JSON via instruction + schema validation + one retry (use `response_format: json_object` where offered, never require it); tools via OpenAI function‑calling format; no provider‑specific features (prompt caching, thinking modes, Responses API) in core paths.
- **Vision note:** DeepSeek added image input to its V4‑Flash line in August 2026 with a per‑image token cap that downscales images; long receipts may lose lines. Evaluate on real receipts with the fixture in §18 before adopting; keep `Ai:ReceiptVision` separately routable.
- **Data minimisation contract** — each task may send only: Categorise → merchant strings + up to 2 truncated descriptions with IBANs/names stripped; ItemKinds → item names; ReceiptVision → the image; Chat/Explain → tool results (aggregates, category totals, merchant display names, receipt items). **Never** IBANs, account‑holder names, balances outside tool results, or raw transaction dumps.
- Provider jurisdiction and data‑use policy are the owner's decision; record the choice in `docs/DECISIONS.md`. Local (Ollama) is the privacy default for text tasks if the owner wants it.


### 4.3a Provider presets — bring your own key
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

### 4.4 Infra
- The owner already runs hosting infrastructure. `docker-compose.yml` defines three services: `api` (.NET), `receipts-sidecar` (Python/FastAPI, §21.16), and optionally `mcp` (§21.15) if not hosted inside `api`. Shared volume `./data:/data`. Only `api` is exposed to the phone; the sidecar is reachable from `api` only on the compose network.
- The agent asks the owner in Phase 0 for: host address, whether a reverse proxy/TLS terminates in front (Traefik/Caddy/nginx) or Tailscale is used, and the persistent volume path. Do not assume Tailscale.
- Backups per §17 regardless of host.

---

## 5. Repository layout

```
kompas/
├── README.md
├── docker-compose.yml
├── .env.example
├── docs/
│   ├── BUILD-SPEC.md            ← this file
│   ├── DECISIONS.md             ← agent logs judgement calls here
│   └── api.md                   ← generated/maintained endpoint list
├── backend/
│   ├── Kompas.sln
│   ├── src/
│   │   ├── Kompas.Api/
│   │   ├── Kompas.Core/         ← NO I/O. Pure domain + engines. Fully unit-tested.
│   │   ├── Kompas.Data/
│   │   ├── Kompas.Ingest.Camt/
│   │   ├── Kompas.Ingest.Bank/
│   │   ├── Kompas.Ingest.Receipts/
│   │   ├── Kompas.Ai/
│   │   └── Kompas.Alerts/
│   └── tests/
│       ├── Kompas.Core.Tests/
│       ├── Kompas.Ingest.Camt.Tests/   ← fixtures: anonymised CAMT samples
│       └── Kompas.Api.Tests/
├── sidecar/                     ← Python/FastAPI wrapper for unofficial store APIs (§21.16)
│   ├── app/main.py
│   ├── requirements.txt         ← ilidl, requests, fastapi, uvicorn
│   └── Dockerfile
├── mobile/                      ← or web/ if the PWA option is chosen (§4.2)
│   ├── app/                     ← expo-router routes
│   ├── src/
│   │   ├── api/                 ← typed client, generated or hand-written from docs/api.md
│   │   ├── components/
│   │   ├── theme/tokens.ts
│   │   └── lib/money.ts         ← cents → "€ 1.234,56" (nl-NL)
│   └── app.json
└── scripts/
    ├── import-camt.ps1
    └── lidl-login.md            ← one-time manual token capture steps
```

---

## 6. Data model

SQLite via EF Core. All amounts `long` cents. All timestamps UTC ISO‑8601 text; dates as `yyyy-MM-dd` text. Booleans as integer 0/1.

```sql
-- Accounts (one ABN AMRO current account initially; savings account later)
accounts (
  id INTEGER PK, provider TEXT,            -- 'abnamro'
  external_id TEXT, iban TEXT UNIQUE, name TEXT, currency TEXT DEFAULT 'EUR',
  role TEXT DEFAULT 'current',             -- 'current' | 'savings'
  created_at TEXT
)

-- Categories: fixed tree, seeded (§7.4)
categories (
  id INTEGER PK, name TEXT, parent_id INTEGER NULL,
  kind TEXT                                 -- 'income'|'fixed'|'variable'|'savings'|'transfer'|'ignore'
)

-- Transactions from bank (CAMT import or Enable Banking sync)
transactions (
  id INTEGER PK, account_id INTEGER FK,
  booking_date TEXT, value_date TEXT NULL,
  amount_cents INTEGER,                     -- negative = debit
  currency TEXT,
  counterparty_name TEXT NULL, counterparty_iban TEXT NULL,
  description_raw TEXT,                     -- full bank description, untouched
  merchant_key TEXT,                        -- normalised key (§7.2), indexed
  category_id INTEGER NULL FK,
  category_source TEXT NULL,                -- 'rule'|'llm'|'manual'|'commitment'
  commitment_id INTEGER NULL FK,            -- set when matched to a confirmed commitment
  income_source_id INTEGER NULL FK,
  receipt_id INTEGER NULL FK,
  source TEXT,                              -- 'camt'|'enablebanking'|'manual'
  external_ref TEXT NULL,                   -- AcctSvcrRef / provider transaction id
  dedupe_hash TEXT UNIQUE,                  -- §7.1
  needs_review INTEGER DEFAULT 0,
  created_at TEXT
)

-- Merchant → category rules (the categorisation cache)
merchant_rules (
  id INTEGER PK, merchant_key TEXT UNIQUE, display_name TEXT,
  category_id INTEGER FK, confidence REAL,
  source TEXT,                              -- 'seed'|'llm'|'manual'
  created_at TEXT, updated_at TEXT
)

-- Receipts (any source)
receipts (
  id INTEGER PK, source TEXT,               -- 'photo'|'lidl'|'ah'|'jumbo'
  external_id TEXT NULL,                    -- UNIQUE per (source, external_id)
  merchant TEXT, store TEXT NULL, purchased_at TEXT,
  total_cents INTEGER, currency TEXT DEFAULT 'EUR',
  image_path TEXT NULL, raw_json TEXT NULL,
  transaction_id INTEGER NULL FK, match_confidence REAL NULL,
  status TEXT,                              -- 'parsed'|'needs_review'|'confirmed'
  created_at TEXT
)

receipt_items (
  id INTEGER PK, receipt_id INTEGER FK,
  name TEXT, qty REAL DEFAULT 1, unit_price_cents INTEGER NULL, line_total_cents INTEGER,
  discount_cents INTEGER DEFAULT 0,
  item_kind TEXT NULL,                      -- 'staple'|'fresh'|'snack'|'drink'|'alcohol'|'ready_meal'|'household'|'personal_care'|'nonfood'|'other'
  category_id INTEGER NULL FK,
  kind_source TEXT NULL                     -- 'llm'|'manual'
)

-- Budget model
income_sources (
  id INTEGER PK, label TEXT, amount_cents INTEGER,
  cadence TEXT,                             -- 'monthly'|'yearly'|'once'
  day_of_month INTEGER NULL, month INTEGER NULL,  -- month for yearly (vakantiegeld=5, 13e maand=12)
  merchant_rule_id INTEGER NULL FK,
  is_primary INTEGER DEFAULT 0,             -- the one that defines the pay cycle
  confirmed INTEGER DEFAULT 0, active INTEGER DEFAULT 1,
  detected_json TEXT NULL                   -- evidence from recurring detection
)

commitments (
  id INTEGER PK, label TEXT, amount_cents INTEGER,
  cadence TEXT,                             -- 'monthly'|'quarterly'|'yearly'
  due_day INTEGER NULL, due_month INTEGER NULL,
  category_id INTEGER FK,
  merchant_rule_id INTEGER NULL FK,
  confirmed INTEGER DEFAULT 0, active INTEGER DEFAULT 1,
  detected_json TEXT NULL
)

provisions (                                -- sinking funds for irregular costs
  id INTEGER PK, label TEXT, annual_amount_cents INTEGER,
  monthly_set_aside_cents INTEGER,          -- = annual/12 unless overridden
  next_due TEXT NULL, category_id INTEGER FK, active INTEGER DEFAULT 1
)

budgets (
  id INTEGER PK, category_id INTEGER FK, cycle_limit_cents INTEGER,
  effective_from TEXT                       -- latest row per category wins
)

goals (
  id INTEGER PK, label TEXT, target_cents INTEGER,
  monthly_contribution_cents INTEGER, deadline TEXT NULL,
  savings_account_id INTEGER NULL FK, active INTEGER DEFAULT 1
)

cycles (
  id INTEGER PK, start_date TEXT, end_date TEXT,   -- [start, end)
  expected_income_cents INTEGER, actual_income_cents INTEGER NULL,
  closed INTEGER DEFAULT 0, summary_json TEXT NULL
)

-- Ops
bank_sessions (
  id INTEGER PK, provider TEXT, session_id TEXT, valid_until TEXT,
  account_uids_json TEXT, created_at TEXT, revoked INTEGER DEFAULT 0
)

sync_runs (
  id INTEGER PK, job TEXT, started_at TEXT, finished_at TEXT NULL,
  status TEXT, inserted INTEGER, skipped INTEGER, error TEXT NULL
)

alerts (
  id INTEGER PK, kind TEXT, dedupe_key TEXT,
  payload_json TEXT, severity TEXT,          -- 'info'|'warn'|'critical'
  created_at TEXT, sent_at TEXT NULL, acknowledged_at TEXT NULL
)

settings (key TEXT PK, value TEXT)          -- e.g. 'ai.categorise.provider', 'telegram.chat_id'

-- §21 additions
wishlist (
  id INTEGER PK, label TEXT, amount_cents INTEGER, category_id INTEGER NULL FK,
  url TEXT NULL, created_at TEXT, decide_after TEXT,      -- created_at + cooling-off days
  status TEXT,                              -- 'parked'|'bought'|'dropped'
  decided_at TEXT NULL, transaction_id INTEGER NULL FK
)

liabilities (                               -- BNPL, credit card, loans (§21.9)
  id INTEGER PK, label TEXT, provider TEXT, -- 'klarna'|'riverty'|'ics'|'loan'|'other'
  opening_balance_cents INTEGER, current_balance_cents INTEGER,
  instalment_cents INTEGER NULL, due_day INTEGER NULL, apr_bps INTEGER NULL,
  merchant_rule_id INTEGER NULL FK,         -- instalment debits matched via this rule reduce balance
  active INTEGER DEFAULT 1, updated_at TEXT
)

contracts (                                 -- §21.10
  id INTEGER PK, label TEXT, kind TEXT,     -- 'energy'|'health_insurance'|'insurance'|'phone'|'internet'|'other'
  provider TEXT, commitment_id INTEGER NULL FK,
  start_date TEXT NULL, end_date TEXT NULL, notice_days INTEGER DEFAULT 30,
  notes TEXT NULL, active INTEGER DEFAULT 1
)

reference_budgets (                         -- §21.3, seeded from Nibud, editable
  id INTEGER PK, household_type TEXT, category_id INTEGER FK,
  monthly_cents INTEGER, source TEXT, valid_year INTEGER
)

calendar_events (                           -- §21.8 financial calendar
  id INTEGER PK, label TEXT, month INTEGER, day INTEGER NULL,
  typical_amount_cents INTEGER NULL, provision_id INTEGER NULL FK,
  kind TEXT,                                -- 'cost'|'income'|'admin' (e.g. belastingaangifte)
  seeded INTEGER DEFAULT 0
)

health_scores (                             -- §21.11, one row per closed cycle
  id INTEGER PK, cycle_id INTEGER FK,
  savings_rate_bps INTEGER, buffer_months_x100 INTEGER,
  fixed_ratio_bps INTEGER, discretionary_ratio_bps INTEGER, computed_at TEXT
)

cash_log (                                  -- §21.14
  id INTEGER PK, spent_at TEXT, amount_cents INTEGER, category_id INTEGER FK,
  note TEXT NULL, source TEXT               -- 'chat'|'telegram'|'app'
)
```

Indexes: `transactions(booking_date)`, `transactions(merchant_key)`, `transactions(category_id, booking_date)`, `receipts(purchased_at)`, `receipt_items(receipt_id)`, `alerts(dedupe_key)`.

---

## 7. Ingestion: bank transactions

### 7.1 CAMT.053 import (Phase 1)

ABN AMRO Internet Bankieren → *Bij- en afschrijvingen downloaden* → format **CAMT.053**, up to 18 months, one file per account per period. Owner drops files in `/data/import/`. Endpoint `POST /import/camt` accepts a file upload; script `scripts/import-camt.ps1` uploads everything in a folder.

Parser rules:
- Detect namespace from the root element (`urn:iso:std:iso:20022:tech:xsd:camt.053.001.02` or `.08` etc.); do not hardcode.
- For each `Stmt`: read `Acct/Id/IBAN` → upsert `accounts`.
- For each `Ntry`:
  - `Amt` + `CdtDbtInd` → `amount_cents` (DBIT → negative).
  - `BookgDt/Dt`, `ValDt/Dt`.
  - `AcctSvcrRef` → `external_ref`.
  - `NtryDtls/TxDtls`: `RltdPties/Cdtr|Dbtr/Nm` → counterparty name (Cdtr for debits, Dbtr for credits); `RltdPties/CdtrAcct|DbtrAcct/Id/IBAN`; `RmtInf/Ustrd` joined → part of `description_raw`; `AddtlNtryInf` appended.
  - If an `Ntry` has multiple `TxDtls` (batch), create one transaction per `TxDtls` with proportional amounts if present, else one row for the entry and flag `needs_review`.
- **`dedupe_hash`** = SHA‑256 of `iban | booking_date | amount_cents | external_ref ?? (counterparty_iban | first 80 chars of normalised description)`. Insert with `INSERT OR IGNORE`. Re‑importing the same file must insert 0 rows.
- After insert: run merchant normalisation + categorisation (§7.2–7.3) on the new rows only.

Tests: fixture files (owner will provide 2–3 anonymised entries; agent may also synthesise valid CAMT XML) covering: card payment (BEA), SEPA direct debit (incasso), SEPA credit transfer in/out, ATM withdrawal (GEA), batch entry, and an entry with no counterparty.

### 7.2 Merchant normalisation

Goal: the same shop always yields the same `merchant_key`, whatever the store number, date, terminal, or city.

Priority order for the raw name:
1. `counterparty_iban` if present and not the owner's own account → key = `iban:<IBAN>` for SEPA (rent, energy, insurers, salary). Stable and exact.
2. Else structured counterparty name.
3. Else parse ABN AMRO description patterns:
   - `BEA, Betaalpas   <MERCHANT> <store no>,PAS<nnn>   NR:<terminal>, <dd.mm.yy>/<hh:mm>   <CITY>` → take text between `Betaalpas` and `,PAS`.
   - `GEA, Betaalpas   <ATM description>` → key `atm`.
   - `SEPA Incasso ... Naam: <NAME> ... Omschrijving: ...` → take `Naam:`.
   - `SEPA Overboeking ... Naam: <NAME> ...` → take `Naam:`.
   - `iDEAL ... Naam: <NAME>` → `Naam:`.
   - `Apple Pay` / `Google Pay` variants: same as BEA after the wallet prefix.
4. Then normalise: uppercase, strip digits‑only tokens, strip tokens matching store numbers (`\d{3,5}`), strip trailing city names from a small NL city list, collapse whitespace, trim. Key = `name:<NORMALISED>`.

Store `display_name` on the rule (e.g. "Albert Heijn") separately from the key. Seed a small alias table so `AH`, `ALBERT HEIJN 1234`, `AH TO GO` → same display name.

### 7.3 Categorisation

1. Look up `merchant_rules` by `merchant_key`. Hit → assign, `category_source='rule'`.
2. Miss → collect unknown keys and batch them (≤50 per call) to the LLM with the category list and 1–2 sample descriptions per key. Prompt returns JSON `[{merchant_key, display_name, category, confidence}]`. Store as rules with `source='llm'`; assign to transactions. Confidence < 0.7 → `needs_review=1`.
3. Manual override in the app updates the rule (`source='manual'`) and **re‑applies to all uncategorised/llm‑categorised transactions with that key**, never to manual ones.
4. Transfers between own accounts → `transfer`; transfers to a savings account linked to a goal → `savings`. Both excluded from spend.

### 7.4 Seed category taxonomy

```
income:      Salary · Vakantiegeld · 13e maand · Toeslagen · Other income · Refund
fixed:       Rent/Mortgage · Energy · Water · Internet/TV · Phone · Health insurance ·
             Other insurance · Subscriptions · Gym · Childcare · Loan repayment · Taxes/Municipal
variable:    Groceries · Eating out · Takeaway/Delivery · Coffee/Snacks · Transport/Fuel ·
             Public transport · Parking · Clothing · Personal care · Health/Pharmacy ·
             Household/Home · Electronics · Entertainment · Hobbies · Gifts · Travel/Holiday ·
             Cash withdrawal · Other
savings:     Savings transfer
transfer:    Internal transfer
ignore:      Reversal/Correction
```

Groceries is the category that gets line‑item depth via receipts (§9).

### 7.5 Enable Banking sync (Phase 5)

**Read https://enablebanking.com/docs/ before implementing.** Summary of the flow as documented at time of writing — verify:

1. Owner creates an Enable Banking account and a **Restricted Production** application (free; own accounts only). Downloads the app's private key. Store key at `/data/secrets/enablebanking.pem`, app id in env.
2. API auth: JWT (RS256) signed with the app key, sent as Bearer. Implement `EnableBankingAuth` that mints short‑lived JWTs.
3. **Connect flow** (triggered from app Settings → "Connect ABN AMRO"):
   - `POST /auth` with ASPSP `{name: "ABN AMRO", country: "NL"}`, `psu_type: personal`, `redirect_url` = `http://<host>:5080/bank/callback`, `valid_until` = now + 180 days.
   - Return the bank auth URL to the app; app opens it in the system browser; owner approves in ABN AMRO Internet Bankieren / app.
   - Callback receives `code` → `POST /sessions` → store `session_id`, `valid_until`, account UIDs in `bank_sessions`.
4. **Daily sync job** (07:00 local, plus on‑demand `POST /sync/bank`):
   - For each account UID: `GET /accounts/{uid}/transactions?date_from=<last booking date − 7 days>`. Page via `continuation_key`.
   - Map to `transactions` (same fields as CAMT; `source='enablebanking'`, `external_ref` = provider `entry_reference`/transaction id). Same `dedupe_hash` scheme so CAMT‑imported and API‑synced rows dedupe against each other.
   - Also fetch balance → cache in `settings` (`balance.<iban>.cents`, `.as_of`).
   - Respect bank rate limits (~4 calls/day/account); on 429 back off and log.
   - Record a `sync_runs` row.
5. **Expiry**: alert `bank_session_expiring` 14 days and 3 days before `valid_until`. Settings screen shows status and a "Reconnect" button.

---

## 8. Recurring detection (Phase 2)

Pure function in `Kompas.Core.Recurring`. Input: last 18 months of transactions. Output: candidates.

Algorithm:
1. Group debits by `merchant_key` (and credits separately for income).
2. Per group with ≥ 3 occurrences: sort by date; compute intervals in days; median interval → cadence:
   - 26–34 → monthly; 84–98 → quarterly; 350–380 → yearly; else not recurring.
   - Also treat "same calendar day‑of‑month ± 3" as monthly even if one month was skipped.
3. Amount stability: `|amount − median| / median ≤ 0.15` for ≥ 80% of occurrences. Energy `termijnbedrag` may step‑change; allow a rule: if the last 3 amounts are stable and earlier differ, use the recent value.
4. Emit candidate `{merchant_key, display_name, cadence, median_amount_cents, typical_day, occurrences, first_seen, last_seen, suggested_category}`.
5. Income: same over credits; the largest monthly credit is proposed as `is_primary`. Also detect yearly credits in May (vakantiegeld) / December (13e maand).
6. Candidates surface in the app's **Plan → "To confirm"** queue. Confirm → creates `commitments` / `income_sources` row (`confirmed=1`, `merchant_rule_id` set). Future transactions matching the rule get `commitment_id` set at categorisation time. Dismiss → stored in `settings` as `recurring.dismissed.<key>` so it isn't re‑proposed.
7. Job reruns after every sync; **only new candidates** are proposed. A confirmed commitment whose merchant hasn't appeared for 2 cycles → alert `commitment_missing` (maybe cancelled — good news, or a failed payment — bad news).

---

## 9. Ingestion: receipts

### 9.1 Universal path — photo → vision model (Phase 4)

App: **Scan** tab / FAB → camera (or pick from gallery) → `POST /receipts/photo` (multipart). Backend:
1. Save image to `/data/receipts/<yyyy>/<uuid>.jpg` (resize longest edge to 1600px, JPEG q85).
2. Send to vision model with a strict JSON schema prompt:
   ```json
   { "merchant": "string", "store": "string|null", "purchased_at": "ISO datetime|null",
     "currency": "EUR", "total_cents": 0,
     "items": [ { "name": "string", "qty": 1, "unit_price_cents": null, "line_total_cents": 0, "discount_cents": 0 } ],
     "confidence": 0.0 }
   ```
   Dutch receipt conventions: comma decimal, `Bonus`/`Korting`/`Extra` lines are discounts, `Statiegeld` lines are deposits (item_kind `other`), `Totaal`/`Te betalen` is the total.
3. Validate: sum(items) ± 5 cents == total, else `status='needs_review'`.
4. Classify `item_kind` per item in a second LLM call (batched; cache by normalised item name in `settings`‑like table `item_kind_cache`).
5. **Match to transaction**: candidates = debits within ±3 days of `purchased_at`, same merchant display name (fuzzy), amount within ±1 cent. One candidate → link, `match_confidence=1.0`. Several → pick nearest date, `0.6`. None → leave null; retry matching after the next bank sync (job `receipt_rematch`).
6. Return parsed receipt; app shows a review screen; owner confirms or edits → `status='confirmed'`.

### 9.2 Lidl Plus (Phase 7)

Source of truth: the `ilidl` Python project (https://pypi.org/project/ilidl) and `Andre0512/lidl-plus` (https://github.com/Andre0512/lidl-plus). **Do not port to C#.** The Python sidecar (§21.16) wraps `ilidl` and exposes `GET /lidl/receipts?since=` and `GET /lidl/receipts/{id}` to `Kompas.Api`.

- **One‑time login is manual** (reCAPTCHA Enterprise blocks headless). Owner runs `ilidl login` on the dev PC (steps in `scripts/lidl-login.md`), which yields a refresh token. Owner pastes it into the app (Settings → Receipt sources → Lidl) → `Kompas.Api` stores it in `/data/secrets/` and the sidecar reads it from there. Token refresh is `ilidl`'s job.
- Headers: realistic `App-Version` — `ilidl` manages this; pin the `ilidl` version in `requirements.txt` and upgrade when the API starts rejecting.
- Country `NL`, language `nl`. Verify whether NL receipts return JSON or HTML (UK returns HTML) and parse accordingly.
- Job `lidl_sync` twice daily: list receipts since last sync → fetch detail → upsert `receipts` (`source='lidl'`, `external_id` = receipt id) + items → classify kinds → match to transaction.
- Failures are non‑fatal: log, alert `receipt_source_failing` after 3 consecutive failures, owner photographs receipts meanwhile.

### 9.3 Albert Heijn (Phase 7)

Sources: the community gist "Interact with the Albert Heijn mobile app API to retrieve receipt data" (https://gist.github.com/jabbink/8bfa44bdfc535d696b340c46d228fdd1) and the Home Assistant AH integrations that expose receipt sensors. **Read them; don't guess endpoints.**

- Implemented **in the Python sidecar** (§21.16), exposing `GET /ah/receipts?since=` and `GET /ah/receipts/{id}`.
- Auth: authorization‑code flow against `login.ah.nl` with `client_id=appie`, redirect `appie://login-exit`; exchange the code at the mobile‑auth token endpoint; refresh tokens thereafter. One‑time code capture is manual (owner logs in via a browser and copies the code from the redirect); document in `scripts/ah-login.md`. Refresh token stored in `/data/secrets/`.
- Receipts: list endpoint → detail endpoint per receipt. Items have names and prices but **no barcodes/product ids** — item matching is by name only.
- Same job pattern as Lidl (`ah_sync`), driven from `Kompas.Api`.
- Precondition: owner's Bonuskaart is linked to his AH account and scanned at checkout.

### 9.4 Jumbo (Phase 9, optional)

- **Online orders**: `python-jumbo-api` (https://github.com/peternijssen/python-jumbo-api) documents order endpoints with full line items. Port if the owner orders online.
- **In‑store receipts**: the Jumbo Extra's app shows a digital kassabon, but no public reverse‑engineering exists. Only attempt if the owner explicitly asks; otherwise Jumbo receipts go through the photo path. Do not spend time here in earlier phases.

### 9.5 Receipt ↔ transaction consistency
- A transaction with a linked receipt shows items in the app; grocery insights (§11.3) use receipt items where present and fall back to the transaction total otherwise.
- Never double count: spend totals always come from `transactions`; receipts only add detail.

---

## 10. Budget engine (Phase 3) — `Kompas.Core.Budget`

Pure, deterministic, fully unit‑tested. No DB access; the API layer loads inputs and passes them in.

### 10.1 Pay cycle
- `primary` = the `income_sources` row with `is_primary=1`, cadence monthly, `day_of_month = D`.
- Cycle containing date `t`: start = the most recent occurrence of day `D` ≤ `t` (clamp `D` to month length; if the salary landed early because `D` fell on a weekend, prefer the **actual credit date** when a matching salary transaction exists within `D−3..D`). End = next occurrence (exclusive).
- If no primary income confirmed yet → fall back to calendar month and show a banner "Set your payday".
- `cycles` table rows are created lazily; closed cycles get a `summary_json` (§10.5).

### 10.2 Core quantities for the current cycle

```
income_expected        = Σ income_sources due in cycle (monthly + yearly-in-this-month + once)
income_received        = Σ credits in cycle with income_source_id set
fixed_due              = Σ commitments due in cycle (monthly; quarterly/yearly if due_month/day in cycle)
fixed_paid             = Σ debits in cycle with commitment_id set
fixed_remaining        = Σ commitments due in cycle not yet matched by a transaction
provisions_monthly     = Σ provisions.monthly_set_aside (active)
savings_target         = Σ goals.monthly_contribution (active)
variable_spent         = Σ |debits| in cycle where category.kind='variable'
                         AND commitment_id IS NULL AND receipt-independent (transactions only)
                         + Σ purchases in cycle with status='pending' (mail/manual, not yet matched to a bank row)

safe_to_spend          = income_expected − fixed_due − provisions_monthly − savings_target − variable_spent
days_left              = cycle.end − today
daily_allowance        = max(0, safe_to_spend) / days_left
```

Use `income_expected` (not received) so the number is stable across the cycle; if by day 3 the salary hasn't arrived, raise alert `income_missing`.

### 10.3 Pace per category
For each variable category with a budget: `spent / limit` vs `elapsed = (today − start) / cycle_length`. Status: `ok` if `spent/limit ≤ elapsed + 0.10`; `warn` if above; `over` if `spent > limit`.

### 10.4 Projection
```
balance_now            = cached bank balance (or last known)
projected_end_balance  = balance_now − fixed_remaining − (daily_allowance × days_left)  [assuming allowance is spent]
next_commitment_risk   = for each upcoming commitment c (ordered by due date):
                           balance_now − Σ(fixed_remaining due before c) − expected variable spend until c  <  c.amount  → risk
```

### 10.5 Cycle close
Job runs on cycle end: compute planned vs actual per category, income variance, what actually moved to savings (transfers to goal account), and store `summary_json`. Emit alert `cycle_summary`.

### 10.6 Plan generator (Phase 8)
Input: last 6 cycles of category spend, active goals, income. Output: proposed `budgets` rows.
- Baseline per category = median of last 6 cycles.
- `gap = Σ baseline_variable + fixed_due + provisions − income + savings_target`. If `gap ≤ 0` → propose baselines, done.
- Else distribute the cut across **discretionary** categories (Eating out, Takeaway, Coffee/Snacks, Entertainment, Clothing, Electronics, Hobbies, Other) proportionally to their baseline, capped at 30% per category; then Groceries up to 15% (using receipt data: the `snack`/`drink`/`alcohol`/`ready_meal` share is the suggested cut). Never propose cutting Health, Transport below baseline in the first pass.
- Output includes an explanation object the LLM turns into prose (§11.4). The owner accepts/edits each proposed limit in the app; nothing is applied automatically.

---

## 11. AI layer — `Kompas.Ai`

### 11.1 `ILlmProvider`
```csharp
Task<string> CompleteAsync(LlmRequest req, CancellationToken ct);              // text
Task<T> CompleteJsonAsync<T>(LlmRequest req, JsonSchema schema, CancellationToken ct);
Task<LlmToolTurn> ToolLoopAsync(LlmRequest req, IReadOnlyList<LlmTool> tools, CancellationToken ct);
```
Implementations: `OpenAiCompatibleProvider` (primary — `chat/completions`; images as `image_url` data URLs; JSON via instruction + validation + one retry; tools via function calling), optional `AnthropicMessagesProvider`. Provider instance per task from config (§4.3). Add an `LlmEvalRunner` (§18) that runs the fixture set against the configured providers.

### 11.2 Tasks that use the LLM
| Task | Input | Output | Requirement |
|------|-------|--------|-------------|
| Categorise merchants | ≤50 merchant keys + samples + taxonomy | JSON array | text |
| Parse receipt image | image + schema | JSON receipt | **vision** |
| Classify receipt items | ≤100 item names | JSON kinds | text |
| Explain plan / cycle summary | structured numbers | prose | text |
| Chat | question + tool loop | prose | **tool calling** |

### 11.3 Chat tools (read‑only)
Expose to the model as tools; each is a parameterised SQL/C# query returning JSON. **No free‑form SQL tool.**
- `get_cycle_summary(cycle_offset=0)` → all §10.2 quantities + pace list.
- `query_transactions(from, to, category?, merchant?, min_cents?, max_cents?, limit=50)`.
- `get_category_history(category, cycles=6)` → per‑cycle totals.
- `get_receipt_items(from, to, merchant?, item_kind?, limit=100)` and `get_grocery_breakdown(cycles=3)` → totals by `item_kind`.
- `get_commitments()` / `get_upcoming(days=14)` / `get_goals()`.
- `get_recurring_candidates()`.
- Spend analysis (§26.5): `get_spend_tree`, `get_ranked`, `compare_cycles`, `get_movers`, `get_patterns`, `get_receipt_coverage`.
- `check_purchase(amount_cents, category?, label?)` → §21.1 result (read‑only; no side effects).
- `get_reference_budgets()` → Nibud reference vs actuals (§21.3).
- `get_leaks(cycle_offset=0)` → §21.4.
- `get_liabilities()` · `get_contracts()` · `get_health_score(cycles=6)` · `get_calendar(months=3)`.
- `simulate_plan(changes: [{category, delta_cents}])` → §21.12 (pure computation, no writes).

Write tools — **only these**, each idempotent and confirmable: `add_to_wishlist(label, amount_cents)`, `log_cash(amount_cents, category, note?)`, `acknowledge_alert(id)`. Everything else is read‑only.

### 11.3a MCP server (F29)
The same tool set is exposed as an **MCP server** (streamable HTTP transport, bearer = API key) hosted inside `Kompas.Api` at `/mcp`, so the Claude app on the owner's phone and Claude Code on the dev machine can use it directly. Tool names, argument schemas, and result JSON are identical to the in‑app chat tools; one `IFinanceTools` implementation, two adapters (Anthropic tool‑use for in‑app chat, MCP for external clients). The in‑app Chat screen becomes optional once MCP works — keep it thin.

### 11.4 Chat system prompt (essentials)
- You are the assistant inside the owner's private finance app. Answer in the language the owner writes (Dutch or English).
- Always call tools for numbers. Never compute totals yourself; if a tool doesn't return it, say so.
- Be concrete: name categories, merchants, amounts, dates. No generic financial advice, no moralising.
- When asked "what should I do", restate the owner's own targets and the plan generator's proposals; do not invent new targets.
- Amounts are in cents in tool output; format as euros in prose.

---

## 12. Mobile app

### 12.1 Screens (expo-router)

```
app/
  _layout.tsx           tabs: Today · Transactions · Scan (center FAB) · Plan · Insights ; header → Chat, Settings
  index.tsx             Today
  transactions/index.tsx, transactions/[id].tsx
  scan.tsx              camera → review → confirm
  receipts/[id].tsx     receipt detail (items, kinds, linked transaction)
  plan/index.tsx        sections: To confirm · Income · Commitments · Provisions · Goals · Budgets
  plan/proposal.tsx     plan generator result: accept/edit per category
  insights/index.tsx    cycle history, category trends, grocery breakdown, planned vs actual
  chat.tsx
  settings/index.tsx    server URL + API key, bank connection, receipt sources, AI provider, Telegram, import CAMT
```

**Today** (the screen that matters):
- Hero: `safe_to_spend` large, `daily_allowance` beneath ("€ 23 / dag · 11 dagen tot salaris").
- Row: balance now · fixed remaining · next commitment (name, date, amount, risk badge).
- Pace chips: each budgeted variable category as a horizontal bar with status colour.
- "To confirm" badge if recurring candidates or receipts need review.
- Last 5 transactions; pull‑to‑refresh triggers `POST /sync/bank` (rate‑limit aware: shows "synced 2 h ago" if too soon).

**Transactions**: infinite list grouped by date; filter by category/merchant/cycle; search. Tap → detail: raw description, category picker (saves rule), link/unlink receipt, mark as commitment.

**Scan**: camera with receipt framing guide → upload → progress → review screen listing parsed items with kind chips; edit inline; "Bevestigen". Gallery import supported.

**Plan**: confirm queue on top (swipe right = confirm, left = dismiss, tap = edit before confirming). Below: editable lists. Budgets section shows baseline vs limit.

**Insights**: cycle selector; stacked bar planned vs actual per category; line of variable spend per cycle; grocery breakdown donut (staple/fresh/snack/drink/alcohol/ready_meal/…); "top merchants" list.

**Chat**: simple thread UI; streaming if the provider supports it; tool calls shown as small "looked up: cycle summary" chips.

### 12.2 Design guide

> **Superseded (13 Sep 2026).** Visual design is defined by `kompas-ui-spec.md` v2, the prototype `prototype/kompas.html` and `docs/brand-guidelines.md`. Take tokens from `theme/tokens.ts` (generated from `design/tokens.json`), strings from `i18n/*.json`, and follow `AGENTS.md`. The bullets below on colours, fonts and dark-mode default no longer apply; the layout and formatting rules still do.

- **Mobile‑first, one‑handed.** Primary actions in the bottom half. FAB for Scan.
- **Dark mode default**, light supported. Tokens in `src/theme/tokens.ts`:
  - Background `#0F1115` / surface `#171A21` / elevated `#1F2330` (light: `#FAFAF7` / `#FFFFFF` / `#F1F1EC`).
  - Text primary `#F2F3F5`, secondary `#9AA0AA`.
  - Accent `#4F8CFF` (actions), **positive `#3DD68C`**, **warn `#F5B547`**, **over `#FF5A5F`**. Colour is used for budget status only — not for debit/credit. Debits are plain; credits get a subtle `+`.
  - Type: system font; scale 12/14/16/20/28/40. Hero number 40 semibold, tabular figures (`fontVariant: ['tabular-nums']`).
  - Spacing 4‑pt grid; radius 12; hairline borders instead of shadows.
- **Money formatting**: `nl-NL`, `€ 1.234,56`; cents always shown on the Today hero and transaction rows; whole euros allowed in charts.
- **Dates**: relative for < 7 days ("gisteren", "over 3 dagen"), else `d MMM`.
- **Empty states** explain the next action ("Importeer je CAMT‑bestand in Instellingen").
- No onboarding wizard; Settings → server URL + API key is the only setup, then a banner on Today walks through: import history → confirm payday → confirm commitments.
- Language: UI strings in a single `i18n` file, Dutch and English, default follows device.

### 12.3 Client rules
- All API calls through `src/api/client.ts` with the base URL + `X-Api-Key` from SecureStore.
- Server is source of truth; no offline write queue in v1 (photo capture may retry on failure).
- TanStack Query keys per resource; invalidate `today` after any mutation.

---

## 13. API contract (`docs/api.md` is the maintained version)

All under `/api/v1`, JSON, header `X-Api-Key: <key>`; 401 otherwise. Amounts as integer cents.

```
GET  /today                         → cycle summary (§10.2–10.4) + pace + confirm counts
GET  /cycles?limit=12               → list with summaries
GET  /transactions?from&to&category&merchant&q&cursor
GET  /transactions/{id}
PATCH /transactions/{id}            { category_id?, commitment_id?, receipt_id?, note? }  (updates rule when category set)
POST /import/camt                   multipart file → { inserted, skipped, accounts }
POST /sync/bank                     → sync_run
GET  /bank/status                   → { connected, valid_until, last_sync, balance }
POST /bank/connect                  → { auth_url }
GET  /bank/callback?code=           (browser redirect target)
POST /receipts/photo                multipart → receipt (parsed)
GET  /receipts?from&to&source
GET  /receipts/{id}
PATCH /receipts/{id}                items edits, confirm
POST /receipts/{id}/rematch
GET  /plan                          → income_sources, commitments, provisions, goals, budgets, candidates
POST /plan/candidates/{key}/confirm { overrides? }
POST /plan/candidates/{key}/dismiss
CRUD /income-sources, /commitments, /provisions, /goals, /budgets
POST /plan/propose                  → proposal (§10.6) + explanation
POST /plan/propose/apply            { budgets: [...] }
GET  /insights/categories?cycles=6
GET  /insights/grocery?cycles=3
GET  /insights/merchants?cycle_offset=0
POST /chat                          { messages:[...] } → streamed text/event-stream or JSON
GET  /alerts?unacked=true           PATCH /alerts/{id}/ack
GET  /settings   PATCH /settings
POST /sources/lidl/token  POST /sources/ah/code   (paste one-time credentials)
GET  /health

-- §21 additions
POST /check-purchase               { amount_cents, category_id?, label? } → §21.1 result
GET  /leaks?cycle_offset=0
GET  /reference-budgets            PATCH /reference-budgets/{id}
CRUD /wishlist                     POST /wishlist/{id}/decide { status:'bought'|'dropped', transaction_id? }
CRUD /liabilities                  POST /liabilities/{id}/adjust { balance_cents }
CRUD /contracts
GET  /calendar?months=12           POST /calendar/seed   (idempotent NL defaults)
GET  /health-score?cycles=12
POST /plan/simulate                { changes:[{category_id, delta_cents}] } → §21.12
POST /cash                         { spent_at?, amount_cents, category_id, note? }
GET  /insights/basket?cycles=3     (F27)  GET /insights/item-prices?q=
GET  /review/weekly                → §21.6 payload
/mcp                               MCP endpoint (§11.3a)
```

---

## 14. Implementation phases and acceptance criteria

**Phase 0 — Scaffold (½ day)**
Ask the owner: hosting details (§4.4) and Expo vs PWA (§4.2). Solution, projects, EF Core + SQLite, migrations, Serilog, API key middleware, `/health`, Dockerfile + compose (api + sidecar skeleton), frontend that reaches `/health` and stores URL/key.
*Accept:* `docker compose up` on the owner's host → app shows "Connected".

**Phase 1 — CAMT import + categorisation (F1, F2)**
Parser, dedupe, merchant normalisation, seed categories + ~80 seed merchant rules for common NL merchants (AH, Jumbo, Lidl, Aldi, Plus, Kruidvat, Etos, Action, HEMA, NS, Shell, TinQ, bol, Zalando, Thuisbezorgd, Uber Eats, Netflix, Spotify, Ziggo, KPN, Odido, Eneco, Vattenfall, Essent, major zorgverzekeraars, Belastingdienst, gemeente…), LLM categorisation for the rest, Transactions screen with category editing.
*Accept:* owner imports 18 months; re‑import inserts 0; ≥ 90% of transactions categorised without review; changing a category updates all matching rows.

**Phase 2 — Recurring + plan inputs (F3, F4, F21, F22)**
Recurring detection, Plan screen with confirm queue, CRUD for income/commitments/provisions/goals, budgets. Payday set. Buffer goal created by default (§21.7). Financial calendar seeded with NL defaults and linked provisions (§21.8).
*Accept:* salary, rent, energy, insurance, phone, subscriptions detected and confirmed in < 10 minutes of tapping; the confirm queue empties; calendar shows the next 12 months of irregular costs with provisions.

**Phase 3 — Budget engine + Today (F5, F6, F17, F18)**
`Kompas.Core.Budget` with tests (cycle boundaries incl. weekend paydays, February, yearly commitments; safe‑to‑spend; pace; projection). Today and Insights screens. Reference budgets seeded and shown beside actuals (§21.3). Leak detection in Insights (§21.4).
*Accept:* Today shows correct safe‑to‑spend against a hand‑calculated check on the owner's real data; all Core tests green; Insights shows Nibud reference vs actual per category and the top 5 leaks.

**Phase 4 — Receipt photos + liabilities + item taxonomy (F7, F23, F35‑items)**
Includes `subcategories`/`products`/`product_aliases`, the classification pipeline (§26.2), and Insights → category explorer down to product level with ranking and previous‑cycle comparison.

Scan flow, vision parsing, item kinds, transaction matching, receipt detail, grocery breakdown in Insights. Liabilities: BNPL/ICS detection from merchant rules, manual balances, instalments reduce balance (§21.9).
*Accept:* 10 real receipts (Lidl, AH, Jumbo, one non‑supermarket) parse with totals matching; ≥ 8 auto‑link to the correct transaction; a Klarna instalment updates the liability balance.

**Phase 5 — Enable Banking sync, multi‑bank (F8, F31)**
Generic connect flow with live ASPSP picker (ABN AMRO pinned first), `bank_connections`, per‑connection sessions and throttles, balance cache, expiry alerts, Settings → Banken list, account filter in Transactions, `IDescriptionParser` + `IStatementImporter` registries with `abnamro` and `camt053`/`mt940` implementations.
*Accept:* after connecting, next‑day transactions appear without any export; duplicates against CAMT history = 0; a second bank (test with bunq or the Enable Banking mock ASPSP) connects with no code change and its accounts appear with the budget toggle.

**Phase 6 — Alerts, Telegram, behavioural loop, Klarna, Mail (F9, F15, F16, F19, F20, F24, F28, F33, F34)**
Includes the `LiabilitySource` registry with Klarna (bank inference + manual) and the full Mail integration (§25) with MailKit IMAP + Gmail API + Graph, sender allow‑list, classification/extraction pipeline, purchase matching and the intermediary merchant upgrade.
*Accept (mail):* connecting Gmail and confirming three senders yields purchases for the last 90 days; a bol.com order placed today shows as pending in Transactions and lowers safe‑to‑spend before the bank posts; when the bank row (via Mollie/Adyen) arrives it merges into one row with the real merchant name; a Netflix invoice with a changed price raises `commitment_amount_changed`.

Rules in §15, Telegram bot (long polling or webhook — agent's choice given the owner's hosting), `/alerts` endpoints, ack from app. Telegram commands: `/check`, `/wish`, `/cash`, `/review`, `/mute`. Pay‑yourself‑first payday message and standing‑order verification. Wishlist with cooling‑off. Weekly review. Contract expiry alerts.
*Accept:* morning message arrives at 07:30; `/check 80 kleding` returns the §21.1 response; a parked wish reminds after its cooling‑off; Sunday review arrives with unclassified count; a contract with `end_date` in 40 days raises `contract_expiring`.

**Phase 7 — Store receipt sync via sidecar (F10, F11, F30, F32)**
Python sidecar (§21.16) implementing the `ReceiptSource` contract per module (`sources/lidl.py`, `sources/ah.py`, `sources/mail.py`), registry endpoint `GET /sources`; `Kompas.Api` renders Settings → Bonnen from the registry.
*Accept:* a purchase made with Lidl Plus / Bonuskaart appears as a receipt with items within the next sync, linked to its transaction once the bank posts it; sidecar failure degrades to the photo path with one alert, not a crash.

**Phase 8 — Chat, MCP, plan generator, health score, what‑if, narration (F12, F13, F25, F26, F29, F35‑narration)**
*Accept:* "hoeveel gaf ik vorige maand uit aan snacks?" answers from `get_grocery_breakdown` both in‑app and from the Claude app via MCP; plan proposal matches §10.6 on a fixture; `simulate_plan` returns a new safe‑to‑spend; health score computed for the last 6 closed cycles.

**Phase 9 — Jumbo (F14), basket comparison + item prices (F27), Expo/Web push, polish (optional)**

**Phase 10 — iOS (F37)**
EAS iOS build of the thin client, `platform/` adapters verified, TestFlight internal distribution, the checklist in §28.3.
*Accept:* a TestFlight build on an iPhone passes the §28.3 checklist.

---

## 15. Alert rules (`Kompas.Alerts`)

Evaluated daily at 07:30 local and after every bank/receipt sync. `dedupe_key` prevents repeats within a cycle unless the value changes materially.

| kind | trigger | severity | dedupe |
|------|---------|----------|--------|
| `daily_allowance` | every morning | info | date |
| `pace_warn` | category spent/limit > elapsed + 0.20 | warn | category+cycle, re‑fire if crosses 0.9 |
| `over_budget` | spent > limit | warn | category+cycle |
| `commitment_risk` | §10.4 risk for a commitment due ≤ 7 days | critical | commitment+cycle |
| `income_missing` | day 3 of cycle, primary income not received | critical | cycle |
| `new_recurring` | new candidate detected | info | merchant_key |
| `commitment_missing` | confirmed commitment absent 2 cycles | info | commitment |
| `unusual_transaction` | debit > 2× median for that merchant and > €50 | info | transaction |
| `large_transaction` | any debit > €250 not matching a commitment | info | transaction |
| `receipt_needs_review` | parsed receipt failed validation | info | receipt |
| `receipt_source_failing` | 3 consecutive sync failures | warn | source+day |
| `bank_session_expiring` | 14 d and 3 d before expiry; expired | warn/critical | provider+date |
| `cycle_summary` | cycle closed | info | cycle |
| `payday_save` | primary income received → "move €X to savings" (§21.2) | info | cycle |
| `savings_not_moved` | 3 days after payday, no transfer to goal account ≥ target | warn | cycle |
| `wish_decide` | wishlist item's cooling‑off elapsed | info | wishlist id |
| `weekly_review` | Sunday 18:00 | info | ISO week |
| `contract_expiring` | `end_date − notice_days − 14d` reached, and again at `end_date − notice_days` | warn | contract+date |
| `liability_due` | instalment due in 3 days and projected balance short | critical | liability+cycle |
| `leak_summary` | mid‑cycle: top leak > €75 | info | cycle |
| `calendar_upcoming` | calendar event in 30 days without a funded provision | info | event+year |

**Tone rules (all alerts):** state facts and the owner's own targets; no exclamation marks, no judgement words ("again", "still", "only"), no comparisons to other people. `/mute` silences all non‑critical alerts for 24 h.

Telegram message format: one line headline with emoji by severity, amounts in `€ x,xx`, deep link `kompas://...` where useful. Quiet hours: nothing between 22:00 and 07:00 except `critical`.

---

## 16. External references the agent must read

- ABN AMRO export: https://www.abnamro.nl/nl/prive/betalen/bij-en-afschrijvingen/downloaden.html
- ABN AMRO PSD2 consumer info (180‑day consent, 18‑month history): https://www.abnamro.nl/en/commercialbanking/about-abnamro/psd2.html
- Enable Banking docs (auth, sessions, transactions, NL specifics): https://enablebanking.com/docs/ and https://enablebanking.com/docs/markets/nl/
- ISO 20022 camt.053 message definitions (field paths in §7.1).
- Lidl Plus: https://pypi.org/project/ilidl · https://github.com/Andre0512/lidl-plus
- Albert Heijn receipts gist: https://gist.github.com/jabbink/8bfa44bdfc535d696b340c46d228fdd1
- Jumbo (online orders): https://github.com/peternijssen/python-jumbo-api
- OpenAI Chat Completions format (the common denominator): https://platform.openai.com/docs/api-reference/chat
- DeepSeek API docs incl. vision and Anthropic‑compatible endpoint: https://api-docs.deepseek.com
- Anthropic Messages API (optional adapter): https://docs.claude.com
- Ollama OpenAI‑compatible endpoint: https://github.com/ollama/ollama/blob/main/docs/openai.md
- Telegram Bot API: https://core.telegram.org/bots/api
- Expo docs (router, camera, secure-store, notifications): https://docs.expo.dev
- Nibud reference budgets and BufferBerekenaar (seed values for §21.3 and §21.7; verify current‑year figures): https://www.nibud.nl
- Model Context Protocol spec and C# SDK: https://modelcontextprotocol.io
- Actual Budget (considered and not adopted; see `docs/DECISIONS.md`): https://actualbudget.org

---

## 17. Security and operational notes

- The API is reachable only on the Tailscale interface; bind to `0.0.0.0` inside the container but do not publish the port beyond the host, and do not put the host on a public IP. If the host must be public, put the API behind `tailscale serve` or a reverse proxy with TLS and keep the API key.
- Secrets: `/data/secrets/` volume, `chmod 600`, never in the image, never in logs. Redact `Authorization`, tokens, and IBANs in request logging.
- Receipt images stay on the host. Only the image bytes go to the vision provider; nothing else.
- Backups: nightly `sqlite3 .backup` of `/data/kompas.db` to `/data/backups/`, keep 30. A PowerShell script copies backups to the owner's chosen location.
- The unofficial store APIs violate the retailers' terms. Single‑user, low‑frequency use; the app must degrade gracefully (photo path) when they break. Never retry aggressively.
- No analytics, no crash reporting SDKs, no third‑party trackers in the app.

---

## 18. Testing strategy

- `Kompas.Core.Tests`: cycle math (weekend payday, Feb 28/29, yearly commitments, no payday set), safe‑to‑spend on fixtures, pace thresholds, projection, recurring detection on synthetic series (stable monthly, stepped energy amounts, skipped month, quarterly, yearly, noise).
- `Kompas.Ingest.Camt.Tests`: fixtures per entry type; idempotency; namespace variants.
- `Kompas.Api.Tests`: in‑memory SQLite; import → categorise → today pipeline end‑to‑end; API key rejection.
- LLM calls: `ILlmProvider` fake with recorded responses; a small "live" test category runs only when `KOMPAS_LIVE_LLM=1`.
- **LLM eval fixture** (`tests/fixtures/llm/`): 20 merchant strings with expected categories, 10 anonymised receipts (images + expected totals and item counts), 10 item names with expected kinds. `dotnet run --project tools/LlmEval -- --task all` runs them against the configured providers and prints accuracy per task. Switching a provider = change config, run this, compare.
- Mobile: type‑check + a handful of component tests for money formatting and the Today hero; manual QA on device per phase.

---

## 19. Open questions for the owner (ask before Phase 2)

1. Payday day‑of‑month, and does it move when it falls on a weekend?
2. Is there a savings account at ABN AMRO to link to a goal (so transfers count as savings, not spend)?
3. Any ICS/credit card spending? (Invisible to PSD2 — needs manual or statement import.)
4. Shared household costs with someone else — should partial amounts be modelled?
5. Which AI provider will you start with (DeepSeek, Gemini, or OpenAI) and do you already have a key? Is sending merchant names / receipt images to that provider acceptable?
6. Telegram acceptable as the alert channel for v1?
7. Which Jumbo usage: online orders, in‑store, or both?
13. Other banks/accounts to connect now or later (bunq, ING, Revolut…)? Any joint accounts to include in the budget?
14. Mail integration: which mailbox(es) (Gmail / Outlook / other), and is read‑only access for purchase e‑mails acceptable? Any senders to block from the start?
15. Other stores/webshops you buy from often (Plus, Aldi, bol.com, Amazon…) to prioritise as receipt sources?
8. Frontend: Expo (native Android) or React PWA? (§4.2 — recommendation: PWA first.)
9. Hosting details for Phase 0: host, reverse proxy/TLS, volume path, whether Tailscale is in use.
10. Household type for Nibud reference budgets (single / couple / with children) and net monthly income band.
11. Any active BNPL (Klarna, Riverty) or credit card balances to seed as liabilities?
12. Existing contracts and end dates: energy, zorgverzekering, phone, internet (for §21.10).

---

## 20. Glossary (NL ↔ EN)

| NL | EN / meaning |
|----|--------------|
| Bij- en afschrijvingen | Credits and debits (transactions) |
| Kassabon | Receipt |
| Vaste lasten | Fixed costs / commitments |
| Termijnbedrag | Monthly instalment (energy) |
| Jaarafrekening | Annual settlement (energy) |
| Vakantiegeld | Holiday allowance (paid in May, ~8% of annual salary) |
| 13e maand | 13th‑month bonus (December) |
| Toeslagen | Government allowances (zorg/huur/kinderopvang) |
| Eigen risico | Health insurance deductible |
| Incasso | Direct debit |
| Overboeking | Credit transfer |
| Statiegeld | Bottle deposit |
| Bonus / Korting | Discount |

---

## 21. Behavioural and assistant features (F15–F30)

The features in §1–§15 give the owner visibility. These make the app intervene at the moment decisions are made, and keep the owner engaged past the first few weeks. Ordered roughly by impact on the stated problem (overspending on discretionary things, no savings).

### 21.1 Pre‑purchase check (F15)
**Trigger:** Telegram `/check 80 kleding` or `/check 80` (category optional, inferred by LLM from label if given), in‑app quick action on Today, or chat tool `check_purchase`.
**Computation** (pure, in `Kompas.Core.Budget`):
```
allowance_days_cost   = amount / daily_allowance
category_after        = (spent + amount) / limit           (if category has a budget)
safe_after            = safe_to_spend − amount
daily_after           = max(0, safe_after) / days_left
next_commitment_risk  = recompute §10.4 with balance_now − amount
verdict               = 'fine' | 'tight' | 'over'   -- fine: safe_after ≥ 0 and category_after ≤ 1.0 and no new risk
                                                     -- tight: safe_after ≥ 0 but category_after > 1.0 or daily_after < 0.5 × daily_allowance
                                                     -- over: safe_after < 0 or new commitment risk
```
**Response** (one message, ≤ 4 lines): verdict, allowance‑days cost, category state, daily allowance after, and — only if a wishlist exists — "or park it: `/wish 80 sneakers`". No moralising.

### 21.2 Pay‑yourself‑first (F16)
- When the primary income transaction is detected in a sync: alert `payday_save` with the sum of active goal contributions and a deep link to the bank app. Message: "Salaris ontvangen. Zet € 250 apart voor Buffer."
- Recommended setup (shown once in Plan → Goals): a *periodieke overboeking* in the ABN AMRO app on payday + 1 to the savings account. Kompas **verifies**: transfers to the goal's `savings_account_id` within 3 days of payday ≥ target → goal progress updated; else alert `savings_not_moved`.
- Savings transfers are `kind='savings'`, excluded from spend, counted toward the goal. If the savings account is not reachable via PSD2, goal progress uses the outgoing transfer only; the owner can adjust the balance manually.

### 21.3 Reference budgets (F17)
- Seed `reference_budgets` from Nibud reference figures for the owner's household type (§19 Q10); mark `source='nibud'`, `valid_year`. The agent must look up current figures and note in `DECISIONS.md` which table was used; the owner can edit any value.
- Insights and Plan show three columns per variable category: **Reference · Your median (6 cycles) · Your limit**. The plan generator (§10.6) uses the reference as a floor hint: it never proposes cutting a category below 80% of reference in one step.
- This is a benchmark, not advice. Label it "Nibud‑referentie" in the UI.

### 21.4 Leak detection (F18)
- Per cycle, per `merchant_key` in variable categories: count, total, median ticket. A **leak** = count ≥ 6 in the cycle and median ticket ≤ €15, or count ≥ 3 and category ∈ {Takeaway/Delivery, Coffee/Snacks, Eating out}.
- Also aggregate by receipt `item_kind` ∈ {snack, drink, alcohol, ready_meal} across all grocery receipts → "€ 71 aan snacks en drinken in 14 bezoeken."
- Surface: Insights → Leaks (top 5, with sparkline over 6 cycles); mid‑cycle alert `leak_summary` if the top leak > €75.

### 21.5 Wishlist with cooling‑off (F19)
- `/wish 80 sneakers` (Telegram), chat tool `add_to_wishlist`, or in‑app. Default cooling‑off 7 days (setting `wishlist.cooloff_days`); items ≥ €250 get 14.
- On `decide_after`: alert `wish_decide` with the same payload as a pre‑purchase check computed *now*. Buttons: Bought / Dropped / Wait 7 more days.
- If a transaction matching the label/amount appears, auto‑mark `bought` and link. Plan → Wishlist shows parked items and their total ("€ 340 geparkeerd").

### 21.6 Weekly review (F20)
- Sunday 18:00 alert `weekly_review` → `/review` payload:
  1. This week: variable spend vs weekly share of limits; top 3 merchants.
  2. Next 7 days: commitments due, projected balance after them.
  3. Housekeeping: N transactions `needs_review`, N receipts `needs_review`, N recurring candidates, N wishes to decide.
  4. One question the owner answers with a tap: "Anything unusual coming up this week?" → free text stored as a note on the cycle (LLM may use it in chat).
- In‑app: Today shows a "Weekly review" card from Sunday until dismissed. The review is designed to take under five minutes; if housekeeping counts are all zero, the message is two lines.

### 21.7 Buffer‑first default goal (F21)
- On first run after payday is set, create goal `Buffer` if no goals exist. Target: the agent seeds from the Nibud BufferBerekenaar logic if reproducible, else `3 × fixed_due` as a placeholder, flagged for the owner to adjust. Monthly contribution default: 10% of primary income, editable.
- While Buffer < target, the plan generator allocates savings to Buffer before any other goal; other goals can exist but the UI marks them "after buffer".

### 21.8 Financial calendar (F22)
- `POST /calendar/seed` inserts NL defaults (idempotent, `seeded=1`): Jan — zorgverzekering premium change; Feb–Mar — gemeentelijke belastingen / waterschap; Mar–Apr — belastingaangifte (admin); May — vakantiegeld (income); energie jaarafrekening (month from the energy commitment's start date if known, else prompt); car: wegenbelasting (quarterly), APK (yearly, month prompt), verzekering; Dec — Sinterklaas/Kerst, 13e maand (income, if confirmed); birthdays (owner adds).
- Each cost event links to a `provision`; the calendar view shows funded vs unfunded. Unfunded events within 30 days → `calendar_upcoming`.
- Provisions' `monthly_set_aside` feed §10.2 automatically.

### 21.9 BNPL and credit tracking (F23)
- Seed merchant rules for Klarna, Riverty (AfterPay), in3, ICS, and common loan providers → category *Loan repayment* and `liabilities.provider`.
- On first match: create a `liabilities` row with `needs_review` and ask the owner for the outstanding balance. Each matched instalment reduces `current_balance_cents`. Owner can adjust anytime.
- Today shows total liabilities as a single line under balance ("Openstaand: € 412"). Pre‑purchase check treats a new BNPL purchase as a full‑price purchase now, never as the first instalment.
- Alert `liability_due` per §15.

### 21.10 Contract expiry (F24)
- `contracts` rows linked to commitments (energy, zorgverzekering, phone, internet, other insurance). `end_date` + `notice_days` drive `contract_expiring` (14 days before the notice deadline, and on it).
- Message includes the current monthly amount and a plain "compare offers before <date>". No provider recommendations.
- Zorgverzekering special case: end date is always 31 Dec, switch window Nov 12 – Dec 31; seed accordingly.

### 21.11 Financial health score (F25)
Computed at cycle close into `health_scores`:
```
savings_rate       = savings transfers / income_received
buffer_months      = savings balance (goal accounts) / (fixed_due + median variable spend)
fixed_ratio        = fixed_due / income_received
discretionary_ratio= discretionary categories spend / income_received
```
Insights → Health: four sparklines over 12 cycles with the direction of travel. No composite score, no grades, no colours other than trend arrows — four numbers the owner can understand.

### 21.12 What‑if scenarios (F26)
- `POST /plan/simulate` with `changes: [{category_id, delta_cents}]` (negative = cut) and optional `commitment_removals: [ids]` → recomputes §10.2 quantities and the plan generator's gap. Pure function over the same inputs as `/today`.
- UI: Plan → "Wat als…" with sliders per discretionary category and toggles per commitment; result updates live. Chat tool `simulate_plan` returns the same structure so the LLM can answer "what if I cancel the gym and halve takeaway".

### 21.13 Basket comparison and item prices (F27) — Phase 9
- Normalise receipt item names (lowercase, strip sizes/brands where obvious, LLM‑assisted mapping to a canonical name cached in `item_kind_cache`).
- Item price history: last 12 months of unit prices per canonical item per store.
- Basket comparison: the owner's top 30 staples by frequency; for each store, the latest known price; compute the basket cost per store with coverage % (how many of the 30 that store has data for). Show only when coverage ≥ 60%.

### 21.14 Cash logging (F28)
- `/cash 3.50 koffie` → `cash_log` row (category via LLM from the note, or explicit). Cash spend is included in variable spend for the cycle; ATM withdrawals (category *Cash withdrawal*) are excluded from variable spend once any cash log exists in that cycle, to avoid double counting. If no cash logs exist, ATM withdrawals count as *Other* spend.

### 21.15 MCP server (F29)
See §11.3a. Hosted at `/mcp` inside `Kompas.Api` using the official MCP C# SDK; streamable HTTP transport; auth by the same API key as bearer token. Tool descriptions must be written for a model that has never seen this codebase — each description states what the tool returns, units (cents), and the cycle semantics. Register the server in the Claude app (mobile) and in Claude Code on the dev machine. Log every MCP call (tool, args, duration) to `/data/logs/mcp.log` with amounts redacted.

### 21.16 Python sidecar for store APIs (F30)
- `sidecar/` — FastAPI, Python 3.12, pinned `ilidl` and the AH client code adapted from the gist. Endpoints: `GET /lidl/receipts?since=YYYY-MM-DD`, `GET /lidl/receipts/{id}`, `GET /ah/receipts?since=`, `GET /ah/receipts/{id}`, `GET /health` (per‑source token validity), later `GET /jumbo/orders`.
- Reads refresh tokens from `/data/secrets/` (mounted read‑only). Never exposes tokens in responses or logs.
- Returns receipts in **one normalised JSON shape** (same as §9.1 schema plus `source`, `external_id`, `store`). All parsing quirks (HTML vs JSON, discount lines, statiegeld) are handled here; `Kompas.Api` only maps and stores.
- Not reachable from outside the compose network. `Kompas.Api` calls it with a shared internal secret header.
- When upstream breaks: bump the pinned package, rebuild the sidecar image. This is the whole maintenance story; nothing changes in .NET.

### 21.17 What was considered and not adopted
- **Actual Budget as the ledger** — good envelope budgeting and a real API, but it would own the data model and UI, and the pay‑cycle + receipt‑item + liabilities model in this spec doesn't fit its schema without fighting it. Revisit only if the custom budget engine stalls.
- **.NET MAUI / Blazor Hybrid** — single language, but weaker camera/charting ergonomics and it discards the owner's React strength.
- **Gamification (streaks, badges)** — deliberately excluded. The weekly review and wishlist are the engagement mechanics; anything that feels like a game gets ignored within a month.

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
11. **Typography**: IBM Plex Sans is bundled via `expo-font` on both platforms (don't rely on system fonts for tabular figures).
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
