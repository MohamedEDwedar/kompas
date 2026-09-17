# Kompas Phase 8 — Chat, Plan Generator, Health, What-if, Narration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner can ask Kompas questions that are answered from on-device tool calls (F12), get a budget proposal computed by the engine and explained by the LLM (F13), see four health figures over closed cycles (F25), move sliders on What-if and watch safe-to-spend recompute (F26), and read a validated "where did the money go" narration on Insights → Compare and in the weekly review (F35-narration).

**Architecture:** One typed tool registry (`src/integrations/llm/tools.ts`) maps tool names to zod schemas and to repo/engine functions; every result goes through a minimisation guard before it leaves the device. A small tool loop (`src/integrations/llm/chat.ts`) drives the Phase 1 adapter's function calling for at most 6 rounds and persists the thread in a `chat_messages` table. The plan generator, health score and what-if are pure functions in `src/engine/` with fixture tests; screens built in D2 switch from demo stubs to these functions. Narration is an LLM task whose output is accepted only if every euro amount in the prose appears in the input; otherwise the screen shows the numbers as a list.

**Tech Stack:** Stage 0 stack; Phase 1 `complete()` adapter (`src/integrations/llm/openaiCompatible.ts`); Phase 3–4 analytics engine (`src/engine/analytics.ts`); zod; TanStack Query mutations; drizzle migration for `chat_messages`.

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §5–§7; `kompas-phone-spec.md` §11.2, §11.7–§11.9, §13, §15.11–§15.12, §17 Phase 8, §18; `kompas-build-spec.md` §11.3–§11.4, §21.11–§21.12, §26.4–§26.5, §27.7; `kompas-ui-spec.md` §5.15–§5.17, §5.21, §5.23, §5.47; prototype `3-scan-plan.html` 183–236 (Proposal, What-if), `4-insights-settings.html` 64–71 + `7-js.html` 164–166 (Health), `4c-extra-screens.html` 76–87 (Compare + Narration), `7-js.html` 200–208 (`whatIf()`).

## Global Constraints

- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- Visual test stays green: the Proposal, What-if, Health, Compare and Chat screens keep rendering the demo dataset identically in demo mode. Engine output on the demo fixture must equal the prototype numbers (What-if hero € 412 / € 23 / € 250; Health 6 %, 0,4 mnd, 75 %, 18 %); where the fixture cannot reproduce a prototype figure, the demo hook keeps reading the fixture value and a comment names the gap.
- **Numbers come from the engine or SQL only. The LLM explains.** No tool returns free-form SQL; no prose path computes a total.
- **Data minimisation (phone spec §4.2):** tool results and narration inputs never contain IBANs, account-holder names, `description_raw`, or raw transaction dumps beyond `limit`. Enforced by `assertMinimised()` in every tool (Task 1) and by a test per tool.
- Tool loop: max 6 rounds; write tools (`add_to_wishlist`, `log_cash`, `acknowledge_alert`) require an in-app confirmation before they execute.
- Every tool result carries `as_of` (ISO timestamp from the clock) and `cycle` (`{ start, end }`), amounts in integer cents (§27.7).
- Engine files import nothing from `data/`, `integrations/` or React; they take `now: Date` and plain inputs.
- No hex/rgb literals outside `theme/`; no inline user-facing text; new strings go through the prototype (AGENTS.md §5). Chat prose from the LLM is data, not a string id.
- Commit after every task with the attribution lines from the session's system reminder.

## Interfaces assumed from earlier phases (adapt names if the executed plans differ; do not duplicate)

```ts
// Phase 1 — src/integrations/llm/openaiCompatible.ts
export type Task = 'categorise' | 'itemKinds' | 'receiptVision' | 'chat' | 'explain';
export interface ToolSpec { name: string; description: string; parameters: JsonSchema }
export type Msg = { role: 'system' | 'user' | 'assistant'; content: string } | { role: 'assistant'; content: string | null; tool_calls: { id: string; function: { name: string; arguments: string } }[] } | { role: 'tool'; tool_call_id: string; content: string };
export function complete(task: Task, messages: Msg[], opts?: { json?: boolean; schema?: ZodType; tools?: ToolSpec[]; images?: string[] }): Promise<{ content: string | null; toolCalls?: { id: string; name: string; arguments: string }[]; usage?: unknown }>;
// Phase 3 — src/engine/budget.ts (extends Stage 0)
export function cycleQuantities(i: CycleInputs): CycleQuantities; // §11.2: incomeExpectedCents, incomeReceivedCents, fixedDueCents, fixedPaidCents, provisionsCents, savingsTargetCents, variableSpentCents, liabilitiesCents, safeCents, perDayCents, pace: PaceRow[]
// Phase 3–4 — src/engine/analytics.ts (§26.3)
export function spendTree(rows, cycle, depth): SpendTree; export function ranked(...); export function compareCycles(...); export function movers(...); export function patterns(...); export function receiptCoverage(...);
// Phase 3 — src/engine/leaks.ts; Phase 6b — src/engine/purchaseCheck.ts (D1 Task 8); Phase 2 — recurring candidates repo
// Repos (Phases 1–7) — src/data/repos/*: listTransactions, listBudgetsWithSpend, listCommitments, fixedDueAndPaid, planTotals, listAlerts, listReceiptItems, listGoals, listLiabilities, listContracts, listCalendar, listCandidates, listReferenceBudgets, listClosedCycles, getCycleRows(cycleId)
```

## File structure created by this phase

```
src/integrations/llm/tools.ts                registry, defineTool(), toolSpecs(), runTool(), assertMinimised()
src/integrations/llm/tools/read.ts           read-only tools (cycle, transactions, plan, alerts, analysis)
src/integrations/llm/tools/write.ts          add_to_wishlist, log_cash, acknowledge_alert (confirmable)
src/integrations/llm/chat.ts                 runChat(): tool loop, persistence, events
src/integrations/llm/prompts/chat.ts         system prompt (§13.4 + §27.7 lines)
src/integrations/llm/prompts/explain.ts      plan explanation + narration prompts
src/integrations/llm/narration.ts            explainWhereMoneyWent(), validateNarration()
src/integrations/llm/__tests__/              tools.test.ts, chat.test.ts, narration.test.ts
src/engine/plan.ts                           propose(), simulate()
src/engine/health.ts                         healthFor(), healthSeries()
src/engine/__tests__/plan.test.ts · health.test.ts
src/data/schema.ts (+ migration 000N)        chat_messages
src/data/repos/chat.ts · health.ts           thread persistence; health_scores read/write
src/hooks/useChat.ts · useProposal.ts · useWhatIf.ts · useHealth.ts · useNarration.ts   (replace D2/D3 demo stubs)
src/app/sync/cycleClose.ts (modify)          write health_scores + narration alert on close
tests/fixtures/llm/chat/*.json · narration/*.json · plan/*.json
```

