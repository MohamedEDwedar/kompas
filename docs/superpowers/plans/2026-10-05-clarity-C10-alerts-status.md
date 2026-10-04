# Clarity C10: Alerts and status Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Say the four things that must not be missed, quietly and once: a fixed cost that did not come through, a fixed cost whose price rose, a budget at 80, 95 and 100 percent; show the sync status and the bank consent end date with a one-tap reconnect on Today and per source; and make a later mail with the same order, invoice or booking number update what exists instead of adding another.

**Architecture:** All alerts stay in the existing pure rules engine (`src/services/alerts/rules.ts` over `AlertContext`, evaluated by `evaluateAlerts` at sync). Missing payment and price rise are questions in the Inbox answered in the row (the `src/services/alerts/answers.ts` pattern already used by `invoice_match_question`). Budget alerts replace the two pace rules with one threshold rule. Sync status is a pure function over what the repos already hold, shown by Today and by Settings → Sources. Update in place adds a reference column where none exists (tasks) and an upsert-by-reference function where the table already has `UNIQUE(source, external_id)` (receipts), and keeps the owner's edit winning over a later mail.

**Tech Stack:** Expo SDK 57, React Native 0.86, drizzle + expo-sqlite (better-sqlite3 in Jest), zod, TanStack Query, Jest, Playwright visual suite.

**Spec:** `docs/superpowers/specs/2026-10-05-clarity-design.md` section 9 (Alerts and status) and section 3 (Update in place by reference); C1 (contracts merged into fixed costs, order mail as receipt) is assumed landed per the spec table ("C10 depends on C1").

## Rulings

- Ruling: **"Not seen" means five full days after the due day** — the spec says "5 days after its due day"; the code today waits three (`MISSING_GRACE_DAYS`). The rule fires when `daysBetween(dueDay, today) >= 5`, still only inside 31 days, and asks once per occurrence (a "No, wait" is remembered for that occurrence; next month's occurrence asks again). Cost if wrong: one constant.
- Ruling: **a fixed cost past its end date is never "missing"** — C6 stops predicting after the contract end; C1 put `end_date` on the fixed cost. The context drops a fixed cost whose end date is before the missed day. Cost if wrong: one filter.
- Ruling: **Yes, end it deactivates; it does not delete** — `deactivateCommitment` keeps earlier links and history, and the detector does not re-suggest a confirmed key. Cost if wrong: one answer function.
- Ruling: **price rise compares against the stored (full) amount, not the share** — a shared fixed cost's engine amount is the owner's share (`applyShares`), so the check reads `commitments.amount_cents` directly. Cost if wrong: false alerts on shared costs; Task 3's test pins it.
- Ruling: **price rise lives in the alert rules, not the C9 check registry** — C10 depends on C1 only, so it cannot assume C9. It needs the debit linked to its fixed cost, so `evaluateAlerts` first runs `linkRecurringTransactions` when the sync brought new rows (idempotent, one probe). Cost if wrong: move the rule into a C9 `Check` later; the question and answer stay.
- Ruling: **budget alerts are Inbox-only** — like `pace_warn` and `over_budget` today (no `scheduleAt`), so no new notification group is needed; only the highest threshold crossed is raised each time, so a jump from 70 to 101 percent says 100 once and never 95 or 80 afterwards. Cost if wrong: add a notification group.
- Ruling: **the 80/95/100 rule replaces `pace_warn` and `over_budget`** — those two rules return `[]` from now on (their kinds, copy and stored rows stay readable). "Tight by pace" was a different idea (spending faster than the days passed) and the spec names thresholds only. Cost if wrong: re-enable one rule.
- Ruling: **bank status is the existing 24 h and 14 day numbers, now in one place** — `buildSync` (Today, 24 h) and `EXPIRING_DAYS` (14 days) already exist; the new `SourceStatus` function reads both so Today and Sources cannot disagree. The existing alerts (`stale_data` after 3 days, `bank_session_expiring` at 14, 3 and 0 days) stay as they are. Cost if wrong: none.
- Ruling: **owner edits win over mail updates through one marker per table** — receipts get `receipts.owner_edited_at` (new here); Agenda items use C4's `tasks.owner_edited` (0 or 1, set by C4's `editTask`), so this plan adds no second marker to `tasks`. A mail with a known reference never overwrites an edited row and never adds another. Cost if wrong: one column rename.
- Ruling: **an invoice's reference updates the same fixed cost, once** — the fixed-cost invoice is the fixed cost's amount (there is no invoice row); the reference is remembered in `settings` (`invoice.ref:<merchant>:<ref>`) so a re-sent or corrected invoice with the same number updates that fixed cost and never asks a second question. Cost if wrong: a table later.

## Global Constraints

- "**Missing expected payment:** a certain or likely fixed cost not seen 5 days after its due day asks once ('Netflix did not come through. Cancelled?' with Yes, end it / No, wait)."
- "**Price rise on a fixed cost:** the new debit is more than 3 % and at least € 1 above the recorded amount. One alert, plus 'Update amount'."
- "**Budget alerts** at 80, 95 and 100 % of a category budget, once per period each."
- "**Sync status:** Today shows the last bank update when it is older than 24 h, the bank consent end date within 14 days, and a one-tap reconnect. Sources shows the same per source."
- "**Update in place by reference:** an email order, invoice or appointment carries its order or booking number; a later email with the same number updates the existing receipt, fixed-cost invoice or Agenda item instead of adding another. A store receipt already uses UNIQUE(source, external_id)."
- "No confirm step anywhere (auto-record). Problems show as quiet notes."
- Never log tokens, cookies, header values, mail bodies or receipt raw text; an order or booking number is an identifier and may be stored, never logged.
- Alert payloads are flat; no mail body, no raw receipt text, no IBAN in a payload.
- One name per idea (Fixed cost, Budget, Receipt, Agenda, Inbox); three languages always (EN source, NL, AR at the anchors); no hex outside `theme/`; no inline text; never hand-edit `theme/`, `i18n/`, `design/`.
- DB changes are drizzle migrations (`npx drizzle-kit generate --name <name>`, data part by hand, entry in `src/data/migrations/migrations.js`, `npx jest --clearCache`, verify with `--name verify_noop`).
- Performance (AGENTS section 7): the alert context gains at most two indexed selects; `evaluateAlerts` keeps its unchanged-database short circuit; the status function does one statement per source table.
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A fixed cost that legitimately skipped a month** (quarterly or yearly cost, a paused subscription) must not ask monthly; only the occurrence that was due asks, once (Task 2).
2. **A shared fixed cost's price rise** is judged on the full amount, never on the owner's share (Task 3).
3. **A budget that is crossed, refunded and crossed again** raises each threshold once per period, not again (Task 1).
4. **A re-sent mail with the same reference after the owner edited the receipt or the Agenda item** changes nothing and adds nothing (Tasks 7 and 9).
5. **A bank that never synced** shows "not updated yet", not a date, and a consent that already expired shows "Reconnect", not "ends in 0 days" (Task 4).

---

## Preflight

- [ ] **P1: Baseline.** `git status` clean; `npx tsc --noEmit`, `npm test -- --ci`, `node tools/design-sync/check-drift.mjs` green; record any pre-existing red.
- [ ] **P2: Confirm what C1 changed.** `grep -n "endDate" src/data/schema.ts` shows `end_date` and `notice_days` on `commitments`; `grep -n "insertReceipt" src/integrations/mail/sync.ts` shows the mail order path storing a receipt (not a purchase). If a name differs, use the new one below and say so in the commit message.
- [ ] **P3: C4's edit marker.** `grep -n "ownerEdited\|owner_edited" src/data/schema.ts src/data/repos/tasks.ts` shows `tasks.owner_edited` and `editTask(db, id, patch, now)` (C4: `editTask` sets `owner_edited = 1` for a mail task). Task 9 uses them. If C4 named them differently, use its names; if C4 did not land, stop and land C4 first (the Agenda edit sheet is what sets the marker).
- [ ] **P4: The Sources hook.** `grep -rn "Sources" src/hooks src/screens | head` finds C3's Settings → Sources model; Task 6 adds one field to it.

---

### Task 1: Budget alerts at 80, 95 and 100 percent

**Files:**
- Modify: `src/services/alerts/types.ts` (`'budget_alert'`), `src/services/alerts/rules.ts` (`budget_alert`; `pace_warn` and `over_budget` return `[]`), `src/services/alerts/copy.ts`, `src/i18n/compose.ts`
- Test: `src/services/alerts/__tests__/rules.test.ts` (extend)

**Interfaces:**
- Consumes: `AlertContext.pace: { categoryKey; label; spentCents; limitCents; status }[]`, `AlertContext.cycle`.
- Produces: rule `budget_alert`: for each budget with `limitCents > 0`, the highest of 100, 95, 80 with `spentCents * 100 >= limitCents * t`; one draft `{ kind: 'budget_alert', dedupeKey: 'budget_alert:<categoryKey>:<cycle.start>:<t>', severity: t === 80 ? 'info' : 'warn', scheduleAt: null, route: '/insights/category/<categoryKey>', payload: { label, spentCents, limitCents, percent: t } }`; none without a cycle.

- [ ] **Step 1: Write the failing tests** (append to `rules.test.ts`)

