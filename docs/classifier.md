# The classifier layer

Every classification task in Kompas (mail triage, categories, pay later, receipt lines and products, recurring
payments, payment methods, refunds, invoices to fixed costs, payments to orders, sender discovery, wishes, the tone
guard, chat routing, Winkels' store match, payee type, name and label) goes through one provider-neutral layer: `src/integrations/classifier/`. Today the provider is TypeSafe Jev (provider notes:
`docs/typesafe.md`). Replacing it takes one adapter file and one config value; no call site or questions file changes.

## Layout

```
config/classifier.json                    provider, displayName, bands, limits, providers.<id> settings
src/integrations/classifier/
  index.ts        the one entry point: classify(), classifierReady(), classifierLimits(), classifierName(), re-exports
  types.ts        questions, requests, answers, errors (provider-neutral)
  bands.ts        band(task, confidence) → 'act' | 'ask' | 'ignore'; bandsFor(task)
  batch.ts        buildBatch() (speculative fan-out within the provider's caps), estimateTokens(), questionTokens()
  keys.ts         classifierKey(), saveClassifierKey(), forgetClassifierKey(), normalizeKey(), the refusal
  config.ts       config/classifier.json, typed
  registry.ts     which adapter answers (config `provider`), registerProvider()
  eval/run.ts     runEval() over labelled sets (tests/fixtures/jev/), liveAsk()
  testing.ts      test support: fakeClassifierFetch() plays the active provider's server in neutral terms
  providers/
    types.ts      the ClassifierProvider interface
    index.ts      the shipped adapters (PROVIDERS)
    jev.ts        the TypeSafe Jev adapter: the only code that knows Jev's endpoint, wire format and HTTP errors
    jev.fake.ts   Jev's fake server for tests; fakes.ts lists each adapter's fake
```

## The neutral interface

Questions (`types.ts`); ids are ours and never reach the model, and a `prompt` points at the state by path in
backticks (`` `mail.subject` ``). Prompts and options are written in English.

| Kind | Shape | Answer |
|---|---|---|
| Choice | `{ kind: 'choice', prompt, options: Record<id, OptionSpec> }` | `{ kind, choice, confidence, probabilities }` |
| Score | `{ kind: 'score', prompt, levels: string[] }` (2–10, low → high) | `{ kind, score, level, confidence, probabilities }` |
| Yes/no | `{ kind: 'yesno', prompt, yes?, no? }` (high means yes) | `{ kind, yes, confidence }` |