---

### Task 1: Tool registry, result envelope and the minimisation guard

**Files:**
- Create: `src/integrations/llm/tools.ts`, `src/integrations/llm/__tests__/tools.test.ts`

**Interfaces:**
- Consumes: `getDb()`, `getClock()`, `cycleFor()`, `getSetting()`.
- Produces:
  ```ts
  export interface ToolCtx { db: Db; now: Date; payday: number; lang: Lang }
  export interface ToolDef<I extends ZodTypeAny, O> { name: string; description: string; input: I; write?: boolean; run(args: z.infer<I>, ctx: ToolCtx): Promise<O> }
  export function defineTool<I extends ZodTypeAny, O>(d: ToolDef<I, O>): ToolDef<I, O>;
  export const registry: Map<string, ToolDef<any, any>>;          // filled by tools/read.ts and tools/write.ts
  export function toolSpecs(): ToolSpec[];                         // zod → JSON schema for the adapter
  export function runTool(name: string, rawArgs: string, ctx: ToolCtx): Promise<{ ok: true; json: string } | { ok: false; error: string }>;
  export function envelope<T>(ctx: ToolCtx, cycleOffset: number, data: T): T & { as_of: string; cycle: { start: string; end: string } };
  export function assertMinimised(v: unknown): void;               // throws on IBAN, forbidden keys, > 200 rows
  export function cycleAt(ctx: ToolCtx, offset: number): Cycle;    // offset 0 = current, -1 = previous
  ```
- `assertMinimised` forbids keys `iban`, `counterpartyIban`, `counterpartyName`, `descriptionRaw`, `accountHolder`, values matching `/\b[A-Z]{2}\d{2}[A-Z0-9]{4}\d{7}([A-Z0-9]?){0,16}\b/`, and arrays longer than 200.

- [ ] **Step 1: Write the failing tests**

```ts
import { z } from 'zod';
import { defineTool, registry, runTool, assertMinimised, envelope, toolSpecs } from '../tools';
const ctx = { db: {} as any, now: new Date('2026-09-13T12:00:00+02:00'), payday: 24, lang: 'nl' as const };

test('assertMinimised rejects IBANs, forbidden keys and dumps', () => {
  expect(() => assertMinimised({ a: 'NL91ABNA0417164300' })).toThrow(/IBAN/);
  expect(() => assertMinimised({ counterpartyName: 'x' })).toThrow(/forbidden/);
  expect(() => assertMinimised({ rows: new Array(201).fill(1) })).toThrow(/200/);
  expect(() => assertMinimised({ rows: [{ merchant: 'Lidl', amount_cents: -3418 }] })).not.toThrow();
});
test('envelope adds as_of and the cycle', () => {
  expect(envelope(ctx, 0, { x: 1 })).toEqual({ x: 1, as_of: ctx.now.toISOString(), cycle: { start: '2026-08-24', end: '2026-09-23' } });
});
test('runTool validates args with zod and returns JSON', async () => {
  registry.clear();
  defineTool({ name: 'echo', description: 'd', input: z.object({ n: z.number().int().min(1) }), run: async (a) => ({ n: a.n }) });
  expect(await runTool('echo', '{"n":2}', ctx)).toEqual({ ok: true, json: '{"n":2}' });
  expect((await runTool('echo', '{"n":0}', ctx)).ok).toBe(false);
  expect((await runTool('nope', '{}', ctx)).ok).toBe(false);
  expect(toolSpecs()[0].parameters).toMatchObject({ type: 'object', properties: { n: { type: 'integer' } } });
});
test('runTool refuses results that fail minimisation', async () => {
  registry.clear();
  defineTool({ name: 'leak', description: 'd', input: z.object({}), run: async () => ({ iban: 'NL91ABNA0417164300' }) });
  expect((await runTool('leak', '{}', ctx)).ok).toBe(false);
});
```

- [ ] **Step 2: Run** → `npx jest src/integrations/llm/__tests__/tools` → FAIL.

- [ ] **Step 3: Implement**