```ts
const pace = (spentCents: number, limitCents = 40000) => ({ categoryKey: 'boodschappen', label: 'Groceries', spentCents, limitCents, status: 'fine' as const });

test('budget_alert: the highest threshold crossed, once per category and period', () => {
  expect(rules.budget_alert(base({ pace: [pace(31999)] }))).toEqual([]);
  expect(rules.budget_alert(base({ pace: [pace(32000)] }))[0]).toMatchObject({ dedupeKey: 'budget_alert:boodschappen:2026-08-24:80', severity: 'info', scheduleAt: null, route: '/insights/category/boodschappen', payload: { percent: 80, spentCents: 32000, limitCents: 40000 } });
  expect(rules.budget_alert(base({ pace: [pace(38000)] }))[0].dedupeKey).toBe('budget_alert:boodschappen:2026-08-24:95');
  const over = rules.budget_alert(base({ pace: [pace(40000)] }));
  expect(over).toHaveLength(1);
  expect(over[0]).toMatchObject({ dedupeKey: 'budget_alert:boodschappen:2026-08-24:100', severity: 'warn' });
  expect(rules.budget_alert(base({ pace: [pace(90000)] }))[0].payload.percent).toBe(100); // far over is still one line, at 100
});

test('budget_alert: no limit, a zero limit or no cycle gives nothing; the old pace rules are retired', () => {
  expect(rules.budget_alert(base({ pace: [pace(5000, 0)] }))).toEqual([]);
  expect(rules.budget_alert(base({ pace: [pace(40000)], cycle: null }))).toEqual([]);
  expect(rules.pace_warn(base({ pace: [{ ...pace(30000), status: 'tight' }] }))).toEqual([]);
  expect(rules.over_budget(base({ pace: [{ ...pace(50000), status: 'over' }] }))).toEqual([]);
});

test('budget_alert: a refund and a second crossing in the same period do not raise the same key twice (the dedupe key is the guard)', async () => {
  const { makeTestDb } = require('@/data/__tests__/testDb');
  const { evaluate } = require('../evaluate');
  const { db } = makeTestDb();
  const ctx = base({ pace: [pace(40000)] });
  expect((await evaluate(db, ctx)).inserted).toBeGreaterThan(0);
  expect((await evaluate(db, base({ pace: [pace(30000)] }))).inserted).toBe(0); // refunded below 80: nothing
  expect((await evaluate(db, base({ pace: [pace(41000)] }))).inserted).toBe(0); // crossed again: the 100 key is stored
});
```

Also update the existing `pace_warn and over_budget from pace status` test to assert the two rules now return `[]`.

- [ ] **Step 2: Run to see them fail**

Run: `npx jest src/services/alerts/__tests__/rules.test.ts`
Expected: FAIL (`rules.budget_alert` is not a function).

- [ ] **Step 3: Implement**

`types.ts`: add `| 'budget_alert'` to `AlertKind`. `rules.ts`:

```ts
const BUDGET_STEPS = [100, 95, 80] as const;
...
  pace_warn: () => [],   // retired: the 80/95/100 rule below replaces "ahead of pace" and "over budget"
  over_budget: () => [],
  budget_alert: (c) => !c.cycle ? [] : c.pace.flatMap((p) => {
    if (p.limitCents <= 0) return [];
    const t = BUDGET_STEPS.find((s) => p.spentCents * 100 >= p.limitCents * s);
    return t === undefined ? [] : [draft({
      kind: 'budget_alert', dedupeKey: `budget_alert:${p.categoryKey}:${c.cycle!.start}:${t}`, severity: t === 80 ? 'info' : 'warn',
      route: `/insights/category/${p.categoryKey}`, payload: { label: p.label, spentCents: p.spentCents, limitCents: p.limitCents, percent: t },
    })];
  }),
```

`copy.ts`:

```ts
    case 'budget_alert':
      return { title: c.budgetAt(str(p.label), num(p.percent), lang), body: c.spentOf(eur(p.spentCents, lang), eur(p.limitCents, lang), lang), ...none };
```

`compose.ts`: `budgetAt(label, percent, lang)` from the English anchor "{label} is at {percent} % of its budget" (100: "{label} has used its budget"); strings in Task 5. The existing `pace_warn` and `over_budget` copy cases stay (stored rows).

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/services/alerts`
Expected: PASS (the `copy.test.ts` that walks every kind passes once the i18n ids exist; if it fails on `budget-alert` ids add them in Task 5 and re-run there).

- [ ] **Step 5: Commit**

```bash
git add src/services/alerts src/i18n
git commit -m "Alerts: budget alerts at 80, 95 and 100 percent, once per period each" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: A fixed cost that did not come through asks once

**Files:**
- Modify: `src/services/alerts/context.ts` (grace, end date, pair), `src/services/alerts/types.ts` (`missingCommitments` gains `pair`), `src/services/alerts/rules.ts`, `src/services/alerts/evaluate.ts` (drops drafts whose pair was refused), `src/data/repos/questions.ts` (`saidNoAmong`), `src/services/alerts/answers.ts`, `src/hooks/useInbox.ts` (actions), `src/services/alerts/copy.ts`
- Test: `src/services/alerts/__tests__/missing.test.ts`; extend `rules.test.ts`

**Interfaces:**
- Consumes: `raiseAlert`, `closeQuestion(db, q, yes, now)`, `rememberNo`, `openQuestion`, `deactivateCommitment(db, id)` (`src/data/repos/planWrite.ts`), `buildAlertContext`.
- Produces:
  - `MISSING_AFTER_DAYS = 5` (context.ts).
  - `AlertContext.missingCommitments: { id: number; label: string; amountCents: number; expectedDate: string }[]` unchanged in shape; the rule adds `commitmentId` and `pair: 'missing:<id>:<expectedDate>'` to the payload.
  - `saidNoAmong(db: Db, pairs: string[]): Promise<Set<string>>` in `questions.ts`.
  - `evaluate` skips a draft whose `payload.pair` the owner said No to.
  - `answerMissing(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void>` in `src/services/alerts/answers.ts`: yes deactivates the fixed cost, then both close the row (a No remembers the pair).
  - `QUESTION_KINDS` gains `'commitment_missing'`; Inbox buttons for it: "Yes, end it" (yes) and "No, wait" (no).

- [ ] **Step 1: Write the failing tests**

```ts
// src/services/alerts/__tests__/missing.test.ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { alerts, commitments } from '@/data/schema';
import { buildAlertContext } from '../context';
import { evaluate } from '../evaluate';
import { answerQuestion } from '../answers';
import { rules } from '../rules';
import { base } from '@/test-utils/alertContext';
import { categoryIdByKey } from '@/data/repos/categories';
import { setSetting } from '@/data/repos/settings';
import { CATEGORY_KEY } from '@/lib/categoryKeys';

async function withNetflix(over: Record<string, unknown> = {}) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const cat = (await categoryIdByKey(db, CATEGORY_KEY.subscriptions))!;
  const id = (await db.insert(commitments).values({ label: 'Netflix', amountCents: 1399, cadence: 'monthly', dueDay: 10, categoryId: cat, merchantKey: 'name:netflix', confirmed: 1, active: 1, source: 'manual', ...over } as never).returning({ id: commitments.id }))[0].id;
  return { db, id };
}
const at = (iso: string) => new Date(`${iso}T10:00:00+02:00`);

test('four days after the due day nothing; five days after, one question, with the pair', async () => {
  const { db, id } = await withNetflix();
  expect((await buildAlertContext(db, at('2026-10-14'), { newTransactionIds: [] })).missingCommitments).toEqual([]);
  const c = await buildAlertContext(db, at('2026-10-15'), { newTransactionIds: [] });
  expect(c.missingCommitments).toEqual([expect.objectContaining({ id, expectedDate: '2026-10-10' })]);
  const d = rules.commitment_missing(c);
  expect(d[0]).toMatchObject({ dedupeKey: `commitment_missing:${id}:2026-10-10`, payload: { commitmentId: id, pair: `missing:${id}:2026-10-10` } });
});

test('a fixed cost that ended before the missed day is not asked about', async () => {
  const { db } = await withNetflix({ endDate: '2026-10-01' });
  expect((await buildAlertContext(db, at('2026-10-15'), { newTransactionIds: [] })).missingCommitments).toEqual([]);
});

test('a yearly cost is asked only for the occurrence that was due', async () => {
  const { db } = await withNetflix({ cadence: 'yearly', dueMonth: 3, dueDay: 5 });
  expect((await buildAlertContext(db, at('2026-10-15'), { newTransactionIds: [] })).missingCommitments).toEqual([]);
});

test('Yes, end it deactivates and closes; No, wait is remembered for that occurrence only', async () => {
  const { db, id } = await withNetflix();
  const ctx = await buildAlertContext(db, at('2026-10-15'), { newTransactionIds: [] });
  await evaluate(db, ctx);
  const row = (await db.select().from(alerts).where(eq(alerts.kind, 'commitment_missing')))[0];
  await answerQuestion(db, row.id, false, at('2026-10-15')); // No, wait
  expect((await db.select().from(alerts).where(eq(alerts.id, row.id)))[0].acknowledgedAt).not.toBeNull();
  expect((await db.select().from(commitments).where(eq(commitments.id, id)))[0].active).toBe(1);
  expect((await evaluate(db, ctx)).inserted).toBe(0); // the same occurrence is never asked again
  const next = await buildAlertContext(db, at('2026-11-15'), { newTransactionIds: [] }); // the November occurrence asks again
  expect((await evaluate(db, next)).inserted).toBeGreaterThan(0);
  const nov = (await db.select().from(alerts).where(eq(alerts.dedupeKey, `commitment_missing:${id}:2026-11-10`)))[0];
  await answerQuestion(db, nov.id, true, at('2026-11-15')); // Yes, end it
  expect((await db.select().from(commitments).where(eq(commitments.id, id)))[0].active).toBe(0);
});
```

