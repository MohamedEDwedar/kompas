# Clarity C9: AI on every input Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every input (bank, statement import, shop app, mail, scan, manual) goes through the same seven steps (read, name the shop, name the product, categorise, place, link, check); every correction is learned and applied to later inputs; the Inbox gets three AI messages (weekly look-ahead, payday summary, savings hints) that work without an AI key; the Assistant can act only after the owner confirms, through existing repo functions; and each AI feature states what stays on the phone and what is sent.

**Architecture:** Today the steps exist but are spread over `postProcessNew` (`src/services/sync/postProcess.ts`), `runReceiptPipeline` (scan), `syncReceipts` (shop apps), the mail step (`src/integrations/mail/sync.ts`) and the Sheet/Cash write. C9 adds a small runner, `src/pipeline/`, with a fixed step order and one step function per name, wraps the existing functions as those steps (no rewrite of the classifiers), and makes every source call the runner on the ids it just stored. The three messages are new alert kinds produced by the existing pure rules engine (`src/services/alerts/rules.ts`) from facts built in `src/services/messages/`; the fixed-sentence text is the default and AI prose is added later by a step that never blocks the sync (the `narrateClosedCycle` pattern). The Assistant keeps its tool loop and confirm dialog (`src/integrations/llm/chat.ts`) and gains six write tools, each a thin call to a repo function.

**Tech Stack:** Expo SDK 57, React Native 0.86, drizzle + expo-sqlite (better-sqlite3 in Jest), zod, the model layer (`src/integrations/model`), the classifier layer (`src/integrations/classifier`), TanStack Query, Jest, Playwright visual suite.

**Spec:** `docs/superpowers/specs/2026-10-05-clarity-design.md` section 8 (AI on every input, AI messages, Assistant, Privacy) and sections 3 (Inputs) and 9 (the check step feeds C10). Auto-record spec: `C:\Work\kompas-wt\auto\docs\superpowers\specs\2026-10-04-auto-record-design.md` (no confirm step; every input recorded at once; a receipt problem is a quiet note).

## Map of what exists (read at plan time, main plus the spec)

| Step | Where it lives today | What C9 does |
|---|---|---|
| 1 read | per source: `integrations/bank/syncBank`, `integrations/import`, `integrations/receipts/providers/*` via `services/sync/syncReceipts.ts`, `integrations/mail/sync.ts`, `integrations/receipts/vision.ts` + `services/receipts/ReceiptPipeline.ts`, `data/repos/cashLog.ts` | stays source specific; each reports its stored ids to the runner |
| 2 name the shop | `postProcess.ts` block (1) (`merchantKey`, `displayName`, `recordVariants`), `services/stores/identity.ts` (`linkAlias`), `services/stores/storeAi.ts` (`refineStores`) | `name-shop` step; the AI half (`refineStores`) stays after the runner for bank batches, runs inside it for the others |
| 3 name the product | `integrations/receipts/classify.ts` (`classifyPending`, `classifyItems`), `integrations/receipts/productNames.ts` (`translateProducts`) | `name-product` step |
| 4 categorise | `postProcess.ts` blocks (2) rules and (3) `categoriseMerchants`; receipt lines in `classify.ts`; manual: the owner picks (`useAddCash`) | `categorise` step; manual entries join it |
| 5 place | `services/sync/steps/detectRecurring.ts`, `data/repos/liabilities.ts` (`updateLiabilitiesFromInstalments`), mail tasks (`services/alerts/tasks.ts`) | `place` step |
| 6 link | `services/sync/steps/rematchReceipts.ts`, `matchWishes.ts`, `integrations/mail/match.ts` (`rematchPurchases`), `match/receipt.ts`, `sharing/settle.ts` | `link` step; adds cash entry to card debit |
| 7 check | receipt `linesMatchTotal` note, `match/receiptValidate.ts` | `check` step with a registry (double charge, sum mismatch); the price-rise alert is an alert rule in C10 because it needs the debit linked to its fixed cost |
| learning | `data/repos/rules.ts` (`changeCategory`, `upsertRule`, `recordCorrection`), `classify.ts` (`correctItem`), `services/stores/manual.ts` (`renameStore`, `mergeStores`, `splitKeys`), `data/repos/questions.ts` (`rememberNo`) | `learn()` facade and an audit test per correction kind |

## Rulings

- Ruling: **the runner wraps, it does not rewrite** — the seven steps call the existing functions (`categoriseMerchants`, `classifyPending`, `rematchReceipts`, …) unchanged. `postProcessNew` keeps its signature and result so `SyncOrchestrator` and its tests are untouched. Cost if wrong: one adapter function (`legacyResult`).
- Ruling: **`read` is the source's own step** — the runner records it as `ok` with the batch's id counts; it never reads. A source that cannot read (offline, logged out) simply passes an empty batch. Cost if wrong: none; the step list is the same seven.
- Ruling: **a typed entry is a cash entry until a card debit claims it** — "lunch 14,50" is stored in `cash_log` (it counts as spend at once, as today), categorised by the pipeline, and when exactly one bank debit of the same amount books within four days and exactly one such entry exists, the entry is linked to it and stops counting separately (the debit is the record; it inherits the entry's category when nobody categorised it). Cost if wrong: a missed link leaves a double count the owner can delete; a wrong link is undone by deleting the cash entry's link in the cash row.
- Ruling: **the messages use the rules engine, not a new scheduler** — `look_ahead`, `payday_summary` and `savings_hint` are `AlertKind`s whose drafts come from pure rules over new `AlertContext` fields. Dedupe, quiet hours, the Inbox and notifications come free. `weekly_review` stops being raised; stored rows stay readable. Cost if wrong: three rule functions.
- Ruling: **fixed sentences first, AI prose second** — the Inbox text is built from the payload's facts with fixed sentences in EN, NL, AR; AI prose is stored in the payload by a later step (`prose_<lang>`, one first sentence, like `narration_<lang>`) only after `validateNumbers` and the tone guard accept it. Without a key nothing is asked. Cost if wrong: the prose step.
- Ruling: **the Assistant never moves money and has no write tool for a transfer** — a test lists the write tools and fails on a name containing pay, transfer, settle or send. Every write waits for the owner's confirm dialog (`ChatEvent` `confirm`). Cost if wrong: one test.
- Ruling: **C4 and C6 readers are consumed through one adapter** — the look-ahead needs the due list (C6) and the Agenda (C4). Their readers are named by those plans; `src/services/messages/sources.ts` is the only file that calls them, with today's code (`listTasks`, the `get_upcoming` logic) as the default. Preflight P3 pins the names. Cost if wrong: one file.

## Global Constraints

- "One rule: every input is recorded at once, with no confirm step. What could not be placed shows as a short list ('Not linked yet', 'No category yet') in Settings → Sources and in Money, never as a gate."
- "Without an AI key, the look-ahead and the payday summary are built from the engine's numbers with fixed sentences, and hints come only from price data."
- "At most one [savings hint] a week"; "Weekly look-ahead, Monday 8:00"; "Payday summary, the day the salary books".
- "It can act after the owner confirms: recategorise, rename a shop, split, make a rule, add an Agenda item, save a wish; it never acts silently and never moves money."
- "The Assistant's actions run through the same repo functions as the screens (authorization is the phone owner; no new write paths)."
- "Settings → Assistant states, per feature, what stays on the phone and what is sent to the AI provider (only the minimal fields, no mail bodies or raw receipt text unless that feature needs them, as today). It is shown again on first use of each feature."
- Never log tokens, keys, cookies, header values, receipt raw text or mail bodies; never put a mail body, raw receipt text, an IBAN or a name that `maySendName` withholds into a prompt or an alert payload.
- Payloads of alerts are flat (`string | number | boolean | null`); lists travel as a JSON string field.
- One name per idea; three languages always (EN source, NL, AR at the anchors); no hex outside `theme/`; no inline user-facing text; never hand-edit `theme/`, `i18n/`, `design/`.
- Providers and adapters (AGENTS section 6): feature code talks to `src/integrations/model` and `src/integrations/classifier` only; the pipeline imports no vendor.
- Performance (AGENTS section 7): nothing in this plan runs an AI call on the start path or awaits one on a tap that does not ask for it; the runner's steps keep the sync steady state at or under 20 ms (`hooks.perf.test.ts`); look-ahead facts are built only on Mondays, summary facts only on a payday, hints at most once a week.
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **No key, no network, a refused answer.** Every message and every categorise path must still produce its fixed text or leave the row filed by default; nothing blocks a sync (Tasks 2, 4, 8, 11).
2. **A correction must beat the AI next time.** A manual category, shop name, product or place beats a later model answer for the same input; a declined Assistant confirm changes nothing (Tasks 7, 12).
3. **Amounts in prose that the model invented.** Prose with an amount not in the facts is dropped, and "no judgement" wording is dropped by the tone guard (Task 11).
4. **A second cash entry or two equal debits.** The cash-to-debit link never guesses between candidates (Task 5).
5. **Privacy drift.** A new model or classifier task without a privacy statement fails a test (Task 14).

---

## Preflight

- [ ] **P1: Baseline.** `git status` clean; `npx tsc --noEmit`, `npm test -- --ci`, `node tools/design-sync/check-drift.mjs` all green. Record any pre-existing red.
- [ ] **P2: Confirm what the plan relies on.** `grep -n "export async function postProcessNew" src/services/sync/postProcess.ts`; `grep -n "narrateClosedCycle" -r src | head -3`; `grep -n "weekly_review" src/services/alerts/rules.ts`; `grep -n "defineTool" src/integrations/llm/tools/write.ts`. If C0 to C7 renamed any, use the new name in the tasks below.
- [ ] **P3: Pin the C4 and C6 readers.** C4's plan names `agendaTasks(db, from)` and C6's plan names the pure `dueList(i: DueInput)`; confirm what landed: `grep -rn "export.*[Dd]ue\w*(" src/data/repos src/services | head`; `grep -rn "export.*[Aa]genda\w*(" src/data/repos src/services | head`. Note their names at the top of `src/services/messages/sources.ts` in Task 8; if none exist yet, the default implementation in Task 8 stands.

---

### Task 1: The pipeline runner

**Files:**
- Create: `src/pipeline/types.ts`, `src/pipeline/run.ts`, `src/pipeline/index.ts`
- Test: `src/pipeline/__tests__/run.test.ts`

**Interfaces:**
- Consumes: `Db` from `src/data/db`; `log` from `src/lib/log`.
- Produces:
  - `type InputSource = 'bank' | 'import' | 'shop' | 'mail' | 'scan' | 'manual'`; `SOURCES: readonly InputSource[]`
  - `STEP_ORDER = ['read','name-shop','name-product','categorise','place','link','check'] as const`; `type StepName`
  - `interface PipelineBatch { source: InputSource; transactionIds: number[]; receiptIds: number[]; cashIds: number[] }`; `emptyBatch(source: InputSource, over?: Partial<PipelineBatch>): PipelineBatch`
  - `interface PipelineCtx { now: Date; fetchImpl?: typeof fetch; fullRematch?: boolean; onStep?: (name: StepName) => void }`
  - `type StepResult = { counts?: Record<string, number>; skipped?: string } | void`; `type Step = (db: Db, batch: PipelineBatch, ctx: PipelineCtx) => Promise<StepResult>`; `type Steps = Partial<Record<Exclude<StepName, 'read'>, Step>>`
  - `interface StepReport { name: StepName; status: 'ok' | 'skipped' | 'error'; counts: Record<string, number>; reason?: string }`; `interface PipelineReport { source: InputSource; steps: StepReport[] }`
  - `runPipeline(db: Db, batch: PipelineBatch, ctx: PipelineCtx, steps?: Steps): Promise<PipelineReport>` — `steps` defaults to `defaultSteps` (set up in Tasks 2 to 6; until then an empty object, so the default is `{}`).

- [ ] **Step 1: Write the failing test**

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { emptyBatch, runPipeline, SOURCES, STEP_ORDER, type Steps } from '..';

const ctx = { now: new Date('2026-10-05T10:00:00Z') };
const recorder = (seen: string[]): Steps => Object.fromEntries(STEP_ORDER.filter((n) => n !== 'read').map((n) => [n, async () => { seen.push(n); return { counts: { ran: 1 } }; }]));

test('every source reports the same seven steps in the same order', async () => {
  const { db } = makeTestDb();
  for (const source of SOURCES) {
    const seen: string[] = [];
    const r = await runPipeline(db, emptyBatch(source, { transactionIds: [1] }), ctx, recorder(seen));
    expect(r.source).toBe(source);
    expect(r.steps.map((s) => s.name)).toEqual([...STEP_ORDER]);
    expect(seen).toEqual(['name-shop', 'name-product', 'categorise', 'place', 'link', 'check']);
    expect(r.steps[0]).toMatchObject({ name: 'read', status: 'ok', counts: { transactions: 1, receipts: 0, cash: 0 } });
  }
});

test('a step that throws is reported as an error and the next one still runs', async () => {
  const { db } = makeTestDb();
  const seen: string[] = [];
  const steps = { ...recorder(seen), categorise: async () => { throw new Error('boom'); } };
  const r = await runPipeline(db, emptyBatch('bank'), ctx, steps);
  expect(r.steps.find((s) => s.name === 'categorise')).toMatchObject({ status: 'error', reason: 'Error' }); // the class name only, never the message
  expect(seen).toEqual(['name-shop', 'name-product', 'place', 'link', 'check']);
});

test('a missing step is skipped, a step can skip itself with a reason, and onStep hears each step', async () => {
  const { db } = makeTestDb();
  const heard: string[] = [];
  const steps: Steps = { categorise: async () => ({ skipped: 'not-configured' }) };
  const r = await runPipeline(db, emptyBatch('manual', { cashIds: [3] }), { ...ctx, onStep: (n) => heard.push(n) }, steps);
  expect(r.steps.find((s) => s.name === 'categorise')).toMatchObject({ status: 'skipped', reason: 'not-configured' });
  expect(r.steps.find((s) => s.name === 'link')).toMatchObject({ status: 'skipped', reason: 'no-step' });
  expect(heard).toEqual(['name-shop', 'name-product', 'categorise', 'place', 'link', 'check']);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/pipeline/__tests__/run.test.ts`
Expected: FAIL with "Cannot find module '..'".

- [ ] **Step 3: Implement**

`src/pipeline/types.ts`:

```ts
import type { Db } from '@/data/db';

export type InputSource = 'bank' | 'import' | 'shop' | 'mail' | 'scan' | 'manual';
export const SOURCES: readonly InputSource[] = ['bank', 'import', 'shop', 'mail', 'scan', 'manual'];
export const STEP_ORDER = ['read', 'name-shop', 'name-product', 'categorise', 'place', 'link', 'check'] as const;
export type StepName = (typeof STEP_ORDER)[number];

/** What one source just stored: the runner works on exactly these rows (plus, for transactions, those an earlier run left open). */
export interface PipelineBatch { source: InputSource; transactionIds: number[]; receiptIds: number[]; cashIds: number[] }
export const emptyBatch = (source: InputSource, over: Partial<PipelineBatch> = {}): PipelineBatch => ({ source, transactionIds: [], receiptIds: [], cashIds: [], ...over });

export interface PipelineCtx { now: Date; fetchImpl?: typeof fetch; fullRematch?: boolean; onStep?: (name: StepName) => void }
export type StepResult = { counts?: Record<string, number>; skipped?: string } | void;
export type Step = (db: Db, batch: PipelineBatch, ctx: PipelineCtx) => Promise<StepResult>;
export type Steps = Partial<Record<Exclude<StepName, 'read'>, Step>>;
export interface StepReport { name: StepName; status: 'ok' | 'skipped' | 'error'; counts: Record<string, number>; reason?: string }
export interface PipelineReport { source: InputSource; steps: StepReport[] }
```

`src/pipeline/run.ts`:

```ts
import type { Db } from '@/data/db';
import { log } from '@/lib/log';
import { STEP_ORDER, type PipelineBatch, type PipelineCtx, type PipelineReport, type StepReport, type Steps } from './types';

/** The steps in their fixed order; each is isolated like the sync's: one failing never stops the next, and the report names the class of the error only. */
export async function runPipeline(db: Db, batch: PipelineBatch, ctx: PipelineCtx, steps: Steps = defaultSteps): Promise<PipelineReport> {
  const out: StepReport[] = [{ name: 'read', status: 'ok', counts: { transactions: batch.transactionIds.length, receipts: batch.receiptIds.length, cash: batch.cashIds.length } }];
  for (const name of STEP_ORDER) {
    if (name === 'read') continue;
    const step = steps[name];
    if (!step) { out.push({ name, status: 'skipped', counts: {}, reason: 'no-step' }); continue; }
    ctx.onStep?.(name);
    try {
      const r = await step(db, batch, ctx);
      out.push(r && r.skipped ? { name, status: 'skipped', counts: r.counts ?? {}, reason: r.skipped } : { name, status: 'ok', counts: (r && r.counts) || {} });
    } catch (e) {
      log.error(`pipeline.${name} failed`, { source: batch.source, error: e instanceof Error ? e.name : 'error' });
      out.push({ name, status: 'error', counts: {}, reason: e instanceof Error ? e.name : 'error' });
    }
  }
  return { source: batch.source, steps: out };
}

/** Filled in by src/pipeline/steps (Tasks 2 to 6); the runner itself knows no step. */
export const defaultSteps: Steps = {};
```

`src/pipeline/index.ts`:

```ts
export * from './types';
export { runPipeline, defaultSteps } from './run';
```

- [ ] **Step 4: Run the test**

Run: `npx jest src/pipeline/__tests__/run.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Commit**

```bash
git add src/pipeline
git commit -m "Pipeline: one runner with seven named steps for every input source" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: The transaction steps (bank and statement import)

**Files:**
- Create: `src/pipeline/steps/transactions.ts`, `src/pipeline/steps/index.ts`
- Modify: `src/pipeline/run.ts` (`defaultSteps` is assigned from `steps/index.ts`), `src/services/sync/postProcess.ts` (`postProcessNew` delegates)
- Test: `src/pipeline/__tests__/transactions.test.ts`; the existing `src/services/sync/__tests__/*` suites must pass unchanged

**Interfaces:**
- Consumes: Task 1 types; the functions `postProcessNew` calls today: `getRules`, `fileByDefault`, `filedByDefault`, `listUnfinished`, `recordVariants`, `categoriseMerchants`, `detectRecurringCandidates`, `rematchReceipts`, `matchWishes`, `rematchPurchases`, `classifyPending`, `checkListsFromReceipts`, `updateLiabilitiesFromInstalments`.
- Produces:
  - `idsOf(db: Db, b: PipelineBatch): Promise<number[]>` — the batch's transaction ids plus those `listUnfinished` returns, de-duplicated (the old `ids`).
  - `nameShopTx`, `categoriseTx`, `placeTx`, `linkTx` : `Step` — the four transaction steps; their `counts` keys are `ruled`, `llm`, `review` (categorise), `candidates`, `liabilitiesCreated`, `liabilityPayments` (place), `receiptsLinked`, `wishesBought`, `purchasesMatched`, `listsChecked` (link); categorise's `skipped` is `'not-configured' | 'network'` when the classifier said so.
  - `legacyResult(report: PipelineReport): ReturnType<typeof postProcessNew> extends Promise<infer R> ? R : never` — the old return shape.
  - `postProcessNew(db, newIds, opts)` — same signature and result as today.

- [ ] **Step 1: Write the failing test**

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { transactions } from '@/data/schema';
import { emptyBatch, runPipeline } from '..';
import { postProcessNew } from '@/services/sync/postProcess';

async function bankRow(db: ReturnType<typeof makeTestDb>['db'], over: Record<string, unknown> = {}) {
  await seedTaxonomy(db); await seedTestRules(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000000001', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [{ accountId, bookingDate: '2026-10-03', amountCents: -1250, currency: 'EUR', counterpartyName: 'Albert Heijn 1234', descriptionRaw: 'BEA Albert Heijn 1234 Amsterdam', merchantKey: '', displayName: '', source: 'camt', dedupeHash: 'x1', needsReview: 0, createdAt: 't', ...over }]);
  return inserted[0];
}

test('a bank row is named, then filed by its merchant rule, through the runner', async () => {
  const { db } = makeTestDb();
  const id = await bankRow(db);
  const r = await runPipeline(db, emptyBatch('bank', { transactionIds: [id] }), { now: new Date('2026-10-05T10:00:00Z') });
  expect(r.steps.map((s) => s.name)).toEqual(['read', 'name-shop', 'name-product', 'categorise', 'place', 'link', 'check']);
  const row = (await db.select().from(transactions).where(eq(transactions.id, id)))[0];
  expect(row.merchantKey).not.toBe('');
  expect(row.categoryId).not.toBeNull();
  expect(r.steps.find((s) => s.name === 'categorise')!.counts.ruled).toBe(1);
});

test('postProcessNew keeps its signature and result and no key means filed by default, not stuck', async () => {
  const { db } = makeTestDb();
  const id = await bankRow(db, { counterpartyName: 'Unknown Shop BV', descriptionRaw: 'BEA Unknown Shop BV', dedupeHash: 'x2' });
  const out = await postProcessNew(db, [id]);
  expect(out).toMatchObject({ ruled: 0, llm: 0, skippedLlm: 'not-configured', candidates: 0, receiptsLinked: 0, liabilities: { created: 0, payments: 0 } });
  expect((await db.select().from(transactions).where(eq(transactions.id, id)))[0].categoryId).not.toBeNull(); // filed by default under Overig
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/pipeline/__tests__/transactions.test.ts`
Expected: FAIL (`runPipeline` runs no step: `merchantKey` is still `''`).

- [ ] **Step 3: Move the code, do not rewrite it**

Create `src/pipeline/steps/transactions.ts` with the imports `postProcess.ts` has today for these blocks. The four steps are the existing blocks of `postProcessNew`, moved verbatim and split at its own numbered comments; only the names of the shared locals change:

```ts
import type { Step, PipelineBatch, PipelineReport } from '../types';
import type { Db } from '@/data/db';
// ...the imports postProcess.ts used for these blocks, unchanged...

/** The batch's rows plus any an earlier run left open (the AI was unreachable, the app died after the insert, a reset reopened the shops). */
export async function idsOf(db: Db, b: PipelineBatch): Promise<number[]> {
  return [...new Set([...b.transactionIds, ...(await listUnfinished(db))])];
}

/** Step 2 name the shop: the old "(1) identity" block and the reopening of rows filed by default before it. */
export const nameShopTx: Step = async (db, b) => {
  const ids = await idsOf(db, b);
  if (!ids.length) return { counts: { ruled: 0 } };
  // moved verbatim from postProcessNew: `ownIbans`, `catId`, the `rows` select with `or(isNull(categoryId), filedByDefault)`, the `refiled` reset,
  // the `named` set, the `ident`/`spellings`/`fixedIds`/`open` loop, the `UPDATE transactions ... FROM json_each` statement, `recordVariants`,
  // and the `fixedIds` writes (transfer:own and atm by fixed rule)
  return { counts: { ruled: /* the old out.ruled from the fixed-rule rows */ 0 } };
};
```

Make that move exact: the block text is the code between the comment `// (1) identity, plus the two categories no rule or model needs to decide` and the line before `// (2) merchant rules`, together with the lines above it that compute `ids`, `ownIbans`, `catId`, `rows` and `refiled`. `ruled` for fixed-rule rows is returned as `counts.ruled`. Then:

- `categoriseTx` = the blocks `// (2) merchant rules` and `// (3) the LLM, per distinct merchant`. It recomputes its input as the rows of `idsOf` with `category_id is null` (`select id, merchant_key from transactions where id in … and category_id is null`), which is exactly the old `open` list minus the rows nameShop filed by fixed rule. It returns `{ counts: { ruled, llm, review }, skipped: out.skippedLlm ?? undefined }` where `skipped` is `'not-configured' | 'network'` copied from `categoriseMerchants`'s `r.skipped`; the `fileByDefault` call for `'not-configured'` stays inside it.
- `placeTx` = block `// (4) recurring detection` (`detectRecurringCandidates`) and the final `updateLiabilitiesFromInstalments` block; counts `candidates`, `liabilitiesCreated`, `liabilityPayments`.
- `linkTx` = `rematchReceipts`, `matchWishes`, `rematchPurchases`, and the `classifyPending` plus `checkListsFromReceipts` block; counts `receiptsLinked`, `wishesBought`, `purchasesMatched`, `listsChecked`. (`classifyPending` stays here until Task 3 moves it to `name-product`; Task 3 step 3 removes it from `linkTx`.)
- Each moved block keeps its own `try/catch` and `log.error` exactly as today, so a failing sub-block still never blocks the rest.

`legacyResult` and the new `postProcessNew`:

```ts
export function legacyResult(r: PipelineReport) {
  const c = (name: string, key: string) => r.steps.find((s) => s.name === name)?.counts[key] ?? 0;
  const cat = r.steps.find((s) => s.name === 'categorise');
  return {
    ruled: c('name-shop', 'ruled') + c('categorise', 'ruled'), llm: c('categorise', 'llm'), review: c('categorise', 'review'),
    skippedLlm: cat?.status === 'skipped' ? (cat.reason as string) : null,
    candidates: c('place', 'candidates'), receiptsLinked: c('link', 'receiptsLinked'), wishesBought: c('link', 'wishesBought'),
    purchasesMatched: c('link', 'purchasesMatched'), listsChecked: c('link', 'listsChecked'),
    liabilities: { created: c('place', 'liabilitiesCreated'), payments: c('place', 'liabilityPayments') },
  };
}
```

In `src/services/sync/postProcess.ts` replace the body of `postProcessNew` by:

```ts
export async function postProcessNew(db: Db, newIds: number[], opts: { fetchImpl?: typeof fetch; fullRematch?: boolean } = {}) {
  const report = await runPipeline(db, emptyBatch('bank', { transactionIds: newIds }), { now: getClock()(), fetchImpl: opts.fetchImpl, fullRematch: opts.fullRematch });
  return legacyResult(report);
}
```

(keep its long header comment, updated: "the seven steps live in src/pipeline"). `steps/index.ts`: `export const transactionSteps: Steps = { 'name-shop': nameShopTx, categorise: categoriseTx, place: placeTx, link: linkTx };` and in `run.ts` replace `export const defaultSteps: Steps = {};` with `import { transactionSteps } from './steps'; export const defaultSteps: Steps = { ...transactionSteps };` (Tasks 3 to 6 merge their steps into this object). The old return type annotation of `postProcessNew` is dropped (inferred from `legacyResult`).

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/pipeline src/services/sync`
Expected: PASS: the new tests and every existing postProcess, orchestrator and import suite unchanged.
Run: `npx jest --runInBand --testPathIgnorePatterns=/node_modules/ src/hooks/__tests__/hooks.perf.test.ts`
Expected: PASS (sync steady state at or under 20 ms).

- [ ] **Step 5: Commit**

```bash
git add src/pipeline src/services/sync/postProcess.ts
git commit -m "Pipeline: the bank and import steps are the old post-processing blocks behind the runner" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The receipt steps; scan, shop apps and mail use the runner

**Files:**
- Create: `src/pipeline/steps/receipts.ts`
- Modify: `src/pipeline/steps/index.ts`, `src/pipeline/steps/transactions.ts` (remove the `classifyPending` block from `linkTx`), `src/services/receipts/ReceiptPipeline.ts`, `src/services/sync/syncReceipts.ts`, `src/integrations/mail/sync.ts`
- Test: `src/pipeline/__tests__/receipts.test.ts`; existing `src/services/receipts/__tests__`, `src/services/sync/__tests__/syncReceipts*.test.ts`, `src/integrations/mail/__tests__` pass unchanged

**Interfaces:**
- Consumes: `classifyPending(db, opts): Promise<{ receiptIds: number[] }>`, `translateProducts(db, opts): Promise<number>`, `checkListsFromReceipts(db, receiptIds, now): Promise<number>`, `rematchReceipts(db, now, opts): Promise<{ linked: number }>`, `refineStores(db, now, deps): Promise<RefineResult>`.
- Produces: `nameShopRc`, `nameProductRc`, `placeRc`, `linkRc`: `Step`. `nameShopRc` runs `refineStores` for `shop`, `scan`, `mail` and `manual` batches that have a receipt or cash id (the orchestrator runs it for bank batches). `nameProductRc` runs `classifyPending`, then `checkListsFromReceipts` over its receipt ids and the batch's, then `translateProducts`; counts `classified`, `listsChecked`. `linkRc` runs `rematchReceipts` (counts `receiptsLinked`). `defaultSteps` is the merge of `transactionSteps` and `receiptSteps` where a name exists in both: the receipt and transaction versions run one after the other (`both(a, b)`).

- [ ] **Step 1: Write the failing test**

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { insertReceipt } from '@/data/repos/receipts';
import { receipts } from '@/data/schema';
import { emptyBatch, runPipeline } from '..';

test('a shop receipt runs the same steps and is linked to its bank debit', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000000001', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, [{ accountId, bookingDate: '2026-10-03', amountCents: -1250, currency: 'EUR', counterpartyName: 'Albert Heijn', descriptionRaw: 'BEA Albert Heijn', merchantKey: 'name:albert heijn', displayName: 'Albert Heijn', source: 'camt', dedupeHash: 'r1', needsReview: 0, createdAt: 't' }]);
  const { id } = await insertReceipt(db, { source: 'ah', externalId: 'e1', merchant: 'Albert Heijn', store: null, purchasedAt: '2026-10-03', totalCents: 1250, imagePath: null, rawJson: null, status: 'confirmed' }, [{ name: 'Melk', qty: 1, unitPriceCents: 125, lineTotalCents: 125, discountCents: 0 }]);
  const r = await runPipeline(db, emptyBatch('shop', { receiptIds: [id] }), { now: new Date('2026-10-05T10:00:00Z') });
  expect(r.steps.map((s) => s.name)).toEqual(['read', 'name-shop', 'name-product', 'categorise', 'place', 'link', 'check']);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].transactionId).not.toBeNull();
  expect(r.steps.find((s) => s.name === 'link')!.counts.receiptsLinked).toBe(1);
});