```ts
import { z, type ZodTypeAny } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema'; // npm i zod-to-json-schema
import type { Db } from '@/data/db';
import type { Lang } from '@/state/session';
import { cycleFor, type Cycle } from '@/engine/cycle';
import { addDays } from '@/lib/dates';

export interface ToolCtx { db: Db; now: Date; payday: number; lang: Lang }
export interface ToolDef<I extends ZodTypeAny, O> { name: string; description: string; input: I; write?: boolean; run(args: z.infer<I>, ctx: ToolCtx): Promise<O> }
export const registry = new Map<string, ToolDef<any, any>>();
export function defineTool<I extends ZodTypeAny, O>(d: ToolDef<I, O>) { registry.set(d.name, d); return d; }
export function toolSpecs() { return [...registry.values()].map((d) => ({ name: d.name, description: d.description, parameters: zodToJsonSchema(d.input, { target: 'openApi3' }) })); }

const FORBIDDEN = new Set(['iban', 'counterpartyIban', 'counterpartyName', 'descriptionRaw', 'accountHolder', 'counterparty_iban', 'counterparty_name', 'description_raw']);
const IBAN = /\b[A-Z]{2}\d{2}[A-Z0-9]{4}\d{7}[A-Z0-9]{0,16}\b/;
export function assertMinimised(v: unknown, path = '$'): void {
  if (Array.isArray(v)) { if (v.length > 200) throw new Error(`${path}: more than 200 rows`); v.forEach((x, i) => assertMinimised(x, `${path}[${i}]`)); return; }
  if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) { if (FORBIDDEN.has(k)) throw new Error(`${path}.${k}: forbidden key`); assertMinimised(x, `${path}.${k}`); } return; }
  if (typeof v === 'string' && IBAN.test(v.replace(/\s/g, ''))) throw new Error(`${path}: IBAN in value`);
}
export function cycleAt(ctx: ToolCtx, offset: number): Cycle {
  let c = cycleFor(ctx.payday, ctx.now);
  for (let i = 0; i > offset; i--) c = cycleFor(ctx.payday, new Date(addDays(c.start, -1)));
  return c;
}
export function envelope<T extends object>(ctx: ToolCtx, cycleOffset: number, data: T) {
  const c = cycleAt(ctx, cycleOffset);
  return { ...data, as_of: ctx.now.toISOString(), cycle: { start: c.start, end: c.end } };
}
export async function runTool(name: string, rawArgs: string, ctx: ToolCtx): Promise<{ ok: true; json: string } | { ok: false; error: string }> {
  const def = registry.get(name);
  if (!def) return { ok: false, error: `unknown tool ${name}` };
  let args: unknown;
  try { args = def.input.parse(JSON.parse(rawArgs || '{}')); } catch (e) { return { ok: false, error: `invalid arguments: ${String(e)}` }; }
  try { const out = await def.run(args, ctx); assertMinimised(out); return { ok: true, json: JSON.stringify(out) }; }
  catch (e) { return { ok: false, error: String(e) }; }
}
```

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/integrations/llm/tools.ts src/integrations/llm/__tests__/tools.test.ts package.json package-lock.json
git commit -m "Phase 8: tool registry with envelope and minimisation guard"
```

---

### Task 2: Read-only tools

**Files:**
- Create: `src/integrations/llm/tools/read.ts`, `src/integrations/llm/__tests__/read-tools.test.ts`
- Modify: `src/data/repos/transactions.ts` (add `merchantKey`/`categoryId` filters and `minCents/maxCents` if missing)

**Interfaces:**
- Produces one `defineTool` per name in phone spec §13.3 (read set) with these inputs/outputs (amounts in cents, dates `yyyy-MM-dd`):

| tool | input (zod) | output (before envelope) |
|---|---|---|
| `get_cycle_summary` | `{ cycle_offset: int ≤ 0 = 0 }` | `cycleQuantities` fields + `pace: { category, spent_cents, limit_cents, status }[]` |
| `query_transactions` | `{ from, to, category?, merchant?, min_cents?, max_cents?, limit: int 1..50 = 50 }` | `{ rows: { date, merchant, category, amount_cents, has_receipt, needs_review }[] }` |
| `get_category_history` | `{ category, cycles: int 1..12 = 6 }` | `{ series: { cycle_start, total_cents }[] }` |
| `get_receipt_items` | `{ from, to, merchant?, item_kind?, limit: 1..100 = 100 }` | `{ items: { date, merchant, name, kind, price_cents }[] }` |
| `get_grocery_breakdown` | `{ cycles: 1..6 = 3 }` | `{ cycles: { cycle_start, by_kind: { kind, total_cents }[], with_receipt_pct }[] }` |
| `get_commitments` | `{}` | `{ commitments: { label, amount_cents, frequency, due_day, category }[] }` |
| `get_upcoming` | `{ days: 1..60 = 14 }` | `{ items: { date, label, amount_cents, kind: 'commitment' | 'provision' | 'calendar' }[] , balance_after_cents }` |
| `get_goals` | `{}` | `{ goals: { label, target_cents, saved_cents, monthly_cents, is_buffer }[] }` |
| `get_recurring_candidates` | `{}` | `{ candidates: { merchant, amount_cents, frequency, seen, last }[] }` |
| `check_purchase` | `{ amount_cents: int > 0, category?, label? }` | `purchaseCheck()` result |
| `get_reference_budgets` | `{}` | `{ rows: { category, reference_cents, limit_cents, spent_cents }[] }` |
| `get_leaks` | `{ cycle_offset = 0 }` | `leaks()` result |
| `get_liabilities` · `get_contracts` · `get_calendar` | `{}` / `{}` / `{ months: 1..12 = 3 }` | rows from repos |
| `get_health_score` | `{ cycles: 1..12 = 6 }` | `{ rows: HealthRow[] }` (Task 7) |
| `simulate_plan` | `{ changes: { category, delta_cents }[], commitment_removals: string[] }` | `simulate()` result (Task 6) |
| `get_spend_tree` · `get_ranked` · `compare_cycles` · `get_movers` · `get_patterns` · `get_receipt_coverage` | per §26.5 | `engine/analytics` results |

Tool descriptions state units, cycle semantics and limits (§27.7), e.g. `"Transactions in a date range. Amounts are integer cents, negative = spent. Max 50 rows; narrow the range or category for more detail."`

- [ ] **Step 1: Write the failing tests (against the seeded demo database)**

```ts
import { runTool } from '../tools';
import '../tools/read';
import { openDb } from '@/data/db';
import { seedDemo } from '@/data/demo/seed';
import { DEMO_NOW } from '@/lib/clock';
const db = openDb('kompas-demo.db');
const ctx = { db, now: DEMO_NOW, payday: 24, lang: 'nl' as const };
beforeAll(() => seedDemo(db, null));

test('get_cycle_summary returns the hero figure', async () => {
  const r = await runTool('get_cycle_summary', '{}', ctx);
  expect(r.ok && JSON.parse(r.json)).toMatchObject({ safe_cents: 41230, cycle: { start: '2026-08-24' } });
});
test('query_transactions honours limit and never leaks descriptions', async () => {
  const r = await runTool('query_transactions', '{"from":"2026-08-24","to":"2026-09-13","limit":3}', ctx);
  const j = r.ok ? JSON.parse(r.json) : null;
  expect(j.rows).toHaveLength(3); expect(JSON.stringify(j)).not.toMatch(/BEA|NL00/);
});
test('get_grocery_breakdown answers "snacks last month"', async () => {
  const r = await runTool('get_grocery_breakdown', '{"cycles":2}', ctx);
  const j = r.ok ? JSON.parse(r.json) : null;
  expect(j.cycles[0].by_kind.find((k: any) => k.kind === 'snack').total_cents).toBeGreaterThan(0);
});
test('every read tool passes minimisation on the demo data', async () => {
  const { registry } = await import('../tools');
  for (const [name, def] of registry) if (!def.write) {
    const r = await runTool(name, JSON.stringify(def.input.parse({ from: '2026-08-24', to: '2026-09-13', category: 'boodschappen', changes: [], commitment_removals: [] })), ctx);
    expect({ name, ok: r.ok }).toEqual({ name, ok: true });
  }
});
```
(`def.input.parse` on a superset object works because every schema is `z.object({...}).strip()`; use `.strip()` on all tool inputs.)

- [ ] **Step 2: Run** → FAIL. (If `openDb` needs the native module in Jest, add `jest.mock('expo-sqlite', …)` pointing at `better-sqlite3` through a small shim in `tests/sqliteShim.ts`, installed as a dev dependency; Phase 1 already needed this for repo tests — reuse it.)

- [ ] **Step 3: Implement `tools/read.ts`**

Pattern for each (first three shown; the rest follow the table):
```ts
import { z } from 'zod';
import { defineTool, envelope, cycleAt } from '../tools';
import { cycleQuantities } from '@/engine/budget';
import { loadCycleInputs } from '@/data/repos/plan';        // Phase 3: gathers §11.2 inputs for a cycle
import { listTransactions } from '@/data/repos/transactions';
import { groceryBreakdown } from '@/data/repos/receipts';   // Phase 4
const off = z.number().int().max(0).default(0);

