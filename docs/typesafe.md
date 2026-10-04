# TypeSafe Jev (System One) — provider notes for the Jev adapter

Kompas classifies through a provider-neutral layer (`docs/classifier.md`); TypeSafe Jev is its provider today. These
notes are what the Jev adapter relies on (spec `docs/superpowers/specs/2026-09-27-nav-drawer-and-mail-triage-design.md`
§3). docs.typesafe.ai is blocked from the build environment; the facts below were copied from the docs by the owner on
27 Sep 2026. Each section names the docs page it comes from (paths on `https://docs.typesafe.ai`). No live call has
been made yet.

Adapter: `src/integrations/classifier/providers/jev.ts` (the only code that knows the endpoint, the wire format and
the HTTP errors; its test fake is `jev.fake.ts`). Settings: `config/classifier.json` → `providers.typesafe-jev`
(`endpoint`, `model`, `timeoutMs`, `keyName`). The bands and limits are the layer's (`config/classifier.json`).

## Neutral → wire (the adapter's mapping)

| Neutral (`classifier/types.ts`) | Jev wire |
|---|---|
| `prompt` | `instructions` |
| Choice `options` | `criteria` map: a string or `null` as is; `{ what, notFor, examples }` with its keys in their order and `notFor` spelled `not_for`; `{ facts }` as the facts object |
| Score `levels` | `criteria` array |
| Yes/no | `{ "type": "noul" }`; with `yes` / `no`, `criteria: { "true": yes, "false": no }` |
| answer `choice` / `score` | `{ kind: 'choice', … }` / `{ kind: 'score', …, level: round(score) }` |
| answer `noul` | `{ kind: 'yesno', yes: noul, confidence: abs(2·noul − 1) }` (a Noul has no confidence of its own) |

The request body is `{ state, model, questions }` in that order, byte for byte as the client before the layer sent
it (`providers/__tests__/wireIdentity.test.ts` holds one captured request per questions file). The adapter counts a
question in this wire form when the layer batches (`questionTokens`), one token per three characters of its JSON.

## Request — `/api`, `/concepts/system-one`, `/concepts/state`, `/primitives/*`

```
POST https://api.typesafe.ai/v1/systemone
Authorization: Bearer <API_KEY>
Content-Type: application/json

{ "state": <string | object | array of text>,     // required
  "model": "jev-latest",                           // required
  "questions": { "<id>": <question>, ... } }       // required
```

- Question ids are ours and are **not** sent to the model: the full question goes in `instructions`
  (`/primitives`). `instructions` is a string, object or array and may reference state fields by path in
  backticks, e.g. ``"Does `mail.text` ask the recipient to book an appointment?"`` (`/concepts/state`).
- **Choice** (`/primitives/choice`):
  `{ "type": "choice", "instructions": ..., "criteria": { "<option>": <description string|object|array|null> } }` —
  at most 255 options; add an `other`/`none` option.
- **Score** (`/primitives/score`):
  `{ "type": "score", "instructions": ..., "criteria": [ <level 0 description>, ..., <level n> ] }` — 2–10 levels,
  low → high; describe situations, not degrees; one dimension per score.
- **Noul** (`/primitives/noul`):
  `{ "type": "noul", "instructions": ..., "criteria"?: { "true": ..., "false": ... } }` — yes/no; phrase it so that
  high means yes.
- Criteria descriptions may be structured objects (`{ what, not_for, examples }`) to sharpen boundaries between
  similar options (`/primitives/advanced`, `/patterns`).
- All questions in one request run in parallel and independently against the same state; batch them
  ("speculative fan-out", `/concepts/how-to-build-with-system-one`).

## Response — `/api`, `/primitives/*`, `/confidence`

```
{ "model": "jev-1.13.0",
  "answers": {
    "<id>": { "type": "choice", "choice": "<option>", "confidence": 0..1, "probabilities": { "<option>": p, ... } },
    "<id>": { "type": "score", "score": <float 0..n>, "confidence": 0..1,
              "legend": { "0": "<level description>", ... }, "probabilities": { "0": p, ... } },
    "<id>": { "type": "noul", "noul": 0..1 }
  },
  "usage": { "input_tokens": n, "output_tokens": n } }
```

- Choice probabilities sum to 1. Score `score` is the expected value Σ level × p; the client adds
  `level = Math.round(score)` for code that needs one outcome (`/primitives/score`). Noul has no `confidence`.
- `confidence` comes from the shape of the distribution (1.0 = everything on one option). The docs' pattern: act
  when high, confirm or flag when medium, route elsewhere when low; start conservative (`/confidence`). Kompas
  bands: act ≥ 0.80, check (ask) 0.50–0.80, ignore < 0.50 (`config/classifier.json`, per task: `band()`).
- Forward compatibility (Python SDK usage page): unknown top-level and answer fields are ignored and answers of an
  unknown `type` are skipped with a warning; an answer to one of our question ids that is missing or of the wrong
  type fails the call.

Fixture: `src/integrations/classifier/providers/__fixtures__/systemone-response.json` — **shape from the docs, values
made up**.