test('with no AI key the receipt still lands: the product step skips quietly and the link still runs', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const { id } = await insertReceipt(db, { source: 'photo', merchant: 'Hema', store: null, purchasedAt: '2026-10-03', totalCents: 500, imagePath: null, rawJson: null, status: 'confirmed' }, [{ name: 'Tompouce', qty: 1, unitPriceCents: 500, lineTotalCents: 500, discountCents: 0 }]);
  const r = await runPipeline(db, emptyBatch('scan', { receiptIds: [id] }), { now: new Date('2026-10-05T10:00:00Z') });
  expect(r.steps.every((s) => s.status !== 'error')).toBe(true);
  expect(r.steps.find((s) => s.name === 'link')!.status).toBe('ok');
});
```

(The `ah` source id and `status: 'confirmed'` follow the registry and the auto-record decision; if the registry's id for Albert Heijn differs, use any id from `src/integrations/receipts/registry.ts`.)

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/pipeline/__tests__/receipts.test.ts`
Expected: FAIL (`transactionId` stays null: no receipt step exists).

- [ ] **Step 3: Implement and adopt**

`src/pipeline/steps/receipts.ts`:

```ts
import type { Step } from '../types';
import { classifyPending } from '@/integrations/receipts/classify';
import { translateProducts } from '@/integrations/receipts/productNames';
import { checkListsFromReceipts } from '@/services/shopping/checkOff';
import { rematchReceipts } from '@/services/sync/steps/rematchReceipts';
import { refineStores } from '@/services/stores/storeAi';
import { log } from '@/lib/log';

const hasReceiptWork = (b: { receiptIds: number[]; cashIds: number[] }) => b.receiptIds.length > 0 || b.cashIds.length > 0;

/** Step 2 for receipts: a receipt's spelling is recorded at insert (insertReceipt); Jev's store checks run here for the sources that have no orchestrator behind them. */
export const nameShopRc: Step = async (db, b, ctx) => {
  if (b.source === 'bank' || b.source === 'import' || !hasReceiptWork(b)) return { counts: { stores: 0 } };
  const r = await refineStores(db, ctx.now, { fetch: ctx.fetchImpl });
  return { counts: { stores: r.merged + r.named + r.labelled + r.excluded } };
};

/** Step 3 and the receipt half of step 4: the lines get their product and kind, tick shopping-list items off, and get the owner's-language names. */
export const nameProductRc: Step = async (db, b, ctx) => {
  if (!b.receiptIds.length && b.source !== 'bank' && b.source !== 'import') return { counts: { classified: 0, listsChecked: 0 } };
  const { receiptIds } = await classifyPending(db, { fetchImpl: ctx.fetchImpl });
  const ticked = await checkListsFromReceipts(db, [...new Set([...receiptIds, ...b.receiptIds])], ctx.now);
  await translateProducts(db, { fetchImpl: ctx.fetchImpl }).catch((e) => log.warn('pipeline.translate failed', { error: e instanceof Error ? e.name : 'error' }));
  return { counts: { classified: receiptIds.length, listsChecked: ticked } };
};

/** Step 6: every receipt without a bank row gets another try against the debits around its date. */
export const linkRc: Step = async (db, b, ctx) => ({ counts: { receiptsLinked: (await rematchReceipts(db, ctx.now, { full: ctx.fullRematch })).linked } });
```