defineTool({
  name: 'get_cycle_summary', description: 'Budget summary for a pay cycle (offset 0 = current, -1 = previous). Integer cents. Includes pace per variable category.',
  input: z.object({ cycle_offset: off }).strip(),
  run: async ({ cycle_offset }, ctx) => {
    const c = cycleAt(ctx, cycle_offset);
    const q = cycleQuantities(await loadCycleInputs(ctx.db, c, ctx.now));
    return envelope(ctx, cycle_offset, { income_expected_cents: q.incomeExpectedCents, income_received_cents: q.incomeReceivedCents, fixed_due_cents: q.fixedDueCents, fixed_paid_cents: q.fixedPaidCents, provisions_cents: q.provisionsCents, savings_target_cents: q.savingsTargetCents, variable_spent_cents: q.variableSpentCents, liabilities_cents: q.liabilitiesCents, safe_cents: q.safeCents, per_day_cents: q.perDayCents, days_left: c.left, pace: q.pace.map((p) => ({ category: p.key, spent_cents: p.spentCents, limit_cents: p.limitCents, status: p.status })) });
  },
});
defineTool({
  name: 'query_transactions', description: 'Transactions in a date range (yyyy-MM-dd), optional category key or merchant name. Integer cents, negative = spent. Max 50 rows.',
  input: z.object({ from: z.string().date(), to: z.string().date(), category: z.string().optional(), merchant: z.string().optional(), min_cents: z.number().int().optional(), max_cents: z.number().int().optional(), limit: z.number().int().min(1).max(50).default(50) }).strip(),
  run: async (a, ctx) => {
    const rows = await listTransactions(ctx.db, { cycleStart: a.from, cycleEnd: a.to, categoryKey: a.category, search: a.merchant, minCents: a.min_cents, maxCents: a.max_cents, limit: a.limit });
    return envelope(ctx, 0, { rows: rows.map((r) => ({ date: r.bookingDate, merchant: r.displayName, category: r.categoryKey, amount_cents: r.amountCents, has_receipt: r.receiptId != null, needs_review: !!r.needsReview })) });
  },
});
defineTool({
  name: 'get_grocery_breakdown', description: 'Grocery receipt totals by item kind (staple, vers, snack, drank, kant-en-klaar, huishouden, …) per cycle, newest first. Integer cents.',
  input: z.object({ cycles: z.number().int().min(1).max(6).default(3) }).strip(),
  run: async ({ cycles }, ctx) => envelope(ctx, 0, { cycles: await Promise.all(Array.from({ length: cycles }, (_, i) => { const c = cycleAt(ctx, -i); return groceryBreakdown(ctx.db, c.start, c.end).then((b) => ({ cycle_start: c.start, by_kind: b.byKind.map((k) => ({ kind: k.kind, total_cents: k.totalCents })), with_receipt_pct: b.withReceiptPct })); })) }),
});
// … get_category_history, get_receipt_items, get_commitments, get_upcoming, get_goals, get_recurring_candidates, check_purchase (→ engine/purchaseCheck with cycleQuantities), get_reference_budgets, get_leaks (→ engine/leaks), get_liabilities, get_contracts, get_calendar, get_health_score (→ repos/health.listHealth), simulate_plan (→ engine/plan.simulate over loadCycleInputs), get_spend_tree/get_ranked/compare_cycles/get_movers/get_patterns/get_receipt_coverage (→ engine/analytics over repos/analytics.loadRows)
```
The mapping rule for every tool: repo → engine → rename to snake_case `_cents` fields → `envelope`. Never pass a repo row through unchanged.

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/integrations/llm/tools src/integrations/llm/__tests__/read-tools.test.ts src/data/repos
git commit -m "Phase 8: read-only chat tools over repos and engine"
```

---

### Task 3: Write tools with confirmation

**Files:**
- Create: `src/integrations/llm/tools/write.ts`, `src/integrations/llm/__tests__/write-tools.test.ts`
- Modify: `src/data/repos/plan.ts` (`addWish`), `src/data/repos/cash.ts` (`logCash`, Phase 6b), `src/data/repos/alerts.ts` (`acknowledge`)

**Interfaces:**
- `defineTool({ write: true, … })` for `add_to_wishlist({ label: string 1..80, amount_cents: int > 0 })`, `log_cash({ amount_cents: int > 0, category: string, note?: string ≤ 120 })`, `acknowledge_alert({ id: int })`. Each returns `{ done: true, id }`.
- `runTool` is unchanged; the loop (Task 4) checks `def.write` and asks the user before calling it. Idempotency: `add_to_wishlist` with an identical label + amount in the last 60 s returns the existing id; `log_cash` dedupes on `(spent_at day, amount, category, note)`; `acknowledge_alert` is naturally idempotent.

- [ ] **Step 1: Write the failing test**