`OptionSpec` is a description (`string`), a structured one (`{ what, notFor?, examples? }`), facts about the option
(`{ facts: {...} }`, e.g. a purchase's shop, date, total and items), or `null` (the id says it all). `score` is the
expected level and `level` rounds it; `yes` is the probability of yes, which is what code bands; a yes/no
`confidence` is |2·yes − 1|.

The typing follows the question: `classify()` on `{ payment: ChoiceQuestion<'none' | 'invoice'>, bulk: YesNoQuestion }`
returns `{ payment: ChoiceAnswer<'none' | 'invoice'>, bulk: YesNoAnswer }` (`Answers<Q>`, `AnswerFor<Q>`). A record
of mixed questions answers with the union, which the call site narrows.

```ts
const a = await classify(db, { task: 'mailTriage', promptVersion: 'triage@v2', state, questions: TRIAGE_QUESTIONS }, { key, fetch });
if (band('mailTriage', a.payment.confidence) === 'act') …
```

`classify(db, req, opts?)`:
- picks the provider from `config/classifier.json` `provider`, and uses `opts.key` or the stored key;
- sends one request with every question (they run in parallel and independently against the same state);
- retries once on `ClassifierRateLimited`, after the provider's hint (at most 5 s) or 1 s;
- checks each answer against its question (present, of its kind, a Choice one of its options; answers not asked
  for are dropped);
- writes one `llm_calls` row per call, ok or not: `task` (the request's; the names predate the layer and are kept),
  `provider` (the adapter's `logName`, `typesafe` for Jev), `model` (the answering model's id when the reply names
  it, else the one asked for), `prompt_version`, tokens, time, and the error as `<ErrorName>: <message>`;
- throws only the neutral errors: `ClassifierAuthError` (missing, invalid or refused key; a 401 is remembered as
  `mailTriage.keyRefused`, cleared by a new key or a working connection test), `ClassifierRateLimited` (429 and 529,
  after the one retry), `ClassifierUnavailable` (network, timeout, 5xx), `ClassifierInvalidRequest` (422, our bug)
  and `ClassifierBadReply` (not JSON, or answers that do not fit). An adapter bug reaches callers as
  `ClassifierUnavailable`.

`engineFor(db, task)` (`src/integrations/ai/route.ts`) returns `'classifier'` for the tasks in `CLASSIFIER_TASKS`
when `classifierReady(db)` (a key stored and not refused), else `'model'` or `'rules'` as before.

Batching: `buildBatch(items, pathOf, maxTokens?, { shared, maxQuestions })` packs items (each a state and its
questions built from its path) into as few requests as fit the provider's `maxStateTokens` (32k for Jev); questions
are counted in the provider's own wire form. A Choice may hold at most `classifierLimits().maxOptions` options (255
for Jev). Winkels (`storeAi.ts`, `storeQuestions.ts`) asks one request per kind per sync (split only past 200
questions), each under its own task (`storeMatch`, `payeeType`, `storeName`, `storeLabel`); a yes/no question's `yes`
and `no` may be structured (`{ what, examples }`) like a Choice option.

## Bands

`config/classifier.json`:

```json
"bands": { "act": 0.8, "ask": 0.5, "tasks": { "toneGuard": { "act": 0.5 } } }
```

`band(task, confidence)` is `act` from `act`, `ask` from `ask`, else `ignore`, with the task's overrides on top of
the defaults (an override names only the thresholds it changes; `0 ≤ ask ≤ act ≤ 1` or it throws). `task` is the
llm_calls task name. The tone guard blocks from 0.50 on purpose (spec §3 M8), so its override sets `act` to 0.50.
No threshold is written anywhere else: questions files and call sites call `band()` (triage shows `ask` as its
`check`). The eval harness judges a set by its task's bands, or by bands passed in for tuning.

### The ask band in the Inbox

Where an answer would change money, the ask band asks the owner once in the Inbox before anything changes, with two
buttons in the row (the pay-later question's pattern). `src/data/repos/questions.ts` raises a question (an unscheduled
info alert, deduped per key) and keeps a No per pair (`question.no:<pair>`, never asked or acted on again);
`src/services/alerts/answers.ts` `answerQuestion` carries out each kind's answer.

| Task (questions file) | Act (≥ 0.80) | Ask (0.50–0.80) | Inbox kind, English title |
|---|---|---|---|
| `invoiceMatch` (`mail/invoiceQuestions.ts`) | the fixed cost's amount is updated (2 % rule) | ask first | `invoice_match_question` "Does this invoice of € 97 belong to Energy?" |
| `orderMatch` (`mail/matchQuestions.ts`) | the highest yes merges order and payment | the review list (`needs_review`) | — |
| `paymentMethod` (`mail/extractQuestions.ts`) | a different method wins | review, and ask when it decides a known provider's debt | `payment_method_question` "How did you pay at Zalando (€ 89,95)?" (Paid now / Pay later) |
| `refundMatch` (`mail/extractQuestions.ts`) | the refund is settled | ask first | `refund_match_question` "Does this refund of € 30 belong to Zalando on 3 Sep?" |
| `wishMatch` (`services/wishes/wishQuestions.ts`) | the wish is bought | ask about the likeliest wish | `wish_match_question` "Is this payment to Zalando your Sneakers?" |

Winkels' payee type (`payeeType`) is read, not asked, elsewhere: an `iban:` key typed `person` at act is no leak and
no fixed cost (`stores/queries.ts` `personPayeeKeys`). Diagnose counts every task under a label of its own
(`compose.ts` `TASK_ORDER`).

## Limits

`config/classifier.json` `limits`: `maxMailsPerSync` (classifier calls per mail step), `maxMailsListed` (the
all-mail listing), `maxTriageTries`, `maxConsecutiveFailures`, `triageBudgetMs`. `classifierLimits()` returns them
with the provider's `maxOptions` and `maxStateTokens`.

## Adding a provider

1. Write `src/integrations/classifier/providers/<id>.ts` implementing `ClassifierProvider` (`providers/types.ts`):
   `id`, `logName` (llm_calls.provider), `model`, `maxOptions`, `maxStateTokens`, `questionTokens(q)`,
   `classify(key, req, fetch?)` (one attempt; map neutral questions to the wire and the reply back; throw the neutral
   errors, `ClassifierRateLimited` with the retry hint) and `decode(questions, body)` (a reply in its own shape →
   neutral answers; the eval harness uses it for recorded replies).
2. Add it to `PROVIDERS` in `providers/index.ts`, and its test fake to `FAKES` in `providers/fakes.ts`
   (`request`, `reply`, `failure`, `owns`) so the call-site tests run against it too.
3. Put its settings under `providers.<id>` in `config/classifier.json` (endpoint, model, timeout, and `keyName`, the
   keystore name of its key: `llm.key.<keyName>`).
4. Set `"provider": "<id>"` and `"displayName"` (Settings → AI shows it in "Fast sorting (…)"; no new string).

Prompt versions (`*.jev@vN`) are logged per call; bump the ones whose questions a new provider reads differently.
`src/integrations/classifier/__tests__/classify.test.ts` registers a fake second provider and proves that the one
config value swaps it.

## The guard

`src/integrations/classifier/__tests__/boundary.test.ts` scans every `.ts/.tsx/.js/.json` file under `src/` and `app/`
outside `providers/`, tests included, and fails when a file:
- imports the old client path (`src/integrations/typesafe/`, removed), or a provider module: outside the layer
  nothing under `providers/` at all; the layer itself only `providers/index.ts`, `providers/types.ts` and
  `providers/fakes.ts`;
- contains Jev's host, its endpoint name or its yes/no primitive's name (in any case, comments included);
- builds a wire question object (an `instructions` or `criteria` key).

Tests of call sites use `fakeClassifierFetch()` (`classifier/testing.ts`) or `classifierFetch()`
(`src/test-utils/classifierFetch.ts`): they speak neutral questions and answers, and the real adapter still builds
and parses the wire in between. The Jev wire itself is tested in `providers/__tests__/`: `jev.test.ts` (mapping,
errors, retry, logging) and `wireIdentity.test.ts` (the exact request per questions file, captured from the client
before the layer existed).