(`RefineResult`'s field names are read from `src/services/stores/storeAi.ts` `NOTHING`; use exactly those four counters the orchestrator reads: `merged`, `named`, `labelled`, `excluded`.)

`steps/index.ts`:

```ts
import type { Step, Steps } from '../types';
import { categoriseTx, linkTx, nameShopTx, placeTx } from './transactions';
import { linkRc, nameProductRc, nameShopRc } from './receipts';

const both = (a: Step, b: Step): Step => async (db, batch, ctx) => {
  const x = (await a(db, batch, ctx)) || {}, y = (await b(db, batch, ctx)) || {};
  return { counts: { ...(x.counts ?? {}), ...(y.counts ?? {}) }, skipped: x.skipped ?? y.skipped };
};

export const defaultStepTable: Steps = {
  'name-shop': both(nameShopTx, nameShopRc),
  'name-product': nameProductRc,
  categorise: categoriseTx,
  place: placeTx,
  link: both(linkTx, linkRc),
};
```

`run.ts`: `export const defaultSteps: Steps = defaultStepTable;`. In `transactions.ts` remove the `classifyPending` plus `checkListsFromReceipts` block from `linkTx` (it is `nameProductRc` now) and in `legacyResult` read `listsChecked` from `name-product` (`c('name-product', 'listsChecked')`) instead of `link`. Because `linkTx` ran `rematchReceipts` and `linkRc` also does, drop `rematchReceipts` from `linkTx` (keep `matchWishes` and `rematchPurchases`), and read `receiptsLinked` from the merged `link` counts.

Adopt the runner at the three sources, each replacing its own ad-hoc sequence:
1. `ReceiptPipeline.runReceiptPipeline`: keep reading and `insertReceipt` and the discount-line pre-classification; replace the `classifyItems(...)` call, the `checkListsFromReceipts` call and the matching block under `onStep('linking')` by `await runPipeline(db, emptyBatch('scan', { receiptIds: [receiptId] }), { now, fetchImpl: opts.fetchImpl, onStep: (n) => { if (n === 'name-product' || n === 'categorise') onStep('classifying'); if (n === 'link') onStep('linking'); } })`, then read the receipt's `transactionId` back (`select transaction_id from receipts where id = ?`) for the return value. `ScanStep` stays `'reading' | 'classifying' | 'linking'`.
2. `syncReceipts`: replace the `if (inserted) { classifyPending … rematchReceipts }` block by `if (inserted) await runPipeline(db, emptyBatch('shop', { receiptIds: ids }), { now: opts.now })` where `ids` are the receipt ids inserted this run (collect them: `syncOneSource` returns `ids: number[]` in addition to `inserted`/`skipped`; update its result type and its callers' tests with `ids`).
3. Mail: after `storePurchase`/the receipt insert for an order mail in `readPayments` (`src/integrations/mail/sync.ts`), collect the stored receipt ids and call `runPipeline(db, emptyBatch('mail', { receiptIds }), { now, fetchImpl: opts.triageFetch })` once at the end of `runMailStep` (the existing `rematchPurchases` call there stays for purchases C1 left).

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/pipeline src/services src/integrations/mail src/integrations/receipts`
Expected: PASS: new tests plus every existing receipt, sync and mail suite.

- [ ] **Step 5: Commit**

```bash
git add src/pipeline src/services src/integrations/mail
git commit -m "Pipeline: receipts from scan, shop apps and mail run the same steps" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Manual entries go through the same steps

**Files:**
- Modify: `src/data/schema.ts` (`cashLog` gains `merchantKey`, `categorySource`, `transactionId`); generated migration `src/data/migrations/NNNN_cash_log_pipeline.sql` and `migrations.js`
- Create: `src/pipeline/quickEntry.ts`, `src/pipeline/steps/cash.ts`
- Modify: `src/data/repos/cashLog.ts` (`addCashLog` accepts no category), `src/pipeline/steps/index.ts`, `src/hooks/usePlanWrites.ts` (`useAddCash` calls `recordManualEntry`)
- Test: `src/pipeline/__tests__/quickEntry.test.ts`, `src/pipeline/__tests__/cash.test.ts`

**Interfaces:**
- Consumes: `addCashLog`, `categoryIdByKey`, `getRules`, `categoriseMerchants`, `storeKeyForName(name: string): string` (`src/normalise/merchant.ts`), `fileByDefault`-style default category `CATEGORY_KEY.other`.
- Produces:
  - `parseQuickEntry(text: string): { note: string; amountCents: number } | null` — "lunch 14,50", "14.50 lunch", "lunch €14,50", "lunch 14" (whole euros); `null` without a positive amount or without a note.
  - `recordManualEntry(db: Db, v: { note: string; amountCents: number; categoryKey?: string }, now: Date, ctx?: { fetchImpl?: typeof fetch }): Promise<{ id: number; categoryKey: string }>` — inserts the cash row (category given, else Overig with `categorySource: null`), then `runPipeline(db, emptyBatch('manual', { cashIds: [id] }), …)`.
  - `categoriseCash`: `Step` in `steps/cash.ts` — rows of the batch with `category_source is null`: rule by `storeKeyForName(note)`, else `categoriseMerchants(db, [key])` then the rule again; sets `categoryId`, `categorySource` `'rule'`; leaves Overig when nothing answers (`skipped: 'not-configured'`).
  - `cash_log` columns: `merchant_key text`, `category_source text`, `transaction_id integer` (null: not linked).

- [ ] **Step 1: Write the failing tests**

```ts
// src/pipeline/__tests__/quickEntry.test.ts
import { parseQuickEntry } from '../quickEntry';

test.each([
  ['lunch 14,50', { note: 'lunch', amountCents: 1450 }],
  ['14.50 lunch', { note: 'lunch', amountCents: 1450 }],
  ['coffee with Sam €3,20', { note: 'coffee with Sam', amountCents: 320 }],
  ['taxi 14', { note: 'taxi', amountCents: 1400 }],
  ['  bread   2,5 ', { note: 'bread', amountCents: 250 }],
])('%s', (text, want) => expect(parseQuickEntry(text)).toEqual(want));

test.each(['lunch', '14,50', '', 'lunch 0', 'lunch -3', 'lunch 14,505'])('%j is not an entry', (text) => expect(parseQuickEntry(text)).toBeNull());
```

```ts
// src/pipeline/__tests__/cash.test.ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { cashLog, categories, merchantRules } from '@/data/schema';
import { upsertRule } from '@/data/repos/rules';
import { recordManualEntry } from '../quickEntry';

const keyOf = async (db: ReturnType<typeof makeTestDb>['db'], id: number) =>
  (await db.select({ k: categories.key }).from(cashLog).innerJoin(categories, eq(categories.id, cashLog.categoryId)).where(eq(cashLog.id, id)))[0].k;

test('a typed entry is categorised by a rule the owner made before', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const cat = (await db.select().from(categories).where(eq(categories.key, 'uiteten')))[0].id;
  await upsertRule(db, { merchantKey: 'name:lunch', displayName: 'Lunch', categoryId: cat, confidence: 1, source: 'manual' });
  const r = await recordManualEntry(db, { note: 'lunch', amountCents: 1450 }, new Date('2026-10-05T10:00:00Z'));
  expect(r.categoryKey).toBe('uiteten');
  expect(await keyOf(db, r.id)).toBe('uiteten');
});

test('with no rule and no AI key the entry still counts, filed under Overig', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const r = await recordManualEntry(db, { note: 'mystery', amountCents: 500 }, new Date('2026-10-05T10:00:00Z'));
  expect(r.categoryKey).toBe('overig');
  expect((await db.select().from(cashLog))[0]).toMatchObject({ amountCents: 500, categorySource: null });
});

test('the quick field records a valid line and writes nothing for an invalid one', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const { recordQuickText } = require('../quickEntry');
  expect(await recordQuickText(db, 'lunch', new Date('2026-10-05T10:00:00Z'))).toBeNull();
  expect(await db.select().from(cashLog)).toHaveLength(0);
  expect((await recordQuickText(db, 'lunch 14,50', new Date('2026-10-05T10:00:00Z')))!.id).toBeGreaterThan(0);
  expect((await db.select().from(cashLog))[0]).toMatchObject({ amountCents: 1450, note: 'lunch' });
});

test('a category the owner picked is kept and becomes a rule for next time', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await recordManualEntry(db, { note: 'bakker', amountCents: 450, categoryKey: 'boodschappen' }, new Date('2026-10-05T10:00:00Z'));
  expect((await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, 'name:bakker')))[0].source).toBe('manual');
  const again = await recordManualEntry(db, { note: 'bakker', amountCents: 300 }, new Date('2026-10-06T10:00:00Z'));
  expect(again.categoryKey).toBe('boodschappen');
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx jest src/pipeline/__tests__/quickEntry.test.ts src/pipeline/__tests__/cash.test.ts`
Expected: FAIL (modules do not exist).

- [ ] **Step 3: Implement**

Schema: in `cashLog` add `merchantKey: text('merchant_key'), categorySource: text('category_source'), transactionId: integer('transaction_id'),`. Generate the migration `npx drizzle-kit generate --name cash_log_pipeline`; the SQL is three `ALTER TABLE cash_log ADD COLUMN ...` statements; hand-edit nothing else; add its import and entry to `migrations.js`; `npx jest --clearCache`; verify `npx drizzle-kit generate --name verify_noop` creates no file. Existing rows keep `category_source` null; the categorise step must not re-file them, so the migration's data part sets `UPDATE cash_log SET category_source = 'manual';` (every existing row was picked by the owner or chat). Add that statement after the three `ALTER`s.

`src/pipeline/quickEntry.ts`:

```ts
import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { cashLog, categories } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { upsertRule } from '@/data/repos/rules';
import { addCashLog } from '@/data/repos/cashLog';
import { storeKeyForName } from '@/normalise/merchant';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { emptyBatch, runPipeline } from '.';

// "lunch 14,50": a note and an amount in either order; euros with a comma or a dot and at most two decimals.
const AMOUNT = /(?:€\s*)?(\d{1,6}(?:[.,]\d{1,2})?)(?!\d)/;

export function parseQuickEntry(text: string): { note: string; amountCents: number } | null {
  const t = text.trim().replace(/\s+/g, ' ');
  const m = AMOUNT.exec(t);
  if (!m || /\d[.,]\d{3}/.test(t) || /-\s*\d/.test(t)) return null;
  const cents = Math.round(Number(m[1].replace(',', '.')) * 100);
  const note = (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/€/g, '').replace(/\s+/g, ' ').trim();
  return cents > 0 && note ? { note, amountCents: cents } : null;
}

export async function recordManualEntry(db: Db, v: { note: string; amountCents: number; categoryKey?: string }, now: Date, ctx: { fetchImpl?: typeof fetch } = {}): Promise<{ id: number; categoryKey: string }> {
  const key = storeKeyForName(v.note);
  const picked = v.categoryKey ? await categoryIdByKey(db, v.categoryKey) : null;
  const other = (await categoryIdByKey(db, CATEGORY_KEY.other))!;
  const id = await addCashLog(db, { amountCents: v.amountCents, categoryId: picked ?? other, note: v.note, source: 'manual' }, now);
  await db.update(cashLog).set({ merchantKey: key, categorySource: picked != null ? 'manual' : null }).where(eq(cashLog.id, id));
  if (picked != null) await upsertRule(db, { merchantKey: key, displayName: v.note, categoryId: picked, confidence: 1, source: 'manual' }); // what the owner picks is remembered
  await runPipeline(db, emptyBatch('manual', { cashIds: [id] }), { now, fetchImpl: ctx.fetchImpl });
  const cat = (await db.select({ key: categories.key }).from(cashLog).innerJoin(categories, eq(categories.id, cashLog.categoryId)).where(eq(cashLog.id, id)))[0];
  return { id, categoryKey: cat.key };
}

/** The Cash sheet's quick field: "lunch 14,50" parsed and recorded; null (nothing written) when it is not a note and an amount. */
export async function recordQuickText(db: Db, text: string, now: Date, ctx: { fetchImpl?: typeof fetch } = {}): Promise<{ id: number; categoryKey: string } | null> {
  const p = parseQuickEntry(text);
  return p ? recordManualEntry(db, p, now, ctx) : null;
}
```

`addCashLog`'s `categoryId` stays required, the caller passes Overig for an uncategorised entry.

`src/pipeline/steps/cash.ts`:

```ts
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Step } from '../types';
import { cashLog } from '@/data/schema';
import { getRules } from '@/data/repos/rules';
import { categoriseMerchants } from '@/integrations/llm/tasks/categorise';

/** Categorise for cash entries the owner did not file: the owner's or the AI's rule for the note's key; else the entry stays under Overig (it counts either way). */
export const categoriseCash: Step = async (db, b, ctx) => {
  if (!b.cashIds.length) return { counts: { ruled: 0 } };
  const rows = await db.select({ id: cashLog.id, key: cashLog.merchantKey }).from(cashLog).where(and(inArray(cashLog.id, b.cashIds), isNull(cashLog.categorySource)));
  const keys = [...new Set(rows.flatMap((r) => (r.key ? [r.key] : [])))];
  if (!keys.length) return { counts: { ruled: 0 } };
  let rules = await getRules(db, keys);
  let skipped: string | undefined;
  const unknown = keys.filter((k) => !rules.has(k));
  if (unknown.length) {
    const r = await categoriseMerchants(db, unknown, { fetchImpl: ctx.fetchImpl });
    skipped = r.skipped ?? undefined;
    rules = await getRules(db, keys);
  }
  let ruled = 0;
  for (const row of rows) {
    const rule = row.key ? rules.get(row.key) : undefined;
    if (!rule) continue;
    await db.update(cashLog).set({ categoryId: rule.categoryId, categorySource: rule.source === 'manual' ? 'manual' : 'rule' }).where(eq(cashLog.id, row.id));
    ruled++;
  }
  return { counts: { ruled }, skipped: ruled === rows.length ? undefined : skipped };
};
```

Note on `categoriseMerchants`: it asks the AI about a merchant key; for a typed note the key is `name:<note>`, which the classifier treats as a merchant name (it already handles `name:` keys). It stores an `llm` rule, so the next entry with the same note needs no call. Add `categorise: both(categoriseTx, categoriseCash)` in `steps/index.ts` (import `both` locally; export it from there). `useAddCash` in `usePlanWrites.ts` now calls `recordManualEntry(db, { note: v.note ?? '', amountCents: v.amountCents, categoryKey: v.categoryKey }, new Date())`; the sheet (Task 16) passes no `categoryKey` when the owner typed a quick entry.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/pipeline src/data src/hooks`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pipeline src/data src/hooks/usePlanWrites.ts
git commit -m "Pipeline: a typed cash entry is categorised like any other input and what the owner picks is remembered" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Link a cash entry to its card debit

**Files:**
- Create: `src/pipeline/steps/cashLink.ts`
- Modify: `src/pipeline/steps/index.ts` (the `link` step runs it too), `src/data/repos/engineInputs.ts`, `src/data/repos/cycleBatch.ts`, `src/data/repos/budgets.ts` (every `from cash_log` sum gains `and transaction_id is null`)
- Test: `src/pipeline/__tests__/cashLink.test.ts`

**Interfaces:**
- Consumes: `cashLog.transactionId` (Task 4), `transactions`, `getRules`/`filedByDefault`.
- Produces: `linkCash: Step` — for each unlinked cash entry of the last 4 days in the batch (or, for a transaction batch, each unlinked entry from the last 4 days): the debits of exactly `-amountCents` booked from the entry's day to day plus 4, not claimed by another entry and not a fixed cost; exactly one candidate and exactly one such entry for it links them (`cash_log.transaction_id = tx.id`) and, when the debit is uncategorised or filed by default, gives it the entry's category with `categorySource: 'rule'`. Counts `cashLinked`. Every `cash_log` spend sum ignores a linked entry.

- [ ] **Step 1: Write the failing test**

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { cashLog, categories, transactions } from '@/data/schema';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { recordManualEntry } from '../quickEntry';
import { emptyBatch, runPipeline } from '..';

const cycle = { start: '2026-09-24', end: '2026-10-23', days: 30, elapsed: 12, left: 18, nextPayday: '2026-10-24' };
async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000000001', provider: 'camt', currency: 'EUR' });
  const debit = async (day: string, cents: number, hash: string) => (await insertTransactions(db, [{ accountId, bookingDate: day, amountCents: -cents, currency: 'EUR', counterpartyName: 'Cafe', descriptionRaw: 'BEA Cafe', merchantKey: 'name:cafe', displayName: 'Cafe', source: 'camt', dedupeHash: hash, needsReview: 0, createdAt: 't' }])).inserted[0];
  return { db, debit };
}

test('exactly one debit of the same amount within four days claims the entry; spend counts it once', async () => {
  const { db, debit } = await setup();
  const e = await recordManualEntry(db, { note: 'lunch', amountCents: 1450, categoryKey: 'uiteten' }, new Date('2026-10-02T10:00:00Z'));
  const before = (await loadCycleInputs(db, cycle)).cashCents;
  const tx = await debit('2026-10-03', 1450, 'a1');
  await runPipeline(db, emptyBatch('bank', { transactionIds: [tx] }), { now: new Date('2026-10-05T10:00:00Z') });
  expect((await db.select().from(cashLog).where(eq(cashLog.id, e.id)))[0].transactionId).toBe(tx);
  expect(before).toBe(1450);
  expect((await loadCycleInputs(db, cycle)).cashCents).toBe(0); // the debit is the record now
  const cat = (await db.select({ k: categories.key }).from(transactions).innerJoin(categories, eq(categories.id, transactions.categoryId)).where(eq(transactions.id, tx)))[0].k;
  expect(cat).toBe('uiteten');
});

test('two equal debits or two equal entries are never guessed', async () => {
  const { db, debit } = await setup();
  await recordManualEntry(db, { note: 'lunch', amountCents: 1450, categoryKey: 'uiteten' }, new Date('2026-10-02T10:00:00Z'));
  const a = await debit('2026-10-03', 1450, 'a1'), b = await debit('2026-10-04', 1450, 'a2');
  await runPipeline(db, emptyBatch('bank', { transactionIds: [a, b] }), { now: new Date('2026-10-05T10:00:00Z') });
  expect((await db.select().from(cashLog))[0].transactionId).toBeNull();
  const x = await setup();
  await recordManualEntry(x.db, { note: 'a', amountCents: 700, categoryKey: 'uiteten' }, new Date('2026-10-02T10:00:00Z'));
  await recordManualEntry(x.db, { note: 'b', amountCents: 700, categoryKey: 'koffie' }, new Date('2026-10-02T11:00:00Z'));
  const t = await x.debit('2026-10-03', 700, 'b1');
  await runPipeline(x.db, emptyBatch('bank', { transactionIds: [t] }), { now: new Date('2026-10-05T10:00:00Z') });
  expect((await x.db.select().from(cashLog)).every((r) => r.transactionId == null)).toBe(true);
});

test('an entry older than four days or a debit before it is not linked', async () => {
  const { db, debit } = await setup();
  await recordManualEntry(db, { note: 'lunch', amountCents: 1450, categoryKey: 'uiteten' }, new Date('2026-10-02T10:00:00Z'));
  const early = await debit('2026-09-29', 1450, 'c1'), late = await debit('2026-10-08', 1450, 'c2');
  await runPipeline(db, emptyBatch('bank', { transactionIds: [early, late] }), { now: new Date('2026-10-09T10:00:00Z') });
  expect((await db.select().from(cashLog))[0].transactionId).toBeNull();
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/pipeline/__tests__/cashLink.test.ts`
Expected: FAIL (`transactionId` stays null; `cashCents` stays 1450).

- [ ] **Step 3: Implement**

```ts
// src/pipeline/steps/cashLink.ts
import { and, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import type { Step } from '../types';
import { cashLog, transactions } from '@/data/schema';
import { filedByDefault } from '@/data/repos/transactions';
import { addDays, amsterdamDay } from '@/lib/dates';

const WINDOW_DAYS = 4;

/** A typed entry the card debit later explains: one entry, one debit of the same amount, within four days; anything else is left alone. */
export const linkCash: Step = async (db, _b, ctx) => {
  const today = amsterdamDay(ctx.now);
  const entries = await db.select().from(cashLog).where(and(isNull(cashLog.transactionId), gte(cashLog.spentAt, `${addDays(today, -(WINDOW_DAYS + 1))}`), eq(cashLog.source, 'manual')));
  if (!entries.length) return { counts: { cashLinked: 0 } };
  const claimed = new Set((await db.select({ id: cashLog.transactionId }).from(cashLog).where(sql`${cashLog.transactionId} is not null`)).map((r) => r.id));
  let linked = 0;
  for (const e of entries) {
    const day = amsterdamDay(new Date(e.spentAt));
    if (entries.filter((o) => o.amountCents === e.amountCents && amsterdamDay(new Date(o.spentAt)) >= addDays(day, -WINDOW_DAYS) && amsterdamDay(new Date(o.spentAt)) <= addDays(day, WINDOW_DAYS)).length !== 1) continue;
    const cands = (await db.select({ id: transactions.id, categoryId: transactions.categoryId, source: transactions.categorySource, commitmentId: transactions.commitmentId, filed: filedByDefault }).from(transactions)
      .where(and(eq(transactions.amountCents, -e.amountCents), gte(transactions.bookingDate, day), lte(transactions.bookingDate, addDays(day, WINDOW_DAYS))))).filter((c) => c.commitmentId == null && !claimed.has(c.id));
    if (cands.length !== 1) continue;
    const c = cands[0];
    await db.update(cashLog).set({ transactionId: c.id }).where(eq(cashLog.id, e.id));
    if (c.categoryId == null || c.filed || c.source == null) await db.update(transactions).set({ categoryId: e.categoryId, categorySource: 'rule', promptVersion: null }).where(eq(transactions.id, c.id));
    claimed.add(c.id);
    linked++;
  }
  return { counts: { cashLinked: linked } };
};
```

(`filedByDefault` is a SQL condition; select it as a boolean column as above, or evaluate `c.categoryId` against Overig's id; if drizzle rejects a condition as a selected column, compute `filed` by a second small select. `addDays` and `amsterdamDay` come from `@/lib/dateMath` and `@/lib/dates` respectively; fix the import to match.) In `steps/index.ts`: `link: both(both(linkTx, linkRc), linkCash)`. For the engine: `engineInputs.ts` cash subqueries `(select coalesce(sum(amount_cents), 0) from cash_log where spent_at >= … and spent_at < …)` become `… and transaction_id is null`; likewise in `cycleBatch.ts` (the three `cash_log` statements) and `budgets.ts` (the `cash_log l` subquery: `and l.transaction_id is null`).

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/pipeline src/data src/hooks src/engine`
Expected: PASS (the cash tests of `engineInputs`, `budgets` and `cycleBatch` still pass: unlinked entries count as before).

- [ ] **Step 5: Commit**

```bash
git add src/pipeline src/data/repos
git commit -m "Pipeline: a typed cash entry links to the card debit that explains it and stops counting twice" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: The check step and its registry

**Files:**
- Create: `src/pipeline/checks.ts`, `src/pipeline/steps/check.ts`
- Modify: `src/pipeline/steps/index.ts`, `src/services/alerts/types.ts` (`'double_charge'`), `rules.ts` (`double_charge: () => []`), `copy.ts`, `src/services/notifications/settings.ts`
- Test: `src/pipeline/__tests__/checks.test.ts`

**Interfaces:**
- Consumes: `raiseAlert(db, draft, now)` from `src/data/repos/alerts.ts`; `linesMatchTotal` from `src/integrations/receipts/sanity.ts`.
- Produces:
  - `interface Check { name: string; run(db: Db, batch: PipelineBatch, ctx: PipelineCtx): Promise<number> }` (returns notes raised)
  - `registerCheck(c: Check): void`; `checks(): readonly Check[]` (the seam for later checks; C10's price rise is an alert rule, not a check)
  - `doubleCharge: Check` — a new bank debit with the same merchant key and amount as another debit booked the same day or the day before, not a fixed cost and not under 5 euro, raises one quiet `double_charge` Inbox line once per pair (`dedupeKey: double_charge:<smaller id>:<larger id>`, payload `{ label, amountCents, day }`, route `/transactions/<id>`).
  - `sumMismatch: Check` — a receipt in the batch whose lines do not add up to its total (`linesMatchTotal` false) gets its quiet note flag (the auto-record spec's receipt note: it only counts, never blocks); counts only, the note itself is C0's receipt-detail line.
  - `checkStep: Step` running every registered check, counts `notes`.

- [ ] **Step 1: Write the failing test**

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { alerts } from '@/data/schema';
import { emptyBatch, runPipeline } from '..';
import { checks, registerCheck } from '../checks';

async function two(day2: string, cents2: number) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000000001', provider: 'camt', currency: 'EUR' });
  const row = (day: string, cents: number, h: string) => ({ accountId, bookingDate: day, amountCents: -cents, currency: 'EUR', counterpartyName: 'Shop', descriptionRaw: 'BEA Shop', merchantKey: 'name:shop', displayName: 'Shop', source: 'camt' as const, dedupeHash: h, needsReview: 0, createdAt: 't' });
  const { inserted } = await insertTransactions(db, [row('2026-10-03', 2599, 'h1'), row(day2, cents2, 'h2')]);
  return { db, ids: inserted };
}
const run = (db: Awaited<ReturnType<typeof two>>['db'], ids: number[]) => runPipeline(db, emptyBatch('bank', { transactionIds: ids }), { now: new Date('2026-10-05T10:00:00Z') });

test('the same amount at the same shop on the same or next day raises one quiet line, once', async () => {
  const { db, ids } = await two('2026-10-04', 2599);
  await run(db, ids);
  await run(db, ids);
  const rows = await db.select().from(alerts).where(eq(alerts.kind, 'double_charge'));
  expect(rows).toHaveLength(1);
  expect(JSON.parse(rows[0].payloadJson)).toMatchObject({ amountCents: 2599, label: 'Shop' });
});

test('a different amount, a gap of two days or a small amount raises nothing', async () => {
  for (const [d, c] of [['2026-10-04', 2600], ['2026-10-05', 2599]] as const) {
    const { db, ids } = await two(d, c);
    await run(db, ids);
    expect(await db.select().from(alerts).where(eq(alerts.kind, 'double_charge'))).toHaveLength(0);
  }
  const small = await two('2026-10-04', 300);
  await run(small.db, small.ids);
  expect(await small.db.select().from(alerts).where(eq(alerts.kind, 'double_charge'))).toHaveLength(0);
});

test('a registered check runs in the step (the seam for later checks) and its error never stops the others', async () => {
  const { db, ids } = await two('2026-10-04', 2599);
  let ran = 0;
  registerCheck({ name: 'probe', run: async () => { ran++; return 0; } });
  registerCheck({ name: 'bad', run: async () => { throw new Error('x'); } });
  const r = await run(db, ids);
  expect(ran).toBe(1);
  expect(r.steps.find((s) => s.name === 'check')!.status).toBe('ok');
  expect(checks().map((c) => c.name)).toEqual(expect.arrayContaining(['doubleCharge', 'sumMismatch', 'probe']));
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/pipeline/__tests__/checks.test.ts`
Expected: FAIL with "Cannot find module '../checks'".

- [ ] **Step 3: Implement**

```ts
// src/pipeline/checks.ts
import { and, eq, gte, lte, ne, lt } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { receipts, receiptItems, transactions } from '@/data/schema';
import { raiseAlert } from '@/data/repos/alerts';
import { addDays } from '@/lib/dateMath';
import { linesMatchTotal } from '@/integrations/receipts/sanity';
import type { PipelineBatch, PipelineCtx } from './types';

export interface Check { name: string; run(db: Db, batch: PipelineBatch, ctx: PipelineCtx): Promise<number> }
const registry: Check[] = [];
export const registerCheck = (c: Check): void => { if (!registry.some((x) => x.name === c.name)) registry.push(c); };
export const checks = (): readonly Check[] => registry;

const MIN_DOUBLE_CENTS = 500;

export const doubleCharge: Check = {
  name: 'doubleCharge',
  async run(db, b, ctx) {
    let raised = 0;
    for (const id of b.transactionIds) {
      const [t] = await db.select().from(transactions).where(eq(transactions.id, id));
      if (!t || t.amountCents >= 0 || -t.amountCents < MIN_DOUBLE_CENTS || t.commitmentId != null || !t.merchantKey) continue;
      const twins = await db.select({ id: transactions.id }).from(transactions).where(and(eq(transactions.merchantKey, t.merchantKey), eq(transactions.amountCents, t.amountCents), ne(transactions.id, id), gte(transactions.bookingDate, addDays(t.bookingDate, -1)), lte(transactions.bookingDate, addDays(t.bookingDate, 1)), lt(transactions.amountCents, 0)));
      for (const w of twins) {
        const [a, z] = [Math.min(id, w.id), Math.max(id, w.id)];
        if (await raiseAlert(db, { kind: 'double_charge', dedupeKey: `double_charge:${a}:${z}`, severity: 'info', payload: { label: t.displayName ?? t.merchantKey, amountCents: -t.amountCents, day: t.bookingDate }, scheduleAt: null, route: `/transactions/${z}` }, ctx.now)) raised++;
      }
    }
    return raised;
  },
};

/** A receipt whose lines miss its total keeps counting; the check only reports it so the Receipts list can show its quiet note. */
export const sumMismatch: Check = {
  name: 'sumMismatch',
  async run(db, b) {
    let n = 0;
    for (const id of b.receiptIds) {
      const [r] = await db.select({ total: receipts.totalCents }).from(receipts).where(eq(receipts.id, id));
      if (!r) continue;
      const items = await db.select({ line_total_cents: receiptItems.lineTotalCents, discount_cents: receiptItems.discountCents }).from(receiptItems).where(eq(receiptItems.receiptId, id));
      if (items.length && !linesMatchTotal({ total_cents: r.total, items })) n++;
    }
    return n;
  },
};
registerCheck(doubleCharge);
registerCheck(sumMismatch);
```

```ts
// src/pipeline/steps/check.ts
import type { Step } from '../types';
import { checks } from '../checks';
import { log } from '@/lib/log';

/** Step 7: every registered check, each isolated; the quiet notes they raise are Inbox lines, never a gate. */
export const checkStep: Step = async (db, b, ctx) => {
  let notes = 0;
  for (const c of checks()) {
    try { notes += await c.run(db, b, ctx); }
    catch (e) { log.warn('pipeline.check failed', { check: c.name, error: e instanceof Error ? e.name : 'error' }); }
  }
  return { counts: { notes } };
};
```

Add `check: checkStep` to `defaultStepTable`. Alert kind `double_charge`: add to `AlertKind`, `rules.ts` (`double_charge: () => []`), `copy.ts` (`case 'double_charge': return { title: c.doubleCharge(str(p.label), eur(p.amountCents, lang), lang), body: t('charged-twice-in-two-days-check-your-bank', lang), ...none }` with `doubleCharge` added to `src/i18n/compose.ts`, strings from Task 15), and `notifications/settings.ts` next to `unusual_transaction`.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/pipeline src/services/alerts src/services/notifications`
Expected: PASS (alert-copy and notification-settings tests that enumerate kinds pass once the i18n id exists; if `copy.test.ts` fails on the missing id, add the string in Task 15 and re-run there).

- [ ] **Step 5: Commit**

```bash
git add src/pipeline src/services
git commit -m "Pipeline: the check step with a registry; a double charge says so once, quietly" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Learning from corrections

**Files:**
- Create: `src/pipeline/learn.ts`
- Modify: `src/services/sync/steps/detectRecurring.ts` (honours a place rule)
- Test: `src/pipeline/__tests__/learn.test.ts`

**Interfaces:**
- Consumes: `changeCategory(db, { txId, categoryId, applyToEarlier })`, `correctItem(db, receiptItemId, productCanonical, subcategoryId)`, `renameStore(db, key, name, now)`, `mergeStores(db, from, into, now)`, `rememberNo(db, pair)`/`saidNo(db, pair)`, `setSetting`/`getSetting`.
- Produces:
  - `type Correction = { kind: 'category'; txId: number; categoryId: number; remember: boolean } | { kind: 'cash-category'; cashId: number; categoryId: number; remember: boolean } | { kind: 'shop'; key: string; name: string } | { kind: 'product'; receiptItemId: number; product: string; subcategoryId: number } | { kind: 'place'; merchantKey: string; place: 'fixed' | 'income' | 'outstanding' | 'variable' } | { kind: 'link'; pair: string }`
  - `learn(db: Db, c: Correction, now: Date): Promise<{ applied: number }>` — runs the matching repo function (`remember: false` keeps the correction to that one row: no rule, no sweep), stores the rule, and records a `corrections` row for an AI answer that was changed.
  - `placeRuleOf(db: Db, merchantKey: string): Promise<'fixed' | 'income' | 'outstanding' | 'variable' | null>` — settings key `place.rule.<merchantKey>`; `detectRecurringCandidates` skips a merchant whose place rule is `variable` and tags `income` / `outstanding` accordingly.

- [ ] **Step 1: Write the failing test** (the audit: each correction kind changes what a later input gets)

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { categories, corrections, transactions } from '@/data/schema';
import { learn, placeRuleOf } from '../learn';
import { emptyBatch, runPipeline } from '..';
import { recordManualEntry } from '../quickEntry';

const now = new Date('2026-10-05T10:00:00Z');
async function world() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000000001', provider: 'camt', currency: 'EUR' });
  const tx = async (hash: string, day: string) => (await insertTransactions(db, [{ accountId, bookingDate: day, amountCents: -900, currency: 'EUR', counterpartyName: 'Cafe Zon', descriptionRaw: 'BEA Cafe Zon', merchantKey: 'name:cafe zon', displayName: 'Cafe Zon', source: 'camt', dedupeHash: hash, needsReview: 0, createdAt: 't' }])).inserted[0];
  const cat = async (k: string) => (await db.select().from(categories).where(eq(categories.key, k)))[0].id;
  return { db, tx, cat };
}
const catOf = async (db: Awaited<ReturnType<typeof world>>['db'], id: number) => (await db.select().from(transactions).where(eq(transactions.id, id)))[0].categoryId;

test('category: a correction with remember files the next row of that shop without asking', async () => {
  const w = await world();
  const first = await w.tx('a', '2026-10-01');
  await learn(w.db, { kind: 'category', txId: first, categoryId: await w.cat('uiteten'), remember: true }, now);
  const next = await w.tx('b', '2026-10-04');
  await runPipeline(w.db, emptyBatch('bank', { transactionIds: [next] }), { now });
  expect(await catOf(w.db, next)).toBe(await w.cat('uiteten'));
});

test('category without remember changes only that row', async () => {
  const w = await world();
  const first = await w.tx('a', '2026-10-01');
  await learn(w.db, { kind: 'category', txId: first, categoryId: await w.cat('uiteten'), remember: false }, now);
  const next = await w.tx('b', '2026-10-04');
  await runPipeline(w.db, emptyBatch('bank', { transactionIds: [next] }), { now });
  expect(await catOf(w.db, next)).not.toBe(await w.cat('uiteten'));
});

test('cash category: the next entry with the same note is filed the same way', async () => {
  const w = await world();
  const e = await recordManualEntry(w.db, { note: 'bakker', amountCents: 400 }, now);
  await learn(w.db, { kind: 'cash-category', cashId: e.id, categoryId: await w.cat('boodschappen'), remember: true }, now);
  expect((await recordManualEntry(w.db, { note: 'bakker', amountCents: 300 }, now)).categoryKey).toBe('boodschappen');
});

test('shop: a renamed shop keeps its name for later rows; place: a variable rule keeps the merchant out of fixed costs', async () => {
  const w = await world();
  await learn(w.db, { kind: 'shop', key: 'name:cafe zon', name: 'Zon' }, now);
  const next = await w.tx('b', '2026-10-04');
  await runPipeline(w.db, emptyBatch('bank', { transactionIds: [next] }), { now });
  expect((await w.db.select().from(transactions).where(eq(transactions.id, next)))[0].displayName).toBe('Zon');
  await learn(w.db, { kind: 'place', merchantKey: 'name:cafe zon', place: 'variable' }, now);
  expect(await placeRuleOf(w.db, 'name:cafe zon')).toBe('variable');
});

test('an AI answer the owner changes is kept as eval data; a confirmed answer is not', async () => {
  const w = await world();
  const t = await w.tx('a', '2026-10-01');
  await w.db.update(transactions).set({ categoryId: await w.cat('overig'), categorySource: 'llm' }).where(eq(transactions.id, t));
  await learn(w.db, { kind: 'category', txId: t, categoryId: await w.cat('uiteten'), remember: true }, now);
  expect(await w.db.select().from(corrections)).toHaveLength(1);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/pipeline/__tests__/learn.test.ts`
Expected: FAIL with "Cannot find module '../learn'".

- [ ] **Step 3: Implement**

```ts
// src/pipeline/learn.ts
import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { cashLog, transactions } from '@/data/schema';
import { changeCategory, upsertRule } from '@/data/repos/rules';
import { rememberNo } from '@/data/repos/questions';
import { getSetting, setSetting } from '@/data/repos/settings';
import { correctItem } from '@/integrations/receipts/classify';
import { renameStore } from '@/services/stores/manual';

export type Place = 'fixed' | 'income' | 'outstanding' | 'variable';
export type Correction =
  | { kind: 'category'; txId: number; categoryId: number; remember: boolean }
  | { kind: 'cash-category'; cashId: number; categoryId: number; remember: boolean }
  | { kind: 'shop'; key: string; name: string }
  | { kind: 'product'; receiptItemId: number; product: string; subcategoryId: number }
  | { kind: 'place'; merchantKey: string; place: Place }
  | { kind: 'link'; pair: string };

const placeKey = (merchantKey: string) => `place.rule.${merchantKey}`;
export const placeRuleOf = (db: Db, merchantKey: string): Promise<Place | null> => getSetting<Place>(db, placeKey(merchantKey));

/** The one door for the owner's fixes: each kind stores a rule the next input obeys (the audit test in __tests__/learn.test.ts proves it per kind). */
export async function learn(db: Db, c: Correction, now: Date): Promise<{ applied: number }> {
  switch (c.kind) {
    case 'category': {
      if (c.remember) return changeCategory(db, { txId: c.txId, categoryId: c.categoryId, applyToEarlier: true });
      await db.update(transactions).set({ categoryId: c.categoryId, categorySource: 'manual', promptVersion: null }).where(eq(transactions.id, c.txId));
      return { applied: 1 };
    }
    case 'cash-category': {
      const [row] = await db.select({ key: cashLog.merchantKey, note: cashLog.note }).from(cashLog).where(eq(cashLog.id, c.cashId));
      await db.update(cashLog).set({ categoryId: c.categoryId, categorySource: 'manual' }).where(eq(cashLog.id, c.cashId));
      if (c.remember && row?.key) await upsertRule(db, { merchantKey: row.key, displayName: row.note ?? row.key, categoryId: c.categoryId, confidence: 1, source: 'manual' });
      return { applied: 1 };
    }
    case 'shop':
      await renameStore(db, c.key, c.name, now);
      return { applied: 1 };
    case 'product':
      return { applied: (await correctItem(db, c.receiptItemId, c.product, c.subcategoryId)).reapplied };
    case 'place':
      await setSetting(db, placeKey(c.merchantKey), c.place);
      return { applied: 1 };
    case 'link':
      await rememberNo(db, c.pair);
      return { applied: 1 };
  }
}
```

`detectRecurringCandidates` honours the place rule: after `const cs = detectRecurring(rows, now);` add `const placed = new Map(await Promise.all([...new Set(cs.map((c) => c.merchantKey))].map(async (k) => [k, await placeRuleOf(db, k)] as const)));` and filter `cs` so a merchant with place `variable` produces no candidate, and a candidate whose place rule is `income` gets `kind = 'income'`; `fixed` keeps `commitment`; `outstanding` is left to `postProcess`'s pay-later path (no candidate). Import `placeRuleOf` from `@/pipeline/learn` (a services-to-pipeline dependency; `src/pipeline` imports services too: `detectRecurring.ts` imports only `learn.ts`, which imports repos and `classify`/`manual`, none of which import `detectRecurring`, so there is no cycle; the test run confirms).

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/pipeline src/services/sync src/data/repos`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pipeline src/services/sync/steps/detectRecurring.ts
git commit -m "Learning: one door for corrections, and each kind changes what the next input gets" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: The weekly look-ahead (facts, rule, fixed sentences)

**Files:**
- Create: `src/services/messages/sources.ts`, `src/services/messages/lookAhead.ts`
- Modify: `src/services/alerts/types.ts` (`AlertKind` `'look_ahead'`; `AlertContext.lookAhead: LookAheadFacts | null`), `context.ts`, `rules.ts` (`look_ahead`; `weekly_review` returns `[]`), `copy.ts`, `src/i18n/compose.ts`, `src/services/notifications/settings.ts`, `src/test-utils/alertContext.ts` (the `base()` fixture gets `lookAhead: null`)
- Test: `src/services/messages/__tests__/lookAhead.test.ts`, extend `src/services/alerts/__tests__/rules.test.ts`

**Interfaces:**
- Consumes: `listTasks(db, 'open'): Promise<TaskRow[]>` (`src/data/repos/tasks.ts`); `loadCycleInputs`, `cycleQuantities`; the `get_upcoming` logic (extract it into `upcomingPayments(db, from, to)` below); `amsterdamDay`, `addDays`.
- Produces:
  - `interface DueItem { date: string; label: string; amountCents: number; certain: boolean }`; `interface AgendaItem { date: string; time: string | null; title: string; kind: 'appointment' | 'action' }`
  - `interface MessageSources { due(from: string, to: string): Promise<DueItem[]>; agenda(from: string, to: string): Promise<AgendaItem[]>; leftToSpendCents(): Promise<number | null> }`; `defaultSources(db: Db, now: Date): MessageSources` (the one adapter file; P3's readers replace its bodies)
  - `interface LookAheadFacts { weekStart: string; weekEnd: string; payments: DueItem[]; appointments: AgendaItem[]; todos: AgendaItem[]; dueCents: number; leftAfterCents: number | null }`
  - `lookAheadFacts(src: MessageSources, today: string): Promise<LookAheadFacts | null>` — null unless `today` is a Monday; the week is `today` to `today + 6`; `dueCents` is the sum of payments; `leftAfterCents = leftToSpend − dueCents` (null when left to spend is unknown).
  - `lookAheadLine(f: { payments: number; appointments: number; todos: number; dueCents: number; leftAfterCents: number | null }, lang: Lang): { title: string; body: string }` — fixed sentences.
  - Alert `look_ahead`: `dedupeKey: look_ahead:<monday>`, `scheduleAt: <monday>T08:00:00`, `route: '/agenda'`, payload `{ weekStart, weekEnd, payments, appointments, todos, dueCents, leftAfterCents, itemsJson }` (`itemsJson` the three lists as JSON text, at most 12 items each).

- [ ] **Step 1: Write the failing tests**

```ts
// src/services/messages/__tests__/lookAhead.test.ts
import { lookAheadFacts, lookAheadLine, type MessageSources } from '..';

const src = (over: Partial<MessageSources> = {}): MessageSources => ({
  due: async () => [{ date: '2026-10-07', label: 'Rent', amountCents: 99000, certain: true }, { date: '2026-10-09', label: 'Energy', amountCents: 11800, certain: false }],
  agenda: async () => [{ date: '2026-10-08', time: '14:30', title: 'Dentist', kind: 'appointment' }, { date: '2026-10-10', time: null, title: 'Call bank', kind: 'action' }],
  leftToSpendCents: async () => 180000,
  ...over,
});

test('on a Monday the facts cover the week and what is left after the payments', async () => {
  const f = await lookAheadFacts(src(), '2026-10-05'); // a Monday
  expect(f).toMatchObject({ weekStart: '2026-10-05', weekEnd: '2026-10-11', dueCents: 110800, leftAfterCents: 180000 - 110800 });
  expect(f!.payments).toHaveLength(2);
  expect(f!.appointments.map((a) => a.title)).toEqual(['Dentist']);
  expect(f!.todos.map((a) => a.title)).toEqual(['Call bank']);
});

test('any other day has none; an unknown left to spend stays unknown', async () => {
  expect(await lookAheadFacts(src(), '2026-10-06')).toBeNull();
  expect((await lookAheadFacts(src({ leftToSpendCents: async () => null }), '2026-10-05'))!.leftAfterCents).toBeNull();
});

test('a quiet week still gets one line', async () => {
  const f = (await lookAheadFacts(src({ due: async () => [], agenda: async () => [] }), '2026-10-05'))!;
  const en = lookAheadLine({ payments: 0, appointments: 0, todos: 0, dueCents: 0, leftAfterCents: f.leftAfterCents }, 'en');
  expect(en.title).toBe('Your week ahead');
  expect(en.body).toContain('Nothing is due');
});

test('the fixed sentence names the counts and what is left, in every language', () => {
  const f = { payments: 2, appointments: 1, todos: 1, dueCents: 110800, leftAfterCents: 69200 };
  expect(lookAheadLine(f, 'en').body).toBe('2 payments (€1,108.00), 1 appointment, 1 to-do. €692.00 left after them.');
  expect(lookAheadLine(f, 'nl').body).toContain('2 betalingen');
  expect(lookAheadLine(f, 'ar').body).toContain('٢');
});
```

(The Dutch and Arabic expectations loosely pin the word and Arabic-Indic digit; the generated strings from Task 15 define the exact text, and the English sentence above is the source for the prototype and its NL and AR.)

Add to `rules.test.ts`:

```ts
test('look_ahead: Monday 08:00, once per week, route to the Agenda; none without facts', () => {
  const facts = { weekStart: '2026-10-05', weekEnd: '2026-10-11', payments: [], appointments: [], todos: [], dueCents: 0, leftAfterCents: 5000 };
  const d = rules.look_ahead(base({ today: '2026-10-05', lookAhead: facts }));
  expect(d).toEqual([expect.objectContaining({ dedupeKey: 'look_ahead:2026-10-05', scheduleAt: '2026-10-05T08:00:00', route: '/agenda', severity: 'info' })]);
  expect(rules.look_ahead(base({ lookAhead: null }))).toEqual([]);
  expect(rules.weekly_review(base({}))).toEqual([]);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/services/messages src/services/alerts/__tests__/rules.test.ts`
Expected: FAIL ("Cannot find module '..'", `rules.look_ahead` undefined).

- [ ] **Step 3: Implement**

`src/services/messages/sources.ts`:

```ts
import type { Db } from '@/data/db';
import { loadCycleInputs, currentCycle } from '@/data/repos/engineInputs';
import { cycleQuantities } from '@/engine/budget';
import { occurrenceFrom } from '@/engine/occurrence';
import { listTasks } from '@/data/repos/tasks';
import { addDays } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';

export interface DueItem { date: string; label: string; amountCents: number; certain: boolean }
export interface AgendaItem { date: string; time: string | null; title: string; kind: 'appointment' | 'action' }
export interface MessageSources {
  due(from: string, to: string): Promise<DueItem[]>;
  agenda(from: string, to: string): Promise<AgendaItem[]>;
  leftToSpendCents(): Promise<number | null>;
}

// The ONE file that reads the Due list (C6) and the Agenda (C4). Preflight P3 names their readers; these bodies call today's code.
export function defaultSources(db: Db, now: Date): MessageSources {
  return {
    async due(from, to) {
      const { cycle } = await currentCycle(db, now);
      const inputs = await loadCycleInputs(db, cycle);
      const paid = new Set(inputs.paidCommitmentIds);
      const out: DueItem[] = [];
      for (const k of inputs.commitments) {
        for (let d = occurrenceFrom(k, from, 1); d && d <= to; d = occurrenceFrom(k, addDays(d, 1), 1)) {
          if (!(paid.has(k.id) && d <= cycle.end)) out.push({ date: d, label: k.label, amountCents: k.amountCents, certain: true });
        }
      }
      return out.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
    },
    async agenda(from, to) {
      return (await listTasks(db, 'open')).flatMap((t): AgendaItem[] => {
        const at = t.startsAt ?? t.dueAt;
        const date = at?.slice(0, 10);
        if (!date || date < from || date > to) return [];
        return [{ date, time: t.startsAt && t.startsAt.length > 10 ? t.startsAt.slice(11, 16) : null, title: t.title, kind: t.kind }];
      }).sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
    },
    async leftToSpendCents() {
      const { cycle } = await currentCycle(db, now);
      return cycleQuantities(await loadCycleInputs(db, cycle)).safeCents;
    },
  };
}
```

`src/services/messages/lookAhead.ts`:

```ts
import type { Lang } from '@/state/session';
import { addDays } from '@/lib/dateMath';
import { formatCents } from '@/lib/money';
import { lookAheadSentence } from '@/i18n/compose';
import type { AgendaItem, DueItem, MessageSources } from './sources';

export interface LookAheadFacts { weekStart: string; weekEnd: string; payments: DueItem[]; appointments: AgendaItem[]; todos: AgendaItem[]; dueCents: number; leftAfterCents: number | null }
const isMonday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() === 1;

export async function lookAheadFacts(src: MessageSources, today: string): Promise<LookAheadFacts | null> {
  if (!isMonday(today)) return null;
  const end = addDays(today, 6);
  const [payments, agenda, left] = await Promise.all([src.due(today, end), src.agenda(today, end), src.leftToSpendCents()]);
  const dueCents = payments.reduce((a, p) => a + p.amountCents, 0);
  return { weekStart: today, weekEnd: end, payments, appointments: agenda.filter((a) => a.kind === 'appointment'), todos: agenda.filter((a) => a.kind === 'action'), dueCents, leftAfterCents: left == null ? null : left - dueCents };
}

export function lookAheadLine(f: { payments: number; appointments: number; todos: number; dueCents: number; leftAfterCents: number | null }, lang: Lang): { title: string; body: string } {
  return lookAheadSentence(f.payments, f.appointments, f.todos, formatCents(f.dueCents, { lang }), f.leftAfterCents == null ? null : formatCents(f.leftAfterCents, { lang }), lang);
}
export * from './sources';
```

(`src/services/messages/index.ts` re-exports `lookAheadFacts`, `lookAheadLine`, and `MessageSources`; the test imports from `'..'`.) `compose.ts` gains `lookAheadSentence(payments, appointments, todos, due, left, lang)` building the title (`t('your-week-ahead', lang)`) and the body from these English-anchored patterns: "{n} payment(s) ({amount}), {n} appointment(s), {n} to-do(s). {amount} left after them." and the quiet week "Nothing is due this week." plus the left part; plural handling follows the existing helpers in `compose.ts` (copy the way `seenTimesLast` pluralises); the prototype's rules in Task 15 provide the NL and AR text.

`context.ts`: `AlertContext.lookAhead` is `LookAheadFacts | null`; in `buildAlertContext` add `lookAhead: await lookAheadFacts(defaultSources(db, now), today)` (cheap: it returns null at once off Mondays). `rules.ts`:

```ts
  look_ahead: (c) => !c.lookAhead ? [] : [draft({
    kind: 'look_ahead', dedupeKey: `look_ahead:${c.lookAhead.weekStart}`, scheduleAt: at(c.lookAhead.weekStart, '08:00'), route: '/agenda',
    payload: { weekStart: c.lookAhead.weekStart, weekEnd: c.lookAhead.weekEnd, payments: c.lookAhead.payments.length, appointments: c.lookAhead.appointments.length, todos: c.lookAhead.todos.length, dueCents: c.lookAhead.dueCents, leftAfterCents: c.lookAhead.leftAfterCents,
      itemsJson: JSON.stringify({ p: c.lookAhead.payments.slice(0, 12), a: c.lookAhead.appointments.slice(0, 12), t: c.lookAhead.todos.slice(0, 12) }) },
  })],
```

and `weekly_review: () => []` (keep the key: the record is total). `copy.ts`: `case 'look_ahead': { const f = lookAheadLine({ payments: num(p.payments), appointments: num(p.appointments), todos: num(p.todos), dueCents: num(p.dueCents), leftAfterCents: p.leftAfterCents == null ? null : num(p.leftAfterCents) }, lang); return { title: f.title, body: narrationIn(p, lang) ?? f.body, ...none }; }`. `notifications/settings.ts`: `look_ahead: 'fixed'` group is wrong; put it in the group of `weekly_review` (`'wishes'` today) and remove nothing; `plan.ts`'s `PRIORITY` list adds `'look_ahead'` after `'weekly_review'`.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/services src/i18n`
Expected: PASS (`context.test.ts` fixtures gain `lookAhead: null` through `base()`).

- [ ] **Step 5: Commit**

```bash
git add src/services src/i18n src/test-utils
git commit -m "AI messages: the weekly look-ahead from engine numbers with fixed sentences" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: The payday summary

**Files:**
- Create: `src/services/messages/paydaySummary.ts`
- Modify: `src/services/alerts/types.ts` (`'payday_summary'`; `AlertContext.paydaySummary`), `context.ts`, `rules.ts` (`payday_summary`; `cycle_summary` returns `[]`), `copy.ts`, `compose.ts`, `notifications/settings.ts`, `src/test-utils/alertContext.ts`
- Test: `src/services/messages/__tests__/paydaySummary.test.ts`, extend `rules.test.ts`

**Interfaces:**
- Consumes: `AlertContext.closedCycle` (`{ start, end, incomeCents, spentCents, savedCents }`), `narrationInput(db, cycle, previous, lang)` for the top categories and movers, `ranked`/`movers` from `src/engine/itemAnalytics.ts` through `loadAnalyticsInput`, `MessageSources.due` and `leftToSpendCents` for the new period's plan.
- Produces:
  - `interface PaydayFacts { start: string; end: string; inCents: number; outCents: number; keptCents: number; savedCents: number; topShops: { name: string; cents: number }[]; topProducts: { name: string; cents: number }[]; changed: { label: string; deltaCents: number }[]; nextLeftCents: number | null; nextDueCount: number }`
  - `paydayFacts(db: Db, src: MessageSources, closed: { start: string; end: string; incomeCents: number; spentCents: number; savedCents: number }, now: Date): Promise<PaydayFacts>` — `outCents = spentCents`, `keptCents = incomeCents - spentCents`; top 3 shops and top 3 products of the closed period by spend; top 3 `movers` up as `changed`; the new period's left to spend and the count of payments due in its first 7 days.
  - `paydayLine(f: PaydayFacts, lang: Lang): { title: string; body: string }` — fixed sentences: title "Period done: you kept € 312"; body "In € 2.450, out € 2.138, saved € 250. Most at Albert Heijn (€ 412). Next: € 180 left to spend, 3 payments due this week."
  - Alert `payday_summary`: `dedupeKey: payday_summary:<closed.start>`, `route: '/money'`, flat payload plus `itemsJson` (top shops, products, changed), no `scheduleAt` (Inbox only, like `cycle_summary`).

- [ ] **Step 1: Write the failing test**

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { paydayFacts, paydayLine } from '../paydaySummary';
import type { MessageSources } from '../sources';

const src: MessageSources = { due: async () => [{ date: '2026-10-26', label: 'Rent', amountCents: 99000, certain: true }, { date: '2026-10-27', label: 'Gym', amountCents: 2500, certain: true }], agenda: async () => [], leftToSpendCents: async () => 180000 };
const closed = { start: '2026-09-24', end: '2026-10-23', incomeCents: 245000, spentCents: 213800, savedCents: 25000 };

test('in, out and kept come from the closed period; the new period brings its left to spend and what is due', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const f = await paydayFacts(db, src, closed, new Date('2026-10-24T08:00:00Z'));
  expect(f).toMatchObject({ start: '2026-09-24', end: '2026-10-23', inCents: 245000, outCents: 213800, keptCents: 31200, savedCents: 25000, nextLeftCents: 180000, nextDueCount: 2 });
  expect(f.topShops).toEqual([]); // no rows in an empty database: the lists are empty, never missing
});

test('the fixed sentence reads the same facts in every language and never invents a number', () => {
  const f = { start: '2026-09-24', end: '2026-10-23', inCents: 245000, outCents: 213800, keptCents: 31200, savedCents: 25000, topShops: [{ name: 'Albert Heijn', cents: 41200 }], topProducts: [], changed: [], nextLeftCents: 180000, nextDueCount: 3 };
  const en = paydayLine(f, 'en');
  expect(en.title).toBe('Period done: you kept €312.00');
  expect(en.body).toBe('In €2,450.00, out €2,138.00, saved €250.00. Most at Albert Heijn (€412.00). Next: €1,800.00 left to spend, 3 payments due this week.');
  const nl = paydayLine(f, 'nl');
  expect(nl.body).toContain('Albert Heijn');
  const none = paydayLine({ ...f, topShops: [], nextLeftCents: null, nextDueCount: 0 }, 'en');
  expect(none.body).toBe('In €2,450.00, out €2,138.00, saved €250.00.');
});

test('a negative kept amount says so without blame', () => {
  const f = { start: 'a', end: 'b', inCents: 100000, outCents: 120000, keptCents: -20000, savedCents: 0, topShops: [], topProducts: [], changed: [], nextLeftCents: null, nextDueCount: 0 };
  expect(paydayLine(f, 'en').title).toBe('Period done: you spent €200.00 more than came in');
});
```

and in `rules.test.ts`: `payday_summary` draft for a context with `paydaySummary` facts: key `payday_summary:2026-09-24`, route `/money`, `scheduleAt` null; none when `paydaySummary` is null; `cycle_summary` returns `[]`.

- [ ] **Step 2: Run to see them fail**

Run: `npx jest src/services/messages/__tests__/paydaySummary.test.ts src/services/alerts/__tests__/rules.test.ts`
Expected: FAIL (module missing; `rules.payday_summary` undefined).

- [ ] **Step 3: Implement**

`paydaySummary.ts`: `paydayFacts` runs `loadAnalyticsInput(db, closedCycle)` (the cycle object from `cycleContaining(payday, closed.start, salaryDates)` as `narrateClosedCycle` builds it; pass `cycle` in) and uses the shop and product rankings the Insights screens use: `ranked(a, a.current, 'store', 3)` and `ranked(a, a.current, 'product', 3)` (the exact names and signatures are those exported from `src/engine/itemAnalytics.ts`; read its exports and use the store and product rankers there) and `movers(a, a.current).up.slice(0, 3)` for `changed`. `nextDueCount` is `(await src.due(nextStart, addDays(nextStart, 6))).length` where `nextStart = addDays(closed.end, 1)`; `nextLeftCents` is `src.leftToSpendCents()`. `paydayLine` is built from `compose.ts` helpers `paydayTitle(keptCents, lang)` and `paydayBody(...)` with the English patterns in the test; the body parts are joined with a space and each part is dropped when its fact is absent (no top shop, no next left, no due count). `AlertContext.paydaySummary: (PaydayFacts & { cycleStart: string }) | null` is set in `context.ts` when `closedCycle` is set (the same condition as `cycle_summary` today: one per period): `paydaySummary = closedCycle ? await paydayFacts(db, defaultSources(db, now), closedCycle, now) : null`. Rule:

```ts
  payday_summary: (c) => !c.paydaySummary ? [] : [draft({
    kind: 'payday_summary', dedupeKey: `payday_summary:${c.paydaySummary.start}`, route: '/money',
    payload: { start: c.paydaySummary.start, end: c.paydaySummary.end, inCents: c.paydaySummary.inCents, outCents: c.paydaySummary.outCents, keptCents: c.paydaySummary.keptCents, savedCents: c.paydaySummary.savedCents,
      nextLeftCents: c.paydaySummary.nextLeftCents, nextDueCount: c.paydaySummary.nextDueCount, itemsJson: JSON.stringify({ s: c.paydaySummary.topShops, p: c.paydaySummary.topProducts, c: c.paydaySummary.changed }) },
  })],
```

`cycle_summary: () => []` (stored `cycle_summary` rows keep their copy case). `copy.ts` adds `payday_summary` using `paydayLine` over facts rebuilt from the payload (`itemsJson` parsed with a try/catch to `{ s: [], p: [], c: [] }`), with `narrationIn(p, lang) ?? line.body` for the body so Task 11's prose replaces the sentence when present. `narrateClosedCycle` (`src/integrations/llm/narration.ts`) looks for the latest `cycle_summary` alert; change its `eq(alerts.kind, 'cycle_summary')` to `inArray(alerts.kind, ['payday_summary', 'cycle_summary'])` so the narration lands on the new kind; its `payload.start` guard works for both.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/services src/integrations/llm/__tests__`
Expected: PASS (the narration tests that name `cycle_summary` rows still pass: both kinds are matched).

- [ ] **Step 5: Commit**

```bash
git add src/services src/integrations/llm src/test-utils
git commit -m "AI messages: the payday summary replaces the period-closed line" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Savings hints from the owner's own prices

**Files:**
- Create: `src/services/messages/savingsHints.ts`
- Modify: `types.ts`, `context.ts`, `rules.ts`, `copy.ts`, `compose.ts`, `notifications/settings.ts`, `src/test-utils/alertContext.ts`
- Test: `src/services/messages/__tests__/savingsHints.test.ts`, extend `rules.test.ts`

**Interfaces:**
- Consumes: receipt items with `canonicalName`, `lineTotalCents`, `qty`, `receipts.merchant`/`store`, `receipts.purchasedAt`; contract end dates from fixed costs (`commitments` after C1: `endDate`, `noticeDays`; before C1, `contracts`); `getSetting`/`setSetting` for the weekly cap.
- Produces:
  - `type Hint = { kind: 'price'; product: string; times: number; shopA: string; priceACents: number; shopB: string; priceBCents: number; savingCents: number } | { kind: 'contract'; label: string; endDate: string; deadline: string }`
  - `priceHint(rows: { product: string; shop: string; unitCents: number; day: string }[], today: string): Extract<Hint, { kind: 'price' }> | null` — pure: a product bought at least 3 times in the last 90 days at its dearer shop, where another shop's most recent price for it (within 90 days) is at least 10 percent and 20 cent lower; returns the product with the largest total saving (`times × (a − b)`).
  - `contractHint(contracts: { label: string; endDate: string | null; noticeDays: number }[], today: string): Extract<Hint, { kind: 'contract' }> | null` — the first whose notice deadline (`endDate − noticeDays`) falls in the next 14 days.
  - `weeklyHint(db: Db, today: string): Promise<Hint | null>` — null when a hint was raised in the last 7 days (`setting hint.lastDay`) or none qualifies; price first, contract second; reads the data with two indexed selects.
  - `markHintRaised(db, today)`; alert `savings_hint`: `dedupeKey: savings_hint:<isoWeekStart>`, `route: '/shopping/products/<product>'` for a price hint (the product route C11 and C5 define; default `/stores`) or `/plan/fixed` for a contract, Inbox only; payload flat (`hintKind`, plus the Hint fields).

- [ ] **Step 1: Write the failing test**

```ts
import { contractHint, priceHint } from '../savingsHints';

const row = (shop: string, unitCents: number, day: string, product = 'koffie') => ({ product, shop, unitCents, day });

test('a product bought often at the dearer shop and cheaper elsewhere gives one hint with the saving', () => {
  const rows = [row('Albert Heijn', 479, '2026-09-01'), row('Albert Heijn', 479, '2026-09-12'), row('Albert Heijn', 479, '2026-09-25'), row('Albert Heijn', 479, '2026-10-02'), row('Albert Heijn', 479, '2026-10-04'), row('Albert Heijn', 479, '2026-10-05'), row('Lidl', 399, '2026-09-20')];
  expect(priceHint(rows, '2026-10-05')).toMatchObject({ kind: 'price', product: 'koffie', times: 6, shopA: 'Albert Heijn', priceACents: 479, shopB: 'Lidl', priceBCents: 399, savingCents: 480 });
});

test('fewer than three purchases, a tiny difference or an old price gives nothing', () => {
  expect(priceHint([row('A', 500, '2026-10-01'), row('A', 500, '2026-10-02'), row('B', 100, '2026-10-02')], '2026-10-05')).toBeNull();
  const three = (p: number) => [row('A', p, '2026-09-01'), row('A', p, '2026-09-10'), row('A', p, '2026-09-20')];
  expect(priceHint([...three(500), row('B', 495, '2026-09-20')], '2026-10-05')).toBeNull(); // under 10 percent
  expect(priceHint([...three(500), row('B', 300, '2026-04-01')], '2026-10-05')).toBeNull(); // the cheaper price is too old
});

test('a contract whose notice deadline is within 14 days gives a hint; later or none gives nothing', () => {
  expect(contractHint([{ label: 'KPN', endDate: '2026-11-15', noticeDays: 30 }], '2026-10-05')).toEqual({ kind: 'contract', label: 'KPN', endDate: '2026-11-15', deadline: '2026-10-16' });
  expect(contractHint([{ label: 'KPN', endDate: '2027-03-01', noticeDays: 30 }, { label: 'X', endDate: null, noticeDays: 0 }], '2026-10-05')).toBeNull();
});
```

and a DB test for `weeklyHint`: two calls on the same week return a hint once (the second returns null after `markHintRaised`); with no price data and no contracts it returns null (the "no key" case: hints never need a key).

- [ ] **Step 2: Run to see them fail**

Run: `npx jest src/services/messages/__tests__/savingsHints.test.ts`
Expected: FAIL with "Cannot find module '../savingsHints'".

- [ ] **Step 3: Implement**

```ts
// src/services/messages/savingsHints.ts
import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { addDays, daysBetween } from '@/lib/dateMath';

export type Hint =
  | { kind: 'price'; product: string; times: number; shopA: string; priceACents: number; shopB: string; priceBCents: number; savingCents: number }
  | { kind: 'contract'; label: string; endDate: string; deadline: string };
interface PriceRow { product: string; shop: string; unitCents: number; day: string }
const WINDOW = 90, MIN_TIMES = 3, MIN_PCT = 0.1, MIN_CENTS = 20;

export function priceHint(rows: PriceRow[], today: string): Extract<Hint, { kind: 'price' }> | null {
  const recent = rows.filter((r) => daysBetween(r.day, today) >= 0 && daysBetween(r.day, today) <= WINDOW);
  let best: Extract<Hint, { kind: 'price' }> | null = null;
  for (const product of new Set(recent.map((r) => r.product))) {
    const mine = recent.filter((r) => r.product === product);
    const byShop = new Map<string, PriceRow[]>();
    for (const r of mine) (byShop.get(r.shop) ?? byShop.set(r.shop, []).get(r.shop)!).push(r);
    const dear = [...byShop.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    if (!dear || dear[1].length < MIN_TIMES) continue;
    const a = dear[1].sort((x, y) => y.day.localeCompare(x.day))[0];
    for (const [shop, rs] of byShop) {
      if (shop === dear[0]) continue;
      const b = rs.sort((x, y) => y.day.localeCompare(x.day))[0];
      const diff = a.unitCents - b.unitCents;
      if (diff < MIN_CENTS || diff / a.unitCents < MIN_PCT) continue;
      const saving = dear[1].length * diff;
      if (!best || saving > best.savingCents) best = { kind: 'price', product, times: dear[1].length, shopA: dear[0], priceACents: a.unitCents, shopB: shop, priceBCents: b.unitCents, savingCents: saving };
    }
  }
  return best;
}

export function contractHint(contracts: { label: string; endDate: string | null; noticeDays: number }[], today: string): Extract<Hint, { kind: 'contract' }> | null {
  for (const c of contracts) {
    if (!c.endDate) continue;
    const deadline = addDays(c.endDate, -c.noticeDays);
    if (deadline >= today && daysBetween(today, deadline) <= 14) return { kind: 'contract', label: c.label, endDate: c.endDate, deadline };
  }
  return null;
}

const KEY = 'hint.lastDay';
export async function weeklyHint(db: Db, today: string): Promise<Hint | null> {
  const last = await getSetting<string>(db, KEY);
  if (last && daysBetween(last, today) < 7) return null;
  const rows = await priceRows(db, addDays(today, -WINDOW), today);
  return priceHint(rows, today) ?? contractHint(await contractRows(db), today);
}
export const markHintRaised = (db: Db, today: string): Promise<void> => setSetting(db, KEY, today);
```

`priceRows(db, from, to)` is one statement: `select ri.canonical_name, coalesce(r.store, r.merchant), ri.line_total_cents / max(ri.qty, 1), substr(r.purchased_at,1,10) from receipt_items ri join receipts r on r.id = ri.receipt_id where ri.canonical_name is not null and ri.line_total_cents > 0 and r.purchased_at >= ? and r.purchased_at <= ?` (uses `receipts_purchased_at_idx`), mapped to `PriceRow` with `Math.round`; `contractRows(db)` selects `label, end_date, notice_days` from the fixed costs that have an end date (`commitments where active = 1 and end_date is not null` after C1; before C1 `contracts where active = 1`: use whichever table `grep -n "endDate" src/data/schema.ts` shows). A hint that names a shop applies the same `maySendName`-style rule only for prompts; hints are text built on the phone and never sent.

`AlertContext.savingsHint: Hint | null` is set in `context.ts` by `await weeklyHint(db, today)` only when today's Amsterdam weekday is Tuesday to Sunday of an unused week, i.e. always call `weeklyHint` (it self-limits to once in 7 days; the cost is one setting read on most syncs, and the full query on at most one day a week). The rule:

```ts
  savings_hint: (c) => !c.savingsHint ? [] : [draft({
    kind: 'savings_hint', dedupeKey: `savings_hint:${c.savingsHint.kind}:${c.savingsHint.kind === 'price' ? c.savingsHint.product : c.savingsHint.label}:${c.today.slice(0, 7)}`,
    route: c.savingsHint.kind === 'price' ? '/stores' : '/plan/fixed', payload: { hintKind: c.savingsHint.kind, ...c.savingsHint },
  })],
```

After the alert is stored the evaluator must stamp the cap: in `evaluate.ts`, after `insertAlerts`, `if (unique.some((d) => d.kind === 'savings_hint')) await markHintRaised(db, ctx.today);`. `copy.ts` `savings_hint`: price: title `c.hintPrice(product, times, shopA, eur(priceA), shopB, eur(priceB))` ("Coffee 6× at Albert Heijn €4.79; Lidl €3.99"), body "You could keep about €4.80 over the same purchases."; contract: title "KPN can be ended until 16 Oct", body "Compare before the notice date." (strings from Task 15).

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/services`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/services src/test-utils
git commit -m "AI messages: at most one savings hint a week, from the owner's own receipts and contract dates" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 11: AI prose on top of the fixed sentences

**Files:**
- Create: `src/services/messages/prose.ts`
- Modify: `src/services/sync/appSync.ts` (a `messages` step after `alerts`), `src/services/sync/SyncOrchestrator.ts` (`SyncDeps.steps.messages?`), `src/integrations/model/types.ts` (`ModelTask` gains `'messages'`), `src/integrations/model/config.ts` (task default follows `explain`)
- Test: `src/services/messages/__tests__/prose.test.ts`

**Interfaces:**
- Consumes: `generate(db, req)` (`src/integrations/model`), `validateNumbers(prose, input)`, `passesToneGuard(db, text, lang, opts)`, `countSentences`, `modelReady(db, task)`.
- Produces:
  - `MESSAGE_PROMPT_VERSION = 'messages@v1'`
  - `messagePrompt(kind: 'look_ahead' | 'payday_summary', lang: Lang): string`
  - `proseFor(db: Db, kind: 'look_ahead' | 'payday_summary', facts: Record<string, unknown>, lang: Lang, llm?: (m: ModelMessage[]) => Promise<string>): Promise<string | null>` — one prose of at most 3 sentences that uses only numbers in `facts`, passes the tone guard; null otherwise (and null at once without a model: `modelReady` false).
  - `addMessageProse(db: Db, lang: Lang, now: Date, llm?): Promise<number>` — for the newest unacknowledged `look_ahead` and `payday_summary` alerts of the last 7 days that have no `prose_<lang>` yet, asks once and writes the first sentence to `prose_<lang>` in the payload (a refused answer is remembered as `prose_<lang>: ''` so it is not asked again); returns how many alerts changed. `copy.ts` reads `narrationIn(p, lang)`; generalise it to read `narration_<lang>` then `prose_<lang>`.

- [ ] **Step 1: Write the failing test**

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { alerts } from '@/data/schema';
import { insertAlerts } from '@/data/repos/alerts';
import { addMessageProse, proseFor } from '../prose';

const facts = { payments: 2, appointments: 1, todos: 0, dueCents: 110800, leftAfterCents: 69200 };
const llm = (text: string) => async () => text;

test('prose that uses only the facts passes; an invented amount is dropped', async () => {
  const { db } = makeTestDb();
  const ok = await proseFor(db, 'look_ahead', facts, 'en', llm('Two payments take €1,108.00 this week. You keep €692.00 after them.'));
  expect(ok).toBe('Two payments take €1,108.00 this week. You keep €692.00 after them.');
  expect(await proseFor(db, 'look_ahead', facts, 'en', llm('You will save €5,000.00 if you stop spending.'))).toBeNull();
});

test('too many sentences are dropped, and a model that throws gives null, never an error', async () => {
  const { db } = makeTestDb();
  expect(await proseFor(db, 'look_ahead', facts, 'en', llm('One. Two. Three. Four.'))).toBeNull();
  expect(await proseFor(db, 'look_ahead', facts, 'en', async () => { throw new Error('offline'); })).toBeNull();
});

test('addMessageProse writes the first sentence once and remembers a refusal', async () => {
  const { db } = makeTestDb();
  await insertAlerts(db, [{ kind: 'look_ahead', dedupeKey: 'look_ahead:2026-10-05', severity: 'info', payload: { ...facts, weekStart: '2026-10-05' }, scheduleAt: null, route: '/agenda' }], new Date('2026-10-05T07:00:00Z'));
  const now = new Date('2026-10-05T08:00:00Z');
  expect(await addMessageProse(db, 'en', now, llm('Two payments take €1,108.00 this week. You keep €692.00 after them.'))).toBe(1);
  const payload = JSON.parse((await db.select().from(alerts).where(eq(alerts.kind, 'look_ahead')))[0].payloadJson);
  expect(payload.prose_en).toBe('Two payments take €1,108.00 this week.');
  expect(await addMessageProse(db, 'en', now, llm('Other.'))).toBe(0); // already has prose
  const { db: db2 } = makeTestDb();
  await insertAlerts(db2, [{ kind: 'look_ahead', dedupeKey: 'look_ahead:2026-10-12', severity: 'info', payload: { ...facts, weekStart: '2026-10-12' }, scheduleAt: null, route: '/agenda' }], now);
  expect(await addMessageProse(db2, 'en', now, llm('You will save €9,999.00.'))).toBe(0);
  expect(JSON.parse((await db2.select().from(alerts))[0].payloadJson).prose_en).toBe('');
  expect(await addMessageProse(db2, 'en', now, llm('Two payments take €1,108.00 this week.'))).toBe(0); // a remembered refusal is not asked again
});

test('without a model configured nothing is asked and nothing changes', async () => {
  const { db } = makeTestDb();
  await insertAlerts(db, [{ kind: 'look_ahead', dedupeKey: 'look_ahead:2026-10-05', severity: 'info', payload: { ...facts, weekStart: '2026-10-05' }, scheduleAt: null, route: '/agenda' }], new Date('2026-10-05T07:00:00Z'));
  expect(await addMessageProse(db, 'en', new Date('2026-10-05T08:00:00Z'))).toBe(0);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/services/messages/__tests__/prose.test.ts`
Expected: FAIL with "Cannot find module '../prose'".

- [ ] **Step 3: Implement**

```ts
// src/services/messages/prose.ts
import { and, desc, eq, gte, inArray, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { alerts } from '@/data/schema';
import { generate, modelReady, system, user, type ModelMessage } from '@/integrations/model';
import { countSentences } from '@/integrations/llm/narration';
import { validateNumbers } from '@/integrations/llm/validateNumbers';
import { passesToneGuard } from '@/integrations/llm/toneGuard';
import { formatCents } from '@/lib/money';
import { log } from '@/lib/log';
import type { Lang } from '@/state/session';

export const MESSAGE_PROMPT_VERSION = 'messages@v1';
const LANGUAGE: Record<Lang, string> = { nl: 'Dutch', en: 'English', ar: 'Arabic' };
const MAX_SENTENCES = 3;
type Kind = 'look_ahead' | 'payday_summary';
type Llm = (m: ModelMessage[]) => Promise<string>;

export const messagePrompt = (kind: Kind, lang: Lang): string => `Write ${kind === 'look_ahead' ? "the owner's week ahead" : 'the summary of the pay period that just ended and the one that starts'} in ${LANGUAGE[lang]}.
Use only numbers present in the input, written as euros (12345 cents → ${formatCents(12345, { lang })}). Do not add causes, advice or judgement. Max ${MAX_SENTENCES} sentences.`;

export async function proseFor(db: Db, kind: Kind, facts: Record<string, unknown>, lang: Lang, llm?: Llm): Promise<string | null> {
  const call: Llm = llm ?? (async (m) => (await generate(db, { task: 'messages', promptVersion: MESSAGE_PROMPT_VERSION, messages: m, output: 'text', maxTokens: 300 })).text);
  try {
    if (!llm && !(await modelReady(db, 'messages'))) return null;
    const prose = (await call([system(messagePrompt(kind, lang)), user(JSON.stringify(facts))])).trim();
    if (!prose || countSentences(prose) > MAX_SENTENCES || !validateNumbers(prose, facts)) { log.warn('messages: prose discarded'); return null; }
    return (await passesToneGuard(db, prose, lang)) ? prose : null;
  } catch (e) {
    log.info('messages: no model prose', { error: e instanceof Error ? e.name : 'error' });
    return null;
  }
}

/** After a sync, never in it: the newest look-ahead and payday summary of the last week get one prose sentence per language, asked once. */
export async function addMessageProse(db: Db, lang: Lang, now: Date, llm?: Llm): Promise<number> {
  if (!llm && !(await modelReady(db, 'messages'))) return 0;
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const rows = await db.select().from(alerts).where(and(inArray(alerts.kind, ['look_ahead', 'payday_summary']), gte(alerts.createdAt, since), isNull(alerts.acknowledgedAt))).orderBy(desc(alerts.id)).limit(4);
  const key = `prose_${lang}`;
  let changed = 0;
  for (const row of rows) {
    const payload = JSON.parse(row.payloadJson) as Record<string, unknown>;
    if (key in payload) continue;
    const { itemsJson: _items, ...facts } = payload;
    const prose = await proseFor(db, row.kind as Kind, facts, lang, llm);
    const first = prose ? prose.split(/(?<=[.!?])\s+/)[0].trim() : '';
    await db.update(alerts).set({ payloadJson: JSON.stringify({ ...payload, [key]: first }) }).where(eq(alerts.id, row.id));
    if (first) changed++;
  }
  return changed;
}
```

Wire it: `ModelTask` gains `'messages'` and `src/integrations/model/config.ts` resolves its provider like `explain` (read how `explain` is mapped and add `messages` beside it, plus the Settings → Assistant task list entry in Task 16). `SyncDeps.steps.messages?: (db, now) => Promise<unknown>`; in `runSync`, after the `alerts` step and before `reschedule`: `if (deps.steps.messages) { const m = await run('messages', () => deps.steps.messages!(db, deps.now())); if (num(m) > 0) changes.alerts += 1; }`; `appSync.ts` wires `messages: async (db, now) => addMessageProse(db, useSession.getState().lang, now)`. In `copy.ts` generalise `narrationIn(p, lang)` to read `narration_<lang>` first and then `prose_<lang>` (empty string counts as absent).

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/services src/integrations/model src/integrations/llm`
Expected: PASS. The model-layer boundary test passes (`prose.ts` imports `@/integrations/model` only).

- [ ] **Step 5: Commit**

```bash
git add src/services src/integrations/model
git commit -m "AI messages: model prose on top of the fixed sentences, only when its numbers check out" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 12: The Assistant acts only after the owner confirms

**Files:**
- Modify: `src/integrations/llm/tools/write.ts` (six tools), `src/integrations/llm/chat.ts` (`NOUNS`, `toolLabel`), `src/hooks/useChat.ts` (`confirmCopy` cases), `src/integrations/llm/prompts/chat.ts` (the system prompt names the actions and the confirm rule)
- Test: `src/integrations/llm/__tests__/writeTools.test.ts`

**Interfaces:**
- Consumes: `learn` (Task 7) for `recategorise`, `rename_shop` and `make_rule`; `setShared` (C8 Task 5) for `split`; `addManualTask(db, {...}, now)` (`src/data/repos/tasks.ts`; C4 may wrap it, call the Agenda writer P3 names if it exists) for `add_agenda_item`; `addWish` for `save_wish`; `findStore`/`storeCatalog` to resolve a shop name to its key; `ToolCtx`.
- Produces (each `write: true`, input zod `.strip()`, idempotent):
  - `recategorise { transaction_id: number; category: string; remember?: boolean }` → `learn(kind 'category')`; unknown category key → error.
  - `rename_shop { shop: string; name: string }` → `learn(kind 'shop')` on the key `findStore` resolves; unknown shop → error.
  - `split_with_household { transaction_id: number; mode?: 'equal' | 'income' }` → `setShared({ kind: 'transaction' }, true, …)`; no household → error.
  - `make_rule { shop: string; category: string }` → `learn(kind 'category')` on the shop's newest transaction with `remember: true`.
  - `add_agenda_item { title: string; date: string; time?: string; kind?: 'appointment' | 'action' }` → `addManualTask`.
  - `save_wish { label: string; amount_cents: number }` → `addWish` (replaces `add_to_wishlist`, whose name is kept as an alias).
  - A constant `WRITE_TOOL_NAMES` exported from `write.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { categories, tasks, transactions, wishlist } from '@/data/schema';
import { registry, runTool, type ToolCtx } from '../tools';
import '../tools/write';
import { runChat } from '../chat';
import { WRITE_TOOL_NAMES } from '../tools/write';

const now = new Date('2026-10-05T10:00:00Z');
async function world() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000000001', provider: 'camt', currency: 'EUR' });
  const id = (await insertTransactions(db, [{ accountId, bookingDate: '2026-10-03', amountCents: -900, currency: 'EUR', counterpartyName: 'Cafe Zon', descriptionRaw: 'BEA Cafe Zon', merchantKey: 'name:cafe zon', displayName: 'Cafe Zon', source: 'camt', dedupeHash: 'w1', needsReview: 0, createdAt: 't' }])).inserted[0];
  const ctx: ToolCtx = { db, now, payday: 24, lang: 'en' };
  return { db, id, ctx };
}

test('the write tools are exactly the allowed ones and none can move money', () => {
  const names = [...registry.values()].filter((d) => d.write).map((d) => d.name).sort();
  expect(names).toEqual([...WRITE_TOOL_NAMES].sort());
  for (const n of names) expect(n).not.toMatch(/pay|transfer|settle|send|move|deposit/i);
});

test('recategorise runs the same repo function as the screen and is idempotent', async () => {
  const w = await world();
  const r1 = await runTool('recategorise', JSON.stringify({ transaction_id: w.id, category: 'uiteten', remember: true }), w.ctx);
  expect(r1.ok).toBe(true);
  await runTool('recategorise', JSON.stringify({ transaction_id: w.id, category: 'uiteten', remember: true }), w.ctx);
  const cat = (await w.db.select({ k: categories.key }).from(transactions).innerJoin(categories, eq(categories.id, transactions.categoryId)).where(eq(transactions.id, w.id)))[0].k;
  expect(cat).toBe('uiteten');
});

test('an unknown category or a missing transaction is an error and writes nothing', async () => {
  const w = await world();
  expect((await runTool('recategorise', JSON.stringify({ transaction_id: w.id, category: 'nope' }), w.ctx)).ok).toBe(false);
  expect((await runTool('recategorise', JSON.stringify({ transaction_id: 9999, category: 'uiteten' }), w.ctx)).ok).toBe(false);
});

test('agenda item and wish are stored once', async () => {
  const w = await world();
  await runTool('add_agenda_item', JSON.stringify({ title: 'Dentist', date: '2026-10-08', time: '14:30' }), w.ctx);
  expect((await w.db.select().from(tasks))[0]).toMatchObject({ title: 'Dentist', kind: 'appointment', startsAt: '2026-10-08T14:30', source: 'manual' });
  await runTool('save_wish', JSON.stringify({ label: 'Headphones', amount_cents: 12900 }), w.ctx);
  await runTool('save_wish', JSON.stringify({ label: 'Headphones', amount_cents: 12900 }), w.ctx);
  expect(await w.db.select().from(wishlist)).toHaveLength(1);
});

test('a declined confirm in the chat loop writes nothing', async () => {
  const w = await world();
  const llm = jest.fn()
    .mockResolvedValueOnce({ content: null, toolCalls: [{ id: 'c1', name: 'recategorise', arguments: { transaction_id: w.id, category: 'uiteten' } }] })
    .mockResolvedValueOnce({ content: 'Okay, left as it is.' });
  await runChat(w.db, 'file the cafe under eating out', { ctx: w.ctx, llm, onEvent: (e) => { if (e.type === 'confirm') e.resolve(false); } });
  const cat = (await w.db.select({ k: categories.key }).from(transactions).leftJoin(categories, eq(categories.id, transactions.categoryId)).where(eq(transactions.id, w.id)))[0].k;
  expect(cat).not.toBe('uiteten');
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx jest src/integrations/llm/__tests__/writeTools.test.ts`
Expected: FAIL (`WRITE_TOOL_NAMES` and the new tools do not exist).

- [ ] **Step 3: Implement**

Append to `src/integrations/llm/tools/write.ts` (imports: `learn`, `setShared`, `getHousehold`, `addManualTask`, `findStore`, `categories`, `transactions`, `eq`, `desc`):

```ts
export const WRITE_TOOL_NAMES = ['add_to_wishlist', 'log_cash', 'acknowledge_alert', 'recategorise', 'rename_shop', 'split_with_household', 'make_rule', 'add_agenda_item', 'save_wish'] as const;

const categoryId = async (ctx: ToolCtx, key: string): Promise<number> => {
  const cat = (await listCategories(ctx.db)).find((c) => c.key === key);
  if (!cat) throw new Error(`unknown category ${key}; use a category key such as koffie`);
  return cat.id;
};

defineTool({
  name: 'recategorise',
  description: 'Change the category of one transaction by its id (a category key such as koffie); remember (default true) files that shop the same way from now on. Asks the owner first. Returns { done, applied }.',
  input: z.object({ transaction_id: z.number().int().positive(), category: z.string(), remember: z.boolean().default(true) }).strip(),
  write: true,
  run: async (a, ctx) => {
    if (!(await ctx.db.select({ id: transactions.id }).from(transactions).where(eq(transactions.id, a.transaction_id)).limit(1)).length) throw new Error(`no transaction ${a.transaction_id}`);
    const r = await learn(ctx.db, { kind: 'category', txId: a.transaction_id, categoryId: await categoryId(ctx, a.category), remember: a.remember }, ctx.now);
    return { done: true, applied: r.applied };
  },
});

defineTool({
  name: 'rename_shop',
  description: 'Rename a shop (the name as the owner knows it) to a cleaner name, for all its transactions and receipts. Asks the owner first. Returns { done }.',
  input: z.object({ shop: z.string().trim().min(1).max(60), name: z.string().trim().min(1).max(40) }).strip(),
  write: true,
  run: async (a, ctx) => {
    const found = await findStore(ctx.db, a.shop, { cycle: cycleAt(ctx, 0), today: amsterdamDay(ctx.now) });
    if (!('store' in found)) throw new Error(`no shop called ${a.shop}`);
    await learn(ctx.db, { kind: 'shop', key: found.store.key, name: a.name }, ctx.now);
    return { done: true };
  },
});

defineTool({
  name: 'split_with_household',
  description: 'Share one bank debit with the household, half and half or by income, using the owner\'s default for its category. Asks the owner first. Returns { done }.',
  input: z.object({ transaction_id: z.number().int().positive(), mode: z.enum(['equal', 'income']).default('equal') }).strip(),
  write: true,
  run: async (a, ctx) => {
    const h = await getHousehold(ctx.db);
    if (!h) throw new Error('the owner has no household yet');
    await setShared(ctx.db, { kind: 'transaction', id: a.transaction_id }, true, { payerId: h.myMemberId, split: { mode: a.mode } }, ctx.now);
    return { done: true };
  },
});

defineTool({
  name: 'make_rule',
  description: 'From now on file a shop under a category (a category key such as koffie), and file its earlier transactions the same way. Asks the owner first. Returns { done, applied }.',
  input: z.object({ shop: z.string().trim().min(1).max(60), category: z.string() }).strip(),
  write: true,
  run: async (a, ctx) => {
    const found = await findStore(ctx.db, a.shop, { cycle: cycleAt(ctx, 0), today: amsterdamDay(ctx.now) });
    if (!('store' in found)) throw new Error(`no shop called ${a.shop}`);
    const [t] = await ctx.db.select({ id: transactions.id }).from(transactions).where(eq(transactions.merchantKey, found.store.key)).orderBy(desc(transactions.bookingDate)).limit(1);
    if (!t) throw new Error(`no transaction at ${a.shop}`);
    const r = await learn(ctx.db, { kind: 'category', txId: t.id, categoryId: await categoryId(ctx, a.category), remember: true }, ctx.now);
    return { done: true, applied: r.applied };
  },
});

defineTool({
  name: 'add_agenda_item',
  description: 'Add an appointment (with a time) or a to-do (a day) to the Agenda: date yyyy-MM-dd, optional time HH:mm. Asks the owner first. Returns { done, id }.',
  input: z.object({ title: z.string().trim().min(1).max(120), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/).optional(), kind: z.enum(['appointment', 'action']).optional() }).strip(),
  write: true,
  run: async (a, ctx) => {
    const kind = a.kind ?? (a.time ? 'appointment' : 'action');
    const dup = (await ctx.db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.source, 'manual'), eq(tasks.title, a.title), eq(tasks.status, 'open'), kind === 'appointment' ? eq(tasks.startsAt, `${a.date}T${a.time ?? '00:00'}`) : eq(tasks.dueAt, a.date))).limit(1))[0];
    if (dup) return { done: true, id: dup.id };
    return { done: true, id: await addManualTask(ctx.db, kind === 'appointment' ? { kind, title: a.title, startsAt: `${a.date}T${a.time ?? '00:00'}` } : { kind, title: a.title, dueAt: a.date }, ctx.now) };
  },
});

defineTool({
  name: 'save_wish',
  description: 'Save a later purchase as a wish: label 1–80 characters, amount_cents integer cents > 0. Asks the owner first. Returns { done, id }.',
  input: z.object({ label: z.string().trim().min(1).max(80), amount_cents: z.number().int().positive() }).strip(),
  write: true,
  run: async (a, ctx) => ({ done: true, id: (await recentWishId(ctx.db, a.label, a.amount_cents, ctx.now)) ?? (await addWish(ctx.db, { label: a.label, amountCents: a.amount_cents }, ctx.now)) }),
});
```

`NOUNS` in `chat.ts` gains `recategorise: 'transactions', rename_shop: 'shops', split_with_household: 'shared-costs', make_rule: 'rules', add_agenda_item: 'agenda', save_wish: 'wishes'` (string ids from the prototype dictionaries; Task 15 adds the missing ones: `shared-costs`, `rules`, `agenda`, `wishes` if `design/strings.json` lacks them). `useChat.ts` `confirmCopy(name, args, categoryLabel, lang)` gets one case per new tool with a title and a body that states the effect in the owner's words ("File Cafe Zon under Eating out? Earlier rows follow." / "Rename the shop to Zon?" / "Share this payment with Sara? Your share is half." / "File every Cafe Zon payment under Eating out?" / "Add Dentist, Thu 8 Oct 14:30, to the Agenda?" / "Save Headphones € 129 as a wish?"), using the Task 15 composed patterns. The system prompt (`prompts/chat.ts`) adds one paragraph: the actions exist, each asks the owner first, never ask in prose instead of calling the tool, never claim something was done before the tool result says so, there is no way to pay, transfer or settle.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/integrations/llm src/hooks`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/integrations/llm src/hooks/useChat.ts
git commit -m "Assistant: six confirmed actions through the repo functions the screens use, and no way to move money" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 13: Assistant answers link into the screens

**Files:**
- Create: `src/integrations/llm/links.ts`
- Modify: `src/integrations/llm/tools/read.ts` (selected tools add `open`), `src/hooks/useChat.ts` (links in the message model), `src/screens/Chat.tsx` and `src/components/ChatBubble.tsx` (link chips)
- Test: `src/integrations/llm/__tests__/links.test.ts`

**Interfaces:**
- Consumes: tool result JSON (envelope) from `runTool`.
- Produces:
  - `interface ChatLink { route: string; label: string }`
  - `linksFromToolResults(results: { name: string; json: string }[]): ChatLink[]` — de-duplicated, at most 4, only routes in `ALLOWED_ROUTE_PREFIXES = ['/money', '/plan', '/agenda', '/shopping', '/stores', '/transactions', '/receipts', '/insights', '/settings']`; a result's `open: { route, label }` object (a string pair) becomes a link; anything else is ignored.
  - Read tools set `open`: `get_cycle_summary` → `{ route: '/', label: 'Today' }` no; use these exactly: `get_upcoming` → `/agenda`, `get_commitments` → `/plan/fixed`, `get_liabilities` → `/plan/outstanding`, `get_goals` → `/plan/goals`, `store_spend` → `/stores`, `get_leaks` → `/insights/leaks`, `compare_cycles` → `/insights/compare`, `query_transactions` → `/transactions`; labels are the English noun ids rendered later through `t()` (the field carries a string id, not text).

- [ ] **Step 1: Write the failing test**

```ts
import { linksFromToolResults } from '../links';

test('links come only from the allowed routes, once each, at most four', () => {
  const r = (route: string, label = 'what-is-coming') => ({ name: 'x', json: JSON.stringify({ open: { route, label } }) });
  const links = linksFromToolResults([r('/agenda'), r('/agenda'), r('/plan/fixed'), r('/money'), r('/stores'), r('/transactions'), r('https://evil.example/x'), r('//evil'), r('/settings/ai')]);
  expect(links.map((l) => l.route)).toEqual(['/agenda', '/plan/fixed', '/money', '/stores']);
});

test('a result without open, with a broken shape or invalid JSON gives no link', () => {
  expect(linksFromToolResults([{ name: 'a', json: '{}' }, { name: 'b', json: 'not json' }, { name: 'c', json: JSON.stringify({ open: { route: 5, label: 'x' } }) }])).toEqual([]);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/integrations/llm/__tests__/links.test.ts`
Expected: FAIL with "Cannot find module '../links'".

- [ ] **Step 3: Implement**

```ts
// src/integrations/llm/links.ts
export interface ChatLink { route: string; label: string }
const ALLOWED_ROUTE_PREFIXES = ['/money', '/plan', '/agenda', '/shopping', '/stores', '/transactions', '/receipts', '/insights', '/settings'];
const MAX = 4;

/** The screens an answer can open: only routes inside the app's own areas, taken from what the tools returned, never from the model's prose. */
export function linksFromToolResults(results: { name: string; json: string }[]): ChatLink[] {
  const out: ChatLink[] = [];
  for (const r of results) {
    let open: unknown;
    try { open = (JSON.parse(r.json) as { open?: unknown }).open; } catch { continue; }
    const o = open as { route?: unknown; label?: unknown } | undefined;
    if (!o || typeof o.route !== 'string' || typeof o.label !== 'string') continue;
    if (!ALLOWED_ROUTE_PREFIXES.some((p) => o.route === p || (o.route as string).startsWith(`${p}/`))) continue;
    if (out.some((l) => l.route === o.route)) continue;
    out.push({ route: o.route, label: o.label });
    if (out.length === MAX) break;
  }
  return out;
}
```

In `read.ts`, the `run` of each tool in the Produces list wraps its result with `open`: e.g. `get_upcoming` returns `envelope(ctx, 0, { items, balance_after_cents, open: { route: '/agenda', label: 'what-is-coming' } })` (the `assertMinimised` guard accepts these two plain strings; confirm with the existing `tools.test.ts` that it does and that no amount or name leaks into `open`). `useChat.ts` collects `tool_result` messages of the turn into `linksFromToolResults` and stores `links` on the assistant message; `ChatBubble` renders them as `Chip`s that `router.push(link.route)` with `t(label, lang)` as text. A route outside the allow list is not rendered even if a tool returned it.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/integrations/llm src/hooks src/screens src/components`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/integrations/llm src/hooks src/screens src/components
git commit -m "Assistant: answers link into the screens they talk about" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Per-feature privacy statements

**Files:**
- Create: `src/integrations/llm/privacy.ts`
- Modify: `src/integrations/classifier/*` task list read (no change), `src/hooks/useSettingWrite.ts` if needed
- Test: `src/integrations/llm/__tests__/privacy.test.ts`

**Interfaces:**
- Consumes: the `ModelTask` union (`src/integrations/model/types.ts`), the classifier task names in `src/engine/classifierTasks.ts`, `getSetting`/`setSetting`.
- Produces:
  - `askFirstUse(db: Db, feature: AiFeature, show: () => Promise<boolean>): Promise<boolean>` — true without asking when the feature was seen; else `show()` (the dialog) and, on true, `markFirstUse`; false when the owner says Not now (and it asks again next time).
  - `type AiFeature = 'categorise' | 'receipt-photos' | 'products' | 'mail' | 'stores' | 'assistant' | 'messages' | 'recurring'`
  - `interface Statement { feature: AiFeature; stays: string[]; sent: string[]; tasks: string[] }` — `stays` and `sent` are i18n ids of one short phrase each ("receipt-text" etc., listed in Task 15); `tasks` are the `ModelTask`s and classifier task names the feature runs.
  - `STATEMENTS: readonly Statement[]` (the table below), `statementFor(feature): Statement`
  - `needsFirstUse(db, feature): Promise<boolean>`, `markFirstUse(db, feature): Promise<void>` (setting `privacy.seen.<feature>`).

The table (every id is added to the prototype in Task 15):

| feature | sent to the provider | stays on the phone | tasks |
|---|---|---|---|
| categorise | shop name and the amount band | bank text, IBANs, balances | `categorise`, classifier `categorise` |
| receipt-photos | the receipt photo | everything else | `receiptVision` |
| products | product names from receipts | prices, shops, dates | `itemKinds`, classifier `itemProducts` |
| mail | sender domain and the mail text the feature needs (orders, invoices, appointments), reduced | the mailbox, other mail, passwords | `mailClassify`, `mailExtract`, `mailTask` |
| stores | shop names that are not a person's | amounts, dates | `storeInsight`, classifier `storeMatch` |
| assistant | your question, and the figures the answer needs | the database, bank text | `chat`, `explain` |
| messages | the week's numbers (payments, left to spend) | names of people, bank text | `messages` |
| recurring | recurring payee names and cadence | amounts of single payments | classifier `recurring` |

- [ ] **Step 1: Write the failing test**

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { MODEL_TASKS } from '@/integrations/model';
import { STATEMENTS, askFirstUse, markFirstUse, needsFirstUse, statementFor } from '../privacy';
import { CLASSIFIER_TASKS } from '@/engine/classifierTasks';

test('every model task and every classifier task belongs to exactly one feature statement', () => {
  const claimed = STATEMENTS.flatMap((s) => s.tasks);
  expect(new Set(claimed).size).toBe(claimed.length);
  for (const t of MODEL_TASKS) expect(claimed).toContain(t);
  for (const t of Object.keys(CLASSIFIER_TASKS)) expect(claimed).toContain(t);
});

test('each statement says what is sent and what stays, in ids', () => {
  for (const s of STATEMENTS) { expect(s.sent.length).toBeGreaterThan(0); expect(s.stays.length).toBeGreaterThan(0); }
  expect(statementFor('mail').sent.join()).not.toMatch(/body|raw/);
});

test('a feature asks on first use only', async () => {
  const { db } = makeTestDb();
  expect(await needsFirstUse(db, 'assistant')).toBe(true);
  await markFirstUse(db, 'assistant');
  expect(await needsFirstUse(db, 'assistant')).toBe(false);
  expect(await needsFirstUse(db, 'messages')).toBe(true);
});

test('askFirstUse: Continue runs and is remembered; Not now blocks and asks again', async () => {
  const { db } = makeTestDb();
  const show = jest.fn(async () => true);
  expect(await askFirstUse(db, 'assistant', show)).toBe(true);
  expect(await askFirstUse(db, 'assistant', show)).toBe(true);
  expect(show).toHaveBeenCalledTimes(1);
  const no = jest.fn(async () => false);
  expect(await askFirstUse(db, 'messages', no)).toBe(false);
  expect(await askFirstUse(db, 'messages', no)).toBe(false);
  expect(no).toHaveBeenCalledTimes(2);
});
```

(`MODEL_TASKS` and `CLASSIFIER_TASKS`: if the code only has the TypeScript union `ModelTask`, add `export const MODEL_TASKS: readonly ModelTask[] = [...]` next to it in `src/integrations/model/types.ts` typed `as const satisfies readonly ModelTask[]` plus a compile-time check that the array covers the union; and use the keys/names exported by `src/engine/classifierTasks.ts`, reading that file's export first.)

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/integrations/llm/__tests__/privacy.test.ts`
Expected: FAIL with "Cannot find module '../privacy'".

- [ ] **Step 3: Implement**

```ts
// src/integrations/llm/privacy.ts
import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';

export type AiFeature = 'categorise' | 'receipt-photos' | 'products' | 'mail' | 'stores' | 'assistant' | 'messages' | 'recurring';
export interface Statement { feature: AiFeature; stays: string[]; sent: string[]; tasks: string[] }

// i18n ids of one short phrase each; the English text is in the prototype (Task 15) and is the only wording.
export const STATEMENTS: readonly Statement[] = [
  { feature: 'categorise', sent: ['p-shop-name', 'p-amount-band'], stays: ['p-bank-text', 'p-ibans-balances'], tasks: ['categorise'] },
  { feature: 'receipt-photos', sent: ['p-receipt-photo'], stays: ['p-everything-else'], tasks: ['receiptVision'] },
  { feature: 'products', sent: ['p-product-names'], stays: ['p-prices-shops-dates'], tasks: ['itemKinds', 'itemProducts'] },
  { feature: 'mail', sent: ['p-sender-domain', 'p-mail-text-reduced'], stays: ['p-mailbox-other-mail', 'p-passwords'], tasks: ['mailClassify', 'mailExtract', 'mailTask'] },
  { feature: 'stores', sent: ['p-shop-names'], stays: ['p-amounts-dates'], tasks: ['storeInsight', 'storeMatch'] },
  { feature: 'assistant', sent: ['p-your-question', 'p-figures-answer-needs'], stays: ['p-database', 'p-bank-text'], tasks: ['chat', 'explain'] },
  { feature: 'messages', sent: ['p-weeks-numbers'], stays: ['p-names-of-people', 'p-bank-text'], tasks: ['messages'] },
  { feature: 'recurring', sent: ['p-payee-names-cadence'], stays: ['p-single-payment-amounts'], tasks: ['recurring'] },
];
export const statementFor = (f: AiFeature): Statement => STATEMENTS.find((s) => s.feature === f)!;

const seenKey = (f: AiFeature) => `privacy.seen.${f}`;
export const needsFirstUse = async (db: Db, f: AiFeature): Promise<boolean> => (await getSetting<boolean>(db, seenKey(f))) !== true;
export const markFirstUse = (db: Db, f: AiFeature): Promise<void> => setSetting(db, seenKey(f), true);

export async function askFirstUse(db: Db, f: AiFeature, show: () => Promise<boolean>): Promise<boolean> {
  if (!(await needsFirstUse(db, f))) return true;
  if (!(await show())) return false;
  await markFirstUse(db, f);
  return true;
}
```

(The classifier task names in the `tasks` arrays must be exactly the names `src/engine/classifierTasks.ts` lists; adjust `'itemProducts'`, `'storeMatch'`, `'recurring'` to its real keys when you read it, and keep the test's two-way check green.)

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/integrations`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/integrations
git commit -m "Privacy: one statement per AI feature, pinned to the task lists so a new task cannot ship without one" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 15: Prototype: Settings → Assistant privacy, first-use, messages, confirms, quick entry

**Files:**
- Modify: `prototype/parts/4-insights-settings.html` and `4c-extra-screens.html` (Settings → Assistant), `5b-extra-sheets.html` (Cash sheet quick entry, category sheet), `4b-extra-screens.html` (Inbox rows), `prototype/parts/5-sheets.html` or the chat dialog frames (confirm variants), `prototype/parts/10-extra-i18n.html`, `tools/design-sync/tests/routes.json`
- Regenerated: `design/`, `i18n/`, `theme/`, `design/reference/**`

**Interfaces:**
- Consumes: the C3 Settings → Assistant frame id (find it in `design/screens.json`); the existing `Dialog/chat-confirm` frame.
- Produces (ids, `planned` in `routes.json` until Task 16): `settings-assistant-privacy` (`/settings/assistant?state=privacy`), `dlg-ai-first-use` (dialog `ai-first-use`), `inbox-look-ahead`, `inbox-payday-summary`, `inbox-savings-hint`, `inbox-double-charge`, `inbox-settle-recorded` is C8's, `dlg-chat-confirm-recategorise`, `dlg-chat-confirm-rename`, `dlg-chat-confirm-share`, `dlg-chat-confirm-rule`, `dlg-chat-confirm-agenda`, `dlg-chat-confirm-wish`, `sh-cash-quick` (the Cash sheet with the quick field), `sh-category-remember` (the category sheet with "Remember this shop"), `chat-links` (an answer with link chips).

- [ ] **Step 1: Edit the frames.**
  1. **Settings → Assistant**: under the provider rows add a section "What each feature sends" with one `PrivacyRow` per feature: title (the feature name: "Sorting payments", "Reading receipt photos", "Product names", "Mail", "Shops", "Assistant", "Messages", "Recurring payments"), then "Sent: …" and "Stays on your phone: …" lines from the table in Task 14 (English below).
  2. **`dlg-ai-first-use`**: title "Before the {feature} uses AI", body "Sent: {list}. Stays on your phone: {list}.", buttons "Continue" (default) and "Not now".
  3. **Inbox rows** (the existing `AlertRow` component): look-ahead "Your week ahead" / "2 payments (€ 1.108,00), 1 appointment, 1 to-do. € 692,00 left after them." with "Open" action; payday summary "Period done: you kept € 312,00" with the body from Task 9; savings hint "Coffee 6× at Albert Heijn € 4,79; Lidl € 3,99" / "You could keep about € 4,80 over the same purchases."; double charge "Shop € 25,99" / "Charged twice in two days. Check your bank."
  4. **Chat confirms**: the six `Dialog/chat-confirm` variants with the Task 12 titles and bodies; buttons "Yes, do it" / "No".
  5. **`sh-cash-quick`**: the Cash sheet gets a single text field "What and how much, e.g. lunch 14,50" above the existing amount and category fields; the category row reads "Chosen for you" with the category chip after the entry is parsed (and "Change" opens the picker).
  6. **`sh-category-remember`**: the category sheet gets a switch "Remember this shop" (on) with the line "Earlier and later payments follow."
  7. **`chat-links`**: an assistant bubble followed by two chips "Agenda" and "Fixed costs".
- [ ] **Step 2: NL and AR strings** above the anchors in `prototype/parts/10-extra-i18n.html`. Features and statements, each `'English':'Dutch'` then `'English':'Arabic'`:
  - "What each feature sends" / "Wat elke functie verstuurt" / "ما ترسله كل ميزة"; "Sorting payments" / "Betalingen sorteren" / "فرز المدفوعات"; "Reading receipt photos" / "Bonfoto's lezen" / "قراءة صور الإيصالات"; "Product names" / "Productnamen" / "أسماء المنتجات"; "Mail" keeps its entry; "Shops" / "Winkels" / "المتاجر"; "Assistant" / "Assistent" / "المساعد"; "Messages" / "Berichten" / "الرسائل"; "Recurring payments" / "Terugkerende betalingen" / "المدفوعات المتكررة".
  - Statement phrases (ids `p-…` come from the English text): "the shop name" / "de winkelnaam" / "اسم المتجر"; "the amount, rounded to a band" / "het bedrag, afgerond op een klasse" / "المبلغ مقرّبًا إلى فئة"; "bank text" / "banktekst" / "نص البنك"; "IBANs and balances" / "IBAN's en saldi" / "أرقام الحساب والأرصدة"; "the receipt photo" / "de bonfoto" / "صورة الإيصال"; "everything else" / "al het andere" / "كل ما عدا ذلك"; "product names from receipts" / "productnamen van bonnen" / "أسماء المنتجات من الإيصالات"; "prices, shops and dates" / "prijzen, winkels en data" / "الأسعار والمتاجر والتواريخ"; "the sender's domain" / "het domein van de afzender" / "نطاق المُرسِل"; "the mail text the feature needs, shortened" / "de mailtekst die de functie nodig heeft, ingekort" / "نص الرسالة الذي تحتاجه الميزة، مختصرًا"; "the mailbox and all other mail" / "de mailbox en alle andere mail" / "صندوق البريد وكل الرسائل الأخرى"; "passwords" / "wachtwoorden" / "كلمات المرور"; "shop names that are not a person's" / "winkelnamen die niet van een persoon zijn" / "أسماء متاجر ليست لأشخاص"; "amounts and dates" / "bedragen en data" / "المبالغ والتواريخ"; "your question" / "je vraag" / "سؤالك"; "the figures the answer needs" / "de cijfers die het antwoord nodig heeft" / "الأرقام التي يحتاجها الجواب"; "the database" / "de database" / "قاعدة البيانات"; "the week's numbers" / "de cijfers van de week" / "أرقام الأسبوع"; "names of people" / "namen van personen" / "أسماء الأشخاص"; "payee names and how often they repeat" / "namen van ontvangers en hoe vaak ze terugkomen" / "أسماء المستفيدين وتكرارهم"; "amounts of single payments" / "bedragen van losse betalingen" / "مبالغ المدفوعات المنفردة".
  - Dialog and rows: "Continue" / "Doorgaan" / "متابعة"; "Not now" / "Nu niet" / "ليس الآن"; "Yes, do it" / "Ja, doe het" / "نعم، نفّذ"; "Your week ahead" / "Je week vooruit" / "أسبوعك القادم"; "Nothing is due this week." / "Er is deze week niets te betalen." / "لا شيء مستحق هذا الأسبوع."; "Charged twice in two days. Check your bank." / "Twee keer afgeschreven in twee dagen. Controleer je bank." / "تم الخصم مرتين خلال يومين. راجع بنكك."; "You could keep about {amount} over the same purchases." as a rule; "Compare before the notice date." / "Vergelijk vóór de opzegdatum." / "قارن قبل تاريخ الإخطار."; "What and how much, e.g. lunch 14,50" / "Wat en hoeveel, bijv. lunch 14,50" / "ماذا وكم، مثلًا غداء ١٤٫٥٠"; "Chosen for you" / "Voor je gekozen" / "تم اختياره لك"; "Remember this shop" / "Onthoud deze winkel" / "تذكّر هذا المتجر"; "Earlier and later payments follow." / "Eerdere en latere betalingen volgen." / "تتبعها المدفوعات السابقة واللاحقة."
  - Rules (English-anchored, with Dutch and Arabic partners at the same index; names and amounts wrapped in `kept()`): the look-ahead body ("N payments (€ A), N appointments, N to-dos. € L left after them." with its singular forms), the payday title ("Period done: you kept € N" and "Period done: you spent € N more than came in") and body ("In € A, out € B, saved € C. Most at S (€ D). Next: € L left to spend, N payments due this week."), the hint title ("P N× at A € X; B € Y"), the six confirm titles and bodies from Task 12, "Sent: …" and "Stays on your phone: …", "Before the F uses AI".
- [ ] **Step 3: Rebuild.** Run `python prototype/build.py` (Expected: builds). Check EN, NL, AR (RTL), light and dark; amounts and shop names never mirror.
- [ ] **Step 4: Regenerate and list the frames.** Run `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`. Add each id from the Produces list to `tools/design-sync/tests/routes.json` as `planned` with its route and label. Add the English strings the earlier tasks reference to be sure they exist: `your-week-ahead`, `charged-twice-in-two-days-check-your-bank`, and the `p-…` ids appear as generated ids (`design/strings.json`); copy the exact ids into `src/integrations/llm/privacy.ts` if the generator spelled them differently.
- [ ] **Step 5: Check and commit**

Run: `node tools/design-sync/check-drift.mjs`
Expected: complete.

```bash
git add prototype tools/design-sync/tests/routes.json design i18n theme
git commit -m "Prototype: privacy per feature, first-use dialog, AI messages in the Inbox, Assistant confirms and links, quick cash entry" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 16: App: privacy screen, first use, messages, confirms, quick entry, remember

**Files:**
- Modify: Settings → Assistant screen (`src/screens/settings/Ai.tsx` or its C3 successor), `src/components/sheets/Cash.tsx`, the category sheet (`src/components/sheets/CategoryPicker.tsx` or the file `grep -rn "applyToEarlier" src/components src/hooks` finds), `src/hooks/useSetCategory.ts`, `src/hooks/useChat.ts`, `src/components/ChatBubble.tsx`, `src/services/alerts/copy.ts` (final strings), `src/state/overlay.ts` (dialog `ai-first-use`), a `useAiFirstUse` hook
- Test: `src/screens/settings/__tests__/Ai.test.tsx` (extend), `src/hooks/__tests__/useAiFirstUse.test.tsx`, `src/components/sheets/__tests__/Cash.test.tsx`

**Interfaces:**
- Consumes: `STATEMENTS`, `needsFirstUse`, `markFirstUse` (Task 14); `parseQuickEntry`, `recordManualEntry` (Task 4); `learn` (Task 7); `confirmCopy`; the frames of Task 15.
- Produces: `useAiFirstUse(feature: AiFeature): { ask(): Promise<boolean> }` — resolves true when the feature may run (already seen, or the owner pressed Continue), false on Not now; used before the first Assistant question, the first photo scan, the first mail connect and the first message with AI prose; `useAddCash` accepts `{ text }` (quick entry) as well as `{ amountCents, categoryKey, note }`.

- [ ] **Step 1: Write the failing tests** (the logic is already tested in Tasks 4 and 14; these pin the screens)

```tsx
// src/screens/settings/__tests__/Ai.test.tsx (added)
import { render } from '@testing-library/react-native';
import { STATEMENTS } from '@/integrations/llm/privacy';
import { AiPrivacy } from '../Ai';

test('one row per feature, each with its Sent and Stays lines', () => {
  const { getAllByTestId, getAllByText } = render(<AiPrivacy />);
  expect(getAllByTestId('privacy-row')).toHaveLength(STATEMENTS.length);
  expect(getAllByText(/^Sent:/)).toHaveLength(STATEMENTS.length);
  expect(getAllByText(/^Stays on your phone:/)).toHaveLength(STATEMENTS.length);
});
```

```tsx
// src/hooks/__tests__/useAiFirstUse.test.tsx
import { renderHook, act } from '@testing-library/react-native';
import { useAiFirstUse } from '../useAiFirstUse';

const askFirstUse = jest.fn(async (_db: unknown, _f: string, show: () => Promise<boolean>) => show());
jest.mock('@/integrations/llm/privacy', () => ({ askFirstUse: (...a: [unknown, string, () => Promise<boolean>]) => askFirstUse(...a) }));
jest.mock('@/data/db', () => ({ getDb: () => ({}) }));
const openDialog = jest.fn((_id: string, props: { resolve: (ok: boolean) => void }) => props.resolve(true));
jest.mock('@/state/overlay', () => ({ useOverlay: { getState: () => ({ openDialog }) } }));

test('the hook shows the ai-first-use dialog for the feature and returns the answer it got', async () => {
  const { result } = renderHook(() => useAiFirstUse('assistant'));
  expect(await act(() => result.current.ask())).toBe(true);
  expect(openDialog).toHaveBeenCalledWith('ai-first-use', expect.objectContaining({ feature: 'assistant' }));
});
```

```tsx
// src/components/sheets/__tests__/Cash.test.tsx
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { Cash } from '../Cash';

const mutate = jest.fn(async () => ({ id: 1, categoryKey: 'uiteten' }));
jest.mock('@/hooks/usePlanWrites', () => ({ useAddCash: () => ({ mutateAsync: mutate, isPending: false }) }));

test('typing a line in the quick field saves it as text, with no category picked', async () => {
  const { getByTestId, getByRole } = render(<Cash />);
  fireEvent.changeText(getByTestId('cash-quick'), 'lunch 14,50');
  fireEvent.press(getByRole('button', { name: /save/i }));
  await waitFor(() => expect(mutate).toHaveBeenCalledWith({ text: 'lunch 14,50' }));
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx jest src/screens/settings/__tests__/Ai.test.tsx src/hooks/__tests__/useAiFirstUse.test.tsx src/components/sheets/__tests__/Cash.test.tsx`
Expected: FAIL (`AiPrivacy`, `useAiFirstUse` and the quick field do not exist).

- [ ] **Step 3: Build from the frames**
  1. `AiPrivacy` renders `STATEMENTS` through `t(id, lang)` (ids from Task 15); `src/hooks/useAiFirstUse.ts` is `useAiFirstUse(feature) => ({ ask: () => askFirstUse(getDb(), feature, () => new Promise<boolean>((resolve) => useOverlay.getState().openDialog('ai-first-use', { feature, resolve }))) })` (the dialog's Continue calls `resolve(true)`; Not now and dismiss call `resolve(false)`); call it in: the first Assistant send in `useChat.ts`, the first scan in `useScan.ts` before `runReceiptPipeline`, the mail connect flow, and `addMessageProse`'s caller is not asked (messages run only for owners who ticked the feature in Settings → Assistant; the Assistant section has one switch per feature, default off for `messages`, and `needsFirstUse` shows the dialog when it is switched on).
  2. Cash sheet: the quick text field calls `parseQuickEntry`; a valid parse fills note and amount and shows the "Chosen for you" category after save; invalid input keeps the sheet open with the field's own error. `useAddCash` branches: `{ text }` → `recordQuickText` (a null result shows the field's own error and writes nothing); the old shape still works. The quick field has `testID="cash-quick"`.
  3. Category sheet: the "Remember this shop" switch (default on) maps to `learn(db, { kind: 'category', txId, categoryId, remember })` in `useSetCategory`; rename-shop and product-correction flows call `learn` too (`kind: 'shop'`, `kind: 'product'`).
  4. Inbox rows for the new kinds open their routes; `ChatBubble` renders `links` chips.
- [ ] **Step 4: Run, capture references, check drift**

Run: `npx tsc --noEmit && npx jest src/components src/hooks src/screens src/services`
Expected: PASS.
Run: `npm run visual:static`; then `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "privacy|ai-first-use|inbox-look-ahead|inbox-payday|inbox-savings|inbox-double|chat-confirm|cash-quick|category-remember|chat-links"` updating references for the new frames; set their `routes.json` status to `done`; `node tools/design-sync/check-drift.mjs`.
Expected: complete.

- [ ] **Step 5: Commit**

```bash
git add src app tools/design-sync design
git commit -m "AI on every input in the app: privacy per feature, first use, AI messages, confirmed Assistant actions, quick entry, remember this shop" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 17: Gates, live check and emulator pass

**Files:** no product code.

- [ ] **Step 1: Gates.**
  - `npx tsc --noEmit` — Expected: no errors.
  - `node tools/design-sync/check-drift.mjs` — Expected: complete.
  - `npm test -- --ci` — Expected: green; name any flake and re-run it alone.
  - `npm run visual:static` and `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts` — Expected: all pass in EN, NL, AR.
  - Boundary tests: `npx jest src/__tests__/adapterBoundaries.test.ts src/integrations` — Expected: green (the pipeline and messages import no vendor).
- [ ] **Step 2: Pipeline equivalence.** Run the sync against the demo fixtures twice (`npx jest src/services/sync`) and open `Settings → Diagnostics`: every run lists the pipeline's seven steps for each source it ran (the diagnostics screen reads `PipelineReport` through the `sync_runs` rows; if it does not show them, add the step names to the run's `error` text only when a step failed). Expected: no step in `error`.
- [ ] **Step 3: Live check with an AI key (needs the owner's TypeSafe key on the phone, per the spec).** On the dev client on `kompas-p8` with the key set: type "lunch 14,50" in the Cash sheet and see the category chosen; ask the Assistant "file Cafe Zon under eating out", see the confirm dialog, decline and see no change, then accept and see the change; trigger a Monday look-ahead by setting the device date (Settings → Developer is not available; use `adb shell date` on the AVD) and see the line with fixed text, then with the prose sentence after the next sync. Without a key: the same line with fixed sentences only. Screenshot each.
- [ ] **Step 4: Emulator pass on `kompas-p8`.** Settings → Assistant shows the privacy rows and the first-use dialog; Inbox shows the new rows; the Cash sheet quick entry works; status bar not clipped.
- [ ] **Step 5: Commit any gate fixes** (each with its test) and hand over.

```bash
git status
git commit --allow-empty -m "AI on every input: gates green, live check recorded" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Self-review (written after the plan)

- **Spec coverage:** one pipeline for every source including manual (Tasks 1 to 5); the seven steps named (Task 1) and each wrapped (2, 3, 4, 5, 6); learning from every correction kind with a per-kind audit (7, 16); the weekly look-ahead Monday 8:00 (8), the payday summary the day the salary books (9), savings hints at most one a week from receipts, prices and contract end dates (10), no-key fallbacks (8 to 10 fixed sentences, 11 prose only with a model); the Assistant acting only after confirm through repo functions, no money (12), answers with links (13); per-feature privacy statements shown on first use (14, 15, 16). Success-criteria line "No implementation word on a screen" is met by using only the names from the spec table (Receipt, Shop, Fixed cost, Assistant, Agenda).
- **Placeholders:** none left; Task 2's moved blocks are named by the comments they carry today, and Task 3's three adoptions say exactly which lines they replace. The few "read this export first" notes (itemAnalytics rankers, `RefineResult` fields, classifier task names) tell the engineer which file holds the names and what to match.
- **Type consistency:** `InputSource`, `PipelineBatch`, `PipelineCtx`, `Step`, `Steps`, `StepReport`, `Check`, `Correction`, `Hint`, `LookAheadFacts`, `PaydayFacts`, `MessageSources`, `AiFeature`, `Statement` are spelled the same wherever they are used; step count keys (`ruled`, `llm`, `review`, `candidates`, `receiptsLinked`, `cashLinked`, `notes`) match between the steps and `legacyResult`.
- **Review Focus:** line 1 is pinned by Tasks 2, 4, 8, 11 tests (no key, throwing model, refused answer); line 2 by Tasks 7 and 12; line 3 by Task 11; line 4 by Task 5; line 5 by Task 14.