```ts
test('add_to_wishlist is idempotent within a minute', async () => {
  const a = await runTool('add_to_wishlist', '{"label":"Koptelefoon","amount_cents":24900}', ctx);
  const b = await runTool('add_to_wishlist', '{"label":"Koptelefoon","amount_cents":24900}', ctx);
  expect(a.ok && b.ok && JSON.parse(a.json).id).toBe(JSON.parse((b as any).json).id);
});
test('write tools are flagged', async () => { const { registry } = await import('../tools'); expect(registry.get('log_cash')?.write).toBe(true); });
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the three tools calling the repos. **Step 4: Run, commit**

```powershell
git add src/integrations/llm/tools/write.ts src/integrations/llm/__tests__/write-tools.test.ts src/data/repos
git commit -m "Phase 8: confirmable write tools"
```

---

### Task 4: Tool loop, system prompt and thread persistence

**Files:**
- Create: `src/integrations/llm/chat.ts`, `src/integrations/llm/prompts/chat.ts`, `src/data/repos/chat.ts`, `src/integrations/llm/__tests__/chat.test.ts`, `tests/fixtures/llm/chat/snacks.json`
- Modify: `src/data/schema.ts` (+ `chat_messages`), run `npm run db:generate`

**Interfaces:**
- Produces:
  ```ts
  // schema
  export const chatMessages = sqliteTable('chat_messages', { id: integer('id').primaryKey({ autoIncrement: true }), threadId: text('thread_id').notNull(), role: text('role', { enum: ['user', 'assistant', 'tool_call', 'tool_result'] }).notNull(), content: text('content').notNull(), toolName: text('tool_name'), createdAt: text('created_at').notNull() });
  // repos/chat.ts
  export function currentThreadId(db): Promise<string>;                 // one thread per calendar day (ponytail: "per session" = per day; add explicit threads if the owner asks)
  export function appendMessage(db, m: { threadId; role; content; toolName? }): Promise<number>;
  export function listMessages(db, threadId): Promise<ChatMessage[]>;
  // chat.ts
  export type ChatEvent = { type: 'tool_call'; name: string; label: string } | { type: 'confirm'; name: string; args: unknown; resolve: (ok: boolean) => void } | { type: 'text'; content: string } | { type: 'error'; message: string };
  export function runChat(db: Db, question: string, opts: { ctx: ToolCtx; onEvent: (e: ChatEvent) => void; maxRounds?: number; llm?: typeof complete }): Promise<string>;  // returns the final assistant text
  export function toolLabel(name: string, lang: Lang): string;         // 'get_grocery_breakdown' → tr('bonnen deze periode') via composer toolLabel()
  ```
- `prompts/chat.ts` exports `systemPrompt(lang)`: the five §13.4 lines plus the two §27.7 sentences, in English (the model answers in the owner's language; the prompt says so).

- [ ] **Step 1: Write the failing test with a scripted fake LLM**

```ts
import { runChat } from '../chat';
import script from '../../../../tests/fixtures/llm/chat/snacks.json'; // [{ toolCalls:[{id:'1',name:'get_grocery_breakdown',arguments:'{"cycles":2}'}] }, { content:'Je gaf € 41 uit aan snacks…' }]
const fake = () => { let i = 0; return async () => script[i++]; };
test('answers via get_grocery_breakdown with one tool round and persists four rows', async () => {
  const events: any[] = [];
  const text = await runChat(db, 'hoeveel gaf ik vorige maand uit aan snacks?', { ctx, onEvent: (e) => events.push(e), llm: fake() as any });
  expect(text).toMatch(/snacks/);
  expect(events.map((e) => e.type)).toEqual(['tool_call', 'text']);
  expect((await listMessages(db, await currentThreadId(db))).map((m) => m.role)).toEqual(['user', 'tool_call', 'tool_result', 'assistant']);
});
test('stops after maxRounds and reports', async () => {
  const loop = async () => ({ content: null, toolCalls: [{ id: 'x', name: 'get_goals', arguments: '{}' }] });
  const text = await runChat(db, 'q', { ctx, onEvent: () => {}, llm: loop as any, maxRounds: 2 });
  expect(text).toBe(''); // and an 'error' event with 'too many tool rounds'
});
test('write tools wait for confirmation and are skipped when declined', async () => {
  const s = [{ content: null, toolCalls: [{ id: '1', name: 'add_to_wishlist', arguments: '{"label":"x","amount_cents":100}' }] }, { content: 'ok' }];
  let i = 0; const events: any[] = [];
  await runChat(db, 'zet x op mijn lijst', { ctx, onEvent: (e) => { events.push(e); if (e.type === 'confirm') e.resolve(false); }, llm: (async () => s[i++]) as any });
  expect(events.some((e) => e.type === 'confirm')).toBe(true);
  expect((await listMessages(db, await currentThreadId(db))).some((m) => m.role === 'tool_result' && m.content.includes('declined'))).toBe(true);
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement `chat.ts`**

```ts
import { complete, type Msg } from './openaiCompatible';
import { registry, runTool, toolSpecs, type ToolCtx } from './tools';
import { systemPrompt } from './prompts/chat';
import { appendMessage, currentThreadId, listMessages } from '@/data/repos/chat';
import { tr } from '@/i18n';
import { log } from '@/lib/log';

export async function runChat(db, question, { ctx, onEvent, maxRounds = 6, llm = complete }) {
  const threadId = await currentThreadId(db);
  await appendMessage(db, { threadId, role: 'user', content: question });
  const history = (await listMessages(db, threadId)).filter((m) => m.role === 'user' || m.role === 'assistant').slice(-20);
  const messages: Msg[] = [{ role: 'system', content: systemPrompt(ctx.lang) }, ...history.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }))];
  for (let round = 0; round < maxRounds; round++) {
    const res = await llm('chat', messages, { tools: toolSpecs() });
    if (!res.toolCalls?.length) {
      const text = res.content ?? '';
      await appendMessage(db, { threadId, role: 'assistant', content: text });
      onEvent({ type: 'text', content: text });
      return text;
    }
    messages.push({ role: 'assistant', content: res.content, tool_calls: res.toolCalls.map((c) => ({ id: c.id, function: { name: c.name, arguments: c.arguments } })) });
    for (const call of res.toolCalls) {
      onEvent({ type: 'tool_call', name: call.name, label: toolLabel(call.name, ctx.lang) });
      await appendMessage(db, { threadId, role: 'tool_call', content: call.arguments, toolName: call.name });
      let result: string;
      if (registry.get(call.name)?.write) {
        const ok = await new Promise<boolean>((resolve) => onEvent({ type: 'confirm', name: call.name, args: JSON.parse(call.arguments || '{}'), resolve }));
        result = ok ? JSON.stringify(await runTool(call.name, call.arguments, ctx)) : JSON.stringify({ ok: false, error: 'declined by the owner' });
      } else result = JSON.stringify(await runTool(call.name, call.arguments, ctx));
      await appendMessage(db, { threadId, role: 'tool_result', content: result, toolName: call.name });
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
  }
  log.warn('chat: too many tool rounds', { question });
  onEvent({ type: 'error', message: tr('Te veel stappen nodig. Stel de vraag kleiner.', ctx.lang) });
  return '';
}
export function toolLabel(name: string, lang) { return tr(LABELS[name] ?? name, lang); } // LABELS lives in src/i18n/compose.ts: { get_grocery_breakdown: 'opgezocht: bonnen deze periode', get_cycle_summary: 'opgezocht: periodeoverzicht', get_movers: 'opgezocht: stijgers', get_patterns: 'opgezocht: patronen', … }
```
The Dutch error line and the `LABELS` map are added to the prototype dictionaries first (AGENTS.md §3) and referenced through `compose.ts`. Streaming (§13.1 "if the provider supports it") is skipped: the UI shows the tool chips as progress; add SSE when a provider's latency makes it worth it.

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/integrations/llm/chat.ts src/integrations/llm/prompts/chat.ts src/data tests/fixtures/llm/chat src/i18n/compose.ts prototype design i18n
git commit -m "Phase 8: chat tool loop with confirmation and persisted thread"
```

---

### Task 5: Chat screen on the real loop

**Files:**
- Modify: `src/hooks/useChat.ts` (D1 demo stub → real), `src/screens/Chat.tsx`, `src/components/ChatBubble.tsx` (tool chip rows)
- Create: `src/hooks/__tests__/useChat.test.tsx`

**Interfaces:**
- `useChat(): { messages: ThreadItem[]; send(question: string): void; pending: boolean; confirm: { name; args; resolve } | null }` where `ThreadItem = { role: 'me' | 'ai'; text: string; chips: string[] }` (chips = tool labels collected before the answer). Demo mode keeps returning the fixture thread and answers suggestions with the fixture text so the visual test is unchanged.

- [ ] **Step 1: Failing test** — render a harness using `useChat` with `llm` injected through `useChat({ llm })`, send a question, assert a `me` item, then an `ai` item with chips `['opgezocht: bonnen deze periode']`.
- [ ] **Step 2: Implement** — `useMutation` around `runChat`; `onEvent` appends chips/text into local state and invalidates `['chat']`; a `confirm` event opens `Dialog` (`t('toestaan')` / `t('annuleren')`, safe choice first) whose result calls `resolve`; errors toast. Suggestion buttons call `send`.
- [ ] **Step 3: Visual test** `-g "chat"` stays green (demo path untouched). Native smoke: ask "Hoeveel gaf ik vorige maand uit aan snacks?" with a configured provider; the answer cites cents from `get_grocery_breakdown` (check `chat_messages` rows in Diagnostics → Log).
- [ ] **Step 4: Commit**

```powershell
git add src/hooks src/screens/Chat.tsx src/components/ChatBubble.tsx
git commit -m "Phase 8: Chat screen on the on-device tool loop"
```

---

### Task 6: Plan generator and What-if (engine)

**Files:**
- Create: `src/engine/plan.ts`, `src/engine/__tests__/plan.test.ts`, `tests/fixtures/plan/demo.json`

**Interfaces:**
- Produces:
  ```ts
  export interface PlanInputs { incomeCents: number; fixedDueCents: number; provisionsCents: number; savingsTargetCents: number; commitments: { id: number; label: string; amountCents: number }[];
    categories: { key: string; label: string; kind: 'variable'; discretionary: boolean; protected: boolean; limitCents: number; medianCents: number; referenceCents: number | null; snackShareCents?: number }[]; cycle: Cycle }
  export interface Proposal { gapCents: number; rows: { key: string; currentCents: number; proposedCents: number; deltaCents: number; reason: 'baseline' | 'discretionary_cut' | 'grocery_cut' | 'floor' | 'protected' }[]; totals: { currentCents: number; proposedCents: number; deltaCents: number }; explanation: { gapCents: number; keptAtMedian: string[]; cut: { key: string; deltaCents: number }[]; bufferOnTrack: boolean } }
  export function propose(i: PlanInputs): Proposal;
  export interface Simulation { safeCents: number; perDayCents: number; savingsCents: number; gapCents: number; rows: { key: string; limitCents: number }[] }
  export function simulate(i: PlanInputs, changes: { key: string; deltaCents: number }[], commitmentRemovals: number[], savingsCents?: number): Simulation;
  ```
- Rules (§11.7): baseline = median; `gap = Σ medians + fixedDue + provisions + savingsTarget − income`. `gap ≤ 0` → propose medians. Else cut `discretionary` (uiteten, bezorgd, koffie, entertainment, kleding, electronics, hobbies, overig) proportionally to their medians, each ≤ 30 %; if a gap remains, cut boodschappen ≤ 15 % limited to `snackShareCents`; never below 80 % of `referenceCents` in one step; `protected` (health, vervoer) untouched in the first pass. Buffer gets `savingsTarget` first. `simulate` = §11.2 recompute with the overrides (matches `whatIf()` in `7-js.html`: `free = income − fixed' − provisions − savings' − Σ limits'`, per day = `free / cycle.days` as the prototype does; keep the prototype's `/31` for the demo figure and note that Phase 3's rule uses `days_left`).

- [ ] **Step 1: Write the failing tests**

```ts
import { propose, simulate } from '../plan';
import demo from '../../../tests/fixtures/plan/demo.json'; // PlanInputs for the §11.2 dataset: medians 540/110/58/38/95/120/40, income 245000, fixed 183000, provisions 16500, savings 25000
test('demo proposal matches the prototype table', () => {
  const p = propose(demo);
  const by = Object.fromEntries(p.rows.map((r) => [r.key, r.proposedCents]));
  expect(by).toMatchObject({ boodschappen: 48000, uiteten: 7000, bezorgd: 4000, koffie: 4000, vervoer: 12000, kleding: 10000, overig: 8000 });
  expect(p.totals).toEqual({ currentCents: 102000, proposedCents: 93000, deltaCents: -9000 });
});
test('no gap → medians', () => { const p = propose({ ...demo, incomeCents: 400000 }); expect(p.rows.every((r) => r.reason === 'baseline')).toBe(true); });
test('discretionary cuts are capped at 30 % and floored at 80 % of Nibud', () => {
  const p = propose({ ...demo, incomeCents: 150000 });
  for (const r of p.rows) { const c = demo.categories.find((x) => x.key === r.key)!; if (c.discretionary) { expect(r.proposedCents).toBeGreaterThanOrEqual(Math.round(c.medianCents * 0.7)); if (c.referenceCents) expect(r.proposedCents).toBeGreaterThanOrEqual(Math.round(c.referenceCents * 0.8)); } }
});
test('groceries are cut at most 15 % and only from the snack share', () => {
  const p = propose({ ...demo, incomeCents: 120000 });
  const g = p.rows.find((r) => r.key === 'boodschappen')!;
  expect(g.currentCents - g.proposedCents).toBeLessThanOrEqual(Math.min(Math.round(g.currentCents * 0.15), demo.categories.find((c) => c.key === 'boodschappen')!.snackShareCents!));
});
test('simulate reproduces the prototype what-if', () => {
  const base = simulate(demo, [], [], 25000);
  expect([base.safeCents, base.perDayCents, base.savingsCents]).toEqual([41230, 1330, 25000]); // 412,30 → € 412 / € 13 per day over 31 days: the prototype rounds eur0(free/31) = € 13; the hero shows € 23 from the demo setting — see Stage 0 Task 8 note
  const gym = simulate(demo, [{ key: 'uiteten', deltaCents: -2000 }], [demo.commitments.find((c) => c.label === 'Sportschool')!.id], 25000);
  expect(gym.safeCents).toBe(41230 + 2000 + 2900);
});
```
(Set the exact expected proposal numbers from the prototype table: Boodschappen 480, Uit eten 70, Bezorgd 40, Koffie 40, Vervoer 120, Kleding 100, Overig 80, total 930. Tune the fixture's `medianCents` so the rule reproduces them; the prototype JS is not a rule, the §11.7 text is. If the rule cannot produce exactly these numbers, keep the demo hook reading the fixture table for the visual test and record the discrepancy in `docs/DECISIONS.md` as a design question.)

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `propose` and `simulate` as pure functions (≈ 60 lines; integer arithmetic, `Math.round` once per row, remaining gap tracked in cents). **Step 4: Run, commit**

```powershell
git add src/engine/plan.ts src/engine/__tests__/plan.test.ts tests/fixtures/plan
git commit -m "Phase 8: plan generator and what-if simulation"
```

---

### Task 7: Health score (engine, cycle close, screen)

**Files:**
- Create: `src/engine/health.ts`, `src/engine/__tests__/health.test.ts`, `src/data/repos/health.ts`
- Modify: `src/app/sync/cycleClose.ts` (Phase 3: `rolloverCyclesIfNeeded`), `src/hooks/useHealth.ts` (D2 stub → real), `src/screens/InsightsHealth.tsx` (only if the stub shape differs)

**Interfaces:**
- Produces:
  ```ts
  export interface HealthInputs { incomeReceivedCents: number; savingsTransfersCents: number; savingsBalanceCents: number; fixedDueCents: number; medianVariableCents: number; discretionaryCents: number }
  export interface HealthRow { savingsRateBps: number; bufferMonthsX100: number; fixedRatioBps: number; discretionaryRatioBps: number }
  export function healthFor(i: HealthInputs): HealthRow;             // §11.8; division by zero → 0
  export function trend(series: number[]): 'up' | 'flat' | 'down';    // last vs mean of previous 3, ±5 % band
  // repos/health.ts
  export function writeHealth(db, cycleId: number, row: HealthRow, computedAt: string): Promise<void>;
  export function listHealth(db, cycles: number): Promise<(HealthRow & { cycleStart: string })[]>; // oldest → newest
  ```

- [ ] **Step 1: Failing tests**

```ts
import { healthFor, trend } from '../health';
test('demo last cycle: 6 %, 0,4 months, 75 %, 18 %', () => {
  expect(healthFor({ incomeReceivedCents: 245000, savingsTransfersCents: 14700, savingsBalanceCents: 96000, fixedDueCents: 183000, medianVariableCents: 57000, discretionaryCents: 44100 }))
    .toEqual({ savingsRateBps: 600, bufferMonthsX100: 40, fixedRatioBps: 7469, discretionaryRatioBps: 1800 });
});
test('zero income gives zeros, not NaN', () => { expect(healthFor({ incomeReceivedCents: 0, savingsTransfersCents: 0, savingsBalanceCents: 0, fixedDueCents: 0, medianVariableCents: 0, discretionaryCents: 0 })).toEqual({ savingsRateBps: 0, bufferMonthsX100: 0, fixedRatioBps: 0, discretionaryRatioBps: 0 }); });
test('trend', () => { expect(trend([2, 3, 3, 4, 5, 6])).toBe('up'); expect(trend([75, 75, 75, 75])).toBe('flat'); expect(trend([24, 22, 20, 18])).toBe('down'); });
```
(`fixedRatioBps` 7469 rounds from 183000/245000; the prototype shows 75 % — the Health screen formats bps to whole percent, so it renders `75 %`. Assert the rendering in the hook test, not the engine.)

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `health.ts`; in `cycleClose.ts` after the cycle summary is written call `writeHealth(db, cycle.id, healthFor(inputsFor(cycle)), now.toISOString())` (inputs from the closed cycle's rows: savings transfers = credits on savings accounts / goal transfers, savings balance = Σ goal balances). `useHealth()` returns four blocks `{ figure: string; label; meaning; points: number[]; arrow }` from `listHealth(db, 12)`; demo mode returns the `HEALTH` fixture points so the reference stays identical. **Step 4: Run, visual `-g "insights-health"`, commit**

```powershell
git add src/engine/health.ts src/engine/__tests__/health.test.ts src/data/repos/health.ts src/app/sync/cycleClose.ts src/hooks/useHealth.ts
git commit -m "Phase 8: health score at cycle close and on Insights"
```

---

### Task 8: Proposal screen (engine + LLM explanation + apply)

**Files:**
- Create: `src/integrations/llm/prompts/explain.ts`, `src/integrations/llm/explainPlan.ts`, `src/integrations/llm/__tests__/explainPlan.test.ts`, `tests/fixtures/llm/explain/proposal.json`
- Modify: `src/hooks/useProposal.ts` (D2 stub → real), `src/data/repos/plan.ts` (`applyBudgets(db, rows, effectiveFrom)`), `src/screens/PlanProposal.tsx` (per-row edit already exists from D2; wire `Toepassen`)

**Interfaces:**
- `explainPlan(p: Proposal['explanation'], lang, llm = complete): Promise<string>` — `complete('explain', …)` with the prompt "Explain this budget proposal in ≤ 4 sentences in <lang>. Use only the numbers in the input. No advice." Validated by `validateNumbers(prose, input)` (Task 9); on failure returns the template composer `proposalTemplate(explanation)` (Dutch template in `compose.ts`: "Je variabele uitgaven liggen € N boven je limieten. … Dit voorstel houdt X gelijk en verlaagt Y…").
- `useProposal(): { proposal: Proposal; prose: string; apply(rows): Promise<void> }`; `apply` writes `budgets` rows with `effective_from = cycle.start` and invalidates `['today']`, `['plan']`; toast `t('voorstel-toegepast')`; nothing applies automatically.

- [ ] **Step 1: Failing tests** — `explainPlan` with a fake LLM returning prose containing `€ 120` and `€ 20` from the input passes; returning `€ 999` falls back to the template; `apply` on the demo db changes `budgets.uiteten` to 7000 and Today's hero recomputes (call `loadCycleInputs` + `cycleQuantities`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** Demo mode keeps the fixture prose so `plan-proposal` stays green. **Step 4: Run, visual `-g "plan-proposal"`, commit**

```powershell
git add src/integrations/llm/prompts/explain.ts src/integrations/llm/explainPlan.ts src/integrations/llm/__tests__ tests/fixtures/llm/explain src/hooks/useProposal.ts src/data/repos/plan.ts src/screens/PlanProposal.tsx src/i18n/compose.ts
git commit -m "Phase 8: proposal explained by the LLM and applied on request"
```

---

### Task 9: Narration — "Waar ging het geld heen?"

**Files:**
- Create: `src/integrations/llm/narration.ts`, `src/integrations/llm/__tests__/narration.test.ts`, `tests/fixtures/llm/narration/{input-demo.json,good.txt,bad.txt}`
- Modify: `src/hooks/useNarration.ts` (D2 stub → real), `src/components/Narration.tsx` (list fallback), `src/app/sync/cycleClose.ts` (queue narration → inbox), `src/screens/WeeklyReview.tsx` (section reads `useNarration`)

**Interfaces:**
- Produces:
  ```ts
  export function extractAmounts(text: string): Set<number>;        // '€ 1.234,56' / '€ 41' / '+ € 12' → cents
  export function validateNumbers(prose: string, input: unknown): boolean; // every amount in prose ⊆ amounts in JSON.stringify(input) (cents fields) ; also sentence count ≤ 8
  export function narrationInput(db, cycleOffset, now, payday): Promise<{ spend_tree; movers; patterns }>; // via engine/analytics, top 3 movers only, minimised
  export function explainWhereMoneyWent(db, cycleOffset, lang, llm = complete): Promise<{ prose: string; chips: string[] } | { list: { label: string; cents: number; deltaCents: number }[]; chips: string[] }>;
  ```
- Prompt (§26.4 + §27.7): "Use only numbers present in the input. Do not add causes, advice, or judgement. Max 8 sentences. Language: <lang>." Chips: `opgezocht: periodeoverzicht, stijgers, patronen` (composer). Result cached per `(cycle, lang)` in `settings` key `narration:<cycleStart>:<lang>` so it is computed once; cycle close computes it for the closed cycle and writes an `alerts` row (`kind: 'cycle_summary'`, body = first sentence, link `/insights/compare`).

- [ ] **Step 1: Failing tests**

```ts
import { extractAmounts, validateNumbers, explainWhereMoneyWent } from '../narration';
import input from '../../../../tests/fixtures/llm/narration/input-demo.json';
import fs from 'node:fs';
const good = fs.readFileSync('tests/fixtures/llm/narration/good.txt', 'utf8'); // the prototype Compare paragraph
const bad = fs.readFileSync('tests/fixtures/llm/narration/bad.txt', 'utf8');   // same with "€ 96" changed to "€ 99"
test('extracts Dutch amounts to cents', () => { expect([...extractAmounts('€ 642, + € 41 en € 1.234,56')]).toEqual([64200, 4100, 123456]); });
test('validates against the input numbers and the sentence cap', () => {
  expect(validateNumbers(good, input)).toBe(true);
  expect(validateNumbers(bad, input)).toBe(false);
  expect(validateNumbers(good + ' Zin. '.repeat(9), input)).toBe(false);
});
test('falls back to a list when the model invents a number', async () => {
  const r = await explainWhereMoneyWent(db, 0, 'nl', (async () => ({ content: bad })) as any);
  expect('list' in r && r.list.length).toBeGreaterThan(0);
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** `Narration` component renders `prose` or a `List` of `RankedRow`s (`label`, `MoneyText`, delta chip) under the same chips. Demo mode returns the fixture paragraph. **Step 4: Run, visual `-g "insights-compare|review"`, commit**

```powershell
git add src/integrations/llm/narration.ts src/integrations/llm/__tests__/narration.test.ts tests/fixtures/llm/narration src/hooks/useNarration.ts src/components/Narration.tsx src/app/sync/cycleClose.ts src/screens/WeeklyReview.tsx
git commit -m "Phase 8: validated narration on Compare, weekly review and cycle close"
```

---

### Task 10: What-if screen live and "Maak dit mijn plan"

**Files:**
- Modify: `src/hooks/useWhatIf.ts` (D2 stub → real), `src/screens/PlanWhatIf.tsx` (sliders/toggles bound to state), `src/data/repos/plan.ts` (`applyBudgets` reused; `setGoalMonthly(db, goalId, cents)`)

**Interfaces:**
- `useWhatIf(): { inputs: PlanInputs; state: { limits: Record<string, number>; removed: number[]; savingsCents: number }; set(patch): void; result: Simulation; save(): Promise<void> }` — `result` is `useMemo(() => simulate(inputs, changes, removed, savingsCents))`, recomputed on every slider move (pure, sub-millisecond). Sliders: discretionary categories with `max = 2 × current` rounded to a 10-euro step as in the prototype (`Uit eten` 0–150, `Kleding` 0–250, `Bezorgd` 0–120), goal slider 0–500 step 10; toggles per active commitment. `save()` applies limits and the goal contribution, toasts `t('plan-opgeslagen')`, routes to `/plan/budgets`.

- [ ] **Step 1: Failing hook test** — render a harness, `set({ limits: { uiteten: 7000 } })`, assert `result.safeCents` rises by 2000; toggle the gym commitment, assert +2900 more; `save()` writes budgets and the goal.
- [ ] **Step 2: Implement** with `Slider` from `@react-native-community/slider` (`npx expo install @react-native-community/slider`) styled with tokens; demo values unchanged so `plan-whatif` stays green.
- [ ] **Step 3: Visual `-g "plan-whatif"`, native smoke (slider moves update the hero within a frame), commit**

```powershell
git add src/hooks/useWhatIf.ts src/screens/PlanWhatIf.tsx src/data/repos/plan.ts package.json package-lock.json
git commit -m "Phase 8: live what-if with save to plan"
```

---

### Task 11: LLM eval entries and Diagnostics counters

**Files:**
- Modify: `tools/llm-eval.ts` (Phase 1: add `--task chat` and `--task narration`), `tests/fixtures/llm/chat/eval.json` (10 questions with the expected tool name and an expected cents value that must appear in the answer), `src/screens/SettingsDiagnostics.tsx` (call counter per task already exists from Phase 1; add `chat` and `explain` rows)

- [ ] **Step 1:** `node tools/llm-eval.ts --task chat` runs the 10 questions through `runChat` against the demo database with the configured provider and prints `tool chosen correctly n/10, amount cited n/10`; `--task narration` runs `explainWhereMoneyWent` for the last 3 demo cycles and prints `validated n/3`.
- [ ] **Step 2:** Commit.

```powershell
git add tools/llm-eval.ts tests/fixtures/llm/chat/eval.json src/screens/SettingsDiagnostics.tsx
git commit -m "Phase 8: chat and narration entries in the LLM eval"
```

---

## Phase exit checklist (phone spec §17 Phase 8 acceptance)

- [ ] "hoeveel gaf ik vorige maand uit aan snacks?" on the device answers through `get_grocery_breakdown` (visible as the chip `opgezocht: bonnen deze periode`; `chat_messages` shows the tool_call/tool_result rows) and the cited amount equals the tool result.
- [ ] `npx jest src/engine/__tests__/plan` green: the proposal on `tests/fixtures/plan/demo.json` matches §11.7 (medians kept, discretionary ≤ 30 %, groceries ≤ 15 % from the snack share, ≥ 80 % of Nibud, protected categories untouched, buffer first).
- [ ] What-if updates the result block live on every slider/toggle change; `Maak dit mijn plan` writes budgets and the goal contribution and Today recomputes.
- [ ] Health shows four figures with 12-cycle sparklines and arrows for the last 6 closed cycles from `health_scores`, written at cycle close.
- [ ] Narration on Insights → Compare and in the weekly review passes `validateNumbers`; an invented number yields the list fallback (verified by the fixture test and once by hand with a deliberately wrong provider answer in `tools/llm-eval.ts --task narration --corrupt`).
- [ ] No tool result or narration input contains an IBAN, account-holder name or raw description (`read-tools.test.ts` minimisation test green).
- [ ] `npm test`, `npm run typecheck`, `npm run drift` green; visual test green for `chat`, `chat-empty`, `plan-proposal`, `plan-whatif`, `insights-health`, `insights-compare`, `review` in EN/NL/AR.