## Errors — `/api`

JSON body on every error.

Real error body (verified live, 4 Oct 2026): `{"detail":{"error_type":"authentication_error","message":"..."}}`. 422 may still send FastAPI's `detail` array.

| Status | Meaning | Adapter → neutral error |
|---|---|---|
| 403 | no `Authorization` header (seen live, 4 Oct 2026) | `ClassifierAuthError('typesafe 403')` (the layer remembers the refusal) |
| 401 | invalid key (seen live, 4 Oct 2026) | `ClassifierAuthError('typesafe 401')` (the layer remembers the refusal) |
| 400 | invalid request (seen live, 4 Oct 2026) | `ClassifierInvalidRequest('typesafe 400: <error_type>: <message>')` |
| 422 | validation failed; the body names the field | `ClassifierInvalidRequest` (message carries the field) |
| 429 | rate limit; may carry `retry-after` (seconds) | `ClassifierRateLimited` with the hint; the layer retries once after it (≤ 5 s) or 1 s |
| 529 | overloaded | as 429 (so a sync stops after the retry, as before the layer) |
| other non-2xx | failure | `ClassifierUnavailable('typesafe <status>')` |
| network error, timeout | — | `ClassifierUnavailable` (`typesafe network: …`, `typesafe timeout after 10000 ms`) |
| 2xx, not JSON or answers that do not fit | — | `ClassifierBadReply` (the reply's model and tokens still logged) |

The docs advise exponential backoff; Kompas retries once and then leaves the rest for the next sync (spec §6).
Timeout: 10 s per attempt (`providers.typesafe-jev.timeoutMs`), via `AbortController`.

## Key

Stored in the OS keystore as `llm.key.typesafe` (`keyName: "typesafe"`), the entry installed phones already hold; a
refusal is the setting `mailTriage.keyRefused`. llm_calls rows keep `provider = 'typesafe'`.

## Limits — `/models`

- 250k tokens/s and 1,200 requests/min (dynamic); over the limit → 429.
- Context: 64k tokens per request; 32k for the state plus the longest question. Our state (sender, subject,
  600 characters of text) is far below that.
- Most queries take about 100 ms (`/concepts/how-to-build-with-system-one`).
- Price: $0.042 per million input tokens; output tokens are free. Customer requests are not used for training.
- The adapter's `maxStateTokens` (32,000) and `maxOptions` (255, `/primitives/choice`) are these limits; callers
  read them through `classifierLimits()`.

## Model and aliases — `/models`

- Current version `jev-1.13.0`; the aliases `jev-latest` and `jev-preview` both point to it. `GET /v1/models` lists
  them (not used by the app).
- Kompas sends `jev-latest` and logs the versioned id from `response.model` in `llm_calls.model`: aliases move on
  release and thresholds tuned against one version may shift.

## Language — `/models`, `/introduction`

Text only. English is the primary training language; other languages are accepted with lower accuracy. So the
instructions and criteria are written in English; the state (the mail) stays as received. Watch the confidence
bands on Dutch mail.

## Store questions (Winkels)

Spec `docs/superpowers/specs/2026-09-27-stores-design.md` §2.5. Every question text, option and threshold is in
`src/services/stores/storeQuestions.ts` (neutral questions; thresholds by `band(<task>, …)` from
`config/classifier.json`); the sync step `stores` (`src/services/stores/storeAi.ts`) sends one `classify()` request
per kind per sync, each logged in `llm_calls` under its own task.

| Task | Primitive | Asked about | Acts at ≥ 0.80 | 0.50–0.80 | Below 0.50 |
|---|---|---|---|---|---|
| `storeMatch` (`match_<i>`) | Noul, one per candidate pair (at most 60) | two payees: names as written, sources, category, one recent date and amount | a link as the AI (`merchant_aliases` source `ai`) | a "same shop?" card on the store page (Yes / No, the owner's answer for good) | nothing |
| `payeeType` (`type_<key>`) | Choice: shop, service, person, bill, own_or_savings | an ambiguous payee (a transfer with no card payment, receipt or order, or Overig) and a few recent payments | person, bill or own money take it out of Winkels | kept | kept |
| `storeName` (`name_<key>`) | Choice over the store's own spellings | each spelling with its source and count | the display name (never over the owner's) | the store app's or receipt's spelling, else the most seen | same |
| `storeLabel` (`label_<key>`) | Choice over the category keys | the store's spellings and its top item kinds | the category (never over the owner's), re-applied to its rows | the rule stands | the rule stands |

Candidates for matching are names sharing their first word, a Jaro-Winkler similarity of 0.85 or more, or a
document and an unlinked bank row on the same day and amount. A judged pair (by the AI or the owner) is never asked
again; the owner's "not the same" (a No, or a split) blocks every later link and AI match. Without a key, or on a
refused key or rate limit, nothing is sent and the rules stand. The state carries names, categories, dates, amounts
and item kinds only; a name that may be a private person's is replaced by a placeholder.
