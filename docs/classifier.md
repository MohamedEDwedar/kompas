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
  eval/areas.ts   every area's labelled set, its question and its recorded Jev answers (Calibration)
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
| `paymentMethod` (`mail/extractQuestions.ts`) | a different method wins | review, and ask when it decides a known provider's debt | `payment_method_question` "How did you pay at Zalando (€ 89,95)?" (Paid now / Pay later) |
| `refundMatch` (`mail/extractQuestions.ts`) | the refund is settled | ask first | `refund_match_question` "Does this refund of € 30 belong to Zalando on 3 Sep?" |
| `wishMatch` (`services/wishes/wishQuestions.ts`) | the wish is bought | ask about the likeliest wish | `wish_match_question` "Is this payment to Zalando your Sneakers?" |

Winkels' payee type (`payeeType`) is read, not asked, elsewhere: an `iban:` key typed `person` at act is no leak and
no fixed cost (`stores/queries.ts` `personPayeeKeys`). Diagnose counts every task under a label of its own
(`compose.ts` `TASK_ORDER`).

## Calibration

Task 9 (28 Sep 2026) set the bands on live answers. Every area has a hand-labelled set in `tests/fixtures/jev/`
(`<file>.set.json`: invented Dutch/English cases, no real personal data, hard and borderline cases included) and the
answers Jev gave to it (`<file>.answers.json`, the provider's response shape, answers only).
`src/integrations/classifier/eval/areas.ts` pairs each set with the area's own question from its questions file and
says how the call site asks: batched (each case at its path) or one request per item with the item's state at the
root (a mail, a text, a chat question, a receipt line with its receipt).

- `npx tsx tools/jev-eval.ts [--area a,b] [--record] [--wrong]` asks Jev every case (key from `KOMPAS_TYPESAFE_KEY`,
  never written anywhere; llm_calls go to an in-memory test database) and prints per area n, the accuracy per band
  and the act band's accuracy at 0.75 / 0.80 / 0.85 / 0.90; `--record` rewrites the answers files; `--offline`
  reports on the recorded answers without a call. The run is the opt-in jest suite
  `eval/__tests__/jev.live.test.ts` (the app's modules load under jest only).
- Plain `npx jest` judges the recorded answers (`eval/__tests__/run.test.ts`): every area's act band is at least
  90 % right, on at least 10 answers, at its task's bands.
- Rule: an area whose act band is under 90 % at 0.80 gets the lowest candidate act threshold that reaches 90 % on
  at least 10 answers, as a per-task override in `config/classifier.json` (never in code). Thresholds are not
  lowered.
- Re-run `tools/jev-eval.ts --record` after a Jev model update (the answering model is in each answers file and in
  llm_calls.model) and re-apply the rule.

Results, model `jev-1.13.0`, 247 live calls. Accuracy is right / n; a yes/no is right in the act and ask bands when
the case's answer is yes, in the ignore band when it is no.

| Area (task) | n | act | ask | ignore | act at 0.75 / 0.80 / 0.85 / 0.90 | act threshold |
|---|---|---|---|---|---|---|
| Mail triage, `payment` (`mailTriage`) | 36 | 33 · 100 % | 3 · 100 % | 0 | 100 / 100 / 100 / 100 % | 0.80 |
| Categorise (`categorise`) | 42 | 38 · 100 % | 4 · 50 % | 0 | 100 / 100 / 100 / 100 % | 0.80 |
| Recurring kind (`recurringKind`) | 37 | 35 · 100 % | 2 · 50 % | 0 | 100 / 100 / 100 / 100 % | 0.80 |
| Receipt product (`receiptProduct`) | 36 | 31 · 97 % | 3 · 67 % | 2 · 0 % | 97 / 97 / 97 / 97 % | 0.80 |
| Payment method (`paymentMethod`) | 34 | 33 · 100 % | 1 · 100 % | 0 | 100 / 100 / 100 / 100 % | 0.80 |
| Refund (`refundMatch`) | 32 | 27 · 100 % | 3 · 100 % | 2 · 50 % | 100 / 100 / 100 / 100 % | 0.80 |
| Invoice (`invoiceMatch`) | 32 | 24 · 96 % | 6 · 83 % | 2 · 0 % | 96 / 96 / 96 / 100 % | 0.80 |
| Wish (`wishMatch`) | 32 | 16 · 100 % | 1 · 0 % | 15 · 100 % | 100 / 100 / 100 / 100 % | 0.80 |
| Sender, transactional (`senderDiscovery`) | 30 | 15 · 100 % | 1 · 100 % | 14 · 100 % | 100 / 100 / 100 / 100 % | 0.80 |
| Tone guard, advice (`toneGuard`) | 34 | 17 · 100 % (at 0.50) | 0 | 17 · 100 % | 100 / 100 / 100 / 100 % | 0.50 (spec §3 M8) |
| Chat routing, intent (`chatRouting`) | 36 | 35 · 100 % | 1 · 100 % | 0 | 100 / 100 / 100 / 100 % | 0.80 |
| Store match (`storeMatch`) | 29 | 16 · 100 % | 0 | 13 · 100 % | 100 / 100 / 100 / 100 % | 0.80 |
| Payee type (`payeeType`) | 32 | 28 · 100 % | 0 | 4 · 100 % | 100 / 100 / 100 / 100 % | 0.80 |

The bands are those before the change (0.80 / 0.50; the tone guard's act 0.50). Order match: two "no" pairs answered
yes with high confidence — a Thuisbezorgd order paid by iDEAL four days later (another order), and a Klarna
"Termijn 1 van 3" debit of an order's full total — so its act band at 0.80 was 14 of 16. The recorded run puts the
second at 0.84 (0.85 would reach 13 of 14); a trial run the same day put it at 0.86 (0.85: 13 of 15, 87 %), so the
override is 0.90, the lowest candidate that holds on both runs. No ask band had enough answers (at most 6) to say it
is almost always right, so no area is a candidate for a lower act threshold yet.

### Calibration: listWord and equivalence

The shopping list's two questions (`services/shopping/shoppingQuestions.ts`) have sets, are registered in
`eval/areas.ts`, and were recorded live on 4 Oct 2026 (jev-1.13.0) on the phone, through `recordArea` with the app's
stored key (the key never left the phone).

| Area | Set | Tests | Asked as |
|---|---|---|---|
| `l1` (`listWord`) | `l1-list-word.set.json`, 36 cases | which of the owner's own products a typed Dutch word means: spoken shortenings and typos ("halfvol", "pinda kaas", "wc papier", "eiren"), the question's own traps (melk / melkchocolade, kaas / kaasschaaf, pasta / pastasaus) and `none` | one request per word, as `addItem.ts` asks (`single`) |
| `e1` (`productEquivalence`) | `e1-equivalence.set.json`, 47 cases | wanted vs found product: size traps (1 l / 1,5 l, 6 / 10 eggs), multipacks ("3-pack", "4 x 90 g"), brand vs house brand, zero / light / flavour variants (a different product), bio (the same kind), different kinds | batched, as `equivalence.ts` asks |

| Area | act | ask | ignore | act ≥ 0.80 | ≥ 0.85 | ≥ 0.90 |
|---|---|---|---|---|---|---|
| l1 (act 0.80) | 21 · 100 % | 6 · 83 % | 9 · 78 % | 21 · 100 % | 20 · 100 % | 20 · 100 % |
| e1 (act 0.90) | 18 · 94 % | 15 · 27 % | 14 · 100 % | 24 · 88 % | 22 · 91 % | 18 · 94 % |

Thresholds: `listWord` keeps the default 0.80 (100 % right in the act band). `productEquivalence` acts at **0.90**
(`config/classifier.json` `bands.tasks.productEquivalence`): at 0.80 Jev counted diet and flavour variants as the
same product (Cola / Cola Zero, water / Spa Citron, appelsap / light), 88 %; at 0.90 it is 94 %. Below the act band a
found product is shown as an alternative, never counted, so the cost of the higher threshold is more "alternative?"
rows, not wrong totals.

**Asking about the product alone, not its size** (Clarity C11, ruling S-52: looked at, not built). Kompas compares sizes itself, so the question could leave them out. The
recorded answers are to today's question; what another one would get, only a new recording can say. What they do say: of the 15 answers
that ended as "perhaps", ten are the right product in another size (8) or of a size nobody gave (2: c27, c28); of the eight, c12 and c20 are
packs Kompas does not compare anyway. One is the right product under another brand (c16) and four are another product (c32, c33, c40, c44). So the size is behind most
doubts, but the set has no variant in another size ("Appelsap light 1,5 l"), the one case the change could get wrong. On 3 000 made-up lists it brings nothing: a
shop named on 318 instead of 320, 22 of them really dearer instead of 24; "cheaper at two shops" on 167 instead of 168. It would ask
every kept pair once more. The owner's "This is it" and "Not this" do what it was meant for.

Recording runs through `recordArea(area, classify)` (`eval/record.ts`): it asks every case the way the call site asks and
returns the answers in the provider's response shape, never touching a key. `tools/jev-eval.ts --record` and the app
(with its stored key) both use it.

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