(The `commitments` insert follows the table's required columns; if C1 or auto-p added required columns, copy a valid row from `src/data/repos/__tests__/planWrite.test.ts`.)

- [ ] **Step 2: Run to see them fail**

Run: `npx jest src/services/alerts/__tests__/missing.test.ts`
Expected: FAIL (four days after still reports it; no `pair`; `answerQuestion` ignores `commitment_missing`).

- [ ] **Step 3: Implement**

`context.ts`: replace `const MISSING_GRACE_DAYS = 3;` with `export const MISSING_AFTER_DAYS = 5; // a fixed cost not seen five days after its due day is "missing" (spec section 9)` and in `missingCommitments`:

```ts
  const ends = new Map((await db.select({ id: commitments.id, end: commitments.endDate }).from(commitments).where(isNotNull(commitments.endDate))).map((r) => [r.id, r.end as string]));
  const missingCommitments = inputs.commitments.flatMap((c) => {
    const last = occurrenceFrom(c, addDays(today, -1), -1);
    const end = ends.get(c.id);
    return last && daysBetween(last, today) >= MISSING_AFTER_DAYS && daysBetween(last, today) <= 31 && !paidNear(c.id, last) && !(end && end < last) ? [{ id: c.id, label: c.label, amountCents: c.amountCents, expectedDate: last }] : [];
  });
```

(import `commitments` from the schema if the file does not yet; `inputs.commitments` holds the owner's share for a shared cost: the label and the occurrence are what matter here, and `amountCents` in the alert text is shown as the cost's amount, so read the full amount for the payload by selecting `amountCents` from the `commitments` rows with `inArray(ids)` in the same `ends` query: add `amount: commitments.amountCents` to that select and use `amountCents: amounts.get(c.id) ?? c.amountCents`.)

`rules.ts`:

```ts
  commitment_missing: (c) => c.missingCommitments.map((k) => draft({ kind: 'commitment_missing', dedupeKey: `commitment_missing:${k.id}:${k.expectedDate}`, route: `/plan/fixed/${k.id}`, payload: { commitmentId: k.id, label: k.label, amountCents: k.amountCents, expectedDate: k.expectedDate, pair: `missing:${k.id}:${k.expectedDate}` } })),
```

`questions.ts`:

```ts
/** Which of these pairs the owner said No to (one lookup). */
export async function saidNoAmong(db: Db, pairs: string[]): Promise<Set<string>> {
  if (!pairs.length) return new Set();
  const rows = await db.select({ key: settings.key }).from(settings).where(inArray(settings.key, pairs.map((p) => NO_PREFIX + p)));
  return new Set(rows.map((r) => r.key.slice(NO_PREFIX.length)));
}
```

(add `inArray` to the drizzle import). `evaluate.ts`, after `const unique = …`:

```ts
  const refused = await saidNoAmong(db, unique.flatMap((d) => (typeof d.payload.pair === 'string' ? [d.payload.pair] : [])));
  const fresh = unique.filter((d) => !(typeof d.payload.pair === 'string' && refused.has(d.payload.pair)));
```

and insert `fresh` instead of `unique` (the returned `inserted` is `fresh.length`). `answers.ts`:

```ts
import { deactivateCommitment } from '@/data/repos/planWrite';
import { closeQuestion, type OpenQuestion } from '@/data/repos/questions';

export const QUESTION_KINDS: readonly AlertKind[] = [/* existing five */, 'commitment_missing'];

/** "Netflix did not come through. Cancelled?": Yes ends the fixed cost (history stays); No keeps it and does not ask again for this occurrence. */
export async function answerMissing(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void> {
  const id = Number(q.payload.commitmentId);
  if (yes && Number.isInteger(id)) await deactivateCommitment(db, id);
  await closeQuestion(db, q, yes, now);
}
```

with `case 'commitment_missing': return answerMissing(db, q, yes, now);` in the switch. `useInbox.ts` `actionsOf`: add `if (a.kind === 'commitment_missing') return [{ key: 'end-it', label: t('yes-end-it', lang), yes: true }, { key: 'wait', label: t('no-wait', lang), yes: false }];` before the generic yes/no line. `copy.ts` `commitment_missing`: `{ title: c.didNotComeThrough(str(p.label), lang), body: t('cancelled', lang), ...none }` ("Netflix did not come through" / "Cancelled?"); the old `notSeen`/`expectedOnDay` pair stays for stored rows through the `title` check: use the new copy only when `p.pair` is present.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/services/alerts src/hooks src/data/repos`
Expected: PASS (the earlier `phase5rules.test.ts` and `context.test.ts` expectations that used the 3-day grace move to 5; update those two assertions to the new rule).

- [ ] **Step 5: Commit**

```bash
git add src/services/alerts src/data/repos/questions.ts src/hooks/useInbox.ts
git commit -m "Alerts: a fixed cost not seen five days after its due day asks once, and ending it is one tap" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: A price rise on a fixed cost

**Files:**
- Modify: `src/services/alerts/types.ts` (`'commitment_price_rise'`, `AlertContext.priceRises`), `context.ts`, `rules.ts`, `copy.ts`, `evaluateAlerts.ts` (link first), `answers.ts`, `src/hooks/useInbox.ts`, `src/data/repos/planWrite.ts` (`setCommitmentAmount`), `src/test-utils/alertContext.ts`
- Test: `src/services/alerts/__tests__/priceRise.test.ts`; extend `rules.test.ts`

**Interfaces:**
- Consumes: `linkRecurringTransactions(db): Promise<number>`, `syncCommitmentSplit(db, id, now)`, `raiseAlert`.
- Produces:
  - `AlertContext.priceRises: { commitmentId: number; label: string; fromCents: number; toCents: number; transactionId: number }[]`
  - the pure test `isPriceRise(recordedCents: number, paidCents: number): boolean` in `src/services/alerts/priceRise.ts` — `paid - recorded >= 100` and `(paid - recorded) * 100 > recorded * 3` and `recorded > 0` (more than 3 percent and at least one euro).
  - rule `commitment_price_rise`: one draft per rise `{ kind: 'commitment_price_rise', dedupeKey: 'commitment_price_rise:<commitmentId>:<toCents>', severity: 'warn', route: '/plan/fixed/<id>', payload: { commitmentId, label, fromCents, toCents } }`
  - `setCommitmentAmount(db: Db, id: number, cents: number, now: Date): Promise<void>` (updates the fixed cost and `syncCommitmentSplit`)
  - `answerPriceRise(db, q, yes, now)`: Yes sets the amount (only while the stored amount still equals `fromCents`, so a later edit is not overwritten); both close the row.

- [ ] **Step 1: Write the failing tests**

```ts
// src/services/alerts/__tests__/priceRise.test.ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { alerts, commitments } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { setSetting } from '@/data/repos/settings';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { evaluateAlerts } from '../evaluateAlerts';
import { answerQuestion } from '../answers';
import { isPriceRise } from '../priceRise';

test.each([
  [1399, 1599, true],   // +2,00 = 14,3 %
  [1399, 1450, false],  // +0,51: under 1 euro
  [10000, 10300, false],// exactly 3 %: not more than 3 %
  [10000, 10301, true], // 3,01 %, 3,01 euro
  [100, 200, true],
  [0, 500, false],      // no recorded amount: nothing to compare
  [1399, 1299, false],  // cheaper is not a rise
])('recorded %i, paid %i -> %s', (a, b, want) => expect(isPriceRise(a, b)).toBe(want));

async function world(amountCents = 1399) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const cat = (await categoryIdByKey(db, CATEGORY_KEY.subscriptions))!;
  const id = (await db.insert(commitments).values({ label: 'Netflix', amountCents, cadence: 'monthly', dueDay: 10, categoryId: cat, merchantKey: 'name:netflix', confirmed: 1, active: 1, source: 'manual' } as never).returning({ id: commitments.id }))[0].id;
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000000001', provider: 'camt', currency: 'EUR' });
  const debit = async (cents: number, hash: string) => (await insertTransactions(db, [{ accountId, bookingDate: '2026-10-10', amountCents: -cents, currency: 'EUR', counterpartyName: 'Netflix', descriptionRaw: 'Netflix', merchantKey: 'name:netflix', displayName: 'Netflix', source: 'camt', dedupeHash: hash, needsReview: 0, createdAt: 't' }])).inserted[0];
  return { db, id, debit };
}
const now = new Date('2026-10-11T10:00:00+02:00');

test('a new debit well above the recorded amount raises one alert, once, and Update amount changes the fixed cost', async () => {
  const w = await world();
  const tx = await w.debit(1599, 'p1');
  expect(await evaluateAlerts(w.db, now, { newTransactionIds: [tx] })).toBeGreaterThan(0);
  const rows = await w.db.select().from(alerts).where(eq(alerts.kind, 'commitment_price_rise'));
  expect(rows).toHaveLength(1);
  expect(JSON.parse(rows[0].payloadJson)).toMatchObject({ fromCents: 1399, toCents: 1599, label: 'Netflix' });
  await evaluateAlerts(w.db, now, { newTransactionIds: [tx] });
  expect(await w.db.select().from(alerts).where(eq(alerts.kind, 'commitment_price_rise'))).toHaveLength(1);
  await answerQuestion(w.db, rows[0].id, true, now);
  expect((await w.db.select().from(commitments).where(eq(commitments.id, w.id)))[0].amountCents).toBe(1599);
});

test('the same price, or a small rise, raises nothing', async () => {
  const w = await world();
  const a = await w.debit(1399, 'p1'), b = await w.debit(1450, 'p2');
  await evaluateAlerts(w.db, now, { newTransactionIds: [a, b] });
  expect(await w.db.select().from(alerts).where(eq(alerts.kind, 'commitment_price_rise'))).toHaveLength(0);
});

test('Update amount does not overwrite an amount the owner changed meanwhile', async () => {
  const w = await world();
  const tx = await w.debit(1599, 'p1');
  await evaluateAlerts(w.db, now, { newTransactionIds: [tx] });
  await w.db.update(commitments).set({ amountCents: 1500 }).where(eq(commitments.id, w.id));
  const row = (await w.db.select().from(alerts).where(eq(alerts.kind, 'commitment_price_rise')))[0];
  await answerQuestion(w.db, row.id, true, now);
  expect((await w.db.select().from(commitments).where(eq(commitments.id, w.id)))[0].amountCents).toBe(1500);
});
```

and in `priceRise.test.ts` a shared-cost case: with a live purchase-less commitment split (via `setSplit` in a `pair2` world, as in the C8 tests) whose engine amount is a half, a debit equal to the full recorded amount raises nothing (the check reads `commitments.amount_cents`).

- [ ] **Step 2: Run to see them fail**

Run: `npx jest src/services/alerts/__tests__/priceRise.test.ts`
Expected: FAIL with "Cannot find module '../priceRise'".

- [ ] **Step 3: Implement**

`src/services/alerts/priceRise.ts`:

```ts
const MIN_RISE_CENTS = 100; // at least one euro
const MIN_RISE_PERCENT = 3; // and more than 3 percent

/** The new debit is more than 3 % and at least one euro above the recorded amount. Integer cents only. */
export function isPriceRise(recordedCents: number, paidCents: number): boolean {
  if (recordedCents <= 0) return false;
  const diff = paidCents - recordedCents;
  return diff >= MIN_RISE_CENTS && diff * 100 > recordedCents * MIN_RISE_PERCENT;
}
```

`context.ts` (after `newTransactions` is built and before the return): read the full recorded amounts of the commitments the new rows are linked to, one statement:

```ts
  const linkedIds = [...new Set(newTx.flatMap((t) => (t.commitmentId != null && t.amountCents < 0 ? [t.commitmentId] : [])))];
  const recorded = linkedIds.length ? new Map((await db.select({ id: commitments.id, label: commitments.label, amount: commitments.amountCents }).from(commitments).where(and(inArray(commitments.id, linkedIds), eq(commitments.active, 1)))).map((r) => [r.id, r])) : new Map<number, { id: number; label: string; amount: number }>();
  const priceRises = newTx.flatMap((t) => {
    const c = t.commitmentId != null ? recorded.get(t.commitmentId) : undefined;
    return c && t.amountCents < 0 && isPriceRise(c.amount, -t.amountCents) ? [{ commitmentId: c.id, label: c.label, fromCents: c.amount, toCents: -t.amountCents, transactionId: t.id }] : [];
  });
```

and `priceRises` in the returned object; `types.ts` adds the field and the kind; `src/test-utils/alertContext.ts` `base()` gets `priceRises: []`. `rules.ts`:

```ts
  commitment_price_rise: (c) => c.priceRises.map((r) => draft({ kind: 'commitment_price_rise', severity: 'warn', dedupeKey: `commitment_price_rise:${r.commitmentId}:${r.toCents}`, route: `/plan/fixed/${r.commitmentId}`, payload: { commitmentId: r.commitmentId, label: r.label, fromCents: r.fromCents, toCents: r.toCents } })),
```

`evaluateAlerts.ts`: at the top of the function after the short-circuit check: `if (extras.newTransactionIds.length) await linkRecurringTransactions(db);` (import from `@/data/repos/planWrite`). `planWrite.ts`:

```ts
/** The fixed cost's new price (an owner tap on "Update amount"); a shared cost's split follows it. */
export async function setCommitmentAmount(db: Db, id: number, cents: number, now: Date): Promise<void> {
  await db.update(commitments).set({ amountCents: cents }).where(eq(commitments.id, id));
  await syncCommitmentSplit(db, id, now);
}
```

`answers.ts` (`QUESTION_KINDS` gains `'commitment_price_rise'`):

```ts
export async function answerPriceRise(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void> {
  const id = Number(q.payload.commitmentId), from = Number(q.payload.fromCents), to = Number(q.payload.toCents);
  if (yes && Number.isInteger(id) && Number.isInteger(to) && to > 0) {
    const [c] = await db.select({ amount: commitments.amountCents }).from(commitments).where(and(eq(commitments.id, id), eq(commitments.active, 1)));
    if (c && c.amount === from) await setCommitmentAmount(db, id, to, now); // not over an amount the owner changed since
  }
  await closeQuestion(db, q, yes, now);
}
```

`useInbox.ts`: `if (a.kind === 'commitment_price_rise') return [{ key: 'update-amount', label: t('update-amount', lang), yes: true }];`. `copy.ts`: `case 'commitment_price_rise': return { title: c.priceRose(str(p.label), eurShort(p.fromCents, lang), eurShort(p.toCents, lang), lang), body: t('update-the-fixed-cost-to-the-new-amount', lang), ...none };`. `notifications/settings.ts`: `commitment_price_rise: 'fixed'`.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/services/alerts src/services/notifications src/data/repos`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/services src/data/repos/planWrite.ts src/hooks/useInbox.ts src/test-utils
git commit -m "Alerts: a debit more than 3 percent and 1 euro above a fixed cost says so once, with Update amount" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Sync status and the bank consent end date

**Files:**
- Create: `src/services/status/sourceStatus.ts`
- Modify: `src/hooks/useToday.ts` (a status banner), `src/hooks/useBankConnect.ts` unchanged (its `renew` is used)
- Test: `src/services/status/__tests__/sourceStatus.test.ts`

**Interfaces:**
- Consumes: `deriveStatus(c, now)` and `listConnections(db, now)` (`src/data/repos/bankConnections.ts`), `listMailAccounts(db)` (`src/data/repos/mail.ts`), `listSourceRows(db)` (`src/data/repos/receiptSources.ts`), `sourceById(id)?.displayName` (`src/integrations/receipts/registry.ts`), `daysBetween`, `amsterdamDay`.
- Produces:
  - `type SourceProblem = 'stale' | 'consent-soon' | 'expired' | 'login' | 'failing'`
  - `interface SourceStatus { id: string; kind: 'bank' | 'mail' | 'shop'; name: string; lastUpdateAt: string | null; problem: SourceProblem | null; consentEnd: string | null; daysLeft: number | null; renew: { connectionId: number; name: string; country: string } | null; route: string }`
  - `bankStatus(c: { id: number; aspspName: string; aspspCountry: string; validUntil: string; status: 'active' | 'expiring' | 'expired' | 'error' | 'revoked'; lastSync: string | null }, now: Date): SourceStatus` — `expired` or `error`: `problem: 'expired'` (no days shown); `expiring` (within 14 days): `'consent-soon'` with `consentEnd` and `daysLeft`; active but last update older than 24 h: `'stale'`; never updated: `lastUpdateAt: null`; `renew` set for expired, soon and error; route `/settings/banks/<id>`.
  - `mailStatus(a: { id: number; provider: string; address: string; status: 'connected' | 'expired' | 'error'; lastSync: string | null }, now): SourceStatus` — `expired`: `'login'`; `error`: `'failing'`; connected and last sync older than 24 h: `'stale'`; route `/settings/mail`.
  - `shopStatus(r: { sourceId: string; status: 'ok' | 'not_logged_in' | 'error'; lastSync: string | null; consecutiveFailures: number }, name: string, now): SourceStatus` — `not_logged_in`: `'login'`; failures >= 3: `'failing'`; ok and last sync older than 24 h is NOT stale for a shop (shops sync every 6 h in the foreground only; older than 7 days is `'stale'`); route `/settings/receipts`.
  - `loadSourceStatuses(db: Db, now: Date): Promise<SourceStatus[]>` — banks first, then mail, then shops, three statements.
  - `todayStatus(all: SourceStatus[]): SourceStatus | null` — the first bank status with a problem, expired before consent-soon before stale; null when none.

- [ ] **Step 1: Write the failing test**

```ts
import { bankStatus, mailStatus, shopStatus, todayStatus } from '../sourceStatus';

const now = new Date('2026-10-05T12:00:00Z');
const bank = (over: Record<string, unknown> = {}) => ({ id: 3, aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil: '2027-01-01', status: 'active' as const, lastSync: '2026-10-05T09:00:00Z', ...over });

test('a bank updated this morning has no problem', () => {
  expect(bankStatus(bank(), now)).toMatchObject({ kind: 'bank', problem: null, lastUpdateAt: '2026-10-05T09:00:00Z', renew: null, route: '/settings/banks/3' });
});
test('older than 24 hours is stale; never updated reads null, not a date', () => {
  expect(bankStatus(bank({ lastSync: '2026-10-04T11:00:00Z' }), now).problem).toBe('stale');
  expect(bankStatus(bank({ lastSync: null }), now)).toMatchObject({ lastUpdateAt: null, problem: 'stale' });
});
test('a consent ending within 14 days shows its end date and the days left, with a reconnect', () => {
  const s = bankStatus(bank({ status: 'expiring', validUntil: '2026-10-14' }), now);
  expect(s).toMatchObject({ problem: 'consent-soon', consentEnd: '2026-10-14', daysLeft: 9, renew: { connectionId: 3, name: 'ABN AMRO', country: 'NL' } });
});
test('an expired consent says reconnect, never "ends in 0 days"', () => {
  const s = bankStatus(bank({ status: 'expired', validUntil: '2026-10-01' }), now);
  expect(s).toMatchObject({ problem: 'expired', daysLeft: null, renew: expect.any(Object) });
});
test('expired outranks soon outranks stale for Today', () => {
  const soon = bankStatus(bank({ id: 1, status: 'expiring', validUntil: '2026-10-14' }), now);
  const gone = bankStatus(bank({ id: 2, status: 'expired', validUntil: '2026-10-01' }), now);
  const stale = bankStatus(bank({ id: 4, lastSync: '2026-10-01T00:00:00Z' }), now);
  expect(todayStatus([stale, soon, gone])!.id).toBe('bank:2');
  expect(todayStatus([stale, soon])!.id).toBe('bank:1');
  expect(todayStatus([bankStatus(bank(), now), mailStatus({ id: 1, provider: 'gmail', address: 'a@b.c', status: 'expired', lastSync: null }, now)])).toBeNull(); // Today shows the bank only
});
test('mail and shop apps map their own states', () => {
  expect(mailStatus({ id: 1, provider: 'gmail', address: 'a@b.c', status: 'expired', lastSync: null }, now).problem).toBe('login');
  expect(shopStatus({ sourceId: 'ah', status: 'not_logged_in', lastSync: null, consecutiveFailures: 0 }, 'Albert Heijn', now).problem).toBe('login');
  expect(shopStatus({ sourceId: 'ah', status: 'error', lastSync: '2026-10-05T06:00:00Z', consecutiveFailures: 3 }, 'Albert Heijn', now).problem).toBe('failing');
  expect(shopStatus({ sourceId: 'ah', status: 'ok', lastSync: '2026-10-03T06:00:00Z', consecutiveFailures: 0 }, 'Albert Heijn', now).problem).toBeNull();
});
```

and a DB test for `loadSourceStatuses`: one connection (via `insertConnection`), one mail account and one receipt source row give three statuses in that order, with `statements <= 3` measured by a counting wrapper as in `src/hooks/__tests__/hooks.perf.test.ts`.

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/services/status/__tests__/sourceStatus.test.ts`
Expected: FAIL with "Cannot find module '../sourceStatus'".

- [ ] **Step 3: Implement**

```ts
// src/services/status/sourceStatus.ts
import type { Db } from '@/data/db';
import { listConnections } from '@/data/repos/bankConnections';
import { listMailAccounts } from '@/data/repos/mail';
import { listSourceRows } from '@/data/repos/receiptSources';
import { sourceById } from '@/integrations/receipts/registry';
import { amsterdamDay } from '@/lib/dates';
import { daysBetween } from '@/lib/dateMath';

export type SourceProblem = 'stale' | 'consent-soon' | 'expired' | 'login' | 'failing';
export interface SourceStatus {
  id: string; kind: 'bank' | 'mail' | 'shop'; name: string; lastUpdateAt: string | null; problem: SourceProblem | null;
  consentEnd: string | null; daysLeft: number | null; renew: { connectionId: number; name: string; country: string } | null; route: string;
}
const HOUR = 3_600_000;
const STALE_BANK_HOURS = 24;
const STALE_SHOP_DAYS = 7;
const older = (iso: string | null, now: Date, ms: number) => iso == null || now.getTime() - Date.parse(iso) > ms;

export function bankStatus(c: { id: number; aspspName: string; aspspCountry: string; validUntil: string; status: 'active' | 'expiring' | 'expired' | 'error' | 'revoked'; lastSync: string | null }, now: Date): SourceStatus {
  const renew = { connectionId: c.id, name: c.aspspName, country: c.aspspCountry };
  const base = { id: `bank:${c.id}`, kind: 'bank' as const, name: c.aspspName, lastUpdateAt: c.lastSync, route: `/settings/banks/${c.id}` };
  if (c.status === 'expired' || c.status === 'error') return { ...base, problem: 'expired', consentEnd: c.validUntil.slice(0, 10), daysLeft: null, renew };
  if (c.status === 'expiring') return { ...base, problem: 'consent-soon', consentEnd: c.validUntil.slice(0, 10), daysLeft: Math.max(0, daysBetween(amsterdamDay(now), c.validUntil.slice(0, 10))), renew };
  return { ...base, problem: older(c.lastSync, now, STALE_BANK_HOURS * HOUR) ? 'stale' : null, consentEnd: c.validUntil.slice(0, 10), daysLeft: null, renew: null };
}

export function mailStatus(a: { id: number; provider: string; address: string; status: 'connected' | 'expired' | 'error'; lastSync: string | null }, now: Date): SourceStatus {
  const problem: SourceProblem | null = a.status === 'expired' ? 'login' : a.status === 'error' ? 'failing' : older(a.lastSync, now, STALE_BANK_HOURS * HOUR) && a.lastSync != null ? 'stale' : null;
  return { id: `mail:${a.id}`, kind: 'mail', name: a.address, lastUpdateAt: a.lastSync, problem, consentEnd: null, daysLeft: null, renew: null, route: '/settings/mail' };
}

export function shopStatus(r: { sourceId: string; status: 'ok' | 'not_logged_in' | 'error'; lastSync: string | null; consecutiveFailures: number }, name: string, now: Date): SourceStatus {
  const problem: SourceProblem | null = r.status === 'not_logged_in' ? 'login' : r.consecutiveFailures >= 3 ? 'failing' : r.lastSync != null && older(r.lastSync, now, STALE_SHOP_DAYS * 24 * HOUR) ? 'stale' : null;
  return { id: `shop:${r.sourceId}`, kind: 'shop', name, lastUpdateAt: r.lastSync, problem, consentEnd: null, daysLeft: null, renew: null, route: '/settings/receipts' };
}

export async function loadSourceStatuses(db: Db, now: Date): Promise<SourceStatus[]> {
  const [banks, mails, shops] = [await listConnections(db, now), await listMailAccounts(db), await listSourceRows(db)];
  return [
    ...banks.map((c) => bankStatus({ id: c.id, aspspName: c.aspspName, aspspCountry: c.aspspCountry, validUntil: c.validUntil, status: c.status as never, lastSync: c.lastSync }, now)),
    ...mails.map((a) => mailStatus(a, now)),
    ...shops.map((r) => shopStatus(r, sourceById(r.sourceId)?.displayName ?? r.sourceId, now)),
  ];
}

const RANK: Partial<Record<SourceProblem, number>> = { expired: 0, 'consent-soon': 1, stale: 2 };
/** Today shows one bank line: the worst problem among the banks. */
export function todayStatus(all: SourceStatus[]): SourceStatus | null {
  const banks = all.filter((s) => s.kind === 'bank' && s.problem != null).sort((a, b) => (RANK[a.problem!] ?? 9) - (RANK[b.problem!] ?? 9));
  return banks[0] ?? null;
}
```

(`listConnections` is already 2 statements, `listMailAccounts` and `listSourceRows` one each: four in all; the DB test's bound is `<= 4`. Adjust the test accordingly.) In `useToday.ts` extend `TodayModel` with `status: SourceStatus | null` fed from `loadSourceStatuses` inside the existing data load (one more `Promise.all` entry; the screen query budget of 15 statements is checked by `hooks.perf.test.ts`), and add one banner to `buildBanners` when `status` is `consent-soon` or `expired`: `{ tone: status.problem === 'expired' ? 'over' : 'tight', title: ..., action: t('reconnect', lang), renew: status.renew }` with `BannerModel.renew?: { connectionId: number; name: string; country: string }`. The `stale` bank problem keeps today's `sync` line (`buildSync` already says "Not updated since …" after 24 h): the status function and `buildSync` share the 24 h constant: export `STALE_BANK_HOURS` from `sourceStatus.ts` and import it in `useToday.ts` in place of the literal `24`.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/services/status src/hooks`
Expected: PASS.
Run: `npx jest --runInBand --testPathIgnorePatterns=/node_modules/ src/hooks/__tests__/hooks.perf.test.ts`
Expected: PASS (Today stays at or under 15 statements and its budget).

- [ ] **Step 5: Commit**

```bash
git add src/services/status src/hooks/useToday.ts
git commit -m "Status: one function for the last update and the bank consent end date, used by Today and per source" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Prototype: the alert rows and the status lines

**Files:**
- Modify: `prototype/parts/4b-extra-screens.html` (Inbox rows), `prototype/parts/2-shell.html` (Today banner), the Settings → Sources frames (`4-insights-settings.html` or where C2 put them: find with `grep -n "Sources" prototype/parts/*.html`), `prototype/parts/10-extra-i18n.html`, `tools/design-sync/tests/routes.json`
- Regenerated: `design/`, `i18n/`, `theme/`, `design/reference/**`

**Interfaces:**
- Consumes: the C3 frame ids for Inbox, Today and Sources (find in `design/screens.json`); components `AlertRow`, `Banner`, `ListRow`.
- Produces (frame ids, `planned` until Task 6): `inbox-missing` (`/inbox?state=missing`), `inbox-price-rise` (`?state=priceRise`), `inbox-budget` (`?state=budget`), `today-consent-soon` (`/?state=consentSoon`), `today-consent-expired` (`/?state=consentExpired`), `sources-status` (`<Sources route>?state=status`); component names `AlertRow` (existing), `Banner` (existing), `SourceRow` (existing `ListRow` with a status chip).

- [ ] **Step 1: Edit the frames.**
  1. Inbox: three `AlertRow`s. Missing: title "Netflix did not come through", body "Cancelled?", buttons "Yes, end it" and "No, wait". Price rise: title "Netflix went from € 13,99 to € 15,99", body "Update the fixed cost to the new amount.", button "Update amount". Budget: title "Groceries is at 80 % of its budget", body "€ 320,00 of € 400,00"; and the 95 and 100 variants as further rows in the same frame ("Groceries is at 95 % of its budget", "Groceries has used its budget", the last in the warn tone).
  2. Today: two banner states under the header: soon: tone tight, "ABN AMRO consent ends on 14 Oct (9 days)", action "Reconnect"; expired: tone over, "ABN AMRO is disconnected", action "Reconnect". The existing stale sync line stays ("Not updated since 3 days").
  3. Sources: each source row's sub line "Updated 09:00" (bank), "Consent until 14 Oct" with a "Reconnect" chip (bank soon), "Sign in again" chip (mail expired, shop not logged in), "Not updated since 3 days" (stale), "Not updated yet" (never).
- [ ] **Step 2: NL and AR strings** above the anchors in `prototype/parts/10-extra-i18n.html`, keyed by the English exactly: "Yes, end it" / "Ja, beëindig" / "نعم، أنهِه"; "No, wait" / "Nee, wacht" / "لا، انتظر"; "Update amount" / "Bedrag aanpassen" / "حدّث المبلغ"; "Update the fixed cost to the new amount." / "Pas de vaste last aan naar het nieuwe bedrag." / "حدّث التكلفة الثابتة إلى المبلغ الجديد."; "Cancelled?" / "Opgezegd?" / "أُلغي؟"; "Reconnect" / "Opnieuw koppelen" / "أعد الربط"; "Sign in again" / "Opnieuw inloggen" / "سجّل الدخول مجددًا"; "Not updated yet" keeps its existing entry. Rules (English-anchored, Dutch and Arabic partners at the same index, names and amounts in `kept()`): `X did not come through` ("X is niet binnengekomen" / "لم تصل دفعة X"); `X went from € A to € B` ("X ging van € A naar € B" / "ارتفع X من A إلى B يورو"); `X is at N % of its budget` ("X zit op N % van het budget" / "X عند N٪ من ميزانيتها") and `X has used its budget` ("X heeft het budget gebruikt" / "استهلكت X ميزانيتها"); `€ A of € B` (already exists as "spent of"); `B consent ends on D (N days)` ("Toestemming voor B eindigt op D (N dagen)" / "ينتهي إذن B في D (N يومًا)"); `B is disconnected` ("B is losgekoppeld" / "تم فصل B"); `Consent until D` ("Toestemming tot D" / "الإذن حتى D"); `Updated T` exists.
- [ ] **Step 3: Rebuild.** Run `python prototype/build.py` (Expected: builds). Check EN, NL, AR (RTL), light and dark.
- [ ] **Step 4: Regenerate and list the frames.** Run `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`; add the six ids to `routes.json` as `planned`.
- [ ] **Step 5: Check and commit**

Run: `node tools/design-sync/check-drift.mjs`
Expected: complete.

```bash
git add prototype tools/design-sync/tests/routes.json design i18n theme
git commit -m "Prototype: missing-payment, price-rise and budget rows in the Inbox; consent and status lines on Today and in Sources" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: App: the rows, the banner and the Sources lines

**Files:**
- Modify: `src/screens/Today.tsx` (the `renew` banner action), `src/hooks/useToday.ts` (`BannerModel.renew`), the Sources hook found in P4 and its screen, `src/hooks/useInbox.ts` (labels), `src/services/alerts/copy.ts` and `src/i18n/compose.ts` (final copy: `didNotComeThrough`, `priceRose`, `budgetAt`)
- Test: `src/screens/__tests__/Today.consent.test.tsx`, `src/hooks/__tests__/useInbox.actions.test.ts`, the Sources screen test (extend)

**Interfaces:**
- Consumes: `todayStatus`, `loadSourceStatuses`, `SourceStatus` (Task 4); `useBankConnect().renew(connectionId, { name, country })`; the frames of Task 5.
- Produces: banner `renew` handling: tapping Reconnect calls `renew` once (one tap); Sources model rows carry `status: SourceStatus` and render the sub line and chip from it.

- [ ] **Step 1: Write the failing tests**

```tsx
// src/hooks/__tests__/useInbox.actions.test.ts
import { actionsOf } from '../useInbox';

const row = (kind: string, readAt: string | null = null) => ({ kind, readAt }) as never;
test('the three new questions get their own buttons, only while unread', () => {
  expect(actionsOf(row('commitment_missing'), 'en').map((a) => [a.label, a.yes])).toEqual([['Yes, end it', true], ['No, wait', false]]);
  expect(actionsOf(row('commitment_price_rise'), 'en').map((a) => [a.label, a.yes])).toEqual([['Update amount', true]]);
  expect(actionsOf(row('budget_alert'), 'en')).toEqual([]);
  expect(actionsOf(row('commitment_missing', '2026-10-05T10:00:00Z'), 'en')).toEqual([]);
});
```

(export `actionsOf` from `useInbox.ts`; today it is module-private.)

```tsx
// src/screens/__tests__/Today.consent.test.tsx
import { render, fireEvent } from '@testing-library/react-native';
import Today from '../Today';

const renew = jest.fn(async () => {});
jest.mock('@/hooks/useBankConnect', () => ({ useBankConnect: () => ({ actions: { renew } }) }));
jest.mock('@/hooks/useToday', () => ({ useToday: () => ({ data: modelWith({ tone: 'tight', title: 'ABN AMRO consent ends on 14 Oct (9 days)', action: 'Reconnect', renew: { connectionId: 3, name: 'ABN AMRO', country: 'NL' } }), isPending: false }) }));

test('one tap on Reconnect renews that connection', () => {
  const { getByText } = render(<Today />);
  fireEvent.press(getByText('Reconnect'));
  expect(renew).toHaveBeenCalledWith(3, { name: 'ABN AMRO', country: 'NL' });
});
```

(`modelWith` builds a `TodayModel` from the screen test's existing fixture helper; copy it from `src/screens/__tests__/Today.test.tsx`, which already renders `Today` with a mocked `useToday`.) For Sources: the screen test asserts a bank row with `problem: 'consent-soon'` shows "Consent until 14 Oct" and a "Reconnect" chip that calls `renew`, and a never-updated row shows "Not updated yet".

- [ ] **Step 2: Run to see them fail**

Run: `npx jest src/hooks/__tests__/useInbox.actions.test.ts src/screens/__tests__/Today.consent.test.tsx`
Expected: FAIL (`actionsOf` is not exported; the banner has no `renew` handling).

- [ ] **Step 3: Implement** from the frames: `bannerActions(b)` in `Today.tsx` gets `if (b.renew && !demo) return () => void actions.renew(b.renew.connectionId, { name: b.renew.name, country: b.renew.country });` ahead of the existing branches (the demo toasts as it does for other banners); the Sources screen renders `status` through ids and composed patterns from Task 5; the Sources hook adds `status: SourceStatus` to each row by matching ids (`bank:<id>`, `mail:<id>`, `shop:<sourceId>`) from one `loadSourceStatuses` call.
- [ ] **Step 4: Run, capture references and check drift**

Run: `npx tsc --noEmit && npx jest src/screens src/hooks src/components src/services`
Expected: PASS.
Run: `npm run visual:static`; then `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "inbox-missing|inbox-price-rise|inbox-budget|today-consent|sources-status"` updating references for these frames; set their statuses to `done`; `node tools/design-sync/check-drift.mjs`.
Expected: complete.

- [ ] **Step 5: Commit**

```bash
git add src app tools/design-sync design
git commit -m "Inbox buttons for the three questions, a one-tap Reconnect on Today and the status per source" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: A mail order with a known number updates its receipt

**Files:**
- Modify: `src/data/schema.ts` (`receipts.ownerEditedAt`), generated migration `src/data/migrations/NNNN_receipt_owner_edit.sql` + `migrations.js`, `src/data/repos/receipts.ts` (`upsertMailReceipt`, `mailReceiptRef`, stamp in `updateItem`, `addItem`, `setReceiptStore`), the mail order path found in P2 (`src/integrations/mail/sync.ts`)
- Test: `src/data/repos/__tests__/mailReceipt.test.ts`

**Interfaces:**
- Consumes: `insertReceipt(db, r, items)`, `replaceReceiptItems(db, receiptId, patch, items)`, `NewReceiptItem`.
- Produces:
  - `mailReceiptRef(merchantKey: string, orderId: string): string` — `${merchantKey}|${orderId.trim().toLowerCase()}`.
  - `interface MailReceiptInput { merchantKey: string; orderId: string; merchant: string; purchasedAt: string; totalCents: number; currency: string; items: NewReceiptItem[]; rawJson: string | null }`
  - `upsertMailReceipt(db: Db, r: MailReceiptInput): Promise<{ id: number; action: 'created' | 'updated' | 'kept' }>` — keyed by `(source 'mail', externalId = mailReceiptRef(...))`; `kept` when nothing changed or the owner edited the receipt; `updated` replaces total, date, merchant and lines and, when the receipt is linked to a debit whose amount is no longer its total, unlinks it so the matcher retries.
  - `receipts.owner_edited_at text` (null: never edited), stamped by every owner edit function.

- [ ] **Step 1: Write the failing test**

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { receiptItems, receipts } from '@/data/schema';
import { addItem, linkReceipt, mailReceiptRef, updateItem, upsertMailReceipt } from '../receipts';

const order = (over: Record<string, unknown> = {}) => ({ merchantKey: 'name:bol', orderId: 'A-100', merchant: 'bol', purchasedAt: '2026-10-02', totalCents: 5000, currency: 'EUR', rawJson: null, items: [{ name: 'Lamp', qty: 1, unitPriceCents: 5000, lineTotalCents: 5000, discountCents: 0 }], ...over });

test('the same order number is one receipt; a changed total and lines update it in place', async () => {
  const { db } = makeTestDb();
  const a = await upsertMailReceipt(db, order());
  expect(a.action).toBe('created');
  expect((await upsertMailReceipt(db, order())).action).toBe('kept'); // the same mail again
  const b = await upsertMailReceipt(db, order({ totalCents: 6500, items: [{ name: 'Lamp', qty: 1, unitPriceCents: 5000, lineTotalCents: 5000, discountCents: 0 }, { name: 'Bulb', qty: 1, unitPriceCents: 1500, lineTotalCents: 1500, discountCents: 0 }] }));
  expect(b).toEqual({ id: a.id, action: 'updated' });
  expect(await db.select().from(receipts)).toHaveLength(1);
  expect((await db.select().from(receipts))[0]).toMatchObject({ totalCents: 6500, externalId: mailReceiptRef('name:bol', 'A-100'), source: 'mail' });
  expect(await db.select().from(receiptItems).where(eq(receiptItems.receiptId, a.id))).toHaveLength(2);
});

test('a different order number is a different receipt; the number is case and space insensitive', async () => {
  const { db } = makeTestDb();
  const a = await upsertMailReceipt(db, order());
  expect((await upsertMailReceipt(db, order({ orderId: ' a-100 ' }))).id).toBe(a.id);
  expect((await upsertMailReceipt(db, order({ orderId: 'A-101' }))).id).not.toBe(a.id);
  expect((await upsertMailReceipt(db, order({ merchantKey: 'name:other' }))).id).not.toBe(a.id);
});

test('the owner edit wins: a later mail changes nothing and adds nothing', async () => {
  const { db } = makeTestDb();
  const a = await upsertMailReceipt(db, order());
  const item = (await db.select().from(receiptItems))[0];
  await updateItem(db, item.id, { name: 'Desk lamp', lineTotalCents: 5000 });
  expect((await db.select().from(receipts))[0].ownerEditedAt).not.toBeNull();
  expect((await upsertMailReceipt(db, order({ totalCents: 9999 }))).action).toBe('kept');
  expect((await db.select().from(receipts))[0].totalCents).toBe(5000);
  expect(await db.select().from(receipts)).toHaveLength(1);
  expect(a.id).toBe((await db.select().from(receipts))[0].id);
});

test('adding a line by hand also counts as an owner edit', async () => {
  const { db } = makeTestDb();
  const a = await upsertMailReceipt(db, order());
  await addItem(db, a.id);
  expect((await upsertMailReceipt(db, order({ totalCents: 7000 }))).action).toBe('kept');
});

test('an updated total that no longer equals its linked debit unlinks the receipt for the matcher to retry', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000000001', provider: 'camt', currency: 'EUR' });
  const tx = (await insertTransactions(db, [{ accountId, bookingDate: '2026-10-03', amountCents: -5000, currency: 'EUR', counterpartyName: 'bol', descriptionRaw: 'bol', merchantKey: 'name:bol', displayName: 'bol', source: 'camt', dedupeHash: 'm1', needsReview: 0, createdAt: 't' }])).inserted[0];
  const a = await upsertMailReceipt(db, order());
  await linkReceipt(db, a.id, tx, 1);
  await upsertMailReceipt(db, order({ totalCents: 6500 }));
  expect((await db.select().from(receipts))[0].transactionId).toBeNull();
  const same = await upsertMailReceipt(db, order({ totalCents: 5000 })); // changed back: updated again
  expect(same.action).toBe('updated');
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/data/repos/__tests__/mailReceipt.test.ts`
Expected: FAIL (`upsertMailReceipt` is not exported).

- [ ] **Step 3: Implement**

Schema: `receipts` gains `ownerEditedAt: text('owner_edited_at'),`. `npx drizzle-kit generate --name receipt_owner_edit`; the SQL is `ALTER TABLE receipts ADD COLUMN owner_edited_at text;`; add the entry to `migrations.js`; `npx jest --clearCache`; `npx drizzle-kit generate --name verify_noop` must create nothing.

`receipts.ts`:

```ts
export const mailReceiptRef = (merchantKey: string, orderId: string): string => `${merchantKey}|${orderId.trim().toLowerCase()}`;
export interface MailReceiptInput { merchantKey: string; orderId: string; merchant: string; purchasedAt: string; totalCents: number; currency: string; items: NewReceiptItem[]; rawJson: string | null }

const sameLines = (a: { name: string; lineTotalCents: number }[], b: { name: string; lineTotalCents: number }[]) =>
  a.length === b.length && a.every((x, i) => x.name === b[i].name && x.lineTotalCents === b[i].lineTotalCents);

/** An order mail is one receipt per (shop, order number): a later mail with the same number updates it in place, never adds another, and never undoes an owner edit. */
export async function upsertMailReceipt(db: Db, r: MailReceiptInput): Promise<{ id: number; action: 'created' | 'updated' | 'kept' }> {
  const ref = mailReceiptRef(r.merchantKey, r.orderId);
  const [have] = await db.select().from(receipts).where(and(eq(receipts.source, 'mail'), eq(receipts.externalId, ref)));
  if (!have) {
    const { id } = await insertReceipt(db, { source: 'mail', externalId: ref, merchant: r.merchant, store: null, purchasedAt: r.purchasedAt, totalCents: r.totalCents, imagePath: null, rawJson: r.rawJson, status: 'confirmed' }, r.items);
    return { id, action: 'created' };
  }
  if (have.ownerEditedAt) return { id: have.id, action: 'kept' };
  const lines = await db.select({ name: receiptItems.name, lineTotalCents: receiptItems.lineTotalCents }).from(receiptItems).where(eq(receiptItems.receiptId, have.id)).orderBy(asc(receiptItems.id));
  if (have.totalCents === r.totalCents && have.purchasedAt === r.purchasedAt && have.merchant === r.merchant && sameLines(lines, r.items)) return { id: have.id, action: 'kept' };
  await replaceReceiptItems(db, have.id, { totalCents: r.totalCents, rawJson: r.rawJson ?? '', rawSource: null, status: 'confirmed' }, r.items);
  await db.update(receipts).set({ purchasedAt: r.purchasedAt, merchant: r.merchant }).where(eq(receipts.id, have.id));
  if (have.transactionId != null) {
    const [t] = await db.select({ cents: transactions.amountCents }).from(transactions).where(eq(transactions.id, have.transactionId));
    if (!t || -t.cents !== r.totalCents) await db.update(receipts).set({ transactionId: null, matchConfidence: null }).where(eq(receipts.id, have.id)); // the link meant the old total: the matcher retries
  }
  return { id: have.id, action: 'updated' };
}

const stampEdit = (db: Db, receiptId: number) => db.update(receipts).set({ ownerEditedAt: getClock()().toISOString() }).where(eq(receipts.id, receiptId));
```

and call `stampEdit` inside `updateItem` (look up `receiptId` from the item row first), `addItem`, and `setReceiptStore` (an owner edit through the ItemEdit sheet and the shop-name edit). `replaceReceiptItems`' `rawJson` parameter is `string`; pass `''` when null (as written above). In the mail order path found in P2 replace the `insertReceipt({ source: 'mail', … })` call by `upsertMailReceipt(db, { merchantKey: key, orderId: e.order_id, … })` only when `e.order_id` is non-empty; without an order number the existing insert (deduped by `dedupeHash`) stays.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/data/repos src/integrations/mail src/services`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/data src/integrations/mail
git commit -m "Receipts: a mail with a known order number updates its receipt in place and never undoes an owner edit" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: An invoice number updates its fixed cost once

**Files:**
- Modify: `src/integrations/mail/match.ts` (`applyInvoice`), `src/data/repos/settings.ts` unchanged (uses `getSetting`/`setSetting`)
- Test: `src/integrations/mail/__tests__/invoiceRef.test.ts`

**Interfaces:**
- Consumes: `applyInvoice(db, e: Extraction, senderDisplay, now, opts)`, `updateFromInvoice` (module-private; used inside the file), `Extraction.order_id`, `normaliseName(merchant)`.
- Produces:
  - `invoiceRefKey(merchant: string, ref: string): string` — `invoice.ref:<normalised merchant>:<ref lower-cased>`.
  - behaviour: an invoice with a reference seen before for a fixed cost: same total gives nothing (no second question or alert); a different total updates that same fixed cost (still only when plausible, else the usual question) and refreshes the stored total; an invoice without a reference behaves exactly as before.

- [ ] **Step 1: Write the failing test**

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { alerts, commitments } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { applyInvoice } from '../match';

const inv = (total: number, ref: string | null) => ({ kind: 'invoice', merchant: 'Vattenfall', order_id: ref, purchased_at: '2026-10-01', total_cents: total, currency: 'EUR', payment_method: 'ideal', items: [], bnpl: null, subscription: null, refund_of_order_id: null, confidence: 0.9 }) as never;
const now = new Date('2026-10-05T10:00:00Z');
async function energy() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const cat = (await categoryIdByKey(db, CATEGORY_KEY.energy))!;
  const id = (await db.insert(commitments).values({ label: 'Vattenfall', amountCents: 10000, cadence: 'monthly', dueDay: 1, categoryId: cat, merchantKey: 'name:vattenfall', confirmed: 1, active: 1, source: 'manual' } as never).returning({ id: commitments.id }))[0].id;
  return { db, id };
}
const amount = async (db: Awaited<ReturnType<typeof energy>>['db'], id: number) => (await db.select().from(commitments).where(eq(commitments.id, id)))[0].amountCents;
const changed = (db: Awaited<ReturnType<typeof energy>>['db']) => db.select().from(alerts).where(eq(alerts.kind, 'commitment_amount_changed'));

test('the same invoice number again with the same total does nothing more', async () => {
  const { db, id } = await energy();
  await applyInvoice(db, inv(12000, 'F-1'), 'Vattenfall', now);
  expect(await amount(db, id)).toBe(12000);
  await applyInvoice(db, inv(12000, 'F-1'), 'Vattenfall', now);
  expect(await changed(db)).toHaveLength(1);
});

test('a corrected invoice with the same number updates the same fixed cost, once more', async () => {
  const { db, id } = await energy();
  await applyInvoice(db, inv(12000, 'F-1'), 'Vattenfall', now);
  await applyInvoice(db, inv(11500, 'F-1'), 'Vattenfall', now);
  expect(await amount(db, id)).toBe(11500);
  expect(await changed(db)).toHaveLength(2);
});

test('a new number is a new invoice and behaves as before; no number behaves as before', async () => {
  const { db, id } = await energy();
  await applyInvoice(db, inv(12000, 'F-1'), 'Vattenfall', now);
  await applyInvoice(db, inv(13000, 'F-2'), 'Vattenfall', now);
  expect(await amount(db, id)).toBe(13000);
  await applyInvoice(db, inv(14000, null), 'Vattenfall', now);
  expect(await amount(db, id)).toBe(14000);
});

test('a corrected invoice whose fixed cost the owner ended is not applied to another', async () => {
  const { db, id } = await energy();
  await applyInvoice(db, inv(12000, 'F-1'), 'Vattenfall', now);
  await db.update(commitments).set({ active: 0 }).where(eq(commitments.id, id));
  await applyInvoice(db, inv(11500, 'F-1'), 'Vattenfall', now);
  expect(await amount(db, id)).toBe(12000);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/integrations/mail/__tests__/invoiceRef.test.ts`
Expected: FAIL (the second test: the amount alert count is 1, or the corrected total is treated as a new, unrelated invoice and the fixed-cost end test updates nothing but also asks); at least the "same number, same total" test shows two alerts today only if the total differs, so the failing assertion is the corrected-invoice one (`changed` has 1 row, not 2 / the stored ref does not exist).

- [ ] **Step 3: Implement**

In `match.ts`:

```ts
export const invoiceRefKey = (merchant: string, ref: string): string => `invoice.ref:${normaliseName(merchant)}:${ref.trim().toLowerCase()}`;
interface SeenInvoice { commitmentId: number; cents: number }
```

and at the top of `applyInvoice`, after `active` is read:

```ts
  const ref = e.order_id?.trim() ? invoiceRefKey(e.merchant, e.order_id) : null;
  const seen = ref ? await getSetting<SeenInvoice>(db, ref) : null;
  if (seen) {
    if (seen.cents === e.total_cents) return; // the same invoice again
    const c = active.find((k) => k.id === seen.commitmentId); // the fixed cost this number was applied to, if it is still active
    if (!c) return;
    if (plausibleInvoice(c, e.total_cents)) await updateFromInvoice(db, c, e.total_cents, now);
    else await askInvoice(db, e, c, senderDisplay, now);
    await setSetting(db, ref!, { commitmentId: c.id, cents: e.total_cents } satisfies SeenInvoice);
    return;
  }
```

and remember a first-time reference after the existing paths decide: wrap the existing body in an inner `applyOnce` function that returns the commitment id it applied or asked about (`exact.id`, `c.id` or `null`), then `if (ref && id != null) await setSetting(db, ref, { commitmentId: id, cents: e.total_cents })`. (`getSetting` and `setSetting` are imported from `@/data/repos/settings`; `match.ts` already imports `getSetting`.) A fixed cost the owner ended is not in `active`, so `c` is undefined and nothing is applied; the stored reference stays so a later copy is also ignored.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/integrations/mail`
Expected: PASS, including the existing invoice and match suites.

- [ ] **Step 5: Commit**

```bash
git add src/integrations/mail
git commit -m "Mail invoices: the same invoice number updates the same fixed cost, never asks twice" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: A booking number updates its Agenda item

**Files:**
- Modify: `src/data/schema.ts` (`tasks.bookingRef` and its partial unique index), generated migration `NNNN_task_booking_ref.sql` + `migrations.js`, `src/integrations/llm/prompts/mailTask.ts` (`reference`), `src/integrations/mail/extractTask.ts` (`ExtractedTask.reference`), `src/data/repos/tasks.ts` (`findTaskByRef`, `taskPatchFromMail`), `src/integrations/mail/sync.ts` (`saveTask`)
- Test: `src/data/repos/__tests__/taskRef.test.ts`; extend the existing triage test (find it with `grep -ln "saveTask\|runMailStep" src/integrations/mail/__tests__/*`)

**Interfaces:**
- Consumes: `updateTask(db, id, patch, now)`, `insertTask(db, row)`, `ExtractedTask`, `TaskRow`.
- Produces:
  - `tasks.booking_ref text` with a partial unique index on `(sender, booking_ref) where booking_ref is not null` (C4's `tasks.owner_edited` is the edit marker).
  - `ExtractedTask.reference: string | null` (the booking, appointment or order number printed in the mail, else null; trimmed, at most 60 characters).
  - `findTaskByRef(db: Db, sender: string, ref: string): Promise<TaskRow | null>` — normalised ref (trim, lower-case).
  - `taskPatchFromMail(task: TaskRow, x: ExtractedTask): Partial<TaskRow>` — the fields that differ (`title`, `summary`, `startsAt`, `endsAt`, `dueAt`, `place`); `{}` when nothing differs; `change: 'changed'` added when `startsAt` or `dueAt` moved.
  - `saveTask`: a mail with a `reference` that matches an open task updates it in place (unless `owner_edited` is 1), a task already done or dismissed is left alone, a new reference inserts with `bookingRef` set; a mail without a reference keeps today's day-and-sender heuristics.

- [ ] **Step 1: Write the failing test**

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { editTask, findTaskByRef, insertTask, taskPatchFromMail, getTask } from '../tasks';

const mail = (over: Record<string, unknown> = {}) => ({ title: 'Dentist', summary: null, startsAt: '2026-10-08T14:30', endsAt: null, previousStartsAt: null, dueAt: null, place: 'Main St 5', action: null, cancelled: false, reference: 'BK-77', ...over }) as never;
const row = (over: Record<string, unknown> = {}) => ({ source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Dentist', summary: null, sender: 'care@dentist.nl', startsAt: '2026-10-08T14:30', endsAt: null, dueAt: null, place: 'Main St 5', urgency: 0, confidence: 0.9, needsCheck: 0, change: null, createdAt: 't', sourceRef: null, bookingRef: 'bk-77', ...over }) as never;

test('a booking number finds the task regardless of case and spaces, per sender', async () => {
  const { db } = makeTestDb();
  const id = await insertTask(db, row());
  expect((await findTaskByRef(db, 'care@dentist.nl', ' BK-77 '))!.id).toBe(id);
  expect(await findTaskByRef(db, 'other@x.nl', 'BK-77')).toBeNull();
  expect(await findTaskByRef(db, 'care@dentist.nl', 'BK-78')).toBeNull();
});

test('the same booking number cannot make a second task for the sender', async () => {
  const { db } = makeTestDb();
  await insertTask(db, row());
  await expect(insertTask(db, row({ sourceRef: 'x2' }))).rejects.toThrow();
});

test('a moved appointment becomes a patch marked changed; the same mail is no patch', async () => {
  const { db } = makeTestDb();
  const id = await insertTask(db, row());
  const t = (await getTask(db, id))!;
  expect(taskPatchFromMail(t, mail())).toEqual({});
  expect(taskPatchFromMail(t, mail({ startsAt: '2026-10-09T09:00', place: 'Side St 2' }))).toEqual({ startsAt: '2026-10-09T09:00', place: 'Side St 2', change: 'changed' });
  expect(taskPatchFromMail(t, mail({ title: 'Dentist check-up' }))).toEqual({ title: 'Dentist check-up' }); // not a move: no change flag
});

test('an owner edit through the Agenda sets the marker, so a later mail leaves the task alone', async () => {
  const { db } = makeTestDb();
  const id = await insertTask(db, row());
  await editTask(db, id, { title: 'Dentist (moved by me)' }, new Date('2026-10-05T10:00:00Z'));
  const t = (await getTask(db, id))!;
  expect(t.ownerEdited).toBe(1);
  expect(t.title).toBe('Dentist (moved by me)');
});
```

and one test in the existing mail triage suite: two mails from `care@dentist.nl` with reference `BK-77`, the second moving the time, run through `runMailStep`/the harness that suite already uses, leave one task with the new time and `change: 'changed'`; a third mail after `editTask` leaves the title and time untouched and the task count at one.

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/data/repos/__tests__/taskRef.test.ts`
Expected: FAIL (`findTaskByRef` and the columns do not exist).

- [ ] **Step 3: Implement**

Schema: `tasks` gains `bookingRef: text('booking_ref'),` plus the index `uniqueIndex('tasks_sender_booking_ref_idx').on(t.sender, t.bookingRef).where(sql\`booking_ref is not null\`)` in the table's index array (the same `.where(sql…)` pattern as `transactions_needs_review_idx`). `npx drizzle-kit generate --name task_booking_ref`; the SQL is the one `ALTER TABLE tasks ADD COLUMN booking_ref text;` line and `CREATE UNIQUE INDEX tasks_sender_booking_ref_idx ON tasks (sender, booking_ref) WHERE booking_ref IS NOT NULL;`; add it to `migrations.js`; `npx jest --clearCache`; `npx drizzle-kit generate --name verify_noop` creates nothing.

`prompts/mailTask.ts`: add `reference: z.string().trim().max(60).nullable().default(null)` to `MailTaskSchema` and one line to `MAIL_TASK_PROMPT`: `"reference": the booking, appointment, reservation or order number printed in the mail (letters, digits and dashes), else null; never invent one.` `extractTask.ts`: `ExtractedTask.reference: string | null`, filled from the schema (trimmed; an empty string becomes null).

`tasks.ts`:

```ts
const norm = (s: string) => s.trim().toLowerCase();

export async function findTaskByRef(db: Db, sender: string, ref: string): Promise<TaskRow | null> {
  const [r] = await db.select().from(tasks).where(and(eq(tasks.sender, sender), eq(tasks.bookingRef, norm(ref)))).limit(1);
  return r ?? null;
}

/** What a later mail with the same booking number changes on the task: only the fields that differ; a moved start or due day also marks it changed. */
export function taskPatchFromMail(t: TaskRow, x: ExtractedTask): Partial<TaskRow> {
  const patch: Partial<TaskRow> = {};
  if (x.title && x.title !== t.title) patch.title = x.title;
  if (x.summary != null && x.summary !== t.summary) patch.summary = x.summary;
  if (x.startsAt && x.startsAt !== t.startsAt) patch.startsAt = x.startsAt;
  if (x.endsAt && x.endsAt !== t.endsAt) patch.endsAt = x.endsAt;
  if (x.dueAt && x.dueAt !== t.dueAt) patch.dueAt = x.dueAt;
  if (x.place && x.place !== t.place) patch.place = x.place;
  if (patch.startsAt || patch.dueAt) patch.change = 'changed';
  return patch;
}

```

(`insertTask` must store `bookingRef` normalised: where the row is built, `bookingRef: row.bookingRef ? norm(row.bookingRef) : null`.) `sync.ts` `saveTask`, at the top after `const sender = …`:

```ts
  const ref = x?.reference ?? null;
  if (ref) {
    const known = await findTaskByRef(db, sender, ref);
    if (known) {
      if (known.status !== 'open' || known.ownerEdited === 1) return known.status === 'open' ? known.id : null; // done, dismissed or edited by the owner: nothing changes
      const patch = taskPatchFromMail(known, x!);
      if (Object.keys(patch).length) await updateTask(db, known.id, { ...patch, ...(x!.cancelled ? { change: 'cancelled' as const } : {}) });
      return known.id;
    }
  }
```

and the final `insertTask({...})` gets `bookingRef: ref`. The Agenda's edit sheet already calls C4's `editTask`, which sets `owner_edited` for a mail item; nothing else writes that marker.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/data/repos src/integrations/mail src/services/alerts`
Expected: PASS (`alertsForTask` already re-evaluates a task whose time moved: the moved appointment gets its new reminder through `onTaskSaved`).

- [ ] **Step 5: Commit**

```bash
git add src/data src/integrations
git commit -m "Mail appointments: a booking number updates its Agenda item in place and the owner's edit wins" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Gates and emulator pass

**Files:** no product code.

- [ ] **Step 1: Gates.**
  - `npx tsc --noEmit` — Expected: no errors.
  - `node tools/design-sync/check-drift.mjs` — Expected: complete, no drift; no `planned` entry left for C10's ids.
  - `npm test -- --ci` — Expected: green; name any flake and re-run it alone.
  - `npm run visual:static`, then `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts` — Expected: all pass in EN, NL, AR.
  - `npx drizzle-kit generate --name verify_noop` — Expected: creates no file.
- [ ] **Step 2: Rule walk-through on the demo.** Run `npx jest src/services/alerts` again and read the `runRules` output for a context with a missed fixed cost, a price rise and a budget at 96 percent: one draft each, `budget_alert` at 95, no `pace_warn`.
- [ ] **Step 3: Emulator pass on `kompas-p8`.** With Metro on :8081 (`NODE_OPTIONS=--max-old-space-size=8192`): set the AVD date to five days after a seeded fixed cost's due day and sync; the Inbox shows "did not come through" with Yes, end it and No, wait; both work; a seeded debit above the recorded amount shows the price-rise row and Update amount changes the fixed cost; a seeded bank consent within 14 days shows the Today banner and one tap on Reconnect starts the renewal; Sources shows the same line per source; the status bar is not clipped. Screenshot each.
- [ ] **Step 4: Commit any gate fix** (each with its test) and hand over.

```bash
git status
git commit --allow-empty -m "Alerts and status: gates green, emulator pass recorded" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Self-review (written after the plan)

- **Spec coverage:** missing expected payment, five days, once, Yes end it / No wait (Task 2); price rise more than 3 percent and at least one euro with Update amount (Task 3); budget alerts at 80, 95, 100 once per period each (Task 1); sync status older than 24 h, consent within 14 days, one-tap reconnect, and the same per source (Tasks 4, 5, 6); update in place by reference for mail receipts, invoices and appointments (Tasks 7, 8, 9), the store receipt's existing UNIQUE(source, external_id) is the model for Task 7. All on the existing rules engine (Tasks 1, 2, 3 add rules, `evaluate` and `answers`).
- **Placeholders:** none; the places that say "read the file first" (P2, P3, P4 and the exact `commitments` required columns in two test fixtures) name what to look for and what to do for each outcome.
- **Type consistency:** `isPriceRise`, `MISSING_AFTER_DAYS`, `saidNoAmong`, `answerMissing`, `answerPriceRise`, `setCommitmentAmount`, `SourceStatus`, `bankStatus`, `mailStatus`, `shopStatus`, `loadSourceStatuses`, `todayStatus`, `mailReceiptRef`, `upsertMailReceipt`, `invoiceRefKey`, `findTaskByRef`, `taskPatchFromMail`, `editTask` (C4) are spelled the same wherever used; alert kinds `budget_alert`, `commitment_price_rise`, `commitment_missing` match across rules, copy, answers, inbox and notifications.
- **Review Focus:** 1 is pinned by Task 2's yearly-cost and end-date tests; 2 by Task 3's shared-cost test; 3 by Task 1's refund-and-recross test; 4 by Tasks 7 and 9 owner-edit tests; 5 by Task 4's never-updated and expired tests.
