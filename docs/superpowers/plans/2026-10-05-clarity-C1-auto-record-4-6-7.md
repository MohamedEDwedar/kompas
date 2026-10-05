# Clarity C1 — Auto-record decisions 4, 6 and 7 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An order email becomes a normal receipt that links to its bank debit later (decision 4); contracts merge into fixed costs (decision 6); Outstanding is derived, recorded without a question, editable, and its instalments count in left to spend (decision 7).

**Architecture:** One schema migration (0036) adds every new column up front, so three lanes (receipts, fixed costs, outstanding) run in parallel on disjoint files; each lane owns one data migration (0037, 0038, 0039) that converts old rows in SQL and is tested against a database frozen just before it. The prototype is changed first, in one lane, for all three decisions. The old machinery (pending purchases, placeholder transactions, the contracts table, the balance question) is deleted in the closing tasks, after the lanes land.

**Tech Stack:** Expo SDK 57, React Native 0.86, expo-router, drizzle-orm + expo-sqlite (better-sqlite3 in Jest), TanStack Query, zod, Jest (jest-expo), Playwright visual suite, the design-sync tools.

**Spec:** `docs/superpowers/specs/2026-10-04-auto-record-design.md` (merged by C0 from branch `auto-record`; decisions 4–7 are binding, decisions 1–3 are already built by `auto-r` and `auto-p`) and `docs/superpowers/specs/2026-10-05-clarity-design.md` (C1 row, "No confirm step anywhere", one name per idea).

## Base

This plan is written against `main` (e186db62) plus the branches that land first:
- `auto-r` (migration 0033 receipts): `receipts.check_note`, `receiptSourceLabel` in `src/services/receipts/sourceLabel.ts`, every receipt stored `confirmed`, the confirm queue gone;
- `auto-p` (migration 0034 plan): detected fixed costs and income recorded at once (`confirmed = 1`), `deleteCommitment` with tombstones in `src/data/repos/planWrite.ts`, payday auto-set;
- `health` (migration 0035): health backfill (no file overlap with this plan);
- `nav-back`: `goBack`; screens in this plan use whatever back helper the merged screens already use.

Migrations of this plan: **0036 schema, 0037 receipts data, 0038 fixed-cost data, 0039 outstanding data, 0040 drop `contracts`**. Run `ls src/data/migrations | tail -4` first: if 0033–0035 are not all present, stop and tell the orchestrator.

## Rulings

- **Ruling: a store receipt's source label is `Shop · <shop display name>` (Lidl, Albert Heijn, Jumbo); `receiptSourceLabel` is the only producer — implemented as `descriptor.chain?.label ?? descriptor.name` (Lidl's descriptor name stays "Lidl Plus" in Settings → Receipts) — the owner's ruling, and the one place every list, detail and store row can call — cost if wrong: the label reads "Lidl" where the app said "Lidl Plus"; one string in `receiptSourceLabel`.** An email receipt is `Email · <sender shop>`. Today a second producer exists (`useStoreDetail.ts:95` builds `shopSource(d.name)`); Task 6 routes it through `receiptSourceLabel`, and a test bans any other caller of `shopSource`/`emailSource`.
- **Ruling: a mail receipt's identity is `external_id = mail:<storeKey>|<orderId or ''>|<totalCents>|<day>` (the old purchases `dedupe_hash`), plus "the same order number at the same shop is the same receipt" via a new `receipts.order_id` — the confirmation and the payment mail of one order differ in date and total, and the old code merged them on (merchantKey, orderId) — cost if wrong: two receipts for one order, deletable by hand.**
- **Ruling: a receipt the owner deletes leaves a tombstone `receipt.dismissed.<external_id>` (a settings row), so a re-read mail never brings it back; the migration turns each `dismissed` purchase into the same tombstone — decision 2's "delete is remembered" applied to receipts — cost: a deleted mail order can only come back by adding the receipt by hand.**
- **Ruling: a pay-later order keeps one manual spend transaction (dedupe `receipt:<receiptId>`, the receipt's category, booked on the order day) linked both ways to its receipt — it is the spend record the pay-later flow always had (`recordPurchase`), not a placeholder awaiting a debit, so decision 4's "no placeholder transaction" is about own paid orders only — cost if wrong: pay-later orders would vanish from category spending.**
- **Ruling: no double count of a pay-later purchase in left to spend — the spend transaction of a pay-later purchase (`liability_purchases.transaction_id`) no longer counts in the cycle's variable spend; its instalments count by due date instead (`instalmentsDueCents`). Without it decision 7.3 would subtract the same order twice (once as spend, once as instalments). Insights and category spend still show the purchase on its day — cost: Today's "spent so far" explain line and the day bars differ by the cycle's pay-later purchases.**
- **Ruling: an uncertain pay-later order (Jev and the model disagree, `check.review`) is recorded as pay later with the debt side's method, with no review state and no `payment_method_question`; the migration acknowledges open `payment_method_question` alerts and leaves the converted receipt as a plain receipt (the owner can use "Not pay later" on a receipt recorded as pay later) — decision 7.2 — cost: an order still waiting on that question at upgrade time carries no debt until edited.**
- **Ruling: the receipt matcher is `matchReceipt` (amount ±1 cent, ±3 days, name or alias; a payment intermediary counts as a name match) for mail receipts exactly as for store receipts; Jev's M1 order-match pass (±5 days, an AI call per ambiguous pair) and the `purchase_pending_stale` alert are dropped — decision 4 says "links it as it does store receipts" — cost: an order paid through an unfamiliar intermediary with two same-amount debits stays unlinked until the owner links it with the Link receipt sheet.**
- **Ruling: sharing — own mail receipts are shared under a new local+wire type `receipt` (fields identical to `purchase`, same Private switch, same household switch: `switchOf('receipt') === 'purchase'`); the migration re-points every `share_links` row of an own converted purchase to `('receipt', receiptId)` keeping its share id; the legacy `purchase` adapter stays registered for records that arrive (member copies keep landing as `origin = 'member'` purchases), and a member's later edit of a record this phone owns is dropped by the existing "a share id belongs to one type" guard — cost: a member's edit to your own shared mail order is not applied on your phone (it was never editable in the UI).**
- **Ruling: a split attached to a converted purchase (`share_splits.kind = 'purchase'`) is re-pointed to the `split-tx:<transactionId>` anchor purchase of the receipt's bank debit (created by the migration), or to NULL when the receipt has no debit yet — a split needs a bank debit anyway (`ensurePurchaseForTransaction`); its `purchase_share_id` and amounts are untouched — cost: none visible.**
- **Ruling: a mail receipt carries no `check_note` (its lines rarely sum to the order total because of shipping and discounts) — cost: no "lines differ" line on order receipts.**
- **Ruling: `mail_messages.purchase_id` now holds the receipt id the mail made (the column keeps its name; it has no foreign key and only `markProcessed`/`retryMailErrors` read it) — cost: a misleading column name.**
- **Ruling: fixed-cost `type` keys are English: `energy · health_insurance · phone · internet · insurance · rent · subscription · other`; old contract kinds map `energie→energy, zorg→health_insurance, telefoon→phone, internet→internet, verzekering→insurance, anders→other`; the contract alert keeps the kind `contract_expiring`, its dedupe format `contract_expiring:<id>:<date>` and its behaviour, with `<id>` now a commitment id (migration 0038 rewrites existing keys and routes) — cost if wrong: renaming a key later is a one-line map plus a migration.**
- **Ruling: a contract with no commitment becomes a commitment with the amount of its matching debits (the latest debit whose merchant key equals the provider's name key), else 0 and `commitments.amount_unknown = 1`; a zero-amount fixed cost counts 0 and shows "amount unknown · Edit" — decision 6 — cost: a 0 until the owner types the amount.**
- **Ruling: the balance model is `liabilities.balance_source`: `derived` (Σ open purchase remainders after the payments, oldest purchase first), `owner` (typed by the owner; wins until "Use the calculated balance"), `unknown` (no purchase known and none typed: shows "balance unknown · Edit", counts 0 in totals) — decision 7.1; the settings flag `liability.<id>.needsBalance` and the alert `liability_needs_balance` go away — cost: a liability whose purchases are unknown shows "unknown" instead of asking.**
- **Ruling: instalments in left to spend are every instalment due inside the cycle from the purchases' schedules (paid or not, like `fixedDueCents`) and, for a liability with no schedule, the learned instalment on its due day while its balance is not 0 — cost: an order paid off early still counts its remaining instalment dates this cycle.**
- **Ruling: visual references (`design/reference/**/*.png`) are captured once, in Task 27, and not in the lanes — three lanes changing PNGs of overlapping screens is a binary merge conflict; the lanes run tsc, Jest and `check-drift`; Task 27 runs the Playwright capture and the emulator pass.**
- **Ruling: the `/purchases/<id>` route and the pending-purchase variant of the transaction detail go (no placeholder rows exist after migration 0037); the migration acknowledges alerts of the dropped kinds `purchase_pending_stale` and `refund_match_question` — cost: none.**

## Global Constraints

- No confirm step anywhere (auto-record). Problems show as quiet notes; add, edit and delete exist for every recorded thing, and a delete is remembered.
- About 17 user-facing ideas, one name each in EN, NL and AR; **no implementation word on a screen**: cycle, commitment, candidate, provision, liability, alias, coverage, carrier, CAMT, PSD2, PEM. Screens say *Fixed cost*, *Outstanding*, *Receipt*, *Pay later*, *Instalment*.
- Prototype first (AGENTS.md §4): `prototype/parts/*.html` in English, NL/AR at the anchors in `prototype/parts/10-extra-i18n.html` (`/* NL anchor`, `/* RULES anchor`, `/* AR anchor`, `/* AR_RULES anchor`), then `python prototype/build.py`, then `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`, then `tools/design-sync/tests/routes.json`, then the app screen, then `node tools/design-sync/check-drift.mjs`. Never edit `theme/`, `i18n/`, `design/` by hand. App text uses string ids (`t('with-an-end-date', lang)`): the id is the slug of the English text in `design/strings.json`; confirm it with `grep -c '"with-an-end-date"' i18n/en.json` after regenerating.
- Whole-sentence rules in NL and AR; a shop, sender or provider name inside a sentence is isolated with `kept()` (`src/i18n/compose.ts`).
- Security: never log tokens, cookies, header values, receipt raw text or mail bodies; log codes only. The sharing allowlist stays an allowlist: `receipt` shares exactly `merchant, purchasedAt, totalCents, currency, categoryKey, items`; never the order id, message reference, raw JSON, merchant key or bank link.
- DB changes: `npx drizzle-kit generate --name <name>`, hand-edit the data part, add to `src/data/migrations/migrations.js`; `npx jest --clearCache` after changing a `.sql`; verify with `npx drizzle-kit generate --name verify_noop` (no new file; delete a stray empty one).
- Dates are Amsterdam days (`amsterdamDay`, `src/lib/dates`); money is integer cents.
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Every task ends with `npx tsc --noEmit` clean for the files it touched and its own Jest files green.

## Review Focus

1. **A mail order and its bank debit in the same sync, in either order** — one receipt, one linked debit, one spend; the debit arriving first and the mail second must also link. Tested in Task 9.
2. **The same order read twice, announced by two mails (confirmation then payment, different date and total), or deleted by the owner** — one receipt; a deleted one never returns. Tested in Tasks 5 and 8.
3. **A contract that points at a commitment already deleted, two contracts on one commitment, a contract whose end date is in the past, health insurance without an end date** — nothing lost, no duplicate notice reminder, the 31 December suggestion only for health insurance. Tested in Tasks 16 and 17.
4. **A pay-later order paid early, a payment larger than the open balance, an owner-typed balance, a due day of 29–31 in a short month, an instalment due on the first or last day of the cycle** — the balance never goes below 0, an owner balance is never overwritten, the date lands in exactly one cycle. Tested in Tasks 20, 21 and 23.
5. **A pay-later order refunded, and a pay-later spend counted twice (as spend and as instalments)** — the refund lowers what is owed once, left to spend subtracts the order once. Tested in Tasks 7, 9, 23 and 26.

## File Structure

| Area | Files (create / modify) |
|---|---|
| Schema + migrations | `src/data/schema.ts`, `src/data/migrations/0036…0040`, `meta/_journal.json`, `meta/003x_snapshot.json`, `migrations.js`, `src/data/__tests__/migrateTo.ts` (new) |
| Receipts lane | `src/data/repos/receipts.ts`, `src/services/receipts/sourceLabel.ts`, `src/integrations/mail/{sync,match,methodCheck}.ts`, `src/integrations/liabilities/bnplCommon.ts`, `src/services/stores/purchases.ts`, `src/hooks/useStoreDetail.ts`, `src/sharing/adapters/receipt.ts` (new), `src/sharing/{records,shareable,repo,record}.ts`, `src/screens/{ReceiptDetail,TransactionDetail,Transactions}.tsx`, `src/hooks/useTransactions.ts` |
| Fixed-cost lane | `src/engine/fixedContract.ts` (new, replaces `engine/contracts.ts`), `src/data/repos/{commitments,planWrite}.ts`, `src/services/alerts/{context,rules,copy,types}.ts`, `src/components/sheets/CandidateEdit.tsx`, `src/screens/PlanFixed*.tsx`, `src/hooks/{useFixed,useFixedDetail,usePlan,usePlanWrites}.ts`; removes `repos/contracts.ts`, `PlanContracts.tsx`, `ContractEdit.tsx`, `useContracts.ts` |
| Outstanding lane | `src/engine/outstanding.ts` (new), `src/engine/budget.ts`, `src/data/repos/{liabilities,engineInputs,cycleBatch,today,rules}.ts`, `src/integrations/llm/tasks/categorise.ts`, `src/hooks/{useLiabilities,useToday,useLiabilityWrites}.ts`, `src/screens/{PlanLiabilities,Today}.tsx`, `src/components/LiabilityCard.tsx`, `src/components/sheets/{LiabilityEdit,HeroExplain}.tsx` |
| Prototype | `prototype/parts/{2-shell,3-scan-plan,4-insights-settings,4b-extra-screens,5-sheets,5b-extra-sheets,7-js,7b-extra-js,10-extra-i18n}.html`, `tools/design-sync/tests/routes.json` |

## Lanes and order

```
T1 (schema, migration shells, the shared seams)  ── first, alone
   │
   ├─ Lane P  (prototype, ONE agent, sequential): T2 → T3 → T4         ┐ UI tasks wait for the
   ├─ Lane R  (receipts):     T5 … T11, then T12 T13 ◄─────────────────┤ prototype task named in
   ├─ Lane F  (fixed costs):  T14 … T17, then T18 T19 ◄────────────────┤ their header (R: T2,
   └─ Lane O  (outstanding):  T20 … T24, then T25 ◄────────────────────┘ F: T3, O: T4)
T26 (delete the old machinery)  →  T27 (drop contracts)  →  T28 (gates)   ── after every lane, serial
```

Lanes P, R, F, O touch disjoint files; the few shared files are named under "Overlap" in the task that touches them, with who owns what. Inside a lane, run the tasks in order.

---

## Task 1: Schema for all three decisions, migration 0036, the empty data migrations, the migration test helper

**Lane:** foundation, alone, first. **Files:**
- Modify: `src/data/schema.ts` (`receipts` ~l.97, `commitments` ~l.189, `liabilities` ~l.338, `liabilityPurchases` ~l.359)
- Create (generated): `src/data/migrations/0036_clarity_c1_schema.sql`, `0037_c1_receipts_data.sql`, `0038_c1_fixed_costs_data.sql`, `0039_c1_outstanding_data.sql`, and their `meta/*_snapshot.json`
- Modify: `src/data/migrations/meta/_journal.json`, `src/data/migrations/migrations.js`
- Modify: `src/data/repos/liabilities.ts` (`addLiabilityPurchase`, `liabilityForProvider`) and its one caller `src/integrations/liabilities/bnplCommon.ts` — the shared seams the receipts and Outstanding lanes both use
- Create: `src/data/__tests__/migrateTo.ts`, `src/data/repos/liabilityLedger.ts`
- Test: `src/data/__tests__/schema.test.ts`, `src/data/repos/__tests__/liabilityLedger.test.ts` (create)

**Interfaces:**
- Consumes: nothing.
- Produces (every later task relies on these exact names):
  - `receipts.orderId` (`order_id`), `receipts.messageRef` (`message_ref`), `receipts.refundedAt` (`refunded_at`), `receipts.paymentMethod` (`payment_method`), `receipts.private` (`private`, default 0);
  - `commitments.type` (`type`), `commitments.startDate` (`start_date`), `commitments.endDate` (`end_date`), `commitments.noticeDays` (`notice_days`, nullable), `commitments.notes` (`notes`), `commitments.amountUnknown` (`amount_unknown`, default 0); `commitments.provider` already exists;
  - `liabilities.balanceSource` (`balance_source`, `'derived' | 'owner' | 'unknown'`, default `'derived'`);
  - `liabilityPurchases.receiptId` (`receipt_id`, references `receipts.id`);
  - `dbAt(idx: number): { raw: Database.Database; db: Db }` and `applyMigration(raw: Database.Database, idx: number): void` in `src/data/__tests__/migrateTo.ts` (a database migrated up to and including `idx`; run one more migration's SQL on it);
  - `addLiabilityPurchase(db, { …existing…, receiptId?: number | null }, now)` stores `receiptId`; `liabilityForProvider(db, provider, label, now): Promise<number | null>` (null is not returned yet; Task 21 makes a deleted provider return it); `afterLiabilityChange(db: Db, liabilityId: number, now: Date): Promise<void>` in `src/data/repos/liabilityLedger.ts` (a no-op until Task 21 gives it a body; the receipts lane calls it after a refund or an undo).

- [ ] **Step 1: Write the failing test** — append to `src/data/__tests__/schema.test.ts`:

```ts
import { makeTestDb } from './testDb';

test('Clarity C1 columns exist after the migrations', () => {
  const { raw } = makeTestDb();
  const cols = (t: string) => (raw.prepare(`pragma table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  expect(cols('receipts')).toEqual(expect.arrayContaining(['order_id', 'message_ref', 'refunded_at', 'payment_method', 'private']));
  expect(cols('commitments')).toEqual(expect.arrayContaining(['type', 'start_date', 'end_date', 'notice_days', 'notes', 'amount_unknown', 'provider']));
  expect(cols('liabilities')).toContain('balance_source');
  expect(cols('liability_purchases')).toContain('receipt_id');
  // A liability starts derived; a commitment with no contract facts has nulls.
  raw.exec(`insert into liabilities (label, provider, opening_balance_cents, current_balance_cents, updated_at) values ('Klarna', 'klarna', 0, 0, 'now')`);
  expect((raw.prepare('select balance_source s from liabilities').get() as { s: string }).s).toBe('derived');
});
```

(If `makeTestDb` is already imported in that file, reuse the import instead of adding a second one.)

And the seams test, `src/data/repos/__tests__/liabilityLedger.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { liabilityPurchases, receipts } from '@/data/schema';
import { addLiabilityPurchase, liabilityForProvider } from '../liabilities';
import { afterLiabilityChange } from '../liabilityLedger';

const now = new Date('2026-09-13T12:00:00+02:00');

test('the seams both lanes rely on: a purchase can point at its receipt, and the change hook exists', async () => {
  const { db } = makeTestDb();
  const liabilityId = await liabilityForProvider(db, 'klarna', 'Klarna', now);
  expect(liabilityId).not.toBeNull();
  const receiptId = (await db.insert(receipts).values({ source: 'mail', merchant: 'bol.com', purchasedAt: '2026-09-11', totalCents: 10300, status: 'confirmed', createdAt: 'now' }).returning({ id: receipts.id }))[0].id;
  const id = await addLiabilityPurchase(db, { liabilityId: liabilityId!, merchant: 'bol.com', amountCents: 10300, plan: 'pay_later_30', schedule: [], source: 'mail', categoryId: null, transactionId: null, purchasedAt: '2026-09-11', receiptId }, now);
  expect((await db.select().from(liabilityPurchases))[0]).toMatchObject({ id, receiptId });
  await expect(afterLiabilityChange(db, liabilityId!, now)).resolves.toBeUndefined();
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/data/__tests__/schema.test.ts -t "Clarity C1 columns"`
Expected: FAIL (`expect(...).toEqual(expect.arrayContaining([...]))` — the columns are missing).

- [ ] **Step 3: Edit the schema** (`src/data/schema.ts`). Add these lines, each right after the column named:

In `receipts`, after `checkNote`:
```ts
  // Clarity C1 (decision 4): an order e-mail is a normal receipt. The order number (one order is one receipt), the mail's reference
  // (never shared), the day a refund mail struck it, how it was paid, and the sharing Private switch.
  orderId: text('order_id'),
  messageRef: text('message_ref'),
  refundedAt: text('refunded_at'),
  paymentMethod: text('payment_method'),
  private: integer('private').notNull().default(0),
```
and in its index list: `index('receipts_order_idx').on(t.orderId).where(sql\`order_id is not null\`),`.

In `commitments`, after `provider`:
```ts
  // Clarity C1 (decision 6): the optional contract facts of a fixed cost (provider is above). An end date turns on the notice reminder.
  type: text('type'), // energy | health_insurance | phone | internet | insurance | rent | subscription | other
  startDate: text('start_date'),
  endDate: text('end_date'),
  noticeDays: integer('notice_days'), // null: not given (the reminder counts 30)
  notes: text('notes'),
  amountUnknown: integer('amount_unknown').notNull().default(0), // a contract moved here with no amount seen: shows "amount unknown · Edit"
```
and add an index argument to `commitments` (it has none today, so give the table a third argument): `}, (t) => [index('commitments_end_date_idx').on(t.endDate).where(sql\`end_date is not null\`)]);`.

In `liabilities`, after `initials`:
```ts
  // Clarity C1 (decision 7): where the balance comes from. derived = the open purchases' remainders after the payments; owner = typed by
  // the owner (wins until cleared); unknown = no purchase known and none typed (shown as "balance unknown · Edit", counted as 0).
  balanceSource: text('balance_source', { enum: ['derived', 'owner', 'unknown'] }).notNull().default('derived'),
```

In `liabilityPurchases`, after `scheduleJson`:
```ts
  // Clarity C1 (decision 4): the receipt this order is (a mail order is a receipt; a hand-added purchase has none).
  receiptId: integer('receipt_id').references((): AnySQLiteColumn => receipts.id),
```
and give it an index argument: `}, (t) => [index('liability_purchases_receipt_idx').on(t.receiptId)]);` (check `liabilityPurchases` has no third argument today; it has none).

In `src/data/repos/liabilities.ts`: `addLiabilityPurchase`'s input type gains `receiptId?: number | null` and its insert stores `receiptId: i.receiptId ?? null`; `liabilityForProvider` is typed `Promise<number | null>` (it still always returns an id); in `src/integrations/liabilities/bnplCommon.ts` the old `applyMailPurchase` gets `if (liabilityId == null) return;` right after its `liabilityForProvider` call (Task 7 rewrites the function). Create `src/data/repos/liabilityLedger.ts`:

```ts
import type { Db } from '../db';

/** Called after a liability's purchases or payments changed. Task 21 (Outstanding lane) makes it recompute the derived balance; until then it does nothing. */
export async function afterLiabilityChange(_db: Db, _liabilityId: number, _now: Date): Promise<void> {}
```

- [ ] **Step 4: Generate the migrations**

Run:
```
npx drizzle-kit generate --name clarity_c1_schema
npx drizzle-kit generate --custom --name c1_receipts_data
npx drizzle-kit generate --custom --name c1_fixed_costs_data
npx drizzle-kit generate --custom --name c1_outstanding_data
```
Expected: files `0036_clarity_c1_schema.sql` (only `ALTER TABLE … ADD …` and `CREATE INDEX`, no table rebuild — open it and check that no `DROP TABLE` is in it; a rebuild means a column was declared differently), and three one-line comment files `0037…0039`. Open `0036` and confirm each `ADD` line carries the right default (`DEFAULT 0 NOT NULL`, `DEFAULT 'derived' NOT NULL`).

Then register all four in `src/data/migrations/migrations.js`: add after the last import
```js
import m0036 from './0036_clarity_c1_schema.sql';
import m0037 from './0037_c1_receipts_data.sql';
import m0038 from './0038_c1_fixed_costs_data.sql';
import m0039 from './0039_c1_outstanding_data.sql';
```
and `m0036, m0037, m0038, m0039,` in the exported `migrations` object (follow how `m0035` is listed).

- [ ] **Step 5: Create the helper** `src/data/__tests__/migrateTo.ts`:

```ts
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { schema } from '../schema';
import type { Db } from '../db';
import migrations from '../migrations/migrations';

const bundle = migrations.migrations as Record<string, string>;
const statements = (idx: number): string[] => bundle[`m${String(idx).padStart(4, '0')}`].split('--> statement-breakpoint');

/**
 * A database migrated up to and including migration `idx`. A data migration's test seeds the old shape with raw SQL on the database
 * at `idx - 1`, then calls `applyMigration(raw, idx)` and asserts the result.
 */
export function dbAt(idx: number): { raw: Database.Database; db: Db } {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  for (const e of migrations.journal.entries) if (e.idx <= idx) for (const s of statements(e.idx)) raw.exec(s);
  return { raw, db: drizzle(raw, { schema }) as unknown as Db };
}

export function applyMigration(raw: Database.Database, idx: number): void {
  for (const s of statements(idx)) raw.exec(s);
}
```

- [ ] **Step 6: Run to verify it passes and the schema is in sync**

Run: `npx jest --clearCache && npx jest src/data/__tests__/schema.test.ts src/data/repos/__tests__/liabilityLedger.test.ts src/integrations/liabilities`
Expected: PASS.
Run: `npx drizzle-kit generate --name verify_noop`
Expected: "No schema changes, nothing to migrate" (no new file; if an empty file appeared, delete it and its journal entry).
Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add src/data src/integrations/liabilities/bnplCommon.ts
git commit -m "feat(c1): schema for receipts-from-mail, fixed-cost contract facts and derived balances (0036), empty data migrations, shared liability seams"
```
(End the message with the `Co-Authored-By` line from Global Constraints.)

---

## Lane P — prototype (one agent, T2 → T3 → T4)

Each of T2–T4 ends with the full regenerate chain and `check-drift`. They share `prototype/parts/10-extra-i18n.html` and `tools/design-sync/tests/routes.json`, so they run one after the other in ONE agent. The NL/AR entries below are written out; add each as `'English':'Dutch',` above `/* NL anchor` and `'English':'Arabic',` above `/* AR anchor`; a rule goes above the matching RULES / AR_RULES anchor at the same index. A Latin shop name inside a rule is a capture group `(.+)` (the app isolates it with `kept()`).

## Task 2: Prototype — an order email is a receipt (decisions 4 and 5)

**Lane P (needs nothing: starts at once, in parallel with T1).** **Files:**
- Modify: `prototype/parts/3-scan-plan.html` (after `s-receipt-detail-note`, and the "Shop · Lidl Plus" line at ~l.74), `4b-extra-screens.html` (remove `s-tx-detail-pending`, ~l.112–137; the purchase row in `s-plan-liabilities` ~l.236), `4-insights-settings.html` (the bol.com alert ~l.128), `5b-extra-sheets.html` (~l.23 "Shop · Lidl Plus"), `7-js.html` (the transaction list's `pending` rows and the row's `go('tx-detail-pending')`, ~l.99), `7b-extra-js.html` (the SCREENS list ~l.36, the screen notes ~l.48, `RCPT_CHIP` ~l.103, `purchaseRow` ~l.114), `10-extra-i18n.html`
- Modify: `tools/design-sync/tests/routes.json`
- Regenerated (never by hand): `prototype/kompas.html`, `design/*`, `i18n/*`, `theme/*`

**Interfaces:**
- Consumes: nothing.
- Produces: screen ids `receipt-detail-mail` (route `/receipts/3`) and `receipt-detail-paylater` (route `/receipts/4`); `data-component` names reused (`ReceiptSource`, `ReceiptNote`, `PurchasePlan`); the string ids `not-linked-to-a-payment-yet`, `the-bank-payment-has-not-appeared-yet-it-links-by-itself-when-it-does`, `not-pay-later`, `marked-as-not-pay-later`; the id `tx-detail-pending` is gone.

- [ ] **Step 1: Write the failing check** — in `tools/design-sync/tests/routes.json` replace the `tx-detail-pending` entry with:

```json
    "receipt-detail-mail": {
      "route": "/receipts/3",
      "status": "planned",
      "group": "Transacties",
      "label": "Receipt detail — order e-mail, not linked yet"
    },
    "receipt-detail-paylater": {
      "route": "/receipts/4",
      "status": "planned",
      "group": "Transacties",
      "label": "Receipt detail — order e-mail, pay later"
    },
```

- [ ] **Step 2: Run to verify it fails**

Run: `node tools/design-sync/check-drift.mjs`
Expected: FAIL — routes.json names `receipt-detail-mail` and `receipt-detail-paylater`, which `design/screens.json` does not list (and the removed id is still a screen).

- [ ] **Step 3: Edit the prototype**

1. **Remove** the whole `<section class="screen" id="s-tx-detail-pending" …>…</section>` from `4b-extra-screens.html`. Its content moves into the two frames below.
2. **Add after `s-receipt-detail-note`** in `3-scan-plan.html`:

```html
      <!-- ================= RECEIPT DETAIL: an order e-mail, not linked yet =================
           An order announced by mail is a normal receipt (source e-mail). It is recorded at once and links to its bank debit by itself
           when the debit arrives (same amount, within 3 days, same shop). One quiet line says it is not linked; nothing to confirm. -->
      <section class="screen" id="s-receipt-detail-mail" data-tab="transactions" data-component="Screen/ReceiptDetail-Mail">
        <div class="header sub"><button class="back" onclick="back()"><svg class="i"><use href="#i-chev-l"/></svg>Back</button><div class="spacer" style="flex:1"></div><button class="btn text" onclick="openSheet('sh-receipt-store')">Edit</button></div>
        <div class="scroll">
          <div class="kv" style="margin-top:4px"><span class="t-title" style="font-weight:500">bol.com</span><span class="t-meta ink-2">11 Sep</span></div>
          <div class="kv"><span class="t-amount-l">€ 61,50</span><span class="t-meta ink-2">2 items</span></div>
          <div class="t-meta ink-2" style="margin-top:4px" data-component="ReceiptSource">Email · bol.com</div>
          <div class="t-meta ink-2" style="margin-top:12px" data-component="ReceiptNote">Not linked to a payment yet</div>
          <p class="t-meta ink-2" style="margin:4px 0 0">The bank payment has not appeared yet. It links by itself when it does.</p>
          <div class="section-header"><span class="t-section">Items</span></div>
          <div class="list card">
            <button class="item-row" data-component="ReceiptItemRow" onclick="openSheet('sh-item-edit')"><span class="name">Desk lamp</span><span class="t-amount">€ 46,50</span></button>
            <button class="item-row" data-component="ReceiptItemRow" onclick="openSheet('sh-item-edit')"><span class="name">Batteries AA 8-pack</span><span class="t-amount">€ 15,00</span></button>
          </div>
          <button class="link body" style="display:block;margin-top:12px;background:none;border:0;padding:0" onclick="openSheet('sh-item-edit')">+ Add item</button>
          <button class="btn text danger" style="margin-top:32px;padding:0" onclick="openDialog('dlg-delete-receipt')">Delete receipt</button>
        </div>
      </section>

      <!-- ================= RECEIPT DETAIL: an order e-mail paid later (Klarna) =================
           The same receipt, plus what is still owed: the pay-later plan card. Its spend counts on the order day; the instalments are on
           Outstanding and in left to spend. "Not pay later" takes the debt away (the receipt stays). -->
      <section class="screen" id="s-receipt-detail-paylater" data-tab="transactions" data-component="Screen/ReceiptDetail-PayLater">
        <div class="header sub"><button class="back" onclick="back()"><svg class="i"><use href="#i-chev-l"/></svg>Back</button><div class="spacer" style="flex:1"></div><button class="btn text" onclick="openSheet('sh-receipt-store')">Edit</button></div>
        <div class="scroll">
          <div class="kv" style="margin-top:4px"><span class="t-title" style="font-weight:500">bol.com</span><span class="t-meta ink-2">11 Sep</span></div>
          <div class="kv"><span class="t-amount-l">€ 103,00</span><span class="t-meta ink-2">2 items</span></div>
          <div class="t-meta ink-2" style="margin-top:4px" data-component="ReceiptSource">Email · bol.com</div>
          <div class="t-meta ink-2" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px"><span class="chip tight sm">Pay later · due 5 Oct</span><span class="chip sm cat" style="--c:var(--cat-openstaand)">Klarna</span></div>
          <div class="card" style="margin-top:20px;padding:12px 16px" data-component="PurchasePlan">
            <div class="kv"><span class="k"><b>Pay in 3 parts</b></span><span class="t-amount">3 × € 34,33</span></div>
            <div class="kv"><span class="k">Next instalment</span><span class="t-meta">5 Oct</span></div>
            <div class="kv"><span class="k">Order number</span><span class="t-meta">1027 4431 88</span></div>
          </div>
          <div class="section-header"><span class="t-section">Items</span></div>
          <div class="list card">
            <button class="item-row" data-component="ReceiptItemRow" onclick="openSheet('sh-item-edit')"><span class="name">Sneakers size 43</span><span class="t-amount">€ 89,95</span></button>
            <button class="item-row" data-component="ReceiptItemRow" onclick="openSheet('sh-item-edit')"><span class="name">Socks 3-pack</span><span class="t-amount">€ 13,05</span></button>
          </div>
          <div style="margin-top:32px;display:flex;flex-direction:column;gap:4px;align-items:flex-start">
            <button class="btn text" style="padding:0" onclick="toast('Marked as not pay later')">Not pay later</button>
            <button class="btn text danger" style="padding:0" onclick="openDialog('dlg-delete-receipt')">Delete receipt</button>
          </div>
        </div>
      </section>
```
3. **Rewire every pointer to the removed screen**: `go('tx-detail-pending')` → `go('receipt-detail-paylater')` in `4b-extra-screens.html` (the bol.com purchase row in `s-plan-liabilities`) and `4-insights-settings.html` (the bol.com alert); in `7-js.html` the transaction list builder (`t.pending ? 'tx-detail-pending' : …`) loses the pending branch — find it with `grep -n "pending" prototype/parts/7-js.html prototype/parts/7b-extra-js.html prototype/parts/2-shell.html` — and the transaction data entries flagged `pending:true` (the bol.com row in the list and in Today's latest rows) are **deleted** (the list holds bank rows only). In `7b-extra-js.html`: the SCREENS entry `['tx-detail-pending', …]` becomes `['receipt-detail-mail','Receipt — order e-mail, not linked'], ['receipt-detail-paylater','Receipt — order e-mail, pay later']`; the note map entry for `tx-detail-pending` is replaced by `'receipt-detail-mail':'An order announced by e-mail is a normal receipt, not linked until the bank payment arrives.', 'receipt-detail-paylater':'The same receipt, paid later: the instalment plan and what is still owed.'`; `purchaseRow` routes to `'receipt-detail'` for every not-yet-linked row (it did already for `p.pending`).
4. **Source label**: `Shop · Lidl Plus` → `Shop · Lidl` at `3-scan-plan.html` (~l.74) and `5b-extra-sheets.html` (~l.23). (Albert Heijn and Jumbo already read as their shop names.)
5. **Strings** — above the NL anchor:
`'Not linked to a payment yet':'Nog niet gekoppeld aan een betaling','The bank payment has not appeared yet. It links by itself when it does.':'De bankbetaling is er nog niet. Die wordt vanzelf gekoppeld zodra hij verschijnt.','Not pay later':'Niet achteraf betaald','Marked as not pay later':'Gemarkeerd als niet achteraf betaald','Receipt detail — order e-mail, not linked yet':'Bondetail — bestelmail, nog niet gekoppeld','Receipt detail — order e-mail, pay later':'Bondetail — bestelmail, achteraf betalen','Receipt — order e-mail, not linked':'Bon — bestelmail, nog niet gekoppeld','Receipt — order e-mail, pay later':'Bon — bestelmail, achteraf betalen',`
above the AR anchor:
`'Not linked to a payment yet':'لم يُربط بدفعة بعد','The bank payment has not appeared yet. It links by itself when it does.':'لم تظهر دفعة البنك بعد. ستُربط تلقائيًا عند ظهورها.','Not pay later':'ليس دفعًا لاحقًا','Marked as not pay later':'تم وضع علامة: ليس دفعًا لاحقًا','Receipt detail — order e-mail, not linked yet':'تفاصيل الإيصال — بريد الطلب، غير مربوط بعد','Receipt detail — order e-mail, pay later':'تفاصيل الإيصال — بريد الطلب، دفع لاحق','Receipt — order e-mail, not linked':'إيصال — بريد الطلب، غير مربوط','Receipt — order e-mail, pay later':'إيصال — بريد الطلب، دفع لاحق',`
(Skip any key `grep -c "'Not pay later'" prototype/parts/10-extra-i18n.html` shows already present.)
6. **routes.json**: both new entries stay `"planned"` (Task 12 sets them `done` when it builds them).

- [ ] **Step 4: Rebuild and regenerate**

Run:
```
python prototype/build.py
node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs
node tools/design-sync/gen-routes.mjs
```
Expected: no errors; `design/screens.json` lists `receipt-detail-mail`, `receipt-detail-paylater`, not `tx-detail-pending`. `gen-routes.mjs` creates `app/receipts/[id].tsx` mapping only if missing (it exists) — if it creates a stub for a path that already has a screen, delete the stub.

- [ ] **Step 5: Run to verify it passes**

Run: `node tools/design-sync/check-drift.mjs`
Expected: PASS (no drift). Also: `grep -rn "tx-detail-pending" prototype/parts tools/design-sync/tests` → no matches.

- [ ] **Step 6: Commit**

```bash
git add prototype tools/design-sync design i18n theme
git commit -m "design(c1): an order e-mail is a receipt: not-linked and pay-later receipt frames; shop label reads Lidl"
```

---

## Task 3: Prototype — contracts merge into fixed costs (decision 6)

**Lane P (after T2, same agent).** **Files:**
- Modify: `prototype/parts/3-scan-plan.html` (`s-plan-fixed` ~l.101–133; the hub row "Contracts" ~l.96), `4b-extra-screens.html` (`s-plan-fixed-detail` ~l.196; remove `s-plan-contracts` ~l.249–270), `5-sheets.html` (`sh-candidate` ~l.64), `5b-extra-sheets.html` (remove `sh-contract` ~l.144 and `dlg-delete-contract` ~l.389 and the drawer row ~l.344), `7b-extra-js.html` (SCREENS ~l.40, notes), `10-extra-i18n.html`
- Modify: `tools/design-sync/tests/routes.json`

**Interfaces:**
- Produces: screen ids `plan-fixed-ending` (route `/plan/fixed?filter=ending`) and `plan-fixed-detail-contract` (route `/plan/fixed/2`); the removed ids `plan-contracts`, and the sheet `sh-contract`; `data-component` names `FilterChips` (a `.chips` row of `.chip.filter`), `ContractSection` (the detail's section and the sheet's group); string ids `with-an-end-date`, `contract-details-optional`, `add-contract-details`, `notice-period-days`, `start-date`, `end-date`, `no-end-date`, `notes`, `type`, `amount-unknown-edit`, and the type labels `energy`, `health-insurance`, `phone`, `internet`, `insurance`, `rent`, `subscription`, `other`.

- [ ] **Step 1: Write the failing check** — in `routes.json` remove the `plan-contracts` entry and add:

```json
    "plan-fixed-ending": { "route": "/plan/fixed?filter=ending", "status": "planned", "group": "Plan", "label": "Fixed costs — with an end date" },
    "plan-fixed-detail-contract": { "route": "/plan/fixed/2", "status": "planned", "group": "Plan", "label": "Fixed cost detail — with contract details" },
```
(Use the `group` value the neighbouring plan entries use; read `"plan-fixed"` in the file.)

- [ ] **Step 2: Run to verify it fails**

Run: `node tools/design-sync/check-drift.mjs`
Expected: FAIL — the two new ids are not screens.

- [ ] **Step 3: Edit the prototype**

1. **Fixed list filter** (`s-plan-fixed`, under the `t-meta` summary line, before the first section header):
```html
          <div class="chips" style="margin-top:12px" data-component="FilterChips"><button class="chip filter" aria-pressed="true" onclick="segPress(this)">All</button><button class="chip filter" onclick="go('plan-fixed-ending')">With an end date</button></div>
```
2. **New frame `s-plan-fixed-ending`** (after `s-plan-fixed`): the former Contracts list as a filtered list, sorted by next notice deadline, with a row whose amount is unknown:
```html
      <!-- ================= PLAN: FIXED COSTS — with an end date =================
           What the Contracts screen was: the fixed costs that have an end date, nearest notice deadline first. An end date turns on the
           notice reminder. A fixed cost moved here from a contract with no amount seen reads "amount unknown · Edit". -->
      <section class="screen" id="s-plan-fixed-ending" data-tab="plan" data-component="Screen/PlanFixed-Ending">
        <div class="header sub"><button class="back" onclick="back()"><svg class="i"><use href="#i-chev-l"/></svg>Plan</button><div style="flex:1"></div><button class="btn text" onclick="openSheet('sh-candidate')">Add</button></div>
        <div class="scroll">
          <div class="t-title" style="margin-top:4px">Fixed costs</div>
          <div class="t-meta ink-2">4 with an end date · 1 notice deadline soon</div>
          <div class="chips" style="margin-top:12px" data-component="FilterChips"><button class="chip filter" onclick="go('plan-fixed')">All</button><button class="chip filter" aria-pressed="true">With an end date</button></div>
          <div class="list card" style="margin-top:16px">
            <button class="row two" onclick="go('plan-fixed-detail-contract')"><span class="tile" style="--c:var(--cat-potjes)"><svg class="i"><use href="#i-zap"/></svg></span><div class="main"><div class="l1"><span class="name">Energy · Eneco</span><span class="chip tight sm">ends 1 Mar</span></div><div class="l2">€ 145 per month · Notice by 30 Jan</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            <button class="row two" onclick="go('plan-fixed-detail-contract')"><span class="tile" style="--c:var(--cat-abonnementen)"><svg class="i"><use href="#i-chat"/></svg></span><div class="main"><div class="l1"><span class="name">Mobile · Odido</span></div><div class="l2">amount unknown · Edit</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            <button class="row two" onclick="go('plan-fixed-detail-contract')"><span class="tile" style="--c:var(--cat-vervoer)"><svg class="i"><use href="#i-shield"/></svg></span><div class="main"><div class="l1"><span class="name">Car insurance · ANWB</span></div><div class="l2">€ 68 per month · Notice by 1 May</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            <button class="row two" onclick="go('plan-fixed-detail-contract')"><span class="tile" style="--c:var(--cat-verzekeringen)"><svg class="i"><use href="#i-shield"/></svg></span><div class="main"><div class="l1"><span class="name">Health insurance · CZ</span></div><div class="l2">€ 142 per month · switch 12 Nov – 31 Dec</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
          </div>
        </div>
      </section>
```
3. **Fixed detail** (`s-plan-fixed-detail`): replace the `Contract` section's list with an optional empty row:
```html
          <div class="section-header"><span class="t-section">Contract</span></div>
          <div class="list card" data-component="ContractSection"><button class="row two" onclick="openSheet('sh-candidate')"><span class="tile" style="--c:var(--cat-contracten)"><svg class="i"><use href="#i-file"/></svg></span><div class="main"><div class="l1"><span class="name">Add contract details</span></div><div class="l2">type, provider, end date, notice</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button></div>
```
and **add the frame `s-plan-fixed-detail-contract`** (copy `s-plan-fixed-detail`, title "Energy · Eneco", amount € 145,00, category chip Housing/Energy) whose Contract section is filled:
```html
          <div class="section-header"><span class="t-section">Contract</span></div>
          <div class="card" style="padding:12px 16px" data-component="ContractSection">
            <div class="kv"><span class="k">Type</span><span class="t-meta">Energy</span></div>
            <div class="kv"><span class="k">Provider</span><span class="t-meta">Eneco</span></div>
            <div class="kv"><span class="k">Start date</span><span class="t-meta">1 Mar 2025</span></div>
            <div class="kv"><span class="k">End date</span><span class="t-meta">1 Mar 2027</span></div>
            <div class="kv"><span class="k">Notice by</span><span class="chip tight sm">30 Jan 2027</span></div>
            <div class="kv"><span class="k">Notes</span><span class="t-meta">Fixed rate, 12 months</span></div>
          </div>
```
(its header Edit button opens `sh-candidate`, as `s-plan-fixed-detail`'s does).
4. **Sheet** (`sh-candidate`, after the Category field and before the "Seen" header) — the optional group:
```html
            <div class="section-header" style="margin-top:24px"><span class="t-section">Contract details (optional)</span></div>
            <div data-component="ContractSection">
              <div class="field"><div class="lbl">Type</div><div class="chips"><button class="chip filter" onclick="segPress(this)">Energy</button><button class="chip filter" onclick="segPress(this)">Health insurance</button><button class="chip filter" onclick="segPress(this)">Phone</button><button class="chip filter" onclick="segPress(this)">Internet</button><button class="chip filter" onclick="segPress(this)">Insurance</button><button class="chip filter" onclick="segPress(this)">Rent</button><button class="chip filter" onclick="segPress(this)">Subscription</button><button class="chip filter" onclick="segPress(this)">Other</button></div></div>
              <div class="field"><label>Provider</label><label class="input"><input value="Eneco"></label></div>
              <div class="field"><label>Start date</label><label class="input"><input value="1 Mar 2025"></label></div>
              <div class="field"><label>End date</label><label class="input"><input value="1 Mar 2027" placeholder="No end date"></label></div>
              <div class="field"><label>Notice period (days)</label><label class="input"><input value="30" inputmode="numeric"></label></div>
              <div class="field"><label>Notes</label><label class="input"><input value=""></label></div>
            </div>
```
5. **Remove** the screen `s-plan-contracts`, the sheet `sh-contract` (and its `Sheet/ContractEdit` markup), the dialog `dlg-delete-contract`, the drawer row `data-screen="plan-contracts"` (5b ~l.344), the Plan hub row "Contracts" (3-scan-plan ~l.96), and `['plan-contracts','Contracts']` in the SCREENS list (7b ~l.40); add `['plan-fixed-ending','Fixed costs — with an end date'], ['plan-fixed-detail-contract','Fixed cost — contract details']` there. `grep -rn "plan-contracts\|sh-contract\|ContractSuggestion\|dlg-delete-contract" prototype/parts` must return nothing afterwards.
6. **Strings** — NL anchor:
`'With an end date':'Met einddatum','Contract details (optional)':'Contractgegevens (optioneel)','Add contract details':'Contractgegevens toevoegen','type, provider, end date, notice':'type, aanbieder, einddatum, opzegtermijn','Notice period (days)':'Opzegtermijn (dagen)','Start date':'Startdatum','End date':'Einddatum','No end date':'Geen einddatum','Notice by':'Opzeggen vóór','Type':'Type','Energy':'Energie','Health insurance':'Zorgverzekering','Phone':'Telefoon','Insurance':'Verzekering','Rent':'Huur','Subscription':'Abonnement','amount unknown · Edit':'bedrag onbekend · Wijzig','Fixed costs — with an end date':'Vaste lasten — met einddatum','Fixed cost — contract details':'Vaste last — contractgegevens','Fixed cost detail — with contract details':'Vaste last — met contractgegevens','4 with an end date · 1 notice deadline soon':'4 met einddatum · 1 opzegdeadline binnenkort','Fixed rate, 12 months':'Vast tarief, 12 maanden',`
AR anchor:
`'With an end date':'بتاريخ انتهاء','Contract details (optional)':'تفاصيل العقد (اختياري)','Add contract details':'إضافة تفاصيل العقد','type, provider, end date, notice':'النوع، المزوّد، تاريخ الانتهاء، الإشعار','Notice period (days)':'مدة الإشعار (أيام)','Start date':'تاريخ البدء','End date':'تاريخ الانتهاء','No end date':'بلا تاريخ انتهاء','Notice by':'الإشعار قبل','Type':'النوع','Energy':'طاقة','Health insurance':'تأمين صحي','Phone':'هاتف','Insurance':'تأمين','Rent':'إيجار','Subscription':'اشتراك','amount unknown · Edit':'المبلغ غير معروف · تعديل','Fixed costs — with an end date':'التكاليف الثابتة — بتاريخ انتهاء','Fixed cost — contract details':'تكلفة ثابتة — تفاصيل العقد','Fixed cost detail — with contract details':'تكلفة ثابتة — مع تفاصيل العقد','4 with an end date · 1 notice deadline soon':'4 بتاريخ انتهاء · موعد إشعار قريب واحد','Fixed rate, 12 months':'سعر ثابت، 12 شهرًا',`
(Before adding a key, `grep -c "'Phone':" prototype/parts/10-extra-i18n.html` etc.: a key already in either dictionary is not added again. The strings `'Notes'`, `'Provider'`, `'Internet'`, `'Other'` already exist.)
7. **Rules** (the second line of a row is a composed sentence, `€ 145 per month · Notice by 30 Jan`): above the RULES anchor `[/^Notice by (.+)$/, 'Opzeggen vóór $1'],` and above the AR_RULES anchor, at the same index, `[/^Notice by (.+)$/, 'الإشعار قبل $1'],`.
8. In `routes.json` the two entries stay `planned`.

- [ ] **Step 4: Rebuild and regenerate** — same commands as Task 2 Step 4.

- [ ] **Step 5: Run to verify it passes**

Run: `node tools/design-sync/check-drift.mjs` — Expected: PASS. `grep -rn "plan-contracts" tools/design-sync/tests/routes.json design/screens.json` → no matches.

- [ ] **Step 6: Commit**

```bash
git add prototype tools/design-sync design i18n theme
git commit -m "design(c1): contracts merge into fixed costs: end-date filter, contract section on the detail and the sheet"
```

---

## Task 4: Prototype — Outstanding without a question, editable, and in left to spend (decision 7)

**Lane P (after T3, same agent).** **Files:**
- Modify: `prototype/parts/4b-extra-screens.html` (`s-plan-liabilities` ~l.223), `5b-extra-sheets.html` (`sh-liability` ~l.68, `sh-purchase`), `5-sheets.html` (`sh-explain` ~l.106), `2-shell.html` (Today's Outstanding tile) and the Today state switch in `7-js.html`, `7b-extra-js.html`, `10-extra-i18n.html`
- Modify: `tools/design-sync/tests/routes.json`

**Interfaces:**
- Produces: screen ids `plan-liabilities-unknown` (route `/plan/outstanding?state=unknown`) and `today-outstanding-unknown` (route `/?state=outstanding-unknown`); sheets `sh-liability-add`, `sh-purchase-edit`; dialogs `dlg-delete-liability`, `dlg-delete-purchase`; `data-component` `LiabilityCard` (reused, new unknown variant); string ids `balance-unknown-edit`, `use-the-calculated-balance`, `instalments-due`, `add-provider`, `delete-provider`, `delete-this-provider`, `provider-deleted`, `delete-purchase`, `delete-this-purchase`, `purchase-deleted`.

- [ ] **Step 1: Write the failing check** — in `routes.json` add:

```json
    "plan-liabilities-unknown": { "route": "/plan/outstanding?state=unknown", "status": "planned", "group": "Plan", "label": "Outstanding — balance unknown" },
    "today-outstanding-unknown": { "route": "/?state=outstanding-unknown", "status": "planned", "group": "Today", "label": "Today — outstanding balance unknown" },
```
(match the `group` strings of `plan-liabilities` and `today`).

- [ ] **Step 2: Run to verify it fails** — `node tools/design-sync/check-drift.mjs` → FAIL (unknown screen ids).

- [ ] **Step 3: Edit the prototype**

1. `s-plan-liabilities`: the header gets an **Add** button (`<div style="flex:1"></div><button class="btn text" onclick="openSheet('sh-liability-add')">Add provider</button>`); the card's button "Adjust balance" becomes **Edit** (`openSheet('sh-liability')`); every purchase row opens `sh-purchase-edit` (bol.com opens the receipt as before — see T2; the others open the sheet).
2. **New frame `s-plan-liabilities-unknown`** (copy of `s-plan-liabilities`, one card): the Riverty card, the amount slot reads "balance unknown · Edit" instead of "€ 412", the meta line "balance unknown · next instalment 8 Oct", no purchases listed except "Riverty (purchase unknown)":
```html
<div style="display:flex;align-items:center;gap:12px"><span class="avatar" style="--c:var(--cat-openstaand)">RV</span><div style="flex:1"><div style="font-weight:600">Riverty</div><div class="t-meta ink-2">bank ✓ · e-mail –</div></div><button class="btn text" style="padding:0" onclick="openSheet('sh-liability')">balance unknown · Edit</button></div>
```
3. **Today** — the Outstanding tile (find it with `grep -n "Outstanding" prototype/parts/2-shell.html`) gets a variant: under the tile, where the amount is, `balance unknown · Edit` as a text button opening `sh-liability`. Do it as a Today state `outstanding-unknown` wired exactly the way the `payday` state is (find with `grep -n "state==='payday'\|'payday'" prototype/parts/7-js.html prototype/parts/7b-extra-js.html`); list it in SCREENS next to the other Today states.
4. `sh-liability` (Edit): below the instalment/day fields add the two buttons in the sticky bar next to Save:
```html
<button class="btn text" onclick="toast('Using the calculated balance')">Use the calculated balance</button><button class="btn text danger" onclick="openDialog('dlg-delete-liability')">Delete provider</button>
```
5. **New sheet `sh-liability-add`** (copy `sh-liability`, `data-component="Sheet/LiabilityAdd"`): title "Add provider", fields Provider (text), Outstanding balance (optional), Instalment, Day of the month; sticky Save only.
6. **New sheet `sh-purchase-edit`** (copy `sh-purchase`, `data-component="Sheet/PurchaseEdit"`): the same fields with values, sticky Save + `Delete purchase` (`openDialog('dlg-delete-purchase')`).
7. **Dialogs** (next to `dlg-delete-fixed` in `5b-extra-sheets.html`, same markup pattern as `dlg-delete-contract` was):
```html
        <div class="dialog" id="dlg-delete-liability" hidden data-component="Dialog"><div class="t-section">Delete this provider?</div><p>Its purchases are removed with it. Kompas will not add it again.</p><div class="btn-row"><button class="btn secondary" onclick="closeSheet()" autofocus>Cancel</button><button class="btn text danger" onclick="closeSheet();toast('Provider deleted')">Delete</button></div></div>
        <div class="dialog" id="dlg-delete-purchase" hidden data-component="Dialog"><div class="t-section">Delete this purchase?</div><p>It is removed from what you owe. The receipt stays.</p><div class="btn-row"><button class="btn secondary" onclick="closeSheet()" autofocus>Cancel</button><button class="btn text danger" onclick="closeSheet();toast('Purchase deleted')">Delete</button></div></div>
```
8. `sh-explain` (HeroExplain): between "Savings & buffer" and "Variable spent" rows add the instalments row and, under it, its parts as quiet lines:
```html
<div class="kv"><span>Instalments due</span><span class="money">− € 103,00</span></div><div class="t-meta ink-2" style="padding:0 0 8px">Klarna · bol.com · 5 Oct · € 103,00</div>
```
(use the row markup the neighbouring rows use; the amount keeps the same minus convention as its neighbours.)
9. **Strings** — NL anchor:
`'balance unknown · Edit':'saldo onbekend · Wijzig','balance unknown · next instalment 8 Oct':'saldo onbekend · volgende termijn 8 okt','Use the calculated balance':'Gebruik het berekende saldo','Using the calculated balance':'Het berekende saldo wordt gebruikt','Instalments due':'Termijnen die vervallen','Add provider':'Aanbieder toevoegen','Delete provider':'Aanbieder verwijderen','Delete this provider?':'Deze aanbieder verwijderen?','Its purchases are removed with it. Kompas will not add it again.':'De aankopen worden mee verwijderd. Kompas voegt hem niet opnieuw toe.','Provider deleted':'Aanbieder verwijderd','Delete purchase':'Aankoop verwijderen','Delete this purchase?':'Deze aankoop verwijderen?','It is removed from what you owe. The receipt stays.':'Hij wordt uit wat je nog moet betalen gehaald. De bon blijft staan.','Purchase deleted':'Aankoop verwijderd','Outstanding — balance unknown':'Openstaand — saldo onbekend','Today — outstanding balance unknown':'Vandaag — openstaand saldo onbekend','Riverty (purchase unknown)':'Riverty (aankoop onbekend)',`
AR anchor:
`'balance unknown · Edit':'الرصيد غير معروف · تعديل','balance unknown · next instalment 8 Oct':'الرصيد غير معروف · القسط التالي 8 أكتوبر','Use the calculated balance':'استخدم الرصيد المحسوب','Using the calculated balance':'يُستخدم الرصيد المحسوب','Instalments due':'أقساط مستحقة','Add provider':'إضافة مزوّد','Delete provider':'حذف المزوّد','Delete this provider?':'حذف هذا المزوّد؟','Its purchases are removed with it. Kompas will not add it again.':'تُحذف مشترياته معه. لن يضيفه كومباس مرة أخرى.','Provider deleted':'تم حذف المزوّد','Delete purchase':'حذف الشراء','Delete this purchase?':'حذف هذا الشراء؟','It is removed from what you owe. The receipt stays.':'يُزال من المبلغ المستحق عليك. يبقى الإيصال.','Purchase deleted':'تم حذف الشراء','Outstanding — balance unknown':'المستحق — الرصيد غير معروف','Today — outstanding balance unknown':'اليوم — رصيد المستحق غير معروف','Riverty (purchase unknown)':'Riverty (شراء غير معروف)',`
(skip keys that already exist; `'Delete provider'`-like keys do not.)

- [ ] **Step 4: Rebuild and regenerate** — same commands as Task 2 Step 4.

- [ ] **Step 5: Run to verify it passes** — `node tools/design-sync/check-drift.mjs` → PASS.

- [ ] **Step 6: Commit**

```bash
git add prototype tools/design-sync design i18n theme
git commit -m "design(c1): Outstanding shows balance unknown with Edit, add/edit/delete, and instalments in the left-to-spend explain"
```

---

## Lane R — receipts (decisions 4 and 5): T5 → T13

T5, T6, T10, T11 do not need the prototype. T12 and T13 wait for **T2**. T8 and T9 need T7. Files shared with other lanes: `src/data/repos/receipts.ts` is this lane's only (the Outstanding lane never edits it); `src/integrations/liabilities/bnplCommon.ts` is this lane's (T7) — the Outstanding lane reaches liabilities only through `afterLiabilityChange` (created in T1).

---

## Task 5: A mail order is a receipt — the writer, the tombstone, the delete

**Files:**
- Modify: `src/data/repos/receipts.ts` (`NewReceipt` ~l.100, `insertReceipt` ~l.110, `recordReceiptVariant` ~l.158, `deleteReceipt` ~l.201, `listUnlinkedReceipts` ~l.62, new functions at the end of the insert block)
- Test: `src/data/repos/__tests__/mailReceipts.test.ts` (create)

**Interfaces:**
- Consumes: `receipts.orderId/messageRef/paymentMethod/refundedAt` (T1); `storeKeyForName` (`@/normalise/merchant`); `getSetting`/`setSetting` (`./settings`).
- Produces:
```ts
export interface NewMailReceipt { merchant: string; orderId: string | null; purchasedAt: string; totalCents: number; paymentMethod: string; messageRef: string; rawJson: string; items: { name: string; qty: number; lineTotalCents: number }[] }
export const mailExternalId: (merchantKey: string, orderId: string | null, totalCents: number, day: string) => string;   // `mail:<key>|<orderId or ''>|<cents>|<day>`
export const dismissedReceiptKey: (externalId: string) => string;                                                         // `receipt.dismissed.<externalId>`
export function insertMailReceipt(db: Db, r: NewMailReceipt, now: Date): Promise<{ id: number; created: boolean } | null>; // null: the owner deleted this one before
export function setReceiptPaymentMethod(db: Db, id: number, method: string): Promise<void>;
```
and `NewReceipt` gains optional `orderId?, messageRef?, paymentMethod?`; `deleteReceipt` leaves the tombstone for a mail receipt; `listUnlinkedReceipts` skips refunded receipts and receipts whose order sits on a liability.

- [ ] **Step 1: Write the failing test** — `src/data/repos/__tests__/mailReceipts.test.ts`:

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { receiptItems, receipts } from '@/data/schema';
import { storeKeyForName } from '@/normalise/merchant';
import { getSetting } from '../settings';
import { deleteReceipt, dismissedReceiptKey, insertMailReceipt, listUnlinkedReceipts, mailExternalId, type NewMailReceipt } from '../receipts';

const now = new Date('2026-09-13T12:00:00+02:00');
const order = (o: Partial<NewMailReceipt> = {}): NewMailReceipt => ({
  merchant: 'bol.com', orderId: '1027', purchasedAt: '2026-09-11', totalCents: 10300, paymentMethod: 'ideal', messageRef: 'gmail:1:abc', rawJson: '{}',
  items: [{ name: 'Sneakers', qty: 1, lineTotalCents: 8995 }, { name: 'Socks', qty: 1, lineTotalCents: 1305 }], ...o,
});

test('an order mail is a recorded mail receipt with its lines, unlinked, with no note', async () => {
  const { db } = makeTestDb();
  const r = await insertMailReceipt(db, order(), now);
  expect(r).toMatchObject({ created: true });
  const [row] = await db.select().from(receipts);
  expect(row).toMatchObject({ source: 'mail', merchant: 'bol.com', orderId: '1027', totalCents: 10300, status: 'confirmed', transactionId: null, checkNote: null, messageRef: 'gmail:1:abc', paymentMethod: 'ideal', refundedAt: null });
  expect(row.externalId).toBe(mailExternalId(storeKeyForName('bol.com'), '1027', 10300, '2026-09-11'));
  expect(await db.select().from(receiptItems).where(eq(receiptItems.receiptId, row.id))).toHaveLength(2);
  expect((await listUnlinkedReceipts(db)).map((u) => u.id)).toEqual([row.id]);
});

test('the same mail twice is one receipt; the payment mail of the same order (other day, other total) is that receipt too', async () => {
  const { db } = makeTestDb();
  const a = await insertMailReceipt(db, order(), now);
  expect(await insertMailReceipt(db, order(), now)).toEqual({ id: a!.id, created: false });
  expect(await insertMailReceipt(db, order({ purchasedAt: '2026-09-12', totalCents: 11000 }), now)).toEqual({ id: a!.id, created: false });
  expect(await db.select().from(receipts)).toHaveLength(1);
  // Another order number, or the same number at another shop, is another receipt.
  expect((await insertMailReceipt(db, order({ orderId: '1028' }), now))!.created).toBe(true);
  expect((await insertMailReceipt(db, order({ merchant: 'Coolblue' }), now))!.created).toBe(true);
});

test('a receipt the owner deleted never comes back from a re-read mail', async () => {
  const { db } = makeTestDb();
  const a = (await insertMailReceipt(db, order(), now))!;
  const id = (await db.select({ x: receipts.externalId }).from(receipts))[0].x!;
  await deleteReceipt(db, a.id);
  expect(await getSetting(db, dismissedReceiptKey(id))).toBe(true);
  expect(await insertMailReceipt(db, order(), now)).toBeNull();
  expect(await db.select().from(receipts)).toHaveLength(0);
});

test('a refunded receipt is not offered to the matcher', async () => {
  const { db } = makeTestDb();
  const a = (await insertMailReceipt(db, order(), now))!;
  await db.update(receipts).set({ refundedAt: '2026-09-14' }).where(eq(receipts.id, a.id));
  expect(await listUnlinkedReceipts(db)).toEqual([]);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/data/repos/__tests__/mailReceipts.test.ts`
Expected: FAIL — `insertMailReceipt is not a function` (import error).

- [ ] **Step 3: Write the implementation** — in `src/data/repos/receipts.ts`:

1. Imports: add `isNull` is already imported; add `import { getSetting, setSetting } from './settings';` and `liabilityPurchases` to the schema import.
2. `NewReceipt` gets `orderId?: string | null; messageRef?: string | null; paymentMethod?: string | null;` and `insertReceipt`'s `values({ …r, … })` already spreads `r`, so they are stored.
3. `recordReceiptVariant`: `source === 'photo' ? 'photo' : source === 'mail' ? 'mail' : 'app'`.
4. `listUnlinkedReceipts`: add to `where` — `isNull(receipts.refundedAt), sql\`${receipts.id} not in (select receipt_id from liability_purchases where receipt_id is not null)\``.
5. `deleteReceipt`:
```ts
export async function deleteReceipt(db: Db, id: number): Promise<{ imagePath: string | null }> {
  const [r] = await db.select({ imagePath: receipts.imagePath, source: receipts.source, externalId: receipts.externalId }).from(receipts).where(eq(receipts.id, id));
  if (!r) return { imagePath: null };
  await atomic(db, async () => {
    // A mail receipt that goes is remembered, so a re-read mail never brings it back (decision 2's rule for receipts).
    if (r.source === 'mail' && r.externalId) await setSetting(db, dismissedReceiptKey(r.externalId), true);
    await db.update(transactions).set({ receiptId: null }).where(eq(transactions.receiptId, id));
    await db.delete(receiptItems).where(eq(receiptItems.receiptId, id));
    await db.update(liabilityPurchases).set({ receiptId: null }).where(eq(liabilityPurchases.receiptId, id));
    await db.delete(receipts).where(eq(receipts.id, id));
  });
  return { imagePath: r.imagePath };
}
```
6. New code after `insertReceipt`:
```ts
export const mailExternalId = (merchantKey: string, orderId: string | null, totalCents: number, day: string) => `mail:${merchantKey}|${orderId ?? ''}|${totalCents}|${day}`;
export const dismissedReceiptKey = (externalId: string) => `receipt.dismissed.${externalId}`;

export interface NewMailReceipt { merchant: string; orderId: string | null; purchasedAt: string; totalCents: number; paymentMethod: string; messageRef: string; rawJson: string; items: { name: string; qty: number; lineTotalCents: number }[] }

/**
 * An order announced by e-mail is a normal receipt (decision 4): recorded at once, unlinked until its bank debit arrives (the
 * receipt matcher). Idempotent on its external id, and one order number at one shop is one receipt (the confirmation and the payment
 * mail differ in date and total). null: the owner deleted this receipt earlier, so it stays gone.
 */
export async function insertMailReceipt(db: Db, r: NewMailReceipt, now: Date): Promise<{ id: number; created: boolean } | null> {
  const key = storeKeyForName(r.merchant);
  const day = r.purchasedAt.slice(0, 10);
  const externalId = mailExternalId(key, r.orderId, r.totalCents, day);
  if (await getSetting<boolean>(db, dismissedReceiptKey(externalId))) return null;
  const [known] = await db.select({ id: receipts.id }).from(receipts).where(and(eq(receipts.source, 'mail'), eq(receipts.externalId, externalId)));
  if (known) return { id: known.id, created: false };
  if (r.orderId) {
    const same = (await db.select({ id: receipts.id, merchant: receipts.merchant }).from(receipts).where(and(eq(receipts.source, 'mail'), eq(receipts.orderId, r.orderId)))).find((x) => storeKeyForName(x.merchant) === key);
    if (same) return { id: same.id, created: false };
  }
  const { id } = await insertReceipt(db, {
    source: 'mail', externalId, merchant: r.merchant, store: null, purchasedAt: day, totalCents: r.totalCents, imagePath: null, rawJson: r.rawJson,
    orderId: r.orderId, messageRef: r.messageRef, paymentMethod: r.paymentMethod,
  }, r.items.map((i) => ({ name: i.name, qty: i.qty, unitPriceCents: null, lineTotalCents: i.lineTotalCents, discountCents: 0 })));
  return { id, created: true };
}

export async function setReceiptPaymentMethod(db: Db, id: number, method: string): Promise<void> {
  await db.update(receipts).set({ paymentMethod: method }).where(eq(receipts.id, id));
}
```
`insertReceipt` stamps `createdAt` from `getClock()`; `now` is accepted for symmetry with the other writers and is used by the sharing hook added in Task 11 (`recordLocalChange(db, 'receipt', id, 'created', now)`).

- [ ] **Step 4: Run to verify it passes**

Run: `npx jest src/data/repos/__tests__/mailReceipts.test.ts src/data/repos/__tests__`
Expected: PASS. (Existing receipt repo tests still pass: `NewReceipt` only gained optional fields.)

- [ ] **Step 5: Commit**

```bash
git add src/data/repos/receipts.ts src/data/repos/__tests__/mailReceipts.test.ts
git commit -m "feat(c1): an order e-mail is a mail receipt: idempotent writer, same order is one receipt, a deleted one stays gone"
```

---

## Task 6: One producer of a receipt's source label

**Files:**
- Modify: `src/services/receipts/sourceLabel.ts`, `src/services/stores/purchases.ts` (`Rc` ~l.31, `loadDocs` ~l.70, source sets ~l.172 and ~l.196, `StorePurchase` ~l.14), `src/hooks/useStoreDetail.ts` (~l.95, the chips ~l.126)
- Test: `src/services/receipts/__tests__/sourceLabel.test.ts` (modify), `src/services/receipts/__tests__/sourceLabelProducers.test.ts` (create)

**Interfaces:**
- Consumes: `descriptorOf` (`@/integrations/receipts/descriptors`), `emailSource`/`shopSource` (`@/i18n/compose`).
- Produces: `receiptSourceLabel(r: { source: string; merchant: string; manual: boolean }, lang?: Lang): string` (unchanged signature, new Lidl text); `StorePurchase.receipts?: { source: string; merchant: string; manual: boolean }[]` (the receipts behind an entry); `PurchaseSource` stays `'bank' | 'app' | 'photo' | 'mail' | 'bnpl'` with `'mail'` now meaning a mail receipt.

- [ ] **Step 1: Write the failing tests.** Update `sourceLabel.test.ts`: the store rows read the shop's name — change the Lidl row to
`['store (Lidl)', { source: 'lidl', merchant: 'Lidl', manual: false }, \`Shop · ${iso('Lidl')}\`, \`Winkel · ${iso('Lidl')}\`],` and the Arabic expectation to `` `متجر · ${iso('Lidl')}` ``. Create `sourceLabelProducers.test.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(__dirname, '../../..');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? (e.name === '__tests__' ? [] : files(p)) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
});

// Auto-record decision 5 and the Clarity ruling: a receipt's "Email · …" / "Shop · …" label has one producer.
test('only receiptSourceLabel (and the i18n helpers it calls) produce a receipt source label', () => {
  const allowed = new Set(['i18n/compose.ts', 'services/receipts/sourceLabel.ts']);
  const offenders = files(SRC).filter((f) => !allowed.has(path.relative(SRC, f).replace(/\\/g, '/'))).filter((f) => /\b(shopSource|emailSource)\(/.test(fs.readFileSync(f, 'utf8')));
  expect(offenders.map((f) => path.relative(SRC, f))).toEqual([]);
});
```
and in a new block of `src/hooks/__tests__/storeDetailItems.test.ts` (or the existing store-detail view test; open it, it already asserts "Shop ·"): an assertion that a mail receipt row's chip is `Email · bol.com` and a store receipt's chip is `Shop · Lidl`, built through `storeDetailView` with a `StorePurchase` that has `sources: ['mail']`, `receipts: [{ source: 'mail', merchant: 'bol.com', manual: false }]`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest src/services/receipts/__tests__ src/hooks/__tests__/storeDetailItems.test.ts`
Expected: FAIL (Lidl still "Lidl Plus"; `useStoreDetail.ts` still calls `shopSource`).

- [ ] **Step 3: Implement**

`src/services/receipts/sourceLabel.ts`:
```ts
export function receiptSourceLabel(r: { source: string; merchant: string; manual: boolean }, lang?: Lang): string {
  const d = descriptorOf(r.source);
  if (d?.kind === 'mail') return emailSource(r.merchant, lang);
  // The shop's own name (Lidl, Albert Heijn, Jumbo), not the app it came from ("Lidl Plus"): the descriptor's chain label, else its name.
  if (d?.kind === 'store') return shopSource(d.chain?.label ?? d.name, lang);
  return tr(r.manual ? 'Added by hand' : 'Scan', lang);
}
```
`src/services/stores/purchases.ts`:
- `type Rc = { …; lines: number; manual: boolean }`; in `loadDocs` select `(raw_json is null)` as the last column of the receipts statement and map it: `.map(([id, merchant, source, date, cents, txId, noRaw]) => ({ …, manual: source === 'photo' && Number(noRaw) === 1 }))` (extend the `db.values<[…, number]>` tuple type).
- `StorePurchase` gains `receipts?: { source: string; merchant: string; manual: boolean }[]`.
- a helper `const sourceOfReceipt = (r: { source: string }): PurchaseSource => { const k = descriptorOf(r.source)?.kind; return k === 'mail' ? 'mail' : k === 'photo' ? 'photo' : 'app'; };` (import `descriptorOf`); replace `sources.add(r.source === 'photo' ? 'photo' : 'app')` in the linked loop and `[r.source === 'photo' ? 'photo' : 'app']` in the unlinked-receipt entry with `sourceOfReceipt(r)`; both entries push `receipts: [{ source: r.source, merchant: r.merchant, manual: r.manual }]` (the linked entry maps `docs.rcs`).
`src/hooks/useStoreDetail.ts`: delete the local `src` function (~l.95) and build the chips as
```ts
const chipsOf = (p: StorePurchase): string[] => {
  const receipts = [...new Set((p.receipts ?? []).map((r) => receiptSourceLabel(r, lang)))];
  const word = (s: PurchaseSource) => t(SOURCE_LABEL_ID[s], lang);
  return [...p.sources.filter((s) => s === 'bank').map(word), ...receipts, ...p.sources.filter((s) => s === 'bnpl').map(word)];
};
```
and use `chips: [...chipsOf(p), ...(p.status === 'pending' ? [t('not-charged-yet', lang)] : [])]`; import `receiptSourceLabel` from `@/services/receipts/sourceLabel` and drop the `emailSource, shopSource` imports. The demo store (`src/data/demo/stores.ts`) rows keep working: add `receipts` to the demo purchases that have `'app'`/`'mail'` sources (`{ source: 'ah', merchant: 'Albert Heijn', manual: false }`, `{ source: 'mail', merchant: 'bol.com', manual: false }`).

- [ ] **Step 4: Run to verify they pass**

Run: `npx jest src/services/receipts src/services/stores src/hooks/__tests__/storeDetailItems.test.ts src/screens/__tests__/ReceiptDetail.test.tsx src/screens/__tests__/StoreDetail.test.tsx`
Expected: PASS after updating any expectation that still says "Shop · Lidl Plus" to "Shop · Lidl" (that is the ruling, not a regression); run `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add src/services src/hooks src/data/demo
git commit -m "feat(c1): receiptSourceLabel is the one producer of a receipt's source; store receipts read the shop's own name"
```

---

## Task 7: Pay-later orders are receipts — book the spend, the debt, the refund, the undo

**Files:**
- Modify: `src/data/repos/receipts.ts` (new `bookReceiptSpend`, `removeReceiptSpend`), `src/integrations/liabilities/bnplCommon.ts`, `src/integrations/liabilities/registry.ts` (parameter name only)
- Test: `src/integrations/liabilities/__tests__/payLaterReceipt.test.ts` (create); the existing `klarna.test.ts` / `pins.test.ts` are updated in Step 4

**Interfaces:**
- Consumes: `insertMailReceipt` (T5); `addLiabilityPurchase(db, { …, receiptId? }, now)` and `liabilityForProvider(…): Promise<number | null>` and `afterLiabilityChange(db, liabilityId, now)` (all from T1); `getRules` (`@/data/repos/rules`), `categoryIdByKey` (`@/data/repos/categories`).
- Produces:
```ts
// receipts.ts
export function bookReceiptSpend(db: Db, receiptId: number, categoryId: number | null, now: Date): Promise<number | null>; // the manual spend transaction (dedupe `receipt:<id>`), linked both ways; null without an account
export function removeReceiptSpend(db: Db, receiptId: number): Promise<void>;                                          // deletes that transaction (only one with the `receipt:` dedupe) and unlinks
// bnplCommon.ts
export function applyMailPurchase(db: Db, provider: { id: string; displayName: string }, receiptId: number, e: Extraction, now: Date): Promise<void>; // idempotent per receipt
export function refundPayLater(db: Db, receiptId: number, cents: number, now: Date): Promise<void>;
export function undoPayLater(db: Db, receiptId: number, now: Date): Promise<void>;
```
`LiabilitySource.onMailPurchase(db, receiptId, e, now)` keeps its shape; its second argument is now a receipt id.

- [ ] **Step 1: Write the failing test** — `src/integrations/liabilities/__tests__/payLaterReceipt.test.ts`:

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { liabilities, liabilityPurchases, receipts, transactions } from '@/data/schema';
import { upsertAccount } from '@/data/repos/import';
import { insertMailReceipt } from '@/data/repos/receipts';
import type { Extraction } from '@/integrations/mail/extract';
import { applyMailPurchase, refundPayLater, undoPayLater } from '../bnplCommon';

const now = new Date('2026-09-13T12:00:00+02:00');
const klarna = { id: 'klarna', displayName: 'Klarna' };
const mail = (o: Partial<Extraction> = {}): Extraction => ({ kind: 'purchase', merchant: 'bol.com', order_id: '1027', purchased_at: '2026-09-11', total_cents: 10300, currency: 'EUR', payment_method: 'klarna', items: [], bnpl: null, subscription: null, refund_of_order_id: null, confidence: 1, ...o });

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const r = (await insertMailReceipt(db, { merchant: 'bol.com', orderId: '1027', purchasedAt: '2026-09-11', totalCents: 10300, paymentMethod: 'klarna', messageRef: 'm', rawJson: '{}', items: [] }, now))!;
  return { db, receiptId: r.id };
}

test('a pay-later order books its spend, owes the instalments, and is idempotent', async () => {
  const { db, receiptId } = await setup();
  await applyMailPurchase(db, klarna, receiptId, mail({ bnpl: { plan: 'pay_in_3', instalments: [] } }), now);
  await applyMailPurchase(db, klarna, receiptId, mail({ bnpl: { plan: 'pay_in_3', instalments: [] } }), now); // a re-read mail
  const [lp] = await db.select().from(liabilityPurchases);
  expect(await db.select().from(liabilityPurchases)).toHaveLength(1);
  expect(lp).toMatchObject({ receiptId, amountCents: 10300, plan: 'in_3', source: 'mail' });
  expect(JSON.parse(lp.scheduleJson!).map((i: { due: string }) => i.due)).toEqual(['2026-09-11', '2026-10-11', '2026-11-10']);
  const [r] = await db.select().from(receipts);
  const [t] = await db.select().from(transactions).where(eq(transactions.id, r.transactionId!));
  expect(t).toMatchObject({ amountCents: -10300, source: 'manual', dedupeHash: `receipt:${receiptId}`, receiptId, bookingDate: '2026-09-11' });
  expect(t.categoryId).not.toBeNull(); // never the "pending purchase" look: no category and no commitment
  expect(r.paymentMethod).toBe('klarna');
  expect(lp.transactionId).toBe(t.id);
  expect(await db.select().from(liabilities)).toHaveLength(1);
});

test('a partial refund lowers the order, a full one removes it', async () => {
  const { db, receiptId } = await setup();
  await applyMailPurchase(db, klarna, receiptId, mail(), now);
  await refundPayLater(db, receiptId, 3000, now);
  expect((await db.select().from(liabilityPurchases))[0]).toMatchObject({ amountCents: 7300, remainingCents: 7300 });
  await refundPayLater(db, receiptId, 9000, now); // more than is left: capped
  expect(await db.select().from(liabilityPurchases)).toHaveLength(0);
});

test('"Not pay later" takes the debt and the spend row away; the receipt stays and waits for its debit', async () => {
  const { db, receiptId } = await setup();
  await applyMailPurchase(db, klarna, receiptId, mail(), now);
  await undoPayLater(db, receiptId, now);
  expect(await db.select().from(liabilityPurchases)).toHaveLength(0);
  expect(await db.select().from(transactions)).toHaveLength(0);
  expect((await db.select().from(receipts))[0]).toMatchObject({ transactionId: null, paymentMethod: 'unknown' });
});
```
(The instalment dates come from `instalmentSchedule`: today, +30, +60 days from the order day.)

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/integrations/liabilities/__tests__/payLaterReceipt.test.ts`
Expected: FAIL (`refundPayLater is not a function`).

- [ ] **Step 3: Implement.** `receipts.ts` (imports: `accounts` from schema):

```ts
/**
 * A pay-later order's spend. No bank row will carry the order total, so one manual transaction books it on the order day in its
 * category (never without one: a transaction with no category looks like a pending purchase), linked both ways to the receipt. It
 * is the spend record pay-later orders always had, not a placeholder for a debit. Null without an account. Idempotent.
 */
export async function bookReceiptSpend(db: Db, receiptId: number, categoryId: number | null, now: Date): Promise<number | null> {
  const [r] = await db.select().from(receipts).where(eq(receipts.id, receiptId));
  if (!r) return null;
  if (r.transactionId != null) return r.transactionId;
  const [account] = await db.select({ id: accounts.id }).from(accounts).limit(1);
  if (!account) return null;
  const day = r.purchasedAt.slice(0, 10);
  const [tx] = await db.insert(transactions).values({
    accountId: account.id, bookingDate: day, valueDate: day, amountCents: -r.totalCents, currency: 'EUR', descriptionRaw: `${r.merchant}${r.orderId ? ` · ${r.orderId}` : ''}`,
    merchantKey: storeKeyForName(r.merchant), displayName: r.merchant, categoryId, categorySource: 'manual', source: 'manual', externalRef: r.messageRef ? `mail:${r.messageRef}` : null,
    dedupeHash: `receipt:${receiptId}`, needsReview: 0, createdAt: now.toISOString(),
  }).returning({ id: transactions.id });
  await linkReceipt(db, receiptId, tx.id, 1);
  return tx.id;
}

/** Takes the spend row of a pay-later order away (a bank row is never touched): the receipt waits for its debit like any order. */
export async function removeReceiptSpend(db: Db, receiptId: number): Promise<void> {
  const [r] = await db.select({ txId: receipts.transactionId }).from(receipts).where(eq(receipts.id, receiptId));
  if (r?.txId == null) return;
  const [t] = await db.select({ h: transactions.dedupeHash }).from(transactions).where(eq(transactions.id, r.txId));
  if (t?.h !== `receipt:${receiptId}`) return;
  await atomic(db, async () => {
    await db.update(receipts).set({ transactionId: null, matchConfidence: null }).where(eq(receipts.id, receiptId));
    await db.update(liabilityPurchases).set({ transactionId: null }).where(eq(liabilityPurchases.transactionId, r.txId!));
    await db.delete(transactions).where(eq(transactions.id, r.txId!));
  });
}
```
`bnplCommon.ts` — replace `applyMailPurchase` and add the two functions:
```ts
export async function applyMailPurchase(db: Db, provider: { id: string; displayName: string }, receiptId: number, e: Extraction, now: Date): Promise<void> {
  const [r] = await db.select().from(receipts).where(eq(receipts.id, receiptId));
  if (!r) return;
  const [done] = await db.select({ id: liabilityPurchases.id }).from(liabilityPurchases).where(eq(liabilityPurchases.receiptId, receiptId));
  if (done) return;
  const plan: BnplPlan = e.bnpl?.plan ?? 'pay_later_30';
  const day = r.purchasedAt.slice(0, 10);
  const schedule = e.bnpl?.instalments.length
    ? e.bnpl.instalments.map((i) => ({ due: i.due, amountCents: i.amount_cents }))
    : plan === 'financing' ? [] : instalmentSchedule(r.totalCents, plan, day);
  const liabilityId = await liabilityForProvider(db, provider.id, provider.displayName, now);
  if (liabilityId == null) return; // the owner deleted this provider: its orders stay plain receipts
  const key = storeKeyForName(r.merchant);
  const categoryId = (await getRules(db, [key])).get(key)?.categoryId ?? (await categoryIdByKey(db, CATEGORY_KEY.other));
  const transactionId = await bookReceiptSpend(db, receiptId, categoryId, now);
  await addLiabilityPurchase(db, { liabilityId, merchant: r.merchant, amountCents: r.totalCents, plan: PLAN_OF[plan], schedule, source: 'mail', categoryId, transactionId, purchasedAt: day, receiptId }, now);
  await setReceiptPaymentMethod(db, receiptId, provider.id);
}

/** A refund of a pay-later order lowers what is owed there (the order shrinks, or goes when refunded in full). */
export async function refundPayLater(db: Db, receiptId: number, cents: number, now: Date): Promise<void> {
  for (const p of await db.select().from(liabilityPurchases).where(eq(liabilityPurchases.receiptId, receiptId))) {
    const cut = Math.min(cents, p.amountCents);
    if (cut >= p.amountCents) await db.delete(liabilityPurchases).where(eq(liabilityPurchases.id, p.id));
    else await db.update(liabilityPurchases).set({ amountCents: p.amountCents - cut, remainingCents: Math.max(0, p.remainingCents - cut) }).where(eq(liabilityPurchases.id, p.id));
    await afterLiabilityChange(db, p.liabilityId, now);
  }
}

/** "Not pay later": the debt goes, and so does the spend row; the receipt stays and waits for its bank debit. */
export async function undoPayLater(db: Db, receiptId: number, now: Date): Promise<void> {
  const rows = await db.select().from(liabilityPurchases).where(eq(liabilityPurchases.receiptId, receiptId));
  await removeReceiptSpend(db, receiptId);
  for (const p of rows) {
    await db.delete(liabilityPurchases).where(eq(liabilityPurchases.id, p.id));
    await afterLiabilityChange(db, p.liabilityId, now);
  }
  await setReceiptPaymentMethod(db, receiptId, 'unknown');
}
```
Imports to add: `receipts, liabilityPurchases` (schema), `eq`, `bookReceiptSpend, removeReceiptSpend, setReceiptPaymentMethod` (`@/data/repos/receipts`), `afterLiabilityChange` (`@/data/repos/liabilityLedger`), `getRules`, `categoryIdByKey`, `CATEGORY_KEY`, `storeKeyForName`; drop the `getPurchase, settlePurchaseOffBank, setPurchaseStatus` import. In `registry.ts` rename the parameter `purchaseId` → `receiptId` in `LiabilitySource.onMailPurchase` and `bnplSource`.

- [ ] **Step 4: Run to verify it passes, and fix the existing pay-later tests**

Run: `npx jest src/integrations/liabilities`
Expected: the new file PASSES. `klarna.test.ts`, `pins.test.ts`, `boundary.test.ts` and `src/integrations/ai/__tests__/payLater.test.ts` seeded `insertPurchase` rows and read `purchases`; change each to seed with `insertMailReceipt` and assert on `receipts` / `liabilityPurchases.receiptId` (the behaviours are the same). Then `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add src/data/repos/receipts.ts src/integrations/liabilities
git commit -m "feat(c1): pay-later orders are receipts: spend row, debt, refund and undo hang on the receipt"
```

---

## Task 8: The mail step writes receipts

**Files:**
- Modify: `src/integrations/mail/sync.ts` (`storePurchase` ~l.58, `readPayments` ~l.196–247, `syncAllMail` ~l.458, `readSender` ~l.474, imports ~l.1–30)
- Test: `src/integrations/mail/__tests__/orderReceipt.test.ts` (create); update `sync.test.ts`, `pipeline.test.ts`, `methodCheck.test.ts`

**Interfaces:**
- Consumes: `insertMailReceipt` (T5), `liabilitySources.forPaymentMethod(pm).onMailPurchase(db, receiptId, e, now)` (T7), `rematchReceipts(db, now, opts?)` (T9 keeps its signature; present today).
- Produces:
```ts
export function storeOrderReceipt(db: Db, e: Extraction, ref: { messageRef: string; receivedAt: string }, now: Date): Promise<{ id: number; created: boolean } | null>;
export function recordedMethod(e: Pick<Extraction, 'payment_method'>, check: MethodDecision | undefined): string;
```
`MailSyncDeps.onBnpl` keeps its shape (`(db, receiptId, e)`); `syncAllMail` still returns `{ stored, matched, stale, tasks }` (`stale` is always 0 now; Task 26 removes the field).

- [ ] **Step 1: Write the failing test** — `src/integrations/mail/__tests__/orderReceipt.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { receipts, purchases } from '@/data/schema';
import type { Extraction } from '../extract';
import { recordedMethod, storeOrderReceipt } from '../sync';

const now = new Date('2026-09-13T12:00:00+02:00');
const e = (o: Partial<Extraction> = {}): Extraction => ({ kind: 'purchase', merchant: 'bol.com', order_id: '1027', purchased_at: '2026-09-11', total_cents: 6150, currency: 'EUR', payment_method: 'ideal', items: [{ name: 'Desk lamp', qty: 1, line_total_cents: 4650 }], bnpl: null, subscription: null, refund_of_order_id: null, confidence: 1, ...o });
const ref = { messageRef: 'gmail:1:abc', receivedAt: '2026-09-11T08:00:00Z' };

test('an order mail makes a receipt, no purchase and no placeholder', async () => {
  const { db } = makeTestDb();
  const r = await storeOrderReceipt(db, e(), ref, now);
  expect(r).toMatchObject({ created: true });
  expect((await db.select().from(receipts))[0]).toMatchObject({ source: 'mail', merchant: 'bol.com', purchasedAt: '2026-09-11', totalCents: 6150, transactionId: null });
  expect(await db.select().from(purchases)).toHaveLength(0);
});

test('a mail without an order date takes the day it arrived', async () => {
  const { db } = makeTestDb();
  await storeOrderReceipt(db, e({ purchased_at: null }), ref, now);
  expect((await db.select().from(receipts))[0].purchasedAt).toBe('2026-09-11');
});

// Decision 7.2: an uncertain pay-later order is recorded anyway, as pay later.
test('the method a mail is recorded with', () => {
  expect(recordedMethod({ payment_method: 'ideal' }, { method: 'ideal', review: true, ask: { debt: 'klarna', direct: 'ideal' } })).toBe('klarna');
  expect(recordedMethod({ payment_method: 'klarna' }, { method: 'klarna', review: true, ask: { debt: 'klarna', direct: 'ideal' } })).toBe('klarna');
  expect(recordedMethod({ payment_method: 'ideal' }, { method: 'unknown', review: true })).toBe('unknown');
  expect(recordedMethod({ payment_method: 'ideal' }, { method: 'klarna', review: false })).toBe('klarna');
  expect(recordedMethod({ payment_method: 'card' }, undefined)).toBe('card');
});
```

- [ ] **Step 2: Run to verify it fails** — `npx jest src/integrations/mail/__tests__/orderReceipt.test.ts` → FAIL (`storeOrderReceipt` is not exported).

- [ ] **Step 3: Implement** in `sync.ts`:

1. Replace `storePurchase` with
```ts
/** One extracted order → a receipt (source mail), recorded at once and unlinked until its debit arrives; idempotent per order. null: the owner deleted it. */
export async function storeOrderReceipt(db: Db, e: Extraction, ref: { messageRef: string; receivedAt: string }, now: Date): Promise<{ id: number; created: boolean } | null> {
  return insertMailReceipt(db, {
    merchant: e.merchant, orderId: e.order_id, purchasedAt: e.purchased_at ?? ref.receivedAt.slice(0, 10), totalCents: e.total_cents, paymentMethod: e.payment_method,
    messageRef: ref.messageRef, rawJson: JSON.stringify(e), items: e.items.map((i) => ({ name: i.name, qty: i.qty, lineTotalCents: i.line_total_cents })),
  }, now);
}

/** The method an order is recorded with: Jev's answer when it has one; in the ask band's disagreement the debt side (decision 7.2: recorded anyway, editable). */
export function recordedMethod(e: Pick<Extraction, 'payment_method'>, check: MethodDecision | undefined): string {
  if (check?.review && check.ask) return check.ask.debt;
  return check ? check.method : e.payment_method;
}
```
(import `MethodDecision` from `./methodCheck`, `insertMailReceipt` from `@/data/repos/receipts`; delete the `insertPurchase`, `setPurchaseStatus`, `getRules`, `raisePaymentMethodQuestion`, `storeKeyForName` imports that are no longer used.)
2. In `readPayments` replace the block from `purchaseId = await storePurchase(…)` to `stored++;` with
```ts
      else {
        const made = await storeOrderReceipt(db, e, { messageRef: `${account.provider}:${account.id}:${h.id}`, receivedAt: h.receivedAt }, now);
        if (!made) continue; // the owner deleted this receipt before: it stays gone
        receiptId = made.id;
        if (made.created) {
          // A purchase paid with a pay-later provider lands on that provider's liability, also when Jev and the model disagree (recorded anyway).
          const method = recordedMethod(e, check);
          const bnpl = liabilitySources.forPaymentMethod(method);
          const asRecorded = { ...e, payment_method: method as Extraction['payment_method'] };
          if (opts.onBnpl) await opts.onBnpl(db, receiptId, asRecorded);
          else if (bnpl) await bnpl.onMailPurchase(db, receiptId, asRecorded, now);
        }
        stored++;
      }
```
and rename the local `let purchaseId: number | null = null;` to `let receiptId: number | null = null;`, the final `markProcessed(db, msgId, cls, receiptId, …)`. The `const e = check ? { ...x, payment_method: check.method } : x;` line stays.
3. `syncAllMail`: replace the two lines after the loop with
```ts
  const { linked } = await rematchReceipts(db, now);
  return { stored, matched: linked, stale: 0, tasks };
```
and in `readSender`: `if (stored) await rematchReceipts(db, now);`; import `rematchReceipts` from `@/services/sync/steps/rematchReceipts` (drop the `./match` imports of `flagStalePurchases, rematchPurchases`; keep `applyInvoice, applyRefund`).

- [ ] **Step 4: Run to verify it passes and update the older mail tests**

Run: `npx jest src/integrations/mail`
Expected: the new file PASSES; `sync.test.ts` / `pipeline.test.ts` / `methodCheck.test.ts` fail where they asserted `purchases` rows, a `pending` placeholder or `needs_review`. Update them to the new facts: a mail order is a `receipts` row with `source = 'mail'`; no `purchases` rows; an ask-band disagreement now records the receipt and its debt (no `payment_method_question` alert is raised). Keep every other assertion. `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add src/integrations/mail
git commit -m "feat(c1): the mail step records order mails as receipts; uncertain pay-later is recorded anyway"
```

---

## Task 9: The matcher links mail receipts; refunds find receipts

**Files:**
- Modify: `src/match/receipt.ts`, `src/data/repos/transactions.ts` (`listDebitsAround`), `src/services/sync/steps/rematchReceipts.ts`, `src/integrations/mail/match.ts` (delete `rematchPurchases`, `orderAnswers`, `flagStalePurchases`, `ORDER_ANSWER`, `Waiting`, `pairKey`, `scoreMatch` callers; rewrite `refundedPurchaseByJev`, `applyRefund`, `answerRefundQuestion`, `refundPurchase`, `applyRefundMoney`), `src/services/sync/postProcess.ts` (the `rematchPurchases` step and `purchasesMatched`)
- Test: `src/integrations/mail/__tests__/receiptMatch.test.ts` (create); `src/match/__tests__/receipt.test.ts` (add intermediary cases); update `refundMatch.test.ts`, `orderMatch.test.ts`, `src/services/sync/__tests__/postProcess*.test.ts`

**Interfaces:**
- Consumes: `refundPayLater` (T7), `removeReceiptSpend` (T7), `isIntermediary` (`@/normalise/intermediary`).
- Produces:
```ts
// match/receipt.ts
export interface MatchCandidate { id: number; bookingDate: string; amountCents: number; merchantKey: string; displayName: string | null; receiptId: number | null; counterpartyName?: string | null; descriptionRaw?: string }
// mail/match.ts (same names as before, now on receipts)
export function applyRefund(db: Db, e: Extraction, now: Date, opts?: { classifierFetch?: typeof fetch }): Promise<void>;
export function answerRefundQuestion(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void>;
// the `refund_match_question` payload carries `receiptId` (was `purchaseId`)
```
`rematchReceipts(db, now, opts)` keeps its signature and, for a mail receipt linked to an intermediary's row, renames that row to the shop.

- [ ] **Step 1: Write the failing tests** — `src/integrations/mail/__tests__/receiptMatch.test.ts`:

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { alerts, liabilities, liabilityPurchases, receipts, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { insertMailReceipt } from '@/data/repos/receipts';
import { applyMailPurchase } from '@/integrations/liabilities/bnplCommon';
import { storeKeyForName } from '@/normalise/merchant';
import { rematchReceipts } from '@/services/sync/steps/rematchReceipts';
import type { Extraction } from '../extract';
import { applyRefund } from '../match';

const now = new Date('2026-09-13T12:00:00+02:00');
const BOL = storeKeyForName('bol.com');
async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  let n = 0;
  const debit = async (o: { name: string; key: string; cents: number; day: string; desc?: string; counterparty?: string }) =>
    (await insertTransactions(db, [{ accountId, bookingDate: o.day, amountCents: o.cents, currency: 'EUR', descriptionRaw: o.desc ?? o.name, merchantKey: o.key, displayName: o.name, counterpartyName: o.counterparty ?? null, source: 'camt', dedupeHash: `h${++n}` }])).inserted[0];
  const order = async (o: { merchant?: string; orderId?: string | null; cents?: number; day?: string } = {}) =>
    (await insertMailReceipt(db, { merchant: o.merchant ?? 'bol.com', orderId: o.orderId === undefined ? '1027' : o.orderId, purchasedAt: o.day ?? '2026-09-11', totalCents: o.cents ?? 6150, paymentMethod: 'ideal', messageRef: 'm', rawJson: '{}', items: [] }, now))!.id;
  return { db, debit, order };
}
const refundMail = (o: Partial<Extraction> = {}): Extraction => ({ kind: 'refund', merchant: 'bol.com', order_id: null, purchased_at: '2026-09-14', total_cents: 6150, currency: 'EUR', payment_method: 'unknown', items: [], bnpl: null, subscription: null, refund_of_order_id: '1027', confidence: 1, ...o });

test('the order mail first, its debit later: the next rematch links them both ways', async () => {
  const { db, debit, order } = await setup();
  const id = await order();
  expect((await rematchReceipts(db, now)).linked).toBe(0);
  const tx = await debit({ name: 'bol.com', key: BOL, cents: -6150, day: '2026-09-12' });
  expect((await rematchReceipts(db, now)).linked).toBe(1);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0]).toMatchObject({ transactionId: tx, matchConfidence: 1 });
  expect((await db.select().from(transactions).where(eq(transactions.id, tx)))[0].receiptId).toBe(id);
});

test('the debit first, the order mail later: the same link', async () => {
  const { db, debit, order } = await setup();
  const tx = await debit({ name: 'bol.com', key: BOL, cents: -6150, day: '2026-09-12' });
  const id = await order();
  await rematchReceipts(db, now);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].transactionId).toBe(tx);
});

test('a payment intermediary that names the shop links, and its row takes the shop name', async () => {
  const { db, debit, order } = await setup();
  const id = await order({ merchant: 'Coolblue', orderId: 'C-1', cents: 22900 });
  const tx = await debit({ name: 'Adyen', key: 'name:adyen', cents: -22900, day: '2026-09-12', desc: 'Adyen NV Coolblue bestelling C-1', counterparty: 'Adyen N.V.' });
  await rematchReceipts(db, now);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].transactionId).toBe(tx);
  expect((await db.select().from(transactions).where(eq(transactions.id, tx)))[0]).toMatchObject({ displayName: 'Coolblue', merchantKey: storeKeyForName('Coolblue') });
});

test('two same-amount debits that do not name the shop stay unlinked (the owner links it)', async () => {
  const { db, debit, order } = await setup();
  const id = await order();
  await debit({ name: 'Foo', key: 'name:foo', cents: -6150, day: '2026-09-12' });
  await debit({ name: 'Bar', key: 'name:bar', cents: -6150, day: '2026-09-12' });
  await rematchReceipts(db, now);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].transactionId).toBeNull();
});

test('a debit four days away is out of the three-day window', async () => {
  const { db, debit, order } = await setup();
  const id = await order();
  await debit({ name: 'bol.com', key: BOL, cents: -6150, day: '2026-09-15' });
  await rematchReceipts(db, now);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].transactionId).toBeNull();
});

test('a refund by order number marks the receipt, strikes its bank row, and is applied once', async () => {
  const { db, debit, order } = await setup();
  const id = await order();
  const tx = await debit({ name: 'bol.com', key: BOL, cents: -6150, day: '2026-09-12' });
  await rematchReceipts(db, now);
  await applyRefund(db, refundMail(), now);
  await applyRefund(db, refundMail(), now);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].refundedAt).toBe('2026-09-14');
  expect((await db.select().from(transactions).where(eq(transactions.id, tx)))[0].refundedAt).toBe('2026-09-14');
  expect((await db.select().from(alerts)).filter((a) => a.kind === 'refund_received')).toHaveLength(1);
});

test('a partial refund of a receipt not on the bank yet lowers what it counts', async () => {
  const { db, order } = await setup();
  const id = await order();
  await applyRefund(db, refundMail({ total_cents: 1000 }), now);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0]).toMatchObject({ totalCents: 5150, refundedAt: null });
});

test('a refunded pay-later order lowers what is owed and drops its spend row', async () => {
  const { db, order } = await setup();
  await upsertAccount(db, { iban: 'NL00ABNA0000009999', provider: 'camt', currency: 'EUR' }); // idempotent: an account exists
  const id = await order();
  await applyMailPurchase(db, { id: 'klarna', displayName: 'Klarna' }, id, { ...refundMail(), kind: 'purchase', payment_method: 'klarna', refund_of_order_id: null, bnpl: null }, now);
  await applyRefund(db, refundMail(), now);
  expect(await db.select().from(liabilityPurchases)).toHaveLength(0);
  expect(await db.select().from(transactions)).toHaveLength(0);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].refundedAt).toBe('2026-09-14');
  expect(await db.select().from(liabilities)).toHaveLength(1);
});
```
and in `src/match/__tests__/receipt.test.ts` add: a candidate `{ counterpartyName: 'Adyen N.V.', descriptionRaw: 'Adyen NV Coolblue bestelling' }` matches a receipt for `Coolblue` at confidence 1 and one for `Zalando` only as the lone amount match at 0.6.

- [ ] **Step 2: Run to verify they fail** — `npx jest src/integrations/mail/__tests__/receiptMatch.test.ts src/match` → FAIL (the intermediary row stays `Adyen`; refunds still read `purchases`).

- [ ] **Step 3: Implement**

1. `src/match/receipt.ts` — extend `MatchCandidate` as in Interfaces, add
```ts
// An intermediary's row (Mollie, Adyen, PayPal…) names the shop in its description, not in its name.
function intermediaryNames(receiptName: string, c: MatchCandidate): boolean {
  return receiptName !== '' && c.descriptionRaw != null && isIntermediary(c.counterpartyName ?? c.displayName ?? '', c.descriptionRaw) && normaliseName(c.descriptionRaw).includes(receiptName);
}
```
and `const named = pool.filter((c) => merchantMatches(name, c) || aliasMatches(r.aliases ?? [], c) || intermediaryNames(name, c));` (import `isIntermediary` from `@/normalise/intermediary`). `listDebitsAround` in `src/data/repos/transactions.ts` returns `counterpartyName` and `descriptionRaw` too (add the two columns to its select and map).
2. `rematchReceipts.ts`: after `linkReceipt(...)`, for a mail receipt whose row is an intermediary's:
```ts
    if (r.source === 'mail' && tx && isIntermediary(tx.counterpartyName ?? tx.displayName ?? '', tx.descriptionRaw ?? '')) {
      await db.update(transactions).set({ displayName: r.merchant, merchantKey: storeKeyForName(r.merchant) }).where(eq(transactions.id, tx.id));
    }
```
(import `transactions`, `eq`, `isIntermediary`). The category follows the shop's merchant key at the next categorise pass, as for a renamed card row.
3. `mail/match.ts`: delete `rematchPurchases`, `orderAnswers`, `Waiting`, `pairKey`, `ORDER_ANSWER`, `isPlaceholder`, `txById`, `flagStalePurchases` and the imports they alone used (`ORDER_MATCH_TASK…`, `descriptionSamples`, `withheldName`, `NAME_WITHHELD` stays if `matchInvoice` uses it — it does — keep it; `removePlaceholder`, `ownPurchases`, `scoreMatch`/`merchantSimilarity`/`passesFilters` stay only if `applyInvoice` still uses `merchantSimilarity` — it does — and `scoreMatch`/`passesFilters`/`PurchaseForMatch`/`TxCandidate` are deleted with their tests). Keep `merchantSimilarity`, `nameTokens`, `MATCH_DAYS` is deleted. Rewrite the refund half on receipts:
```ts
type ReceiptRow = typeof receipts.$inferSelect;
const liveReceipt = and(eq(receipts.source, 'mail'), isNull(receipts.refundedAt));
const refundPairPrefix = (e: Extraction, day: string) => `refund:${normaliseName(e.merchant)}:${e.total_cents}:${day}:`;

async function findRefunded(db: Db, e: Extraction, day: string): Promise<ReceiptRow | undefined> {
  const orderId = e.refund_of_order_id ?? e.order_id;
  if (orderId) return (await db.select().from(receipts).where(and(liveReceipt, eq(receipts.orderId, orderId))))[0];
  const key = storeKeyForName(e.merchant);
  return (await db.select().from(receipts).where(and(liveReceipt, eq(receipts.totalCents, e.total_cents), gte(receipts.purchasedAt, addDays(day, -60)))))
    .find((r) => storeKeyForName(r.merchant) === key);
}
```
`refundedPurchaseByJev` → `refundedReceiptByJev` with the same Jev prompt: the candidate query becomes
```ts
  const open = (await db.select().from(receipts)
    .where(and(liveReceipt, gte(receipts.purchasedAt, addDays(day, -REFUND_WINDOW_DAYS)), lt(receipts.purchasedAt, addDays(day, 1))))
    .orderBy(desc(receipts.purchasedAt), desc(receipts.id)).limit(MAX_REFUND_OPTIONS + refused.size)).filter((r) => !refused.has(String(r.id))).slice(0, MAX_REFUND_OPTIONS);
  if (!open.length) return undefined;
  const items = await db.select({ receiptId: receiptItems.receiptId, name: receiptItems.name }).from(receiptItems).where(inArray(receiptItems.receiptId, open.map((r) => r.id)));
  const options: Record<string, PurchaseOption> = Object.fromEntries(open.map((r) => [`p${r.id}`, { merchant: r.merchant, date: r.purchasedAt.slice(0, 10), total: eur(r.totalCents), items: items.filter((i) => i.receiptId === r.id).map((i) => i.name) }]));
```
(the option keys keep their `p<id>` spelling because the Jev prompt and its eval fixtures name them so; the rest of the function is unchanged and returns `{ r, band }`). `applyRefund` finds `r = await findRefunded(...)`, asks (`refund_match_question` payload `{ receiptId: hit.r.id, shop, purchasedAt, cents, day }`, dedupe `refund_match_question:${hit.r.id}:${cents}:${day}`, pair `${prefix}${hit.r.id}`) or refunds; `answerRefundQuestion` loads the receipt by `payload.receiptId`. The money:
```ts
async function applyRefundMoney(db: Db, r: ReceiptRow, cents: number, day: string, now: Date): Promise<void> {
  // The alert insert is the idempotency gate: a refund read twice (a retried mail) changes the money once, in one transaction with the changes.
  const fresh = await raiseAlert(db, { kind: 'refund_received', dedupeKey: `refund_received:${r.id}:${cents}:${day}`, severity: 'info', payload: { merchant: r.merchant, cents, purchasedAt: r.purchasedAt }, scheduleAt: null, route: null }, now);
  if (!fresh) return;
  const full = cents >= r.totalCents;
  if (full) {
    await db.update(receipts).set({ refundedAt: day }).where(eq(receipts.id, r.id));
    if (r.transactionId != null) await db.update(transactions).set({ refundedAt: day }).where(eq(transactions.id, r.transactionId));
    await removeReceiptSpend(db, r.id); // a pay-later order's own spend row goes (a bank row is untouched)
  } else if (r.transactionId == null) {
    await db.update(receipts).set({ totalCents: r.totalCents - cents }).where(eq(receipts.id, r.id)); // not on the bank yet: it counts less
  }
  await refundPayLater(db, r.id, Math.min(cents, r.totalCents), now);
}
```
(`refundReceipt` wraps it in `atomic`.) Export both as before.
4. `postProcess.ts`: remove the `rematchPurchases` block and import and the `purchasesMatched` counter (grep the field name in `postProcess.ts`, `SyncOrchestrator.ts` and its tests; delete it where it is only reported); the "receipts linked" counter already covers mail receipts.

- [ ] **Step 4: Run to verify they pass; fix the retired tests**

Run: `npx jest src/integrations/mail src/match src/services/sync`
Expected: the new tests PASS. Delete `orderMatch.test.ts` (the M1 pass is gone) and rewrite `refundMatch.test.ts` against receipts (same scenarios: order-number refund, same shop + amount within 60 days, partial refund, Jev choice at act and ask, refused pair); fix `postProcess` tests that read `purchasesMatched`. `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add src
git commit -m "feat(c1): mail receipts link like store receipts (intermediaries included); refunds find receipts; the order-match pass and stale alert are gone"
```

---

## Task 10: Migration 0037 — every own mail purchase becomes a receipt

**Files:**
- Modify: `src/data/migrations/0037_c1_receipts_data.sql` (the empty file from T1)
- Test: `src/data/__tests__/c1ReceiptsMigration.test.ts` (create)

**Interfaces:**
- Consumes: `dbAt`, `applyMigration` (T1); columns from 0036.
- Produces: after 0037, no own `source = 'mail'` row is left in `purchases` or `purchase_items`; each live one is a `receipts` row (`external_id` = its old `dedupe_hash`), with its lines in `receipt_items`; bank-linked ones are linked both ways; pending ones are unlinked and their placeholder transactions are gone; pay-later and gift-card ones keep their spend transaction, renamed `receipt:<id>`; `liability_purchases.receipt_id` and `mail_messages.purchase_id` point at the receipt; share links are re-pointed to `('receipt', receiptId)` with their share ids; splits re-point to `split-tx:` anchors (or NULL); dismissed ones become `receipt.dismissed.<hash>` tombstones; open alerts of the kinds `payment_method_question`, `purchase_pending_stale`, `refund_match_question` are acknowledged.

- [ ] **Step 1: Write the failing test** — `src/data/__tests__/c1ReceiptsMigration.test.ts`:

```ts
import { applyMigration, dbAt } from './migrateTo';

const ID = 37;
function seed() {
  const { raw } = dbAt(ID - 1);
  const x = (sql: string) => raw.exec(sql);
  x(`insert into accounts (id, provider, name, currency, role, in_budget, created_at) values (1, 'camt', 'x', 'EUR', 'current', 1, 'now')`);
  x(`insert into categories (id, key, name, kind) values (900, 'kleding', 'Kleding', 'variable'), (901, 'overig', 'Overig', 'variable')`);
  const tx = (id: number, cents: number, source: string, hash: string, extra = '') => x(`insert into transactions (id, account_id, booking_date, amount_cents, description_raw, merchant_key, display_name, source, dedupe_hash, created_at${extra ? ', category_id' : ''}) values (${id}, 1, '2026-09-12', ${cents}, 'd', 'name:bol com', 'bol.com', '${source}', '${hash}', 'now'${extra ? `, ${extra}` : ''})`);
  tx(10, -6150, 'camt', 'bank10');          // the bank debit of purchase 1
  tx(11, -4000, 'manual', 'purchase:2');    // purchase 2's placeholder (pending)
  tx(12, -10300, 'manual', 'purchase:3', '900'); // purchase 3: pay later, its spend row
  const p = (id: number, hash: string, status: string, txId: number | null, extra = '') => x(`insert into purchases (id, source, merchant, merchant_key, order_id, purchased_at, total_cents, payment_method, category_id, status, transaction_id, dedupe_hash, created_at, origin${extra ? ', ' + extra.split('=')[0] : ''}) values (${id}, 'mail', 'bol.com', 'name:bol com', 'O${id}', '2026-09-11', ${[0, 6150, 4000, 10300, 999, 777][id]}, 'ideal', null, '${status}', ${txId ?? 'null'}, '${hash}', '2026-09-11T10:00:00Z', 'own'${extra ? ', ' + extra.split('=')[1] : ''})`);
  p(1, 'mail:name:bol com|O1|6150|2026-09-11', 'matched', 10);
  p(2, 'mail:name:bol com|O2|4000|2026-09-11', 'pending', 11);
  p(3, 'mail:name:bol com|O3|10300|2026-09-11', 'matched', 12);
  p(4, 'mail:name:bol com|O4|999|2026-09-11', 'dismissed', null);
  p(5, 'mail:name:bol com|O5|777|2026-09-11', 'refunded', null, `refunded_at='2026-09-14'`);
  x(`update purchases set liability_id = 1 where id = 3`);
  x(`insert into purchases (id, source, merchant, merchant_key, purchased_at, total_cents, status, origin, member_id, share_id, created_at) values (6, 'manual', 'Lidl', 'member:abc', '2026-09-01', 500, 'pending', 'member', 'sara', 'abc', 'now')`);
  x(`insert into purchases (id, source, merchant, merchant_key, purchased_at, total_cents, status, transaction_id, dedupe_hash, created_at, origin) values (7, 'manual', 'x', 'k', '2026-09-01', 100, 'matched', 10, 'split-tx:10', 'now', 'own')`);
  x(`insert into purchase_items (purchase_id, name, qty, line_total_cents, item_kind) values (1, 'Desk lamp', 1, 4650, 'household'), (1, 'Batteries', 2, 1500, 'bogus'), (5, 'Cable', 1, 777, null)`);
  x(`insert into liabilities (id, label, provider, opening_balance_cents, current_balance_cents, updated_at) values (1, 'Klarna', 'klarna', 10300, 10300, 'now')`);
  x(`insert into liability_purchases (id, liability_id, merchant, amount_cents, plan, instalments, remaining_cents, source, transaction_id, created_at) values (1, 1, 'bol.com', 10300, 'in_3', 3, 10300, 'mail', 12, '2026-09-11T10:00:00Z')`);
  x(`insert into mail_messages (id, mail_account_id, message_id, sender, subject, received_at, purchase_id) values (1, 1, 'a', 's', 'sub', 'now', 1), (2, 1, 'b', 's', 'sub', 'now', 4)`);
  x(`insert into share_links (entity_type, local_id, share_id) values ('purchase', 1, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), ('purchase', 6, 'abc')`);
  x(`insert into share_splits (id, share_id, kind, attached_id, label, amount_cents, payer_id, mode, purchase_share_id) values (1, 'sp1', 'purchase', 1, 'bol.com', 6150, 'me', 'equal', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), (2, 'sp2', 'purchase', 2, 'bol.com', 4000, 'me', 'equal', null)`);
  x(`insert into alerts (kind, dedupe_key, payload_json, severity, created_at) values ('payment_method_question', 'pm1', '{}', 'info', 'now'), ('refund_received', 'rr1', '{}', 'info', 'now')`);
  return raw;
}
const all = (raw: ReturnType<typeof seed>, sql: string) => raw.prepare(sql).all() as Record<string, any>[];

test('0037 turns own mail purchases into receipts', () => {
  const raw = seed();
  applyMigration(raw, ID);
  const rc = all(raw, `select * from receipts order by id`);
  expect(rc.map((r) => r.external_id)).toEqual(['mail:name:bol com|O1|6150|2026-09-11', 'mail:name:bol com|O2|4000|2026-09-11', 'mail:name:bol com|O3|10300|2026-09-11', 'mail:name:bol com|O5|777|2026-09-11']);
  const byOrder = Object.fromEntries(rc.map((r) => [r.order_id, r]));
  // bank-linked: both ways
  expect(byOrder.O1).toMatchObject({ source: 'mail', status: 'confirmed', transaction_id: 10, match_confidence: 1, payment_method: 'ideal', total_cents: 6150 });
  expect((all(raw, `select receipt_id r from transactions where id = 10`)[0]).r).toBe(byOrder.O1.id);
  // pending: unlinked, placeholder gone
  expect(byOrder.O2.transaction_id).toBeNull();
  expect(all(raw, `select id from transactions where id = 11`)).toEqual([]);
  // pay later: spend row kept, renamed, linked; the liability purchase points at the receipt
  expect(byOrder.O3.transaction_id).toBe(12);
  expect(all(raw, `select dedupe_hash h from transactions where id = 12`)[0].h).toBe(`receipt:${byOrder.O3.id}`);
  expect(all(raw, `select receipt_id r from liability_purchases`)[0].r).toBe(byOrder.O3.id);
  // refunded keeps its day; dismissed is a tombstone, not a receipt
  expect(byOrder.O5.refunded_at).toBe('2026-09-14');
  expect(all(raw, `select key from settings where key like 'receipt.dismissed.%'`).map((s) => s.key)).toEqual(['receipt.dismissed.mail:name:bol com|O4|999|2026-09-11']);
  // lines: copied, an unknown kind becomes null
  expect(all(raw, `select name, qty, line_total_cents l, item_kind k, name_norm n from receipt_items where receipt_id = ${byOrder.O1.id} order by id`)).toEqual([
    { name: 'Desk lamp', qty: 1, l: 4650, k: 'household', n: '' }, { name: 'Batteries', qty: 2, l: 1500, k: null, n: '' },
  ]);
  // the old rows are gone, member rows and the split anchor stay
  expect(all(raw, `select id from purchases order by id`).map((p) => p.id)).toEqual([6, 7]);
  expect(all(raw, `select * from purchase_items`)).toEqual([]);
  // mail messages follow; a dismissed one lets go
  expect(all(raw, `select purchase_id p from mail_messages order by id`).map((m) => m.p)).toEqual([byOrder.O1.id, null]);
});

test('0037 re-points shares and splits and acknowledges the dropped questions', () => {
  const raw = seed();
  applyMigration(raw, ID);
  const o1 = all(raw, `select id from receipts where order_id = 'O1'`)[0].id;
  expect(all(raw, `select entity_type t, local_id l, share_id s from share_links order by share_id`)).toEqual([
    { t: 'receipt', l: o1, s: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, { t: 'purchase', l: 6, s: 'abc' },
  ]);
  const anchor = all(raw, `select id from purchases where dedupe_hash = 'split-tx:10'`)[0].id; // the existing anchor (INSERT OR IGNORE keeps one)
  expect(all(raw, `select id, attached_id a, purchase_share_id p from share_splits order by id`)).toEqual([
    { id: 1, a: anchor, p: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, { id: 2, a: null, p: null },
  ]);
  expect(all(raw, `select kind, acknowledged_at is not null a from alerts order by id`)).toEqual([{ kind: 'payment_method_question', a: 1 }, { kind: 'refund_received', a: 0 }]);
});
```
(`seed` uses `mail_account_id 1` without an account row: `mail_messages` has no FK on it. If the schema has an FK, insert a `mail_accounts` row first — check with `pragma foreign_key_list(mail_messages)`.)

- [ ] **Step 2: Run to verify it fails** — `npx jest --clearCache && npx jest src/data/__tests__/c1ReceiptsMigration.test.ts` → FAIL (nothing converted: `receipts` has no `mail` rows).

- [ ] **Step 3: Write the migration** — replace the contents of `src/data/migrations/0037_c1_receipts_data.sql` with:

```sql
-- Clarity C1, decision 4: an order e-mail is a normal receipt. Every own mail purchase becomes a receipt (source mail); a placeholder that
-- only waited for a debit is deleted; what pointed at a purchase points at its receipt. Dismissed purchases become delete tombstones.
CREATE TABLE `_c1_purchase_map` (`purchase_id` integer PRIMARY KEY NOT NULL, `receipt_id` integer NOT NULL);--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`, `updated_at`) SELECT 'receipt.dismissed.' || `dedupe_hash`, 'true', datetime('now') FROM `purchases` WHERE `origin` = 'own' AND `source` = 'mail' AND `status` = 'dismissed' AND `dedupe_hash` IS NOT NULL;--> statement-breakpoint
INSERT INTO `receipts` (`source`, `external_id`, `merchant`, `purchased_at`, `total_cents`, `currency`, `raw_json`, `transaction_id`, `match_confidence`, `status`, `created_at`, `order_id`, `message_ref`, `refunded_at`, `payment_method`, `private`)
SELECT 'mail', p.`dedupe_hash`, p.`merchant`, p.`purchased_at`, p.`total_cents`, p.`currency`, p.`raw_json`,
  CASE WHEN p.`transaction_id` IS NULL THEN NULL
       WHEN t.`id` IS NULL THEN NULL
       WHEN t.`source` = 'manual' AND t.`dedupe_hash` = 'purchase:' || p.`id` AND p.`liability_id` IS NULL AND p.`status` IN ('pending', 'needs_review') THEN NULL
       ELSE t.`id` END,
  CASE WHEN p.`transaction_id` IS NOT NULL AND t.`id` IS NOT NULL AND NOT (t.`source` = 'manual' AND t.`dedupe_hash` = 'purchase:' || p.`id` AND p.`liability_id` IS NULL AND p.`status` IN ('pending', 'needs_review')) THEN 1 END,
  'confirmed', p.`created_at`, p.`order_id`, p.`message_ref`, p.`refunded_at`, p.`payment_method`, p.`private`
FROM `purchases` p LEFT JOIN `transactions` t ON t.`id` = p.`transaction_id`
WHERE p.`origin` = 'own' AND p.`source` = 'mail' AND p.`status` <> 'dismissed'
  AND NOT EXISTS (SELECT 1 FROM `receipts` r WHERE r.`source` = 'mail' AND r.`external_id` = p.`dedupe_hash`);--> statement-breakpoint
INSERT INTO `_c1_purchase_map` (`purchase_id`, `receipt_id`) SELECT p.`id`, r.`id` FROM `purchases` p JOIN `receipts` r ON r.`source` = 'mail' AND r.`external_id` = p.`dedupe_hash` WHERE p.`origin` = 'own' AND p.`source` = 'mail' AND p.`status` <> 'dismissed';--> statement-breakpoint
INSERT INTO `receipt_items` (`receipt_id`, `name`, `qty`, `line_total_cents`, `discount_cents`, `item_kind`, `name_norm`, `needs_review`)
SELECT m.`receipt_id`, i.`name`, i.`qty`, i.`line_total_cents`, 0,
  CASE WHEN i.`item_kind` IN ('staple', 'fresh', 'snack', 'drink', 'alcohol', 'ready_meal', 'household', 'personal_care', 'nonfood', 'other') THEN i.`item_kind` END, '', 0
FROM `purchase_items` i JOIN `_c1_purchase_map` m ON m.`purchase_id` = i.`purchase_id`;--> statement-breakpoint
UPDATE `transactions` SET `receipt_id` = (SELECT r.`id` FROM `receipts` r JOIN `_c1_purchase_map` m ON m.`receipt_id` = r.`id` WHERE r.`transaction_id` = `transactions`.`id` LIMIT 1) WHERE `receipt_id` IS NULL AND `id` IN (SELECT r.`transaction_id` FROM `receipts` r JOIN `_c1_purchase_map` m ON m.`receipt_id` = r.`id` WHERE r.`transaction_id` IS NOT NULL);--> statement-breakpoint
UPDATE `transactions` SET `dedupe_hash` = 'receipt:' || (SELECT m.`receipt_id` FROM `_c1_purchase_map` m WHERE 'purchase:' || m.`purchase_id` = `transactions`.`dedupe_hash`) WHERE `source` = 'manual' AND `dedupe_hash` IN (SELECT 'purchase:' || `purchase_id` FROM `_c1_purchase_map`) AND `id` IN (SELECT `transaction_id` FROM `receipts` WHERE `transaction_id` IS NOT NULL);--> statement-breakpoint
UPDATE `liability_purchases` SET `receipt_id` = (SELECT m.`receipt_id` FROM `_c1_purchase_map` m JOIN `purchases` p ON p.`id` = m.`purchase_id` WHERE p.`liability_id` = `liability_purchases`.`liability_id` AND p.`transaction_id` = `liability_purchases`.`transaction_id` LIMIT 1) WHERE `source` = 'mail' AND `transaction_id` IS NOT NULL;--> statement-breakpoint
UPDATE `liability_purchases` SET `receipt_id` = (SELECT m.`receipt_id` FROM `_c1_purchase_map` m JOIN `purchases` p ON p.`id` = m.`purchase_id` WHERE p.`liability_id` = `liability_purchases`.`liability_id` AND p.`merchant` = `liability_purchases`.`merchant` AND p.`total_cents` = `liability_purchases`.`amount_cents` LIMIT 1) WHERE `source` = 'mail' AND `receipt_id` IS NULL;--> statement-breakpoint
UPDATE `wishlist` SET `transaction_id` = NULL WHERE `transaction_id` IN (SELECT `id` FROM `transactions` WHERE `source` = 'manual' AND `dedupe_hash` LIKE 'purchase:%' AND `id` NOT IN (SELECT `transaction_id` FROM `receipts` WHERE `transaction_id` IS NOT NULL));--> statement-breakpoint
UPDATE `liability_purchases` SET `transaction_id` = NULL WHERE `transaction_id` IN (SELECT `id` FROM `transactions` WHERE `source` = 'manual' AND `dedupe_hash` LIKE 'purchase:%' AND `id` NOT IN (SELECT `transaction_id` FROM `receipts` WHERE `transaction_id` IS NOT NULL));--> statement-breakpoint
UPDATE `purchases` SET `transaction_id` = NULL WHERE `transaction_id` IN (SELECT `id` FROM `transactions` WHERE `source` = 'manual' AND `dedupe_hash` LIKE 'purchase:%' AND `id` NOT IN (SELECT `transaction_id` FROM `receipts` WHERE `transaction_id` IS NOT NULL));--> statement-breakpoint
DELETE FROM `transactions` WHERE `source` = 'manual' AND `dedupe_hash` LIKE 'purchase:%' AND `id` NOT IN (SELECT `transaction_id` FROM `receipts` WHERE `transaction_id` IS NOT NULL);--> statement-breakpoint
UPDATE `mail_messages` SET `purchase_id` = NULL WHERE `purchase_id` IN (SELECT `id` FROM `purchases` WHERE `origin` = 'own' AND `source` = 'mail' AND `status` = 'dismissed');--> statement-breakpoint
UPDATE `mail_messages` SET `purchase_id` = (SELECT `receipt_id` FROM `_c1_purchase_map` WHERE `purchase_id` = `mail_messages`.`purchase_id`) WHERE `purchase_id` IN (SELECT `purchase_id` FROM `_c1_purchase_map`);--> statement-breakpoint
INSERT OR IGNORE INTO `purchases` (`source`, `merchant`, `merchant_key`, `purchased_at`, `total_cents`, `category_id`, `status`, `transaction_id`, `dedupe_hash`, `created_at`)
SELECT 'manual', p.`merchant`, p.`merchant_key`, t.`booking_date`, -t.`amount_cents`, t.`category_id`, 'matched', t.`id`, 'split-tx:' || t.`id`, datetime('now')
FROM `purchases` p JOIN `share_splits` s ON s.`kind` = 'purchase' AND s.`attached_id` = p.`id` JOIN `_c1_purchase_map` m ON m.`purchase_id` = p.`id` JOIN `receipts` r ON r.`id` = m.`receipt_id` JOIN `transactions` t ON t.`id` = r.`transaction_id`
WHERE t.`amount_cents` < 0 AND t.`source` <> 'manual' GROUP BY t.`id`;--> statement-breakpoint
UPDATE `share_splits` SET `attached_id` = (SELECT a.`id` FROM `purchases` a WHERE a.`dedupe_hash` = 'split-tx:' || (SELECT r.`transaction_id` FROM `receipts` r JOIN `_c1_purchase_map` m ON m.`receipt_id` = r.`id` WHERE m.`purchase_id` = `share_splits`.`attached_id`)) WHERE `kind` = 'purchase' AND `attached_id` IN (SELECT `purchase_id` FROM `_c1_purchase_map`);--> statement-breakpoint
UPDATE `share_links` SET `entity_type` = 'receipt', `local_id` = (SELECT `receipt_id` FROM `_c1_purchase_map` WHERE `purchase_id` = `share_links`.`local_id`) WHERE `entity_type` = 'purchase' AND `local_id` IN (SELECT `purchase_id` FROM `_c1_purchase_map`);--> statement-breakpoint
DELETE FROM `purchase_items` WHERE `purchase_id` IN (SELECT `id` FROM `purchases` WHERE `origin` = 'own' AND `source` = 'mail');--> statement-breakpoint
DELETE FROM `purchases` WHERE `origin` = 'own' AND `source` = 'mail';--> statement-breakpoint
UPDATE `alerts` SET `acknowledged_at` = datetime('now') WHERE `acknowledged_at` IS NULL AND `kind` IN ('payment_method_question', 'purchase_pending_stale', 'refund_match_question');--> statement-breakpoint
DELETE FROM `settings` WHERE `key` LIKE 'orderMatch.answer.%';--> statement-breakpoint
DROP TABLE `_c1_purchase_map`;
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx jest --clearCache && npx jest src/data/__tests__/c1ReceiptsMigration.test.ts`
Expected: PASS. If the split re-point assertion fails because the `INSERT OR IGNORE` anchor was not created (the seed's anchor `split-tx:10` already exists — that is the intended `IGNORE`), keep the seed as is. Then `npx jest src/data` (the whole data folder).

- [ ] **Step 5: Commit**

```bash
git add src/data/migrations/0037_c1_receipts_data.sql src/data/__tests__/c1ReceiptsMigration.test.ts
git commit -m "feat(c1): migration 0037 turns own mail purchases into receipts (lines, links, shares, splits, tombstones)"
```

---

## Task 11: Sharing — own mail receipts share as `receipt`

**Files:**
- Modify: `src/sharing/records.ts`, `src/sharing/shareable.ts`, `src/sharing/adapters/purchase.ts`, `src/sharing/adapters/index.ts`, `src/sharing/record.ts` (the `entries.push` ~l.114), `src/sharing/compact.ts` (the two `push` calls), `src/sharing/repo.ts` (`SET_PRIVATE`), `src/sharing/markers.ts` (`TABLE`), `src/data/repos/receipts.ts` (`insertMailReceipt`, `deleteReceipt`)
- Create: `src/sharing/adapters/receipt.ts`
- Test: `src/sharing/__tests__/receiptAdapter.test.ts` (create)

**Interfaces:**
- Consumes: `receipts.private` (T1), `insertMailReceipt`/`deleteReceipt` (T5), `recordLocalChange`.
- Produces:
```ts
// records.ts
export type SharedType = 'list' | 'listItem' | 'wish' | 'purchase' | 'receipt' | 'goal' | 'task' | 'split' | 'settle' | 'member';
export const switchOf: (t: SharedType) => SharedType;   // receipt → 'purchase' (the Purchases switch), listItem → 'list'
export const wireType: (t: SharedType) => SharedType;   // receipt → 'purchase': own mail receipts travel as the records phones already know
// adapters/receipt.ts
export const receiptAdapter: Adapter;  // type 'receipt'; read/isPrivate/snapshot over own mail receipts; apply/remove delegate to the member-purchase writer
// adapters/purchase.ts
export function applyMemberPurchase(db: Db, shareId: string, f: Record<string, unknown>, ctx: AdapterCtx): Promise<{ localId: number; area: ShareArea }>;
```

- [ ] **Step 1: Write the failing test** — `src/sharing/__tests__/receiptAdapter.test.ts`:

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { receipts, shareLinks, shareOutbox } from '@/data/schema';
import { deleteReceipt, insertMailReceipt } from '@/data/repos/receipts';
import { createHouseholdRow, setSharedType } from '../repo';
import { switchOf, wireType } from '../records';
import { assertShareable } from '../shareable';
import { NOW, outbox } from '../testHelpers';

async function shared() {
  const t = makeTestDb();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: 'me', now: NOW });
  await setSharedType(t.db, 'purchase', true);
  return t.db;
}
const order = { merchant: 'bol.com', orderId: 'A-1', purchasedAt: '2026-10-01', totalCents: 4999, paymentMethod: 'ideal', messageRef: 'gmail:abc', rawJson: '{"secret":1}', items: [{ name: 'Book', qty: 1, lineTotalCents: 4999 }] };
const records = async (db: Awaited<ReturnType<typeof shared>>) => (await outbox(db)).map((r) => JSON.parse(r.record) as { entity: { type: string }; field: string });

test('a receipt shares under the Purchases switch, on the wire as a purchase', () => {
  expect(switchOf('receipt')).toBe('purchase');
  expect(wireType('receipt')).toBe('purchase');
  expect(wireType('wish')).toBe('wish');
  expect(() => assertShareable('receipt', { orderId: 'x' })).toThrow();
});

test('an own mail receipt is recorded for sharing: the allowlist only, no order id, mail reference, raw text or method', async () => {
  const db = await shared();
  await insertMailReceipt(db, order, NOW);
  const rs = await records(db);
  expect(new Set(rs.map((r) => r.field))).toEqual(new Set(['_created', 'merchant', 'purchasedAt', 'totalCents', 'currency', 'categoryKey', 'items']));
  expect(new Set(rs.map((r) => r.entity.type))).toEqual(new Set(['purchase']));
  const sent = JSON.stringify(await outbox(db));
  for (const leak of ['A-1', 'gmail:abc', 'secret', 'ideal', 'orderId', 'messageRef']) expect(sent).not.toContain(leak);
  expect(sent).toContain('bol.com');
  expect((await db.select().from(shareLinks))[0].entityType).toBe('receipt');
});

test('a private receipt sends nothing; deleting a shared one records the delete', async () => {
  const db = await shared();
  const a = (await insertMailReceipt(db, order, NOW))!;
  await db.delete(shareOutbox);
  await deleteReceipt(db, a.id);
  expect((await records(db)).map((r) => r.field)).toEqual(['_deleted']);
  const p = (await insertMailReceipt(db, { ...order, orderId: 'A-2' }, NOW))!;
  await db.update(receipts).set({ private: 1 }).where(eq(receipts.id, p.id));
  await db.delete(shareOutbox);
  await deleteReceipt(db, p.id);
  expect(await outbox(db)).toHaveLength(0);
});
```
(Add the store receipts check: a `lidl` receipt is never recorded — `receiptAdapter.read` returns null for `source <> 'mail'` — in the same file with `insertReceipt(db, { source: 'lidl', … })` and `recordLocalChange(db, 'receipt', id, 'created', NOW)` → empty outbox.)

- [ ] **Step 2: Run to verify it fails** — `npx jest src/sharing/__tests__/receiptAdapter.test.ts` → FAIL (`wireType` is not exported; the type `receipt` does not exist).

- [ ] **Step 3: Implement**
- `records.ts`: add `'receipt'` to `SharedType`; `export const switchOf = (t: SharedType): SharedType => (t === 'listItem' ? 'list' : t === 'receipt' ? 'purchase' : t);`; `export const wireType = (t: SharedType): SharedType => (t === 'receipt' ? 'purchase' : t);`
- `shareable.ts`: `const PURCHASE_FIELDS = ['merchant', 'purchasedAt', 'totalCents', 'currency', 'categoryKey', 'items'] as const;` and `purchase: PURCHASE_FIELDS, receipt: PURCHASE_FIELDS,` in `SHAREABLE_FIELDS` (keep the comment).
- `adapters/purchase.ts`: move the body of `purchaseAdapter.apply` into the exported `applyMemberPurchase(db, shareId, f, ctx)` (unchanged code, including `bindLink(db, 'purchase', …)`/`localIdOf(db, 'purchase', …)`), and `apply: (db, shareId, f, ctx) => applyMemberPurchase(db, shareId, f, ctx)`. Nothing else in that adapter changes (a member copy is always a `purchase`-linked `origin = 'member'` row).
- `adapters/receipt.ts`:
```ts
import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, merchantRules, receiptItems, receipts } from '@/data/schema';
import { storeKeyForName } from '@/normalise/merchant';
import type { Adapter } from './index';
import { applyMemberPurchase, purchaseAdapter } from './purchase';

/**
 * Own mail receipts (an order e-mail is a receipt, C1): store, day, amount, category key and item lines only, as purchases were. Never the
 * order id, mail reference, raw JSON, payment method or bank link. They travel as `purchase` records (wireType), so another phone applies
 * them as it always did; a record naming one of these share ids that comes back is dropped by the one-type-per-share-id guard.
 * Store and scanned receipts are not shared (as before).
 */
export const receiptAdapter: Adapter = {
  type: 'receipt',
  async read(db, id) {
    const [r] = await db.select({ merchant: receipts.merchant, purchasedAt: receipts.purchasedAt, totalCents: receipts.totalCents, currency: receipts.currency }).from(receipts).where(and(eq(receipts.id, id), eq(receipts.source, 'mail')));
    if (!r) return null;
    const [rule] = await db.select({ key: categories.key }).from(merchantRules).innerJoin(categories, eq(categories.id, merchantRules.categoryId)).where(eq(merchantRules.merchantKey, storeKeyForName(r.merchant)));
    const items = (await db.select().from(receiptItems).where(eq(receiptItems.receiptId, id)).orderBy(asc(receiptItems.id))).map((i) => ({ name: i.name, qty: i.qty, lineTotalCents: i.lineTotalCents }));
    return { ...r, purchasedAt: r.purchasedAt.slice(0, 10), categoryKey: rule?.key ?? null, items };
  },
  isPrivate: async (db: Db, id) => ((await db.select({ p: receipts.private }).from(receipts).where(eq(receipts.id, id)))[0]?.p ?? 0) === 1,
  apply: (db, shareId, f, ctx) => applyMemberPurchase(db, shareId, f, ctx),
  remove: (db, localId, ctx) => purchaseAdapter.remove(db, localId, ctx),
  async *snapshot(db) {
    for (const r of await db.select({ id: receipts.id }).from(receipts).where(and(eq(receipts.source, 'mail'), eq(receipts.private, 0)))) yield r.id;
  },
};
```
- `adapters/index.ts`: `import { receiptAdapter } from './receipt';` and `registerAdapter(receiptAdapter);` after the purchase one.
- `record.ts`: `import { wireType, … } from './records'`; the entry becomes `entries.push({ type: wireType(type), shareId: shareId ?? (await linkFor(db, type, localId, now)), writes, coalesce: !deleting && !whole });` and the two `assertShareable(type, …)`/`onlyShareable(type, …)` calls stay on the local `type` (the same list).
- `compact.ts`: `push(wireType(a.type), l.shareId, …)` in both field pushes, and in the tombstone loop `push(wireType(l.entityType as SharedType), …)`.
- `repo.ts` `SET_PRIVATE`: `receipt: (db, id, on) => db.update(receipts).set(flag(on)).where(and(eq(receipts.id, id), eq(receipts.source, 'mail'))),` (import `receipts`).
- `markers.ts` `TABLE`: `receipt: 'receipts'`.
- `receipts.ts`: in `insertMailReceipt`, after the insert `await recordLocalChange(db, 'receipt', id, 'created', now);` (import from `@/sharing/record`); in `deleteReceipt`, before the delete for a mail receipt: `await recordLocalChange(db, 'receipt', id, 'deleted', new Date());` (before the row goes, so privacy is still readable).

- [ ] **Step 4: Run to verify it passes**

Run: `npx jest src/sharing src/data/repos/__tests__/mailReceipts.test.ts`
Expected: PASS. `src/sharing/__tests__/purchaseAdapter.test.ts` seeds sharing with `insertPurchase` for an own mail purchase: change those cases to `insertMailReceipt` (the receiving-side test of `purchaseAdapter.apply` stays as it is). `npx tsc --noEmit` — fix any `Record<SharedType, …>` literal that now misses `receipt` (the compiler lists them).

- [ ] **Step 5: Commit**

```bash
git add src/sharing src/data/repos/receipts.ts
git commit -m "feat(c1): own mail receipts share as receipts (wire type purchase): same allowlist, same switch, Private switch on receipts"
```

---

## Task 12: UI — the receipt detail shows an order mail's state, plan and undo

**Needs T2.** **Files:**
- Modify: `src/data/repos/receipts.ts` (`ReceiptDetail`, `getReceipt`), `src/screens/ReceiptDetail.tsx` (after the source label ~l.132), `src/components/PurchasePlan.tsx`, `src/hooks/useReceiptWrites.ts`, `src/data/demo/fixture.ts` + `seed.ts` (two demo receipts), `tools/design-sync/tests/routes.json` (statuses)
- Test: `src/screens/__tests__/ReceiptDetail.test.tsx` (add), `src/data/repos/__tests__/receiptDetailPlan.test.ts` (create)

**Interfaces:**
- Consumes: `undoPayLater` (T7), the prototype frames `receipt-detail-mail`, `receipt-detail-paylater` (T2), string ids `not-linked-to-a-payment-yet`, `the-bank-payment-has-not-appeared-yet-it-links-by-itself-when-it-does`, `not-pay-later`, `marked-as-not-pay-later`.
- Produces:
```ts
// receipts.ts
export interface PayLaterPlan { provider: string; amountCents: number; parts: number; perPartCents: number; nextDue: string | null }
// ReceiptDetail gains:
orderId: string | null; paymentMethod: string | null; refundedAt: string | null; payLater: PayLaterPlan | null;
// useReceiptWrites.ts
export const useUndoPayLater: () => UseMutationResult<void, Error, number>;   // receipt id
```
`PurchasePlan` props gain optional `parts?: number` semantics: with `installments === 1` its first row reads `t('pay-later', lang)`.

- [ ] **Step 1: Write the failing tests.**

`src/data/repos/__tests__/receiptDetailPlan.test.ts`:
```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { upsertAccount } from '../import';
import { insertMailReceipt, getReceipt } from '../receipts';
import { applyMailPurchase } from '@/integrations/liabilities/bnplCommon';

const now = new Date('2026-09-13T12:00:00+02:00');
test('a mail receipt reports its order number, and its pay-later plan when it has one', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const id = (await insertMailReceipt(db, { merchant: 'bol.com', orderId: '1027', purchasedAt: '2026-09-11', totalCents: 10300, paymentMethod: 'klarna', messageRef: 'm', rawJson: '{}', items: [] }, now))!.id;
  expect(await getReceipt(db, id)).toMatchObject({ orderId: '1027', payLater: null, refundedAt: null, transactionId: null });
  await applyMailPurchase(db, { id: 'klarna', displayName: 'Klarna' }, id, { kind: 'purchase', merchant: 'bol.com', order_id: '1027', purchased_at: '2026-09-11', total_cents: 10300, currency: 'EUR', payment_method: 'klarna', items: [], bnpl: { plan: 'pay_in_3', instalments: [] }, subscription: null, refund_of_order_id: null, confidence: 1 }, now);
  expect((await getReceipt(db, id))!.payLater).toEqual({ provider: 'klarna', amountCents: 10300, parts: 3, perPartCents: 3433, nextDue: '2026-10-11' });
});
```
(`nextDue` is the first schedule day on or after the day `getReceipt` is asked at; it reads the clock via `getClock()()` — in the test set `jest.useFakeTimers().setSystemTime(now)` or pass: make `getReceipt(db, id, today = amsterdamDay(getClock()()))` an optional third argument and call `getReceipt(db, id, '2026-09-12')` in the test to pin it: schedule dates are 2026-09-11, 2026-10-11, 2026-11-10 so the next on or after 09-12 is 10-11.)

Add to `ReceiptDetail.test.tsx` (it already builds `receipt()` overrides and mocks `useReceipt`; add `orderId, paymentMethod, refundedAt, payLater` to its default `receipt()` return as `null`s):
```ts
const mockUndo = jest.fn(async (_id: number) => undefined);
// extend the existing jest.mock('@/hooks/useReceiptWrites', …) factory with:  useUndoPayLater: () => ({ mutateAsync: mockUndo })

test('an order mail that is not linked says so, quietly', () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ source: 'mail', merchant: 'bol.com', transactionId: null }) });
  mockUseTransaction.mockReturnValue({ data: undefined });
  const { getByText, queryByText } = render(<ReceiptDetail id="3" />);
  expect(getByText('Not linked to a payment yet')).toBeTruthy();
  expect(getByText('The bank payment has not appeared yet. It links by itself when it does.')).toBeTruthy();
  expect(queryByText('Not pay later')).toBeNull();
});

test('a pay-later order shows its plan and "Not pay later" takes the debt away', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ id: 4, source: 'mail', merchant: 'bol.com', transactionId: 12, totalCents: 10300, orderId: '1027 4431 88', payLater: { provider: 'klarna', amountCents: 10300, parts: 3, perPartCents: 3433, nextDue: '2026-10-05' } }) });
  mockUseTransaction.mockReturnValue({ data: undefined });
  const { getByText, queryByText } = render(<ReceiptDetail id="4" />);
  expect(getByText('3 × € 34,33')).toBeTruthy();
  expect(getByText('1027 4431 88')).toBeTruthy();
  expect(queryByText('Not linked to a payment yet')).toBeNull();
  await act(async () => { fireEvent.press(getByText('Not pay later')); });
  expect(mockUndo).toHaveBeenCalledWith(4);
});
```
(If the file's `renderScreen()` helper is the way screens are rendered there, use it with the new override instead of `render` directly; keep the same `useTransaction` mock.)

- [ ] **Step 2: Run to verify they fail** — `npx jest src/data/repos/__tests__/receiptDetailPlan.test.ts src/screens/__tests__/ReceiptDetail.test.tsx` → FAIL (no `orderId`/`payLater`; the note text is not rendered).

- [ ] **Step 3: Implement**
1. `receipts.ts`: extend the interface and `getReceipt(db, id, today = amsterdamDay(getClock()()))`: select `orderId, paymentMethod, refundedAt` too; then
```ts
  const [lp] = await db.select({ p: liabilityPurchases, provider: liabilities.provider }).from(liabilityPurchases).innerJoin(liabilities, eq(liabilities.id, liabilityPurchases.liabilityId)).where(eq(liabilityPurchases.receiptId, id)).limit(1);
  const due = lp ? ((lp.p.scheduleJson ? (JSON.parse(lp.p.scheduleJson) as { due: string }[]) : []).map((i) => i.due).find((d) => d >= today) ?? lp.p.firstDue) : null;
  const payLater = lp ? { provider: lp.provider, amountCents: lp.p.amountCents, parts: lp.p.instalments, perPartCents: Math.round(lp.p.amountCents / lp.p.instalments), nextDue: due } : null;
```
(import `liabilities, liabilityPurchases`, `amsterdamDay` from `@/lib/dates`.)
2. `PurchasePlan.tsx`: first row label `installments === 1 ? t('pay-later', lang) : t('pay-in-3-parts', lang)` (check both ids exist: `grep -c '"pay-later"' i18n/en.json`).
3. `ReceiptDetail.tsx`, right after the `receiptSourceLabel` line and before the `noted && tx` block:
```tsx
        {receipt.source === 'mail' && receipt.transactionId == null && !receipt.payLater && !receipt.refundedAt && (
          <>
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('not-linked-to-a-payment-yet', lang)}</Txt>
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('the-bank-payment-has-not-appeared-yet-it-links-by-itself-when-it-does', lang)}</Txt>
          </>
        )}
        {receipt.payLater && (
          <PurchasePlan installments={receipt.payLater.parts} perInstallmentCents={receipt.payLater.perPartCents}
            nextDateLabel={receipt.payLater.nextDue ? formatDay(receipt.payLater.nextDue, lang) : '—'} orderNumber={receipt.orderId ?? '—'} />
        )}
```
and, just above the existing Delete button, for `receipt.payLater`: a text button `t('not-pay-later', lang)` → `await undoPayLater.mutateAsync(receipt.id); toast(t('marked-as-not-pay-later', lang));` (`const undoPayLater = useUndoPayLater();`). Add the pay-later chips line under the source label when `receipt.payLater`: `<Chip label={payLaterDue(formatDay(receipt.payLater.nextDue, 'en'), lang)} variant="status" status="tight" sm />` plus the provider name chip (the string helper `payLaterDue` already exists in `@/i18n/compose`).
4. `useReceiptWrites.ts`: `export const useUndoPayLater = () => useReceiptWrite((db, id: number) => undoPayLater(db, id, new Date()));` following that file's existing `useDeleteReceipt` pattern (invalidating the plan and receipt keys: `invalidate(client, 'receiptEdit')` — use the key `useDeleteReceipt` uses).
5. **Demo data**: in `src/data/demo/fixture.ts` remove the `bol.com` placeholder transaction (`ORDER.bolcom11Sep`, dedupe `demo-bol-103`) and its mentions (`src/data/demo/liabilities.ts` route `'/purchases/demo-bol-103'` → `'/receipts/4'`; `alertCopy.ts` link → `'/receipts/4'`); add two receipts to the fixture's receipt list with ids 3 and 4 (`source: 'mail'`, `merchant: 'bol.com'`; id 3: total 6150, two items from the prototype frame, `transactionId: null`; id 4: total 10300, the Sneakers/Socks items, order id `1027 4431 88`, linked to a manual spend transaction dedupe `receipt:4`, plus the Klarna `liabilityPurchases` row `receiptId: 4`, `instalments: 3`). Update the tests that count demo rows (`src/data/repos/__tests__/repos.test.ts` and the demo seed tests) by running them and fixing the counts.
6. `routes.json`: set `receipt-detail-mail` and `receipt-detail-paylater` to `"status": "done"`.

- [ ] **Step 4: Run to verify they pass**

Run: `npx jest src/data src/screens/__tests__/ReceiptDetail.test.tsx src/components src/hooks`
Expected: PASS. `node tools/design-sync/check-drift.mjs` PASS. `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add src tools/design-sync/tests/routes.json
git commit -m "feat(c1): receipt detail shows an order mail's not-linked note, its pay-later plan and Not pay later"
```

---

## Task 13: UI — the pending-purchase variant and the /purchases route are gone

**Needs T2.** **Files:**
- Modify: `src/hooks/useTransactions.ts` (`isPendingPurchase`, `PendingContext`, `mapTxRow`, the klarna text), `src/hooks/useTransaction.ts`, `src/screens/TransactionDetail.tsx`, `src/screens/Transactions.tsx` (~l.115), `src/components/TransactionRow.tsx` (the `kind: 'purchase'` variant), `src/components/TabBar.tsx` (the `'purchases/[id]'` entry), `src/hooks/usePlanWrites.ts` (`useSettlePurchase`, `useDismissPurchase`, `purchaseOf`), `src/data/repos/liabilities.ts` (the `route` of a mail purchase row), `src/hooks/useStoreDetail.ts` (the `'purchase'` href), `app/(tabs)/_layout.tsx` (comment)
- Delete: `app/(tabs)/purchases/[id].tsx`, `src/components/PurchasePlan.tsx` stays (T12 uses it)
- Test: `src/screens/__tests__/noPendingPurchase.test.ts` (create); update the screen and hook tests that assert the pending variant

**Interfaces:**
- Consumes: T12 (receipts show the plan).
- Produces: `TxRowModel.kind` is always `'transaction'` — the union and the field are removed; no `pending`, `mail`, `klarnaPlan`, `klarnaInstalments`, `klarnaPerInstalmentCents`, `klarnaNextDate`, `payLaterText` in the transaction models; the store ledger's `open.kind === 'purchase'` href is `null` (member purchases have no screen), a mail receipt's href is `/receipts/<id>`.

- [ ] **Step 1: Write the failing test** — `src/screens/__tests__/noPendingPurchase.test.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Clarity C1 decision 4: the transaction list holds bank rows only. There is no pending-purchase row, variant or route.
test('no pending-purchase machinery is left in the transaction screens, hooks and routes', () => {
  const files = ['src/hooks/useTransactions.ts', 'src/hooks/useTransaction.ts', 'src/screens/TransactionDetail.tsx', 'src/screens/Transactions.tsx', 'src/components/TransactionRow.tsx'];
  for (const f of files) expect(read(f)).not.toMatch(/isPendingPurchase|PendingContext|klarnaPlan|klarnaInstalments|klarnaPerInstalment|klarnaNextDate|payLaterText|kind === 'purchase'|\/purchases\//);
  expect(fs.existsSync(path.join(ROOT, 'app/(tabs)/purchases/[id].tsx'))).toBe(false);
  expect(read('src/components/TabBar.tsx')).not.toContain('purchases/[id]');
  expect(read('src/hooks/usePlanWrites.ts')).not.toMatch(/useSettlePurchase|useDismissPurchase/);
});
```

- [ ] **Step 2: Run to verify it fails** — `npx jest src/screens/__tests__/noPendingPurchase.test.ts` → FAIL (the identifiers are all still there).

- [ ] **Step 3: Implement.** Work from the failing test: for each file in the list, delete the named identifier and what only it used.
- `useTransactions.ts`: delete `isPendingPurchase`, `PendingContext`, `klarnaPlanText`/`payLaterDue` usage in `mapTxRow`, the `ctx` parameter (every caller passes it — grep `mapTxRow(` and drop the argument; remove the loaders of `suggested` and `klarnaDueDay` that only fed it), and set `kind: 'transaction'`→ remove the `kind` field from `TxRowModel`; `categoryKey` is `raw.categoryKey`.
- `useTransaction.ts` / `TransactionDetail.tsx`: delete the pending branch (the `PurchasePlan` card, "Paid with gift card or cash", "Dismiss this purchase", the pending chips and text) and the `pending, mail, klarna*` fields of `TxDetailModel`; `usePlanWrites.ts` loses `useSettlePurchase`, `useDismissPurchase`, `purchaseOf`; `repos/purchases.ts`'s `settlePurchaseOffBank`/`dismissPurchase` lose their last caller here (Task 26 deletes them).
- `Transactions.tsx`: `router.push(\`/transactions/${tx.id}\`)` only. `TransactionRow.tsx`: delete the `kind: 'purchase'` prop value and the pending/e-mail/pay-later chips it drew. `TabBar.tsx`: drop the `'purchases/[id]': 'transactions'` line. Delete `app/(tabs)/purchases/[id].tsx` (and the empty folder).
- `repos/liabilities.ts` `listLiabilityPurchases`: `route: p.receiptId != null ? \`/receipts/${p.receiptId}\` : null` (replace the `/purchases/${p.transactionId}` expression; the select returns `p.receiptId`).
- `useStoreDetail.ts` `hrefOf`: `case 'purchase': return null;` and drop the `orderRow`/`purchasesByIds` machinery (`DetailInput.orderRow`, the `orders` array, the `purchasesByIds` call in `loadStoreDetail`) — nothing links a store row to a purchase screen any more.
- `tools/design-sync/tests/routes.json` has no `/purchases/` entry any more (T2); `app/(tabs)/_layout.tsx`'s comment mentioning `/purchases/:id` is updated.

- [ ] **Step 4: Run to verify it passes and fix the older tests**

Run: `npx jest src/screens src/hooks src/components`
Expected: PASS. Tests that asserted the pending variant (`Transactions.test.tsx`, `TransactionDetail.test.tsx`, `useTransactions*.test.ts`, `TransactionRow.test.tsx`, `PlanLiabilities.test.tsx` with route `/purchases/…`) lose those assertions or move them to the receipt screen (done in T12). `npx tsc --noEmit`; `node tools/design-sync/check-drift.mjs`.

- [ ] **Step 5: Commit**

```bash
git add -A src app tools
git commit -m "refactor(c1): the transaction list holds bank rows only: pending-purchase row, variant and /purchases route removed"
```

---

## Lane F — contracts merge into fixed costs (decision 6): T14 → T19

T14, T15, T16, T17 do not need the prototype. T18 and T19 wait for **T3**. Shared files: `src/services/alerts/*` and `src/data/repos/planWrite.ts` are this lane's only (the receipts lane never edits them).

---

## Task 14: The fixed-cost contract helpers (pure)

**Files:**
- Create: `src/engine/fixedContract.ts`
- Modify (import path only): `src/services/recurring/classifyRecurring.ts`, `src/services/recurring/recurringQuestions.ts` (`ContractGuess` now comes from `@/engine/fixedContract`)
- Delete in Task 19, not here: `src/engine/contracts.ts` and `src/engine/__tests__/contracts.test.ts` (their cases are in the new test)
- Test: `src/engine/__tests__/fixedContract.test.ts` (create)

**Interfaces:**
- Consumes: `addDays`, `amsterdamYearMonth`, `daysBetween` (`@/lib/dateMath`).
- Produces:
```ts
export const FIXED_TYPES: readonly ['energy', 'health_insurance', 'phone', 'internet', 'insurance', 'rent', 'subscription', 'other'];
export type FixedType = (typeof FIXED_TYPES)[number];
export const isFixedType: (v: unknown) => v is FixedType;
export const CONTRACT_GUESSES: readonly ['energy', 'health_insurance', 'phone', 'internet', 'other_insurance', 'other_contract', 'none'];   // unchanged: the recurring-kind fan-out's answer
export type ContractGuess = (typeof CONTRACT_GUESSES)[number];
export const DEFAULT_NOTICE_DAYS = 30;
export const noticeDeadline: (endDate: string, noticeDays: number) => string;
export const contractAlertDates: (endDate: string, noticeDays: number) => [string, string];
export const healthInsuranceEnd: (now: Date) => string;                       // 31 December
export function switchWindow(type: string | null, now: Date): { from: string; to: string } | null;   // health_insurance only
export function contractStatus(c: { endDate: string | null; noticeDays: number | null }, now: Date): 'monthly' | 'ok' | 'expiring' | 'deadline_passed' | 'ended';
export function suggestContract(c: { label: string; categoryKey: string; guess?: ContractGuess | null; guessIsSure?: boolean }): { type: FixedType | null; provider: string | null };
export function byNextNotice<T extends { endDate: string | null; noticeDays: number | null }>(rows: T[], today: string): T[];
```
`contractStatus`, `noticeDeadline`, `contractAlertDates`, `healthInsuranceEnd` and `switchWindow` keep the behaviour of the old `engine/contracts.ts` (health insurance only gets the switch window; a null notice counts `DEFAULT_NOTICE_DAYS`).

- [ ] **Step 1: Write the failing test** — `src/engine/__tests__/fixedContract.test.ts`:

```ts
import { byNextNotice, contractAlertDates, contractStatus, healthInsuranceEnd, isFixedType, noticeDeadline, suggestContract, switchWindow } from '../fixedContract';

const at = (iso: string) => new Date(`${iso}T12:00:00`);

test('the notice deadline and the two reminders', () => {
  expect(noticeDeadline('2027-03-01', 30)).toBe('2027-01-30');
  expect(contractAlertDates('2027-03-01', 30)).toEqual(['2027-01-16', '2027-01-30']);
});

test('health insurance runs to 31 December and has a switch window; other types have none', () => {
  expect(healthInsuranceEnd(at('2026-09-27'))).toBe('2026-12-31');
  expect(switchWindow('health_insurance', at('2026-09-27'))).toEqual({ from: '2026-11-12', to: '2026-12-31' });
  expect(switchWindow('energy', at('2026-09-27'))).toBeNull();
  expect(switchWindow(null, at('2026-09-27'))).toBeNull();
});

test('status: no end date is monthly; expiring from 60 days before the deadline; ended after the end date; a null notice counts 30 days', () => {
  const now = at('2026-09-27');
  expect(contractStatus({ endDate: null, noticeDays: null }, now)).toBe('monthly');
  expect(contractStatus({ endDate: '2027-12-01', noticeDays: 30 }, now)).toBe('ok');
  expect(contractStatus({ endDate: '2026-11-15', noticeDays: 30 }, now)).toBe('expiring');
  expect(contractStatus({ endDate: '2026-10-10', noticeDays: 30 }, now)).toBe('deadline_passed');
  expect(contractStatus({ endDate: '2026-09-01', noticeDays: 30 }, now)).toBe('ended');
  expect(contractStatus({ endDate: '2026-11-15', noticeDays: null }, now)).toBe(contractStatus({ endDate: '2026-11-15', noticeDays: 30 }, now));
});

test('type and provider are suggested from the merchant, never an end date', () => {
  expect(suggestContract({ label: 'Vattenfall', categoryKey: 'wonen' })).toEqual({ type: 'energy', provider: 'Vattenfall' });
  expect(suggestContract({ label: 'KPN Mobiel', categoryKey: 'abonnementen' })).toEqual({ type: 'phone', provider: 'KPN' });
  expect(suggestContract({ label: 'Zilveren Kruis', categoryKey: 'verzekeringen' })).toEqual({ type: 'health_insurance', provider: 'Zilveren Kruis' });
  expect(suggestContract({ label: 'Ziggo', categoryKey: 'abonnementen' })).toEqual({ type: 'internet', provider: 'Ziggo' });
  expect(suggestContract({ label: 'Huur september', categoryKey: 'wonen' })).toEqual({ type: 'rent', provider: null });
  // Jev's answer at its act band wins over the name; below it the name and the category speak.
  expect(suggestContract({ label: 'Unknown Co', categoryKey: 'overig', guess: 'internet', guessIsSure: true })).toEqual({ type: 'internet', provider: null });
  expect(suggestContract({ label: 'Unknown Co', categoryKey: 'overig', guess: 'internet', guessIsSure: false })).toEqual({ type: null, provider: null });
  expect(suggestContract({ label: 'Univé', categoryKey: 'verzekeringen' })).toEqual({ type: 'insurance', provider: 'Univé' });
  expect(suggestContract({ label: 'Netflix', categoryKey: 'abonnementen' })).toEqual({ type: 'subscription', provider: null });
  expect(suggestContract({ label: 'Gemeente', categoryKey: 'wonen' })).toEqual({ type: null, provider: null });
});

test('fixed types are a closed list', () => {
  expect(isFixedType('energy')).toBe(true);
  expect(isFixedType('energie')).toBe(false); // the old Dutch kind: only the migration maps it
});

test('the "with an end date" order: nearest notice deadline first, ended last', () => {
  const rows = [
    { id: 1, endDate: '2027-06-01', noticeDays: 30 }, { id: 2, endDate: '2026-12-01', noticeDays: 30 },
    { id: 3, endDate: '2026-08-01', noticeDays: 30 }, { id: 4, endDate: '2026-12-01', noticeDays: 90 },
  ];
  expect(byNextNotice(rows, '2026-09-27').map((r) => r.id)).toEqual([4, 2, 1, 3]);
});
```

- [ ] **Step 2: Run to verify it fails** — `npx jest src/engine/__tests__/fixedContract.test.ts` → FAIL (module not found).

- [ ] **Step 3: Write the implementation** — `src/engine/fixedContract.ts`:

```ts
import { addDays, amsterdamYearMonth, daysBetween } from '@/lib/dateMath';

// Clarity C1, decision 6: the optional contract facts of a fixed cost. Pure.
export const FIXED_TYPES = ['energy', 'health_insurance', 'phone', 'internet', 'insurance', 'rent', 'subscription', 'other'] as const;
export type FixedType = (typeof FIXED_TYPES)[number];
export const isFixedType = (v: unknown): v is FixedType => typeof v === 'string' && (FIXED_TYPES as readonly string[]).includes(v);

/** The recurring-kind fan-out's contract answer (kept in a fixed cost's detected_json). */
export const CONTRACT_GUESSES = ['energy', 'health_insurance', 'phone', 'internet', 'other_insurance', 'other_contract', 'none'] as const;
export type ContractGuess = (typeof CONTRACT_GUESSES)[number];

export const DEFAULT_NOTICE_DAYS = 30;
const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The last day notice can be given: the end date minus the notice period. */
export const noticeDeadline = (endDate: string, noticeDays: number): string => addDays(endDate, -noticeDays);
/** The two reminders: 14 days before the notice deadline, and on it. */
export const contractAlertDates = (endDate: string, noticeDays: number): [string, string] => {
  const deadline = noticeDeadline(endDate, noticeDays);
  return [addDays(deadline, -14), deadline];
};
/** Dutch health insurance always runs to 31 December. */
export const healthInsuranceEnd = (now: Date): string => `${amsterdamYearMonth(now)[0]}-12-31`;
/** Health insurance can be switched from 12 November to 31 December; other types have no window. */
export function switchWindow(type: string | null, now: Date): { from: string; to: string } | null {
  return type === 'health_insurance' ? { from: `${amsterdamYearMonth(now)[0]}-11-12`, to: healthInsuranceEnd(now) } : null;
}

/** monthly: no end date; expiring: from 60 days before the notice deadline; deadline_passed after it; ended once the end date is behind us. */
export function contractStatus(c: { endDate: string | null; noticeDays: number | null }, now: Date): 'monthly' | 'ok' | 'expiring' | 'deadline_passed' | 'ended' {
  if (!c.endDate) return 'monthly';
  if (c.endDate < localIso(now)) return 'ended';
  const left = daysBetween(localIso(now), noticeDeadline(c.endDate, c.noticeDays ?? DEFAULT_NOTICE_DAYS));
  return left < 0 ? 'deadline_passed' : left <= 60 ? 'expiring' : 'ok';
}

// Known providers (name as shown, what it is). A plain table: a new provider is one line.
const KNOWN: { re: RegExp; type: FixedType; name: string }[] = [
  { re: /vattenfall/i, type: 'energy', name: 'Vattenfall' }, { re: /\beneco\b/i, type: 'energy', name: 'Eneco' }, { re: /essent/i, type: 'energy', name: 'Essent' },
  { re: /greenchoice/i, type: 'energy', name: 'Greenchoice' }, { re: /\bengie\b/i, type: 'energy', name: 'Engie' }, { re: /oxxio/i, type: 'energy', name: 'Oxxio' },
  { re: /budget\s?energie/i, type: 'energy', name: 'Budget Energie' }, { re: /\bnle\b|nederlandse\s+energie/i, type: 'energy', name: 'NLE' },
  { re: /\bkpn\b/i, type: 'phone', name: 'KPN' }, { re: /odido|t-?mobile/i, type: 'phone', name: 'Odido' }, { re: /vodafone/i, type: 'phone', name: 'Vodafone' },
  { re: /lebara/i, type: 'phone', name: 'Lebara' }, { re: /simyo/i, type: 'phone', name: 'Simyo' }, { re: /\bben\b/i, type: 'phone', name: 'Ben' }, { re: /hollandsnieuwe/i, type: 'phone', name: 'Hollandsnieuwe' },
  { re: /ziggo/i, type: 'internet', name: 'Ziggo' }, { re: /\bdelta\b/i, type: 'internet', name: 'Delta' }, { re: /xs4all/i, type: 'internet', name: 'XS4ALL' }, { re: /youfone/i, type: 'internet', name: 'Youfone' },
  { re: /zilveren\s+kruis/i, type: 'health_insurance', name: 'Zilveren Kruis' }, { re: /\bcz\b/i, type: 'health_insurance', name: 'CZ' }, { re: /\bvgz\b/i, type: 'health_insurance', name: 'VGZ' },
  { re: /menzis/i, type: 'health_insurance', name: 'Menzis' }, { re: /\bditzo\b/i, type: 'health_insurance', name: 'Ditzo' }, { re: /\bohra\b/i, type: 'health_insurance', name: 'OHRA' }, { re: /\bona\b/i, type: 'health_insurance', name: 'ONA' },
  { re: /univ[eé]/i, type: 'insurance', name: 'Univé' }, { re: /\banwb\b/i, type: 'insurance', name: 'ANWB' }, { re: /centraal\s+beheer/i, type: 'insurance', name: 'Centraal Beheer' },
  { re: /nationale[-\s]nederlanden/i, type: 'insurance', name: 'Nationale-Nederlanden' }, { re: /interpolis/i, type: 'insurance', name: 'Interpolis' }, { re: /\basr\b/i, type: 'insurance', name: 'a.s.r.' },
];
const OF_GUESS: Partial<Record<ContractGuess, FixedType>> = { energy: 'energy', health_insurance: 'health_insurance', phone: 'phone', internet: 'internet', other_insurance: 'insurance', other_contract: 'other' };

/**
 * What a detected fixed cost is suggested to be: Jev's answer when it is at its act band, else a known provider's name, else the
 * category (rent in Housing by its name, Insurance, Subscriptions). Only a type and a provider — never an end date.
 */
export function suggestContract(c: { label: string; categoryKey: string; guess?: ContractGuess | null; guessIsSure?: boolean }): { type: FixedType | null; provider: string | null } {
  const known = KNOWN.find((k) => k.re.test(c.label));
  const guessed = c.guessIsSure && c.guess ? OF_GUESS[c.guess] : undefined;
  if (guessed) return { type: guessed, provider: known?.name ?? null };
  if (known) return { type: known.type, provider: known.name };
  if (c.categoryKey === 'wonen' && /\b(huur|rent)\b/i.test(c.label)) return { type: 'rent', provider: null };
  if (c.categoryKey === 'verzekeringen') return { type: 'insurance', provider: null };
  if (c.categoryKey === 'abonnementen') return { type: 'subscription', provider: null };
  return { type: null, provider: null };
}

/** The "with an end date" list: nearest notice deadline first; fixed costs already ended last. */
export function byNextNotice<T extends { endDate: string | null; noticeDays: number | null }>(rows: T[], today: string): T[] {
  const key = (r: T) => (r.endDate! < today ? `1${r.endDate}` : `0${noticeDeadline(r.endDate!, r.noticeDays ?? DEFAULT_NOTICE_DAYS)}`);
  return rows.filter((r) => r.endDate).sort((a, b) => key(a).localeCompare(key(b)));
}
```
Then point the two files that stay at the new module: in `src/services/recurring/classifyRecurring.ts` and `recurringQuestions.ts` change `import type { ContractGuess } from '@/engine/contracts'` to `'@/engine/fixedContract'`. The old `src/engine/contracts.ts` stays until Task 19 (its remaining importers — `context.ts`, `useContracts.ts`, `repos/contracts.ts`, `ContractEdit.tsx` — move or die in T16 and T19).

- [ ] **Step 4: Run to verify it passes** — `npx jest src/engine/__tests__/fixedContract.test.ts` → PASS; `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add src/engine/fixedContract.ts src/engine/__tests__/fixedContract.test.ts
git commit -m "feat(c1): fixed-cost contract helpers: types, notice dates, suggestions from the merchant, end-date order"
```

---

## Task 15: Fixed costs carry the contract facts; detection suggests type and provider; the filter's query

**Files:**
- Modify: `src/data/repos/planWrite.ts` (`CommitmentInput` ~l.228, `saveCommitment`, `deleteCommitment` ~l.131, `upsertCandidates` ~l.82, imports), `src/data/repos/commitments.ts` (`CommitmentDetailRow`, `listCommitmentDetails`, new `listEndingCommitments`), `src/services/sync/steps/repairs.ts`
- Create: `src/services/sync/steps/repairFixedTypes.ts`
- Test: `src/data/repos/__tests__/fixedContract.test.ts` (create)

**Interfaces:**
- Consumes: `suggestContract`, `byNextNotice`, `healthInsuranceEnd`, `DEFAULT_NOTICE_DAYS` (T14); `dropPendingAlerts` (`./alerts`); schema columns (T1).
- Produces:
```ts
// planWrite.ts
export interface CommitmentInput { id?: number; label: string; amountCents: number; cadence: 'monthly' | 'quarterly' | 'yearly'; dueDay: number | null; dueMonth: number | null; categoryId: number;
  type?: FixedType | null; provider?: string | null; startDate?: string | null; endDate?: string | null; noticeDays?: number | null; notes?: string | null }   // omitted = leave as is; null = clear
// commitments.ts — CommitmentDetailRow gains:
type: FixedType | null; startDate: string | null; endDate: string | null; noticeDays: number | null; notes: string | null; amountUnknown: boolean; endSuggested?: true;
export function listEndingCommitments(db: Db, now: Date): Promise<CommitmentDetailRow[]>;   // active fixed costs with an end date (health insurance without one: 31 Dec, `endSuggested: true`), nearest notice first
// repairFixedTypes.ts
export function repairFixedTypes(db: Db): Promise<number>;   // once: suggestions for recorded fixed costs without a type that the owner did not edit
```

- [ ] **Step 1: Write the failing test** — `src/data/repos/__tests__/fixedContract.test.ts`:

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { alerts, categories, commitments } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { categoryIdByKey } from '../categories';
import { listCommitmentDetails, listEndingCommitments } from '../commitments';
import { deleteCommitment, saveCommitment, upsertCandidates } from '../planWrite';
import { repairFixedTypes } from '@/services/sync/steps/repairFixedTypes';
import type { Candidate } from '@/engine/recurring';

const now = new Date('2026-09-27T12:00:00');
async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  return { db, cat: (await categoryIdByKey(db, 'wonen'))! };
}
const base = (cat: number) => ({ label: 'Energie · Eneco', amountCents: 14500, cadence: 'monthly' as const, dueDay: 1, dueMonth: null, categoryId: cat });

test('a fixed cost saves its optional contract facts and reads them back; saving a real amount clears "amount unknown"', async () => {
  const { db, cat } = await setup();
  const id = await saveCommitment(db, { ...base(cat), type: 'energy', provider: 'Eneco', startDate: '2025-03-01', endDate: '2027-03-01', noticeDays: 30, notes: 'Fixed rate' });
  await db.update(commitments).set({ amountUnknown: 1, amountCents: 0 }).where(eq(commitments.id, id));
  expect((await listCommitmentDetails(db))[0]).toMatchObject({ type: 'energy', provider: 'Eneco', startDate: '2025-03-01', endDate: '2027-03-01', noticeDays: 30, notes: 'Fixed rate', amountUnknown: true });
  await saveCommitment(db, { id, ...base(cat) }); // the facts omitted: left as they are
  expect((await listCommitmentDetails(db))[0]).toMatchObject({ type: 'energy', endDate: '2027-03-01', amountCents: 14500, amountUnknown: false });
  await saveCommitment(db, { id, ...base(cat), endDate: null, noticeDays: null }); // null clears
  expect((await listCommitmentDetails(db))[0]).toMatchObject({ endDate: null, noticeDays: null, type: 'energy' });
});

test('a changed end date drops the reminders that have not fired yet; one already shown stays', async () => {
  const { db, cat } = await setup();
  const id = await saveCommitment(db, { ...base(cat), endDate: '2027-03-01', noticeDays: 30 });
  const alert = (key: string, at: string) => ({ kind: 'contract_expiring', severity: 'warn', dedupeKey: key, payloadJson: '{}', createdAt: now.toISOString(), scheduledFor: at });
  await db.insert(alerts).values([alert(`contract_expiring:${id}:2027-01-16`, '2027-01-16T09:00:00'), alert(`contract_expiring:${id}:2026-09-20`, '2026-09-20T09:00:00')]);
  await saveCommitment(db, { id, ...base(cat), endDate: '2027-04-01', noticeDays: 30 });
  expect((await db.select().from(alerts)).map((a) => a.dedupeKey)).toEqual([`contract_expiring:${id}:2026-09-20`]);
});

test('the end-date list: only fixed costs with an end date, nearest notice first; health insurance without one counts to 31 December', async () => {
  const { db, cat } = await setup();
  await saveCommitment(db, { ...base(cat), label: 'Far', endDate: '2027-06-01', noticeDays: 30 });
  await saveCommitment(db, { ...base(cat), label: 'Soon', endDate: '2026-11-15', noticeDays: 30 });
  await saveCommitment(db, { ...base(cat), label: 'None' });
  await saveCommitment(db, { ...base(cat), label: 'CZ', type: 'health_insurance' });
  await saveCommitment(db, { ...base(cat), label: 'Gone', endDate: '2026-08-01', noticeDays: 30 });
  expect((await listEndingCommitments(db, now)).map((r) => [r.label, r.endDate])).toEqual([['Soon', '2026-11-15'], ['CZ', '2026-12-31'], ['Far', '2027-06-01'], ['Gone', '2026-08-01']]);
});

const cand = (o: Partial<Candidate> = {}): Candidate => ({ kind: 'commitment', merchantKey: 'name:VATTENFALL', displayName: 'Vattenfall', cadence: 'monthly', typicalDay: 3, typicalMonth: null, medianAmountCents: 9900, occurrences: 4, lastSeen: '2026-09-03', seen: [], confidence: 0.9, role: 'other', suggestedCategoryId: undefined, ...o } as Candidate);

test('detection records a fixed cost with a suggested type and provider and never an end date', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [cand()], new Set());
  expect((await listCommitmentDetails(db))[0]).toMatchObject({ label: 'Vattenfall', type: 'energy', provider: 'Vattenfall', endDate: null, startDate: null, noticeDays: null });
});

test('deleting a detected fixed cost is remembered and drops its reminders', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [cand()], new Set());
  const [row] = await db.select().from(commitments);
  await db.insert(alerts).values({ kind: 'contract_expiring', severity: 'warn', dedupeKey: `contract_expiring:${row.id}:2999-01-01`, payloadJson: '{}', createdAt: now.toISOString(), scheduledFor: '2999-01-01T09:00:00' });
  await deleteCommitment(db, row.id);
  expect(await db.select().from(commitments)).toHaveLength(0);
  expect(await db.select().from(alerts).where(eq(alerts.kind, 'contract_expiring'))).toHaveLength(0);
  await upsertCandidates(db, [cand()], new Set(['commitment:name:VATTENFALL']));
  expect(await db.select().from(commitments)).toHaveLength(0);
});

test('the one-time repair suggests a type for recorded fixed costs without one, and leaves the owner\'s own', async () => {
  const { db, cat } = await setup();
  await db.insert(commitments).values([
    { label: 'KPN Mobiel', amountCents: 2700, cadence: 'monthly', categoryId: cat, confirmed: 1, active: 1, detectedJson: '{"seen":3}' },
    { label: 'KPN Internet', amountCents: 5000, cadence: 'monthly', categoryId: cat, confirmed: 1, active: 1, detectedJson: '{"seen":3,"edited":true}' },
    { label: 'Vattenfall', amountCents: 9900, cadence: 'monthly', categoryId: cat, confirmed: 1, active: 1, type: 'other' },
  ]);
  expect(await repairFixedTypes(db)).toBe(1);
  expect((await db.select().from(commitments).orderBy(commitments.id)).map((r) => [r.label, r.type, r.provider])).toEqual([['KPN Mobiel', 'phone', 'KPN'], ['KPN Internet', null, null], ['Vattenfall', 'other', null]]);
  expect(await repairFixedTypes(db)).toBe(0); // once
});
```
(If `Candidate` has more required fields, add them with neutral values; read `src/engine/recurring.ts` for the type.)

- [ ] **Step 2: Run to verify it fails** — `npx jest src/data/repos/__tests__/fixedContract.test.ts` → FAIL (`type` etc. not on the input/rows; `listEndingCommitments` and `repairFixedTypes` missing).

- [ ] **Step 3: Implement**
1. `CommitmentInput` + `saveCommitment`:
```ts
export async function saveCommitment(db: Db, input: CommitmentInput): Promise<number> {
  const facts = {
    ...(input.type !== undefined && { type: input.type }), ...(input.provider !== undefined && { provider: input.provider }),
    ...(input.startDate !== undefined && { startDate: input.startDate }), ...(input.endDate !== undefined && { endDate: input.endDate }),
    ...(input.noticeDays !== undefined && { noticeDays: input.noticeDays }), ...(input.notes !== undefined && { notes: input.notes }),
  };
  const values = { label: input.label, amountCents: input.amountCents, cadence: input.cadence, dueDay: input.dueDay, dueMonth: input.dueMonth, categoryId: input.categoryId, confirmed: 1, ...(input.amountCents > 0 && { amountUnknown: 0 }), ...facts };
  let id = input.id;
  if (id != null) {
    await db.update(commitments).set(values).where(eq(commitments.id, id));
    await markEdited(db, id);
    // A moved end date or notice period moves the reminders: the ones not shown yet go; the next evaluation writes the new dates.
    if ('endDate' in facts || 'noticeDays' in facts) await dropPendingAlerts(db, `contract_expiring:${id}:`, getClock()());
  } else id = (await db.insert(commitments).values({ ...values, active: 1 }).returning({ id: commitments.id }))[0].id;
  await ensureBufferGoal(db);
  await syncCommitmentSplit(db, id, getClock()());
  return id;
}
```
2. `deleteCommitment`: remove the `contracts` update line and the `contracts` import; add `await dropPendingAlerts(db, \`contract_expiring:${id}:\`, now);` next to the `commitment_due` drop.
3. `upsertCandidates` (commitment insert): before the loop `const keyOf = new Map((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((r) => [r.id, r.key]));` and in the insert `...suggested` where
```ts
        const jev = c.jev;
        const sure = !!jev && jev.contractConfidence != null && band(RECURRING_TASK, jev.contractConfidence) === 'act';
        const s = suggestContract({ label: c.displayName, categoryKey: keyOf.get(categoryId) ?? '', guess: jev?.contract ?? null, guessIsSure: sure });
```
and `type: s.type, provider: s.provider` added to the inserted values (import `suggestContract` from `@/engine/fixedContract`).
4. `commitments.ts`: `CommitmentDetailRow` fields as in Interfaces; `listCommitmentDetails` selects `type, startDate, endDate, noticeDays, notes, amountUnknown` and maps `amountUnknown: !!r.amountUnknown` (the synthetic shared rows get `type: null, startDate: null, endDate: null, noticeDays: null, notes: null, amountUnknown: false`); new
```ts
/** The "With an end date" filter: active fixed costs that end (a health insurance without a date ends 31 December), nearest notice deadline first. */
export async function listEndingCommitments(db: Db, now: Date): Promise<CommitmentDetailRow[]> {
  const rows = (await listCommitmentDetails(db)).filter((r) => r.id > 0).map((r) => (r.endDate == null && r.type === 'health_insurance' ? { ...r, endDate: healthInsuranceEnd(now), endSuggested: true as const } : r));
  return byNextNotice(rows, amsterdamDay(now));
}
```
(imports `healthInsuranceEnd`, `byNextNotice` from `@/engine/fixedContract`, `amsterdamDay`).
5. `repairFixedTypes.ts`:
```ts
import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, commitments } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { suggestContract } from '@/engine/fixedContract';

export const FIXED_TYPES_MARKER = 'fixed.types.v1';
const edited = (j: string | null) => { try { return !!(JSON.parse(j ?? '{}') as { edited?: boolean }).edited; } catch { return false; } };

/** Clarity C1: fixed costs recorded before types existed get the suggestion their merchant allows — once; an owner's edit or a type already set is left alone. */
export async function repairFixedTypes(db: Db): Promise<number> {
  if ((await getSetting<string>(db, FIXED_TYPES_MARKER)) === 'done') return 0;
  let n = 0;
  const rows = await db.select({ id: commitments.id, label: commitments.label, key: categories.key, j: commitments.detectedJson, provider: commitments.provider })
    .from(commitments).innerJoin(categories, eq(categories.id, commitments.categoryId)).where(and(isNull(commitments.type), eq(commitments.active, 1)));
  for (const r of rows) {
    if (edited(r.j)) continue;
    const s = suggestContract({ label: r.label, categoryKey: r.key });
    if (!s.type) continue;
    await db.update(commitments).set({ type: s.type, ...(r.provider == null && { provider: s.provider }) }).where(eq(commitments.id, r.id));
    n++;
  }
  await setSetting(db, FIXED_TYPES_MARKER, 'done');
  return n;
}
```
and call it from `runRepairs` (`await repairFixedTypes(db).catch((e) => log.warn('fixed types repair failed', String(e).slice(0, 120)));` next to `repairNameNorm`).

- [ ] **Step 4: Run to verify it passes** — `npx jest src/data/repos/__tests__/fixedContract.test.ts src/data/repos src/services/sync` → PASS (adapt any test that spreads a `CommitmentDetailRow` literal: the compiler lists them); `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add src/data/repos src/services/sync src/engine
git commit -m "feat(c1): fixed costs carry type, provider, dates, notice and notes; detection suggests type and provider; end-date list query"
```

---

## Task 16: The notice reminders read fixed costs

**Files:**
- Modify: `src/services/alerts/context.ts` (~l.3, l.96, l.154), `src/services/alerts/rules.ts` (~l.51–55), `src/services/alerts/types.ts` (~l.51), `src/services/alerts/copy.ts` (~l.84), `src/i18n/compose.ts` (`CONTRACT_KIND_ID` ~l.578), `src/test-utils/alertContext.ts`
- Test: `src/services/alerts/__tests__/contractAlerts.test.ts` (create; or extend the existing rules test file — grep `contract_expiring` in `src/services/alerts/__tests__`)

**Interfaces:**
- Consumes: `commitments.endDate/noticeDays/type` (T1); `healthInsuranceEnd`, `DEFAULT_NOTICE_DAYS` (T14).
- Produces: `AlertContext.contracts: { id: number; label: string; endDate: string | null; noticeDays: number; type: string | null }[]` (ids are commitment ids; `kind` is renamed `type`); the alert keeps kind `contract_expiring`, dedupe `contract_expiring:<commitmentId>:<date>`, route `/plan/fixed/<commitmentId>`, payload `{ label, endDate, deadline, kind }` where `kind` carries the type key; `contractEndsOn(type, label, day, lang)` words the title by the type (energy, health_insurance, phone, internet, insurance) or by the label.

- [ ] **Step 1: Write the failing test:**

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { commitments } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { categoryIdByKey } from '@/data/repos/categories';
import { buildAlertContext } from '../context';
import { rules } from '../rules';
import { contractEndsOn } from '@/i18n/compose';

const now = new Date('2026-09-27T12:00:00');

test('a fixed cost with an end date raises the two reminders; none without one; health insurance counts to 31 December', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const cat = (await categoryIdByKey(db, 'wonen'))!;
  const row = (label: string, o: Partial<typeof commitments.$inferInsert>) => ({ label, amountCents: 5000, cadence: 'monthly' as const, categoryId: cat, confirmed: 1, active: 1, ...o });
  await db.insert(commitments).values([
    row('Energie · Eneco', { type: 'energy', endDate: '2027-03-01', noticeDays: 30 }),
    row('Netflix', {}),
    row('CZ', { type: 'health_insurance' }),
    row('Gone', { endDate: '2027-03-01', noticeDays: 30, active: 0 }),
  ]);
  const ctx = await buildAlertContext(db, now, { newTransactionIds: [] });
  expect(ctx.contracts.map((c) => [c.label, c.endDate, c.noticeDays, c.type])).toEqual([['Energie · Eneco', '2027-03-01', 30, 'energy'], ['CZ', '2026-12-31', 30, 'health_insurance']]);
  const drafts = rules.contract_expiring(ctx);
  const eneco = ctx.contracts[0];
  expect(drafts.filter((d) => d.dedupeKey.startsWith(`contract_expiring:${eneco.id}:`)).map((d) => [d.dedupeKey.split(':')[2], d.route])).toEqual([['2027-01-16', `/plan/fixed/${eneco.id}`], ['2027-01-30', `/plan/fixed/${eneco.id}`]]);
});

test('the title names the type, or the cost by its label', () => {
  expect(contractEndsOn('energy', 'Energie · Eneco', '1 Mar', 'en')).toContain('ends on 1 Mar');
  expect(contractEndsOn('other', 'Gym', '1 Mar', 'en')).toContain('Gym');
});
```

- [ ] **Step 2: Run to verify it fails** — `npx jest src/services/alerts` → FAIL (contracts read from the `contracts` table; the fixed cost has no reminders).

- [ ] **Step 3: Implement.** `context.ts`: replace the `contracts` import by `commitments`, and
```ts
  const contractRows = await db.select().from(commitments).where(and(eq(commitments.active, 1), or(isNotNull(commitments.endDate), eq(commitments.type, 'health_insurance'))));
  …
    // A fixed cost with an end date reminds before its notice deadline; health insurance without one runs to 31 December (§15.10).
    contracts: contractRows.map((c) => ({ id: c.id, label: c.label, endDate: c.endDate ?? (c.type === 'health_insurance' ? healthInsuranceEnd(now) : null), noticeDays: c.noticeDays ?? DEFAULT_NOTICE_DAYS, type: c.type })),
```
(import from `@/engine/fixedContract`; `and, or, isNotNull` from drizzle). `types.ts`: `contracts: { id: number; label: string; endDate: string | null; noticeDays: number; type: string | null }[];` `alertContext.ts` test util unchanged (`contracts: []`). `rules.ts`: `route: \`/plan/fixed/${k.id}\``, payload `kind: k.type ?? 'other'`. `compose.ts`: `CONTRACT_KIND_ID = { energy: 'energy-contract', health_insurance: 'health-insurance', phone: 'phone-plan', internet: 'internet-plan', insurance: 'insurance-2', energie: 'energy-contract', zorg: 'health-insurance', telefoon: 'phone-plan', verzekering: 'insurance-2' }` (the Dutch keys stay for alerts already stored). `copy.ts` needs no change (it passes `p.kind`).

- [ ] **Step 4: Run to verify it passes** — `npx jest src/services/alerts src/services/notifications` → PASS; `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add src/services src/i18n src/test-utils
git commit -m "feat(c1): contract notice reminders read fixed costs (end date, notice, type); route to the fixed cost"
```

---

## Task 17: Migration 0038 — each contract's fields move onto its fixed cost

**Files:**
- Modify: `src/data/migrations/0038_c1_fixed_costs_data.sql`
- Test: `src/data/__tests__/c1FixedCostsMigration.test.ts` (create)

**Interfaces:**
- Consumes: `dbAt`, `applyMigration`; the `contracts` table still exists (dropped by 0040).
- Produces: after 0038 every active contract is represented on a commitment (`type`, `provider`, dates, notice, notes); a contract linked to a live commitment lends it its facts (lowest id when two share one); an unlinked or surplus contract becomes a new manual commitment (amount from the latest debit whose display name or key is the provider's, else 0 and `amount_unknown = 1`; monthly; day from that debit); `contract_expiring` alerts get the commitment's id in their dedupe key and route; `contracts.notContract.*` settings are removed.

- [ ] **Step 1: Write the failing test** — `src/data/__tests__/c1FixedCostsMigration.test.ts`:

```ts
import { applyMigration, dbAt } from './migrateTo';

const ID = 38;
function seed() {
  const { raw } = dbAt(ID - 1);
  const x = (s: string) => raw.exec(s);
  x(`insert into accounts (id, provider, name, currency, role, in_budget, created_at) values (1, 'camt', 'x', 'EUR', 'current', 1, 'now')`);
  x(`insert into categories (id, key, name, kind) values (1, 'energie', 'Energie', 'fixed'), (2, 'overig', 'Overig', 'variable'), (3, 'abonnementen', 'Abonnementen', 'fixed'), (4, 'zorgverzekering', 'Zorgverzekering', 'fixed')`);
  x(`insert into commitments (id, label, amount_cents, cadence, due_day, category_id, confirmed, active, provider) values (1, 'Energie · Eneco', 14500, 'monthly', 1, 1, 1, 1, null), (2, 'Zorgverzekering', 14200, 'monthly', 28, 4, 1, 1, 'CZ')`);
  x(`insert into transactions (id, account_id, booking_date, amount_cents, description_raw, merchant_key, display_name, category_id, source, dedupe_hash, created_at) values
    (1, 1, '2026-08-15', -2700, 'd', 'name:ODIDO', 'Odido', 3, 'camt', 'h1', 'now'), (2, 1, '2026-09-15', -2750, 'd', 'name:ODIDO', 'Odido', 3, 'camt', 'h2', 'now')`);
  x(`insert into contracts (id, label, kind, provider, commitment_id, start_date, end_date, notice_days, notes, active) values
    (1, 'Energie · Eneco', 'energie', 'Eneco', 1, '2025-03-01', '2027-03-01', 30, 'Fixed rate', 1),
    (2, 'Energie · Oud', 'energie', 'Oud', 1, null, null, 30, null, 1),
    (3, 'Mobiel · Odido', 'telefoon', 'Odido', null, null, '2027-01-15', 30, null, 1),
    (4, 'Mobiel · Lebara', 'telefoon', 'Lebara', null, null, null, 30, null, 1),
    (5, 'Gone', 'anders', 'Gone', null, null, null, 30, null, 0),
    (6, 'Zorg · CZ', 'zorg', 'CZ', 2, null, null, 30, null, 1)`);
  x(`insert into alerts (kind, dedupe_key, payload_json, severity, created_at, scheduled_for) values
    ('contract_expiring', 'contract_expiring:1:2027-01-16', '{"route":"/plan/contracts","label":"Energie · Eneco"}', 'warn', 'now', '2027-01-16T09:00:00'),
    ('contract_expiring', 'contract_expiring:3:2026-12-30', '{"route":"/plan/contracts"}', 'warn', 'now', '2026-12-30T09:00:00')`);
  x(`insert into settings (key, value, updated_at) values ('contracts.notContract.name:UNIVE', 'true', 'now'), ('payday', '24', 'now')`);
  return raw;
}
const q = (raw: ReturnType<typeof seed>, s: string) => raw.prepare(s).all() as Record<string, any>[];

test('0038 lends a linked contract\'s facts to its fixed cost and turns the rest into fixed costs', () => {
  const raw = seed();
  applyMigration(raw, ID);
  const c = Object.fromEntries(q(raw, `select * from commitments`).map((r) => [r.id, r]));
  // 1: the lowest contract id of the two pointing at it wins
  expect(c[1]).toMatchObject({ type: 'energy', provider: 'Eneco', start_date: '2025-03-01', end_date: '2027-03-01', notice_days: 30, notes: 'Fixed rate', amount_cents: 14500, amount_unknown: 0 });
  // 2: health insurance keeps its own provider, gets the type, no end date invented
  expect(c[2]).toMatchObject({ type: 'health_insurance', provider: 'CZ', end_date: null });
  const all = q(raw, `select * from commitments order by id`);
  const byLabel = Object.fromEntries(all.map((r) => [r.label, r]));
  // the surplus contract 2 becomes its own fixed cost (no debit of "Oud": amount unknown)
  expect(byLabel['Energie · Oud']).toMatchObject({ amount_cents: 0, amount_unknown: 1, type: 'energy', provider: 'Oud', confirmed: 1, active: 1 });
  // Odido: amount and day from its latest debit, category from it
  expect(byLabel['Mobiel · Odido']).toMatchObject({ amount_cents: 2750, due_day: 15, category_id: 3, amount_unknown: 0, type: 'phone', end_date: '2027-01-15', cadence: 'monthly' });
  expect(byLabel['Mobiel · Lebara']).toMatchObject({ amount_cents: 0, amount_unknown: 1, due_day: null, end_date: null });
  // an inactive (deleted) contract is not carried over; the manual flag keeps detection from withdrawing the new rows
  expect(byLabel['Gone']).toBeUndefined();
  expect(JSON.parse(byLabel['Mobiel · Odido'].detected_json)).toEqual({ manual: true });
  expect(all).toHaveLength(5);
});

test('0038 moves the reminders to the fixed cost and clears the "not a contract" memory', () => {
  const raw = seed();
  applyMigration(raw, ID);
  const odido = q(raw, `select id from commitments where label = 'Mobiel · Odido'`)[0].id;
  expect(q(raw, `select dedupe_key k, json_extract(payload_json, '$.route') r from alerts order by id`)).toEqual([
    { k: 'contract_expiring:1:2027-01-16', r: '/plan/fixed/1' }, { k: `contract_expiring:${odido}:2026-12-30`, r: `/plan/fixed/${odido}` },
  ]);
  expect(q(raw, `select key from settings order by key`).map((s) => s.key)).toEqual(['payday']);
  expect(q(raw, `select name from sqlite_master where name like '\\_c1\\_%' escape '\\'`)).toEqual([]);
});
```

- [ ] **Step 2: Run to verify it fails** — `npx jest --clearCache && npx jest src/data/__tests__/c1FixedCostsMigration.test.ts` → FAIL (commitment 1 has no type).

- [ ] **Step 3: Write the migration** — `src/data/migrations/0038_c1_fixed_costs_data.sql`:

```sql
-- Clarity C1, decision 6: contracts merge into fixed costs. Each active contract's facts move onto a fixed cost; the contracts table is dropped by 0040.
CREATE TABLE `_c1_contract_map` (`contract_id` integer PRIMARY KEY NOT NULL, `commitment_id` integer NOT NULL);--> statement-breakpoint
INSERT INTO `_c1_contract_map` (`contract_id`, `commitment_id`) SELECT min(c.`id`), c.`commitment_id` FROM `contracts` c JOIN `commitments` m ON m.`id` = c.`commitment_id` WHERE c.`active` = 1 GROUP BY c.`commitment_id`;--> statement-breakpoint
CREATE TABLE `_c1_debit` AS SELECT c.`id` AS `contract_id`, (SELECT t.`id` FROM `transactions` t WHERE t.`amount_cents` < 0 AND (lower(t.`display_name`) = lower(c.`provider`) OR t.`merchant_key` = 'name:' || upper(c.`provider`)) ORDER BY t.`booking_date` DESC, t.`id` DESC LIMIT 1) AS `tx_id` FROM `contracts` c WHERE c.`active` = 1;--> statement-breakpoint
INSERT INTO `commitments` (`label`, `amount_cents`, `cadence`, `due_day`, `category_id`, `confirmed`, `active`, `detected_json`, `provider`, `type`, `start_date`, `end_date`, `notice_days`, `notes`, `amount_unknown`)
SELECT c.`label`, COALESCE(-t.`amount_cents`, 0), 'monthly', CASE WHEN t.`id` IS NULL THEN NULL ELSE CAST(substr(t.`booking_date`, 9, 2) AS integer) END,
  COALESCE(t.`category_id`,
    (SELECT `id` FROM `categories` WHERE `key` = CASE c.`kind` WHEN 'energie' THEN 'energie' WHEN 'zorg' THEN 'zorgverzekering' WHEN 'telefoon' THEN 'telefoon' WHEN 'internet' THEN 'abonnementen' WHEN 'verzekering' THEN 'verzekeringen' ELSE 'overig' END),
    (SELECT `id` FROM `categories` WHERE `key` = 'overig'), (SELECT min(`id`) FROM `categories`)),
  1, 1, json_object('manual', json('true'), 'fromContract', c.`id`), c.`provider`,
  CASE c.`kind` WHEN 'energie' THEN 'energy' WHEN 'zorg' THEN 'health_insurance' WHEN 'telefoon' THEN 'phone' WHEN 'internet' THEN 'internet' WHEN 'verzekering' THEN 'insurance' ELSE 'other' END,
  c.`start_date`, c.`end_date`, c.`notice_days`, c.`notes`, CASE WHEN t.`id` IS NULL THEN 1 ELSE 0 END
FROM `contracts` c LEFT JOIN `_c1_debit` d ON d.`contract_id` = c.`id` LEFT JOIN `transactions` t ON t.`id` = d.`tx_id`
WHERE c.`active` = 1 AND c.`id` NOT IN (SELECT `contract_id` FROM `_c1_contract_map`);--> statement-breakpoint
INSERT INTO `_c1_contract_map` (`contract_id`, `commitment_id`) SELECT json_extract(`detected_json`, '$.fromContract'), `id` FROM `commitments` WHERE json_valid(`detected_json`) AND json_extract(`detected_json`, '$.fromContract') IS NOT NULL;--> statement-breakpoint
UPDATE `commitments` SET `detected_json` = json_object('manual', json('true')) WHERE json_valid(`detected_json`) AND json_extract(`detected_json`, '$.fromContract') IS NOT NULL;--> statement-breakpoint
UPDATE `commitments` SET
  `type` = (SELECT CASE c.`kind` WHEN 'energie' THEN 'energy' WHEN 'zorg' THEN 'health_insurance' WHEN 'telefoon' THEN 'phone' WHEN 'internet' THEN 'internet' WHEN 'verzekering' THEN 'insurance' ELSE 'other' END FROM `contracts` c JOIN `_c1_contract_map` m ON m.`contract_id` = c.`id` WHERE m.`commitment_id` = `commitments`.`id`),
  `provider` = COALESCE(NULLIF(`provider`, ''), (SELECT c.`provider` FROM `contracts` c JOIN `_c1_contract_map` m ON m.`contract_id` = c.`id` WHERE m.`commitment_id` = `commitments`.`id`)),
  `start_date` = (SELECT c.`start_date` FROM `contracts` c JOIN `_c1_contract_map` m ON m.`contract_id` = c.`id` WHERE m.`commitment_id` = `commitments`.`id`),
  `end_date` = (SELECT c.`end_date` FROM `contracts` c JOIN `_c1_contract_map` m ON m.`contract_id` = c.`id` WHERE m.`commitment_id` = `commitments`.`id`),
  `notice_days` = (SELECT c.`notice_days` FROM `contracts` c JOIN `_c1_contract_map` m ON m.`contract_id` = c.`id` WHERE m.`commitment_id` = `commitments`.`id`),
  `notes` = (SELECT c.`notes` FROM `contracts` c JOIN `_c1_contract_map` m ON m.`contract_id` = c.`id` WHERE m.`commitment_id` = `commitments`.`id`)
WHERE `id` IN (SELECT `commitment_id` FROM `_c1_contract_map`);--> statement-breakpoint
UPDATE `alerts` SET
  `payload_json` = json_set(`payload_json`, '$.route', '/plan/fixed/' || (SELECT `commitment_id` FROM `_c1_contract_map` WHERE `contract_id` = CAST(substr(`dedupe_key`, 19, instr(substr(`dedupe_key`, 19), ':') - 1) AS integer))),
  `dedupe_key` = 'contract_expiring:' || (SELECT `commitment_id` FROM `_c1_contract_map` WHERE `contract_id` = CAST(substr(`dedupe_key`, 19, instr(substr(`dedupe_key`, 19), ':') - 1) AS integer)) || substr(substr(`dedupe_key`, 19), instr(substr(`dedupe_key`, 19), ':'))
WHERE `kind` = 'contract_expiring' AND `dedupe_key` LIKE 'contract_expiring:%:%' AND EXISTS (SELECT 1 FROM `_c1_contract_map` WHERE `contract_id` = CAST(substr(`dedupe_key`, 19, instr(substr(`dedupe_key`, 19), ':') - 1) AS integer));--> statement-breakpoint
DELETE FROM `settings` WHERE `key` LIKE 'contracts.notContract.%';--> statement-breakpoint
DROP TABLE `_c1_debit`;--> statement-breakpoint
DROP TABLE `_c1_contract_map`;
```
(The id-in-key arithmetic: `'contract_expiring:'` is 18 characters, so the id starts at character 19.)

- [ ] **Step 4: Run to verify it passes** — `npx jest --clearCache && npx jest src/data/__tests__/c1FixedCostsMigration.test.ts src/data` → PASS.

- [ ] **Step 5: Commit**

```bash
git add src/data/migrations/0038_c1_fixed_costs_data.sql src/data/__tests__/c1FixedCostsMigration.test.ts
git commit -m "feat(c1): migration 0038 moves each contract's facts onto its fixed cost and the reminders with it"
```

---

## Task 18: UI — the fixed-cost sheet and detail carry the contract section

**Needs T3.** **Files:**
- Create: `src/components/ContractFields.tsx` (the sheet's group), `src/lib/__tests__/parseDay.test.ts` additions
- Modify: `src/lib/parseDay.ts` (move `parseEndDate`, `endDateText` here from `ContractEdit.tsx`), `src/components/sheets/CandidateEdit.tsx`, `src/hooks/useFixedDetail.ts`, `src/screens/PlanFixedDetail.tsx` (the Contract section ~l.168–178), `src/hooks/usePlanWrites.ts` (`useSaveCommitment` type — follows `CommitmentInput`; plus `afterAlertInputChange` after a save), `src/data/demo/fixture.ts` + `seed.ts` (the demo's contracts become commitment fields), `src/i18n/compose.ts` (new sentence helpers)
- Test: `src/components/sheets/__tests__/candidateContract.test.tsx` (create), `src/hooks/__tests__/fixedDetailContract.test.ts` (create)

**Interfaces:**
- Consumes: T15 (`CommitmentInput` facts, `CommitmentDetailRow`), T14 (`FIXED_TYPES`, `contractAlertDates`, `contractStatus`, `noticeDeadline`, `healthInsuranceEnd`, `DEFAULT_NOTICE_DAYS`), prototype ids from T3.
- Produces:
```ts
// parseDay.ts
export function parseEndDate(text: string): string | null;   // moved unchanged from ContractEdit.tsx
export const endDateText: (iso: string | null) => string;
// useFixedDetail.ts — FixedDetailModel.contract becomes:
contract: { type: FixedType | null; typeLabel: string | null; provider: string | null; startDate: string | null; endDate: string | null; noticeBy: string | null; noticeDays: number | null; notes: string | null; status: 'monthly' | 'ok' | 'expiring' | 'deadline_passed' | 'ended' } | null;   // null when the fixed cost has none of these facts
// FixedDetailModel.candidate gains: type, provider, startDate, endDate, noticeDays, notes (the sheet's props)
// ContractFields props: { value: ContractValue; onChange: (v: ContractValue) => void; error: string | null }  with  ContractValue = { type: FixedType | null; provider: string; start: string; end: string; notice: string; notes: string }
```

- [ ] **Step 1: Write the failing tests.**

`src/hooks/__tests__/fixedDetailContract.test.ts`:
```ts
import { buildFixedDetail } from '../useFixedDetail';
import type { CommitmentDetail } from '../useFixed';

const NOW = new Date('2026-09-27T12:00:00+02:00');
const row = (o: Partial<CommitmentDetail> = {}): CommitmentDetail => ({
  id: 1, label: 'Energie · Eneco', amountCents: 14500, cadence: 'monthly', dueDay: 1, categoryKey: 'energie', categoryLabel: 'Energie', confirmed: true, detectedSeen: null, lastSeenIso: null,
  showInFixed: true, provider: null, type: null, startDate: null, endDate: null, noticeDays: null, notes: null, amountUnknown: false, ...o,
});
const detail = (o: Partial<CommitmentDetail>) => buildFixedDetail({ now: NOW, lang: 'en', demo: false, series: [], paidThisCycle: null, commitments: [row(o)] }, 1)!;

test('a fixed cost with contract facts shows them, with the notice deadline', () => {
  const d = detail({ type: 'energy', provider: 'Eneco', startDate: '2025-03-01', endDate: '2027-03-01', noticeDays: 30, notes: 'Fixed rate' });
  expect(d.contract).toEqual({ type: 'energy', typeLabel: 'Energy', provider: 'Eneco', startDate: '2025-03-01', endDate: '2027-03-01', noticeBy: '2027-01-30', noticeDays: 30, notes: 'Fixed rate', status: 'ok' });
});

test('a fixed cost with none of the facts has no contract section content', () => {
  expect(detail({}).contract).toBeNull();
});

test('health insurance without an end date shows the 31 December suggestion, with a 30-day default notice', () => {
  expect(detail({ type: 'health_insurance' }).contract).toMatchObject({ endDate: '2026-12-31', noticeBy: '2026-12-01', status: 'ok' });
});

test('the sheet gets the facts to edit', () => {
  expect(detail({ type: 'phone', provider: 'KPN', endDate: '2027-01-15', noticeDays: 30 }).candidate).toMatchObject({ type: 'phone', provider: 'KPN', endDate: '2027-01-15', noticeDays: 30, startDate: null, notes: null });
});
```
`src/components/sheets/__tests__/candidateContract.test.tsx` (the harness is `contractEdit.test.tsx`'s: `renderSheet`, `withQueryClient`, `withSafeArea`, `Sheet`):
```tsx
import type { ReactNode } from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { CandidateEdit } from '../CandidateEdit';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockSave = jest.fn(async (_v: unknown) => 7);
const mockDelete = jest.fn(async (_v: unknown) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({
  useSaveCommitment: () => ({ mutateAsync: mockSave }),
  useDeleteCommitment: () => ({ mutateAsync: mockDelete }),
}));

const renderSheet = (node: ReactNode) => render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)));
const edit = <CandidateEdit id={7} name="Energie · Eneco" amountCents={14500} cadence="monthly" day={1} categoryKey="energie" categoryLabel="Energie" categoryId={3} />;

beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'candidate' }, dialog: null, toast: null });
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('the optional contract section saves type, provider, dates, notice and notes with the fixed cost', async () => {
  const { getByText, getByTestId } = await renderSheet(edit);
  await fireEvent.press(getByText('Energy'));
  await fireEvent.changeText(getByTestId('contract-provider'), 'Eneco');
  await fireEvent.changeText(getByTestId('contract-start'), '1-3-2025');
  await fireEvent.changeText(getByTestId('contract-end'), '1-3-2027');
  await fireEvent.changeText(getByTestId('contract-notice'), '30');
  await fireEvent.changeText(getByTestId('contract-notes'), 'Fixed rate');
  expect(getByText('Alert 14 days before the notice deadline (30 Jan) and on the day itself.')).toBeTruthy();
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 7, type: 'energy', provider: 'Eneco', startDate: '2025-03-01', endDate: '2027-03-01', noticeDays: 30, notes: 'Fixed rate' }));
});

test('an empty contract section saves null facts', async () => {
  const { getByText } = await renderSheet(edit);
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 7, type: null, provider: null, startDate: null, endDate: null, noticeDays: null, notes: null }));
});

test('a date it cannot read is refused and nothing is stored', async () => {
  const { getByText, getByTestId } = await renderSheet(edit);
  await fireEvent.changeText(getByTestId('contract-end'), '31-2-2027');
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(getByText('Enter a date like 1-3-2027.')).toBeTruthy();
  expect(mockSave).not.toHaveBeenCalled();
});

test('Delete asks first and stores nothing', async () => {
  const { getByText } = await renderSheet(edit);
  await act(async () => { fireEvent.press(getByText('Delete')); });
  expect(useOverlay.getState().dialog?.id).toBe('delete-fixed');
  expect(mockDelete).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run to verify they fail** — `npx jest src/hooks/__tests__/fixedDetailContract.test.ts src/components/sheets/__tests__/candidateContract.test.tsx` → FAIL.

- [ ] **Step 3: Implement.**
1. Move `parseEndDate` + `endDateText` (with `MONTH_PREFIX`) from `ContractEdit.tsx` into `src/lib/parseDay.ts` (exported), move their test cases from `contractEdit.test.tsx` into `src/lib/__tests__/parseDay.test.ts` unchanged.
2. `ContractFields.tsx`: a controlled group (type chips from `FIXED_TYPES` with `t(TYPE_LABEL_ID[type], lang)` where `TYPE_LABEL_ID = { energy: 'energy', health_insurance: 'health-insurance', phone: 'phone', internet: 'internet', insurance: 'insurance', rent: 'rent', subscription: 'subscription', other: 'other' }`, a type chip pressed again clears it; `TextField`s with `testID` `contract-provider`, `contract-start`, `contract-end`, `contract-notice` (numeric), `contract-notes`; the reminder sentence `contractReminderLine(formatDay(deadline, lang), lang)` (existing helper) when `parseEndDate(end)` is set; labels `t('provider')`, `t('start-date')`, `t('end-date')`, `t('notice-period-days')`, `t('notes')`; header `t('contract-details-optional')`). `data-component` name `ContractSection` → `// prototype: ContractSection` comment, per AGENTS.
3. `CandidateEdit.tsx`: new optional props `type, provider, startDate, endDate, noticeDays, notes` (from `FixedDetailModel.candidate`), state `contract: ContractValue`, render `<ContractFields …/>` after the category field, and in `onSave`:
```ts
    const endIso = contract.end.trim() ? parseEndDate(contract.end) : null;
    if (contract.end.trim() && !endIso) return setContractError(t('enter-a-date-like-1-3-2027', lang));
    const startIso = contract.start.trim() ? parseEndDate(contract.start) : null;
    if (contract.start.trim() && !startIso) return setContractError(t('enter-a-date-like-1-3-2027', lang));
    …saveMut.mutateAsync({ …existing, type: contract.type, provider: contract.provider.trim() || null, startDate: startIso, endDate: endIso, noticeDays: contract.notice.trim() ? parseWholeNumber(contract.notice) ?? null : null, notes: contract.notes.trim() || null })
```
The sheet's "pick category" re-open keeps the typed contract values in `current`. In `usePlanWrites.ts` `useSaveCommitment` runs `afterAlertInputChange(db)` after the save when a date or notice was passed (so the new reminders are written and scheduled), keeping the query key `'planAlerts'`.
4. `useFixedDetail.ts`: replace `FixedDetailContract` and the demo-only `FIXED_DETAIL_CONTRACT` lookup by the facts of the real row:
```ts
  const endDate = c.endDate ?? (c.type === 'health_insurance' ? healthInsuranceEnd(i.now) : null);
  const hasFacts = !!(c.type || c.startDate || c.endDate || c.notes);
  const contract = hasFacts ? { type: c.type, typeLabel: c.type ? t(TYPE_LABEL_ID[c.type], i.lang) : null, provider: c.provider, startDate: c.startDate, endDate, noticeBy: endDate ? noticeDeadline(endDate, c.noticeDays ?? DEFAULT_NOTICE_DAYS) : null, noticeDays: c.noticeDays, notes: c.notes, status: contractStatus({ endDate, noticeDays: c.noticeDays }, i.now) } : null;
```
(move `TYPE_LABEL_ID` into `src/engine/fixedContract.ts`'s sibling `src/i18n/fixedTypes.ts` exporting `typeLabelId(type: FixedType): string` and import it in both places; delete `FIXED_DETAIL_CONTRACT` from `src/data/demo/fixedDetail.ts`.) Add the six facts to `candidate`.
5. `PlanFixedDetail.tsx`: the section becomes
```tsx
        <SectionHeader title={t('contract', lang)} />
        {model.contract ? (
          <Card padded={false} style={{ paddingVertical: 12, paddingHorizontal: 16 }}>
            {model.contract.typeLabel && <KvRow k={t('type', lang)} v={<Txt style="meta" color={color['ink-2']}>{model.contract.typeLabel}</Txt>} />}
            {model.contract.provider && <KvRow k={t('provider', lang)} v={<Txt style="meta" color={color['ink-2']}>{model.contract.provider}</Txt>} />}
            {model.contract.startDate && <KvRow k={t('start-date', lang)} v={<Txt style="meta" color={color['ink-2']}>{formatDay(model.contract.startDate, lang)}</Txt>} />}
            <KvRow k={t('end-date', lang)} v={<Txt style="meta" color={color['ink-2']}>{model.contract.endDate ? formatDay(model.contract.endDate, lang) : t('no-end-date', lang)}</Txt>} />
            {model.contract.noticeBy && <KvRow k={t('notice-by', lang)} v={<Chip label={formatDay(model.contract.noticeBy, lang)} variant="status" status={model.contract.status === 'expiring' || model.contract.status === 'deadline_passed' ? 'tight' : 'fine'} sm />} />}
            {model.contract.notes && <KvRow k={t('notes', lang)} v={<Txt style="meta" color={color['ink-2']}>{model.contract.notes}</Txt>} />}
          </Card>
        ) : (
          <List card><ListRow two tile={{ icon: 'file', color: categoryColor('contracten') }} title={t('add-contract-details', lang)} sub={t('type-provider-end-date-notice', lang)} chevron onPress={() => openSheet('candidate', demo ? undefined : { ...model.candidate, id })} /></List>
        )}
```
(ids `type`, `provider`, `notes`, `notice-by`, `start-date`, `end-date`, `no-end-date`, `add-contract-details`, `type-provider-end-date-notice` come from T3's regeneration; confirm with `grep`.) The row for an amount-unknown fixed cost (`c.amountUnknown`) in `useFixed.ts`'s row status reads `t('amount-unknown-edit', lang)` and its press opens the sheet (T19).
6. Demo: the demo's five contracts (Eneco, CZ, Odido, Ziggo, ANWB) become `type/provider/endDate/noticeDays/notes` fields on the matching demo commitments in `fixture.ts` (read `src/data/demo/seed.ts`'s `contracts` list for the values), and the demo `contracts` table rows are removed from the seed list (`seed.ts` ~l.14 names the tables: drop `'contracts'` from it in T27 together with the table).

- [ ] **Step 4: Run to verify they pass** — `npx jest src/components src/hooks src/screens/__tests__/PlanFixedDetail.test.tsx src/lib` → PASS; fix the older assertions that expected the demo Contract row text. `node tools/design-sync/check-drift.mjs`; `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add -A src tools
git commit -m "feat(c1): the fixed-cost sheet and detail carry the optional contract section (type, provider, dates, notice, notes)"
```

---

## Task 19: UI — the "With an end date" filter; the Contracts screens, sheet, hub row and tools go

**Needs T3.** **Files:**
- Modify: `src/screens/PlanFixed.tsx`, `src/hooks/useFixed.ts`, `src/hooks/usePlan.ts` (hub row ~l.59–83, the `contracts` input), `src/navigation/features.ts` (~l.41), `src/hooks/queryKeys.ts` (`contracts` entry ~l.54), `src/components/sheets/index.ts` (the `contract` sheet entry ~l.25 area), `src/state/overlay.ts` (`SheetId` if it lists `'contract'`), `src/hooks/usePlanWrites.ts` (`useSaveContract`, `useDeleteContract`, `useDismissContractSuggestion`), `src/state/overlay.ts` (`DialogId` `'delete-contract'`), `src/integrations/llm/tools/read.ts` (`get_contracts` ~l.209), `src/integrations/llm/chat.ts` (~l.113), `src/services/reset.ts` (~l.75), `src/data/repos/planWrite.ts` (the leftover `contracts` import), `src/services/recurring/*` and anything still importing `@/engine/contracts`, `app/(tabs)/plan/fixed.tsx`, `tools/design-sync/tests/routes.json`
- Delete: `app/(tabs)/plan/contracts.tsx`, `src/screens/PlanContracts.tsx`, `src/components/sheets/ContractEdit.tsx`, `src/hooks/useContracts.ts`, `src/data/repos/contracts.ts`, `src/engine/contracts.ts`, `src/components/StoreSuggestion.tsx`'s contract mention if any (grep), and their tests (`PlanContracts.test.tsx`, `contractEdit.test.tsx`, `contracts.test.ts` in repos, hooks and engine)
- Test: `src/screens/__tests__/PlanFixed.test.tsx` (extend), `src/hooks/__tests__/fixedFilter.test.ts` (create), `src/screens/__tests__/noContracts.test.ts` (create)

**Interfaces:**
- Consumes: `listEndingCommitments` (T15), `FixedDetailContract` model (T18), prototype frames `plan-fixed-ending` (route `/plan/fixed?filter=ending`).
- Produces: `useFixed(filter?: 'all' | 'ending')` → `FixedModel` with `filter: 'all' | 'ending'`, `ending: FixedRow[]` (rows of the end-date list: label, `chip` ("ends 1 Mar", tone tight when expiring), second line `€ 145 per month · Notice by 30 Jan` / `amount unknown · Edit` / `switch 12 Nov – 31 Dec`), and `FixedRow.amountUnknown: boolean`; the chat tool `get_contracts` is replaced by `get_fixed_with_end_date`; no `/plan/contracts` route, no `contract` sheet, no `contracts` hub row, no `contracts` navigation entry.

- [ ] **Step 1: Write the failing tests.**

`src/hooks/__tests__/fixedFilter.test.ts`:
```ts
import { buildFixed, type CommitmentDetail } from '../useFixed';

const NOW = new Date('2026-09-27T12:00:00+02:00');
const row = (o: Partial<CommitmentDetail>): CommitmentDetail => ({
  id: 1, label: 'Energie · Eneco', amountCents: 14500, cadence: 'monthly', dueDay: 1, categoryKey: 'energie', categoryLabel: 'Energie', confirmed: true, detectedSeen: null, lastSeenIso: null,
  showInFixed: true, provider: 'Eneco', type: 'energy', startDate: null, endDate: '2027-03-01', noticeDays: 30, notes: null, amountUnknown: false, ...o,
});
const due = { dueCents: 0, paidCents: 0, next: null };
const input = (ending: CommitmentDetail[]) => ({ now: NOW, lang: 'en' as const, demo: false, payday: 24, commitments: [], due, ending });

test('the end-date list shows each fixed cost with its notice deadline, switch window or unknown amount, in the order it is given', () => {
  const m = buildFixed(input([
    row({ id: 2, label: 'Zorgverzekering', amountCents: 14200, type: 'health_insurance', endDate: '2026-12-31', endSuggested: true, noticeDays: null }),
    row({ id: 3, label: 'Mobiel · Odido', amountCents: 0, amountUnknown: true, type: 'phone', endDate: '2027-01-15' }),
    row({ id: 1 }),
  ]));
  expect(m.ending.map((r) => [r.id, r.cadenceLabel])).toEqual([
    [2, '€142 per month · switch 12 Nov – 31 Dec'], [3, 'amount unknown · Edit'], [1, '€145 per month · Notice by 30 Jan'],
  ]);
  expect(m.ending.map((r) => r.amountUnknown)).toEqual([false, true, false]);
});

test('a notice deadline within 60 days carries the "ends" chip in the tight tone; an ended fixed cost says so', () => {
  const m = buildFixed(input([row({ id: 1, endDate: '2026-11-15' }), row({ id: 2, endDate: '2026-09-01' }), row({ id: 3, endDate: '2027-12-01' })]));
  expect(m.ending[0].status).toEqual({ text: 'ends 15 Nov', tone: 'tight' });
  expect(m.ending[1].cadenceLabel).toBe('€145 per month · ended 1 Sep');
  expect(m.ending[2].status).toEqual({ text: '', tone: 'ink-2' });
});

test('a fixed cost with an unknown amount is also marked in the full list', () => {
  const m = buildFixed({ now: NOW, lang: 'en', demo: false, payday: 24, commitments: [row({ id: 3, label: 'Odido', amountCents: 0, amountUnknown: true, categoryKey: 'abonnementen', categoryLabel: 'Abonnementen' })], due, paidDays: {}, dueDays: { 3: null } });
  expect(m.groups[0].rows[0]).toMatchObject({ amountUnknown: true, status: { text: 'amount unknown · Edit' } });
});
```

`noContracts.test.ts`:
```ts
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(__dirname, '../../..');
const exists = (p: string) => fs.existsSync(path.join(ROOT, p));
test('contracts are fixed costs: no contracts screen, sheet, repo, hub row or route is left', () => {
  for (const p of ['app/(tabs)/plan/contracts.tsx', 'src/screens/PlanContracts.tsx', 'src/components/sheets/ContractEdit.tsx', 'src/hooks/useContracts.ts', 'src/data/repos/contracts.ts', 'src/engine/contracts.ts']) expect(exists(p)).toBe(false);
  const routes = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/design-sync/tests/routes.json'), 'utf8')).screens as Record<string, { route: string }>;
  expect(Object.values(routes).map((r) => r.route)).not.toContain('/plan/contracts');
  expect(fs.readFileSync(path.join(ROOT, 'src/navigation/features.ts'), 'utf8')).not.toContain('/plan/contracts');
  expect(fs.readFileSync(path.join(ROOT, 'src/hooks/usePlan.ts'), 'utf8')).not.toContain('/plan/contracts');
});
```
and in `PlanFixed.test.tsx`: add `useLocalSearchParams: () => ({})` to the `expo-router` mock factory, `amountUnknown: false` to every row of `MODEL` and `ending: []` to `MODEL`, import `type FixedRow` from `@/hooks/useFixed`, and append:
```tsx
const ENDING: FixedRow[] = [
  { id: 5, label: 'Energy · Eneco', amountCents: 14500, day: null, cadenceLabel: '€145 per month · Notice by 30 Jan', amountUnknown: false, status: { text: 'ends 1 Mar', tone: 'tight' } },
  { id: 8, label: 'Mobile · Odido', amountCents: 0, day: null, cadenceLabel: 'amount unknown · Edit', amountUnknown: true, status: { text: '', tone: 'ink-2' } },
];

test('"With an end date" lists the fixed costs that end; "All" brings the groups back', async () => {
  const { getByText, queryByText } = await renderScreen({ ...MODEL, ending: ENDING });
  await fireEvent.press(getByText('With an end date'));
  expect(getByText('Mobile · Odido')).toBeTruthy();
  expect(getByText('€145 per month · Notice by 30 Jan')).toBeTruthy();
  expect(getByText('ends 1 Mar')).toBeTruthy();
  expect(queryByText('Rent')).toBeNull();
  await fireEvent.press(getByText('All'));
  expect(getByText('Rent')).toBeTruthy();
  expect(queryByText('Mobile · Odido')).toBeNull();
});

test('a row whose amount is unknown opens its detail, where Edit is', async () => {
  const { getByText } = await renderScreen({ ...MODEL, ending: ENDING });
  await fireEvent.press(getByText('With an end date'));
  await fireEvent.press(getByText('Mobile · Odido'));
  expect(mockPush).toHaveBeenCalledWith('/plan/fixed/8');
});
```

- [ ] **Step 2: Run to verify they fail** — `npx jest src/screens/__tests__/noContracts.test.ts src/hooks/__tests__/fixedFilter.test.ts src/screens/__tests__/PlanFixed.test.tsx` → FAIL.

- [ ] **Step 3: Implement.**
1. `useFixed.ts`: `FixedInput` gains `ending?: CommitmentDetail[]` (the repo's already-ordered list), `FixedRow` gains `amountUnknown: boolean`, `FixedModel` gains `ending: FixedRow[]`. In `compose.ts` add `export const perMonthNoticeBy = (amount: string | null, day: string, lang?: Lang) => contractLine(amount, `Notice by ${day}`, lang);` (the other composers `contractSwitch`, `contractEnded` and `endsOn` already exist and stay). In `useFixed.ts`:
```ts
function endingRow(c: CommitmentDetail, i: FixedInput): FixedRow {
  const amount = c.amountCents > 0 ? formatCents(c.amountCents, { lang: i.lang, whole: true }) : null;
  const end = c.endDate!; // listEndingCommitments only returns costs that end
  const status = contractStatus({ endDate: end, noticeDays: c.noticeDays }, i.now);
  const day = (iso: string) => formatDay(iso, 'en');
  const window = c.endSuggested ? switchWindow(c.type, i.now) : null;
  const line = c.amountUnknown ? t('amount-unknown-edit', i.lang)
    : window ? contractSwitch(amount, day(window.from), day(window.to), i.lang)
    : status === 'ended' ? contractEnded(amount, day(end), i.lang)
    : perMonthNoticeBy(amount, day(noticeDeadline(end, c.noticeDays ?? DEFAULT_NOTICE_DAYS)), i.lang);
  const expiring = status === 'expiring' || status === 'deadline_passed';
  return { id: c.id, label: trStored(c.label, i.lang), amountCents: c.amountCents, day: null, cadenceLabel: line, amountUnknown: c.amountUnknown, status: { text: expiring ? endsOn(day(end), i.lang) : '', tone: expiring ? 'tight' : 'ink-2' } };
}
```
`buildFixed` returns `ending: (i.ending ?? []).map((c) => endingRow(c, i))` and, in the groups' rows, `amountUnknown: c.amountUnknown` with `status: c.amountUnknown ? { text: t('amount-unknown-edit', i.lang), tone: 'tight' } : commitmentStatus(c, i)`. The loader adds `const ending = await listEndingCommitments(db, now);` and passes it; the query key stays `[qk.fixed, demo, state, lang]` (the screen switches filter client-side, both lists come from one load).
2. `PlanFixed.tsx`: under the summary line render `FilterChips` — two `Chip variant="filter"` (`t('all', lang)`, `t('with-an-end-date', lang)`) bound to a `filter` state initialised from the route param `filter` (`useLocalSearchParams<{ filter?: string }>()`), `pressed` on the active one; with `filter === 'ending'` the sections are replaced by one `List card` of the `ending` rows (each opens `/plan/fixed/<id>`, an unknown-amount row too: its detail has Edit).
3. Delete the files listed (`git rm`), and fix every importer the compiler lists: `usePlan.ts` loses the `contracts` hub row, the `listContracts` call and its `contractEndingRow` (the hub's Fixed costs row value becomes `€ <total> per month, <n> items` as before; the ending notice moves to the filter); `features.ts` loses the `contracts` entry (and its test fixtures); `queryKeys.ts` drops `contracts`; `sheets/index.ts` and `overlay.ts` drop the sheet id `contract` (in `SheetId` and `SHEET_IDS`) and the dialog id `delete-contract`; `usePlanWrites.ts` drops `useSaveContract`, `useDeleteContract`, `useDismissContractSuggestion` and the `contracts` import; `planWrite.ts` drops its last `contracts` reference; `reset.ts` drops `sql\`delete from contracts\`` and the `'contracts.%'` settings key stays (harmless) — no: remove `'contracts.%'` too; `read.ts`: replace `get_contracts` by
```ts
  name: 'get_fixed_with_end_date',
  // the fixed costs that have an end date (a contract), nearest notice deadline first
  run: async (_a, ctx) => envelope(ctx, 0, { fixed_costs: (await listEndingCommitments(ctx.db, ctx.now)).map((c) => ({ label: c.label, type: c.type, provider: c.provider, amount_cents: c.amountCents, end_date: c.endDate, notice_days: c.noticeDays })) }),
```
(keep the tool's description/schema shape from `get_contracts`; `chat.ts` maps `get_fixed_with_end_date: 'fixed-costs'` — use the existing source-label key `contracts` renamed to the fixed-costs key used by neighbouring tools; run the chat tests to see which). `routes.json`: set `plan-fixed-ending` and `plan-fixed-detail-contract` to `"status": "done"`; `app/(tabs)/plan/fixed.tsx` is unchanged (the filter is a query parameter).
4. Navigation text: the side menu / drawer no longer lists Contracts (prototype T3 removed the row; `src/navigation/features.ts` entry removed above).

- [ ] **Step 4: Run to verify they pass** — `npx tsc --noEmit` first (it lists every dangling import), then `npx jest src` (whole suite for the touched areas: `src/screens src/hooks src/components src/integrations/llm src/navigation src/services`). `node tools/design-sync/check-drift.mjs`.

- [ ] **Step 5: Commit**

```bash
git add -A src app tools
git commit -m "feat(c1): Contracts becomes a Fixed-costs filter; the Contracts screen, sheet, hub row, repo and chat tool are gone"
```

---

## Lane O — Outstanding derived, recorded, editable, and counted (decision 7): T20 → T25

T20–T24 do not need the prototype. T25 waits for **T4**. Shared files: `src/data/repos/liabilities.ts`, `liabilityLedger.ts`, `engineInputs.ts`, `cycleBatch.ts`, `today.ts`, `rules.ts`, `categorise.ts` are this lane's only. The receipts lane reaches liabilities through `afterLiabilityChange` and `addLiabilityPurchase({ receiptId })` (both from T1) and never edits these files after T1.

---

## Task 20: The Outstanding engine (pure): remainders, schedules, instalments due

**Files:**
- Create: `src/engine/outstanding.ts`
- Test: `src/engine/__tests__/outstanding.test.ts` (create)

**Interfaces:**
- Consumes: `Cycle` (`./cycle`), `dueDate` (`./budget`), `addDays` (`@/lib/dateMath`).
- Produces:
```ts
export interface Instalment { due: string; amountCents: number }
export interface ScheduleSource { amountCents: number; plan: 'pay_later_30' | 'in_3' | 'financing'; firstDue: string | null; scheduleJson: string | null }
export function scheduleOf(p: ScheduleSource): Instalment[];       // the mail's table, else computed from the plan; financing without a table: none
export function deriveRemaining(purchases: { id: number; amountCents: number; createdAt: string }[], paidCents: number): { remaining: Map<number, number>; balanceCents: number };
export interface LiabilityFacts { id: number; label: string; balanceKnown: boolean; balanceCents: number; instalmentCents: number | null; dueDay: number | null; schedule: { merchant: string; due: string; amountCents: number }[] }
export interface DueInstalment { liabilityId: number; label: string; date: string; amountCents: number }
export function instalmentsDue(ls: LiabilityFacts[], cycle: Cycle): DueInstalment[];   // by date, then label
```

- [ ] **Step 1: Write the failing test** — `src/engine/__tests__/outstanding.test.ts`:

```ts
import { cycleFor } from '../cycle';
import { deriveRemaining, instalmentsDue, scheduleOf, type LiabilityFacts } from '../outstanding';

const cycle = cycleFor(24, new Date('2026-09-27T12:00:00+02:00'), []);
const l = (o: Partial<LiabilityFacts>): LiabilityFacts => ({ id: 1, label: 'Klarna', balanceKnown: true, balanceCents: 10300, instalmentCents: null, dueDay: null, schedule: [], ...o });
const s = (merchant: string, due: string, amountCents: number) => ({ merchant, due, amountCents });

test('the cycle these tests use is 24 Sep – 23 Oct', () => {
  expect([cycle.start, cycle.end]).toEqual(['2026-09-24', '2026-10-23']);
});

test('payments go to the oldest purchase first; the balance never goes below zero', () => {
  const ps = [{ id: 2, amountCents: 5000, createdAt: '2026-09-05T10:00:00Z' }, { id: 1, amountCents: 10000, createdAt: '2026-08-01T10:00:00Z' }];
  expect(deriveRemaining(ps, 12000)).toEqual({ remaining: new Map([[1, 0], [2, 3000]]), balanceCents: 3000 });
  expect(deriveRemaining(ps, 0).balanceCents).toBe(15000);
  expect(deriveRemaining(ps, 99999)).toEqual({ remaining: new Map([[1, 0], [2, 0]]), balanceCents: 0 });
  expect(deriveRemaining([], 500)).toEqual({ remaining: new Map(), balanceCents: 0 });
});

test('a schedule is the mail\'s table, else the plan\'s', () => {
  expect(scheduleOf({ amountCents: 10300, plan: 'in_3', firstDue: '2026-09-11', scheduleJson: '[{"due":"2026-09-20","amountCents":5000},{"due":"2026-10-20","amountCents":5300}]' })).toEqual([{ due: '2026-09-20', amountCents: 5000 }, { due: '2026-10-20', amountCents: 5300 }]);
  expect(scheduleOf({ amountCents: 10300, plan: 'in_3', firstDue: '2026-09-11', scheduleJson: null })).toEqual([{ due: '2026-09-11', amountCents: 3434 }, { due: '2026-10-11', amountCents: 3433 }, { due: '2026-11-10', amountCents: 3433 }]);
  expect(scheduleOf({ amountCents: 20600, plan: 'pay_later_30', firstDue: '2026-09-28', scheduleJson: null })).toEqual([{ due: '2026-09-28', amountCents: 20600 }]);
  expect(scheduleOf({ amountCents: 90000, plan: 'financing', firstDue: null, scheduleJson: null })).toEqual([]);
  expect(scheduleOf({ amountCents: 1000, plan: 'in_3', firstDue: null, scheduleJson: '[]' })).toEqual([]);
});

test('instalments due: the ones inside the cycle, the first and last day included, none outside', () => {
  const facts = [l({ schedule: [s('a', '2026-09-23', 100), s('b', '2026-09-24', 200), s('c', '2026-10-23', 300), s('d', '2026-10-24', 400)] })];
  expect(instalmentsDue(facts, cycle).map((i) => [i.label, i.date, i.amountCents])).toEqual([['Klarna · b', '2026-09-24', 200], ['Klarna · c', '2026-10-23', 300]]);
});

test('without a schedule the learned instalment counts on its due day while something is owed (or unknown); a day past the month\'s end falls on its last day', () => {
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: 5 })], cycle).map((i) => [i.date, i.amountCents])).toEqual([['2026-10-05', 5000]]);
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: 31 })], cycle).map((i) => i.date)).toEqual(['2026-09-30']);
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: 5, balanceCents: 0 })], cycle)).toEqual([]);                    // paid off
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: 5, balanceKnown: false, balanceCents: 0 })], cycle)).toHaveLength(1); // balance unknown: still counts
  expect(instalmentsDue([l({ instalmentCents: null, dueDay: 5 })], cycle)).toEqual([]);                                    // amount not learned yet
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: null })], cycle)).toEqual([]);
});

test('a schedule wins over the learned instalment (the same money is never counted twice) and results are ordered by date', () => {
  const facts = [l({ id: 1, instalmentCents: 9999, dueDay: 5, schedule: [s('x', '2026-10-05', 300)] }), l({ id: 2, label: 'Riverty', instalmentCents: 100, dueDay: 1 })];
  expect(instalmentsDue(facts, cycle).map((i) => [i.label, i.date, i.amountCents])).toEqual([['Riverty', '2026-10-01', 100], ['Klarna · x', '2026-10-05', 300]]);
});
```

- [ ] **Step 2: Run to verify it fails** — `npx jest src/engine/__tests__/outstanding.test.ts` → FAIL (module not found).

- [ ] **Step 3: Write the implementation** — `src/engine/outstanding.ts`:

```ts
import { addDays } from '@/lib/dateMath';
import { dueDate } from './budget';
import type { Cycle } from './cycle';

// Clarity C1, decision 7: what is owed, derived from the purchases and the payments, and the instalments that fall due in a cycle. Pure.
export interface Instalment { due: string; amountCents: number }
export interface ScheduleSource { amountCents: number; plan: 'pay_later_30' | 'in_3' | 'financing'; firstDue: string | null; scheduleJson: string | null }

/** The instalment table of one purchase: the mail's own, else computed from the plan (pay later: one part; in 3: today, +30, +60 days, the cents shared so they add up). */
export function scheduleOf(p: ScheduleSource): Instalment[] {
  if (p.scheduleJson) {
    try {
      const table = JSON.parse(p.scheduleJson) as Instalment[];
      if (Array.isArray(table) && table.length) return table;
    } catch { /* an unreadable table: the plan's */ }
  }
  if (!p.firstDue) return [];
  if (p.plan === 'pay_later_30') return [{ due: p.firstDue, amountCents: p.amountCents }];
  if (p.plan === 'in_3') {
    const part = Math.floor(p.amountCents / 3);
    const rest = p.amountCents - part * 3;
    return [0, 30, 60].map((d, i) => ({ due: addDays(p.firstDue!, d), amountCents: part + (i < rest ? 1 : 0) }));
  }
  return [];
}

/** What is still open per purchase once the payments are taken off, the oldest purchase first (never below zero), and the total. */
export function deriveRemaining(purchases: { id: number; amountCents: number; createdAt: string }[], paidCents: number): { remaining: Map<number, number>; balanceCents: number } {
  let left = paidCents;
  const remaining = new Map<number, number>();
  for (const p of [...purchases].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id)) {
    const take = Math.min(left, p.amountCents);
    left -= take;
    remaining.set(p.id, p.amountCents - take);
  }
  return { remaining, balanceCents: [...remaining.values()].reduce((a, v) => a + v, 0) };
}

export interface LiabilityFacts {
  id: number; label: string;
  balanceKnown: boolean; balanceCents: number;
  instalmentCents: number | null; dueDay: number | null;
  schedule: { merchant: string; due: string; amountCents: number }[];
}
export interface DueInstalment { liabilityId: number; label: string; date: string; amountCents: number }

/**
 * Every instalment due inside the cycle, paid or not (like the fixed costs due): the purchases' tables; for a liability with no table the
 * learned instalment on its due day, while something is owed or the balance is unknown. A table wins over the learned amount.
 */
export function instalmentsDue(ls: LiabilityFacts[], cycle: Cycle): DueInstalment[] {
  const out: DueInstalment[] = [];
  for (const l of ls) {
    if (l.schedule.length) {
      for (const s of l.schedule) if (s.due >= cycle.start && s.due <= cycle.end) out.push({ liabilityId: l.id, label: s.merchant ? `${l.label} · ${s.merchant}` : l.label, date: s.due, amountCents: s.amountCents });
      continue;
    }
    if (l.instalmentCents == null || l.dueDay == null || (l.balanceKnown && l.balanceCents <= 0)) continue;
    const date = dueDate({ id: l.id, label: l.label, amountCents: l.instalmentCents, cadence: 'monthly', dueDay: l.dueDay, dueMonth: null, categoryKey: '' }, cycle);
    if (date) out.push({ liabilityId: l.id, label: l.label, date, amountCents: l.instalmentCents });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}
```

- [ ] **Step 4: Run to verify it passes** — `npx jest src/engine/__tests__/outstanding.test.ts` → PASS; `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add src/engine/outstanding.ts src/engine/__tests__/outstanding.test.ts
git commit -m "feat(c1): Outstanding engine: derived remainders, instalment schedules and instalments due in a cycle"
```

---

## Task 21: Liabilities are derived, owner-editable, addable and deletable

**Files:**
- Modify: `src/data/repos/liabilityLedger.ts` (T1's stub), `src/data/repos/liabilities.ts` (`LiabilityRow` ~l.14, `listLiabilities`, `liabilityFor`, `liabilityForProvider`, `addLiabilityPurchase`, `updateLiabilitiesFromInstalments`, `setBalance`, `addPurchase`, `assignUnknownPurchase`, `listLiabilityPurchases`; new functions)
- Test: `src/data/repos/__tests__/outstanding.test.ts` (create); update `liabilityWrite.test.ts`, `liabilities.test.ts` (grep `needsBalance` and `currentBalanceCents` assertions in `src/data/repos/__tests__`, `src/hooks/__tests__/liabilitiesReal.test.ts`)

**Interfaces:**
- Consumes: `deriveRemaining`, `scheduleOf`, `LiabilityFacts` (T20); `balanceSource`, `receiptId` (T1).
- Produces:
```ts
// liabilityLedger.ts
export function afterLiabilityChange(db: Db, liabilityId: number, now: Date): Promise<void>;   // recompute remainders and (unless typed by the owner) the balance
// liabilities.ts
export interface LiabilityRow { …existing…; balanceSource: 'derived' | 'owner' | 'unknown' }   // `needsBalance` is gone
export const dismissedLiabilityKey: (provider: string) => string;                                // `liability.dismissed.<provider>`
export function setBalance(db: Db, liabilityId: number, cents: number | null, instalmentCents: number | null, dueDay: number | null): Promise<void>; // cents null: only the instalment and the day
export function clearBalance(db: Db, liabilityId: number): Promise<void>;                        // "Use the calculated balance"
export function addLiability(db: Db, i: { label: string; balanceCents: number | null; instalmentCents: number | null; dueDay: number | null }): Promise<number>;
export function renameLiability(db: Db, liabilityId: number, label: string): Promise<void>;
export function deleteLiability(db: Db, liabilityId: number): Promise<void>;                     // remembered: the detector never records it again
export function updatePurchase(db: Db, id: number, v: { merchant: string; amountCents: number }): Promise<void>;
export function deletePurchase(db: Db, id: number): Promise<void>;                               // a hand-added purchase takes its spend row with it; a mail order's receipt and spend stay
export function loadInstalmentFacts(db: Db): Promise<LiabilityFacts[]>;
export function liabilityForProvider(db: Db, provider: string, label: string, now: Date): Promise<number | null>;   // null: the owner deleted this provider
```
`LiabilityPurchaseRaw` (the Aankopen row) gains `liabilityPurchaseId?: number` and `receiptId?: number`; its `purchaseId` is gone.

- [ ] **Step 1: Write the failing test** — `src/data/repos/__tests__/outstanding.test.ts`:

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { alerts, categories, liabilities, liabilityPayments, liabilityPurchases, transactions } from '@/data/schema';
import { getSetting } from '../settings';
import { insertTransactions, upsertAccount } from '../import';
import { addLiability, addLiabilityPurchase, addPurchase, clearBalance, deleteLiability, deletePurchase, dismissedLiabilityKey, listLiabilities, loadInstalmentFacts, setBalance, updateLiabilitiesFromInstalments, liabilityForProvider } from '../liabilities';
import { afterLiabilityChange } from '../liabilityLedger';

const now = new Date('2026-09-13T12:00:00+02:00');
async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const [openstaand] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'openstaand'));
  let n = 0;
  const debit = async (o: { key: string; name: string; cents: number; day: string }) => (await insertTransactions(db, [{ accountId, bookingDate: o.day, amountCents: o.cents, currency: 'EUR', descriptionRaw: o.name, merchantKey: o.key, displayName: o.name, categoryId: openstaand.id, categorySource: 'manual', source: 'camt', dedupeHash: `h${++n}` }])).inserted[0];
  const liab = async () => (await db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 0, currentBalanceCents: 0, updatedAt: now.toISOString(), balanceSource: 'unknown' }).returning({ id: liabilities.id }))[0].id;
  return { db, debit, liab };
}
const buy = (db: Awaited<ReturnType<typeof setup>>['db'], liabilityId: number, merchant: string, amountCents: number, createdAt: string) =>
  addLiabilityPurchase(db, { liabilityId, merchant, amountCents, plan: 'pay_later_30', schedule: [], source: 'manual', categoryId: null, transactionId: null, purchasedAt: createdAt.slice(0, 10) }, new Date(createdAt));

test('purchases and payments give the balance; the oldest purchase is paid first; never below zero', async () => {
  const { db, liab } = await setup();
  const id = await liab();
  await buy(db, id, 'bol.com', 10000, '2026-08-01T10:00:00Z');
  await buy(db, id, 'Zalando', 5000, '2026-09-05T10:00:00Z');
  expect((await listLiabilities(db, now))[0]).toMatchObject({ currentBalanceCents: 15000, balanceSource: 'derived' });
  await db.insert(liabilityPayments).values({ liabilityId: id, transactionId: (await db.insert(transactions).values({ accountId: 1, bookingDate: '2026-09-10', amountCents: -12000, descriptionRaw: 'k', merchantKey: 'name:KLARNA', source: 'camt', dedupeHash: 'x1', createdAt: 'now' }).returning({ id: transactions.id }))[0].id, amountCents: 12000, date: '2026-09-10' });
  await afterLiabilityChange(db, id, now);
  expect((await db.select().from(liabilityPurchases).orderBy(liabilityPurchases.id)).map((p) => p.remainingCents)).toEqual([0, 3000]);
  expect((await listLiabilities(db, now))[0].currentBalanceCents).toBe(3000);
  await db.update(liabilityPayments).set({ amountCents: 99999 });
  await afterLiabilityChange(db, id, now);
  expect((await listLiabilities(db, now))[0].currentBalanceCents).toBe(0);
});

test('a liability the bank saw first has an unknown balance — no question, no alert, no flag', async () => {
  const { db, debit } = await setup();
  const tx = await debit({ key: 'name:KLARNA', name: 'Klarna', cents: -10300, day: '2026-09-05' });
  expect(await updateLiabilitiesFromInstalments(db, [tx], now)).toEqual({ created: 1, payments: 1 });
  expect((await listLiabilities(db, now))[0]).toMatchObject({ label: 'Klarna', balanceSource: 'unknown', currentBalanceCents: 0, instalmentCents: 10300 });
  expect(await db.select().from(alerts)).toEqual([]);
  expect(await getSetting(db, 'liability.1.needsBalance')).toBeNull();
});

test('a balance the owner typed wins until it is cleared; later payments still lower it', async () => {
  const { db, debit } = await setup();
  const first = await debit({ key: 'name:KLARNA', name: 'Klarna', cents: -10300, day: '2026-09-05' });
  await updateLiabilitiesFromInstalments(db, [first], now);
  const [l] = await listLiabilities(db, now);
  await setBalance(db, l.id, 41200, 10300, null);
  expect((await listLiabilities(db, now))[0]).toMatchObject({ balanceSource: 'owner', currentBalanceCents: 41200 });
  await buy(db, l.id, 'bol.com', 5000, '2026-09-06T10:00:00Z');
  expect((await listLiabilities(db, now))[0].currentBalanceCents).toBe(41200); // a purchase does not overwrite what the owner said
  const second = await debit({ key: 'name:KLARNA', name: 'Klarna', cents: -10300, day: '2026-10-05' });
  await updateLiabilitiesFromInstalments(db, [second], now);
  expect((await listLiabilities(db, now))[0]).toMatchObject({ balanceSource: 'owner', currentBalanceCents: 30900, dueDay: 5 });
  await clearBalance(db, l.id);
  expect((await listLiabilities(db, now))[0]).toMatchObject({ balanceSource: 'derived', currentBalanceCents: 0 }); // 5000 bought, 20600 paid: nothing left
  await setBalance(db, l.id, null, 9900, 12); // only the instalment and the day: still derived
  expect((await listLiabilities(db, now))[0]).toMatchObject({ balanceSource: 'derived', instalmentCents: 9900, dueDay: 12 });
});

test('adding a provider by hand: with or without a balance; the same provider again is the same one', async () => {
  const { db } = await setup();
  const a = await addLiability(db, { label: 'Riverty', balanceCents: null, instalmentCents: null, dueDay: null });
  expect((await listLiabilities(db, now))[0]).toMatchObject({ label: 'Riverty', provider: 'riverty', balanceSource: 'unknown' });
  expect(await addLiability(db, { label: 'Riverty', balanceCents: 25000, instalmentCents: 5000, dueDay: 8 })).toBe(a);
  expect((await listLiabilities(db, now))[0]).toMatchObject({ balanceSource: 'owner', currentBalanceCents: 25000, instalmentCents: 5000, dueDay: 8 });
});

test('deleting a provider is remembered: the detector does not bring it back; adding it by hand later works', async () => {
  const { db, debit } = await setup();
  const first = await debit({ key: 'name:KLARNA', name: 'Klarna', cents: -10300, day: '2026-09-05' });
  await updateLiabilitiesFromInstalments(db, [first], now);
  const [l] = await listLiabilities(db, now);
  await buy(db, l.id, 'bol.com', 5000, '2026-09-06T10:00:00Z');
  await deleteLiability(db, l.id);
  expect(await listLiabilities(db, now)).toEqual([]);
  expect(await db.select().from(liabilityPurchases)).toEqual([]);
  expect(await db.select().from(liabilityPayments)).toEqual([]);
  expect(await getSetting(db, dismissedLiabilityKey('klarna'))).toBe(true);
  const second = await debit({ key: 'name:KLARNA', name: 'Klarna', cents: -10300, day: '2026-10-05' });
  expect(await updateLiabilitiesFromInstalments(db, [second], now)).toEqual({ created: 0, payments: 0 });
  expect(await liabilityForProvider(db, 'klarna', 'Klarna', now)).toBeNull();
  await addLiability(db, { label: 'Klarna', balanceCents: null, instalmentCents: null, dueDay: null });
  expect(await listLiabilities(db, now)).toHaveLength(1);
  expect(await getSetting(db, dismissedLiabilityKey('klarna'))).toBeNull();
});

test('deleting a hand-added purchase takes its spend row with it and the balance follows', async () => {
  const { db } = await setup();
  const id = await addPurchase(db, { provider: 'klarna', merchant: 'Coolblue', amountCents: 20000, plan: 'in_3', categoryId: null, firstDue: '2026-09-13' });
  expect(await db.select().from(transactions)).toHaveLength(1);
  expect((await listLiabilities(db, now))[0].currentBalanceCents).toBe(20000);
  await deletePurchase(db, id);
  expect(await db.select().from(transactions)).toHaveLength(0);
  expect((await listLiabilities(db, now))[0]).toMatchObject({ currentBalanceCents: 0, balanceSource: 'unknown' });
});

test('the engine facts: the schedule from the purchases, the learned instalment, whether the balance is known', async () => {
  const { db } = await setup();
  await addPurchase(db, { provider: 'klarna', merchant: 'Coolblue', amountCents: 20000, plan: 'in_3', categoryId: null, firstDue: '2026-09-13' });
  const [f] = await loadInstalmentFacts(db);
  expect(f).toMatchObject({ label: 'Klarna', balanceKnown: true, balanceCents: 20000, instalmentCents: null });
  expect(f.schedule.map((s) => [s.merchant, s.due, s.amountCents])).toEqual([['Coolblue', '2026-09-13', 6667], ['Coolblue', '2026-10-13', 6667], ['Coolblue', '2026-11-12', 6666]]);
});
```
(The ledger of `liab()` inserts `balanceSource: 'unknown'` directly; `addPurchase` makes the liability itself for provider `klarna` with the label from `PAYLATER_PROVIDER_LABEL`.) And update the existing tests: in `liabilityWrite.test.ts` test 1 replace `needsBalance: true` by `balanceSource: 'unknown'` and drop the two assertions about the flag and the `liability_needs_balance` alert (assert `expect(await db.select().from(alerts)).toEqual([])`); test 2 expects `balanceSource: 'owner'` where it said `needsBalance: false` (the balance and day assertions stay: 30900 and 5); in the `assignUnknownPurchase` tests the owner-balance branch is gone — the balance after assigning is derived (purchase minus payments) unless typed. In `liabilitiesReal.test.ts` and any hook test that builds a `LiabilityRow`, `needsBalance` becomes `balanceSource`.

- [ ] **Step 2: Run to verify it fails** — `npx jest src/data/repos/__tests__/outstanding.test.ts` → FAIL (`clearBalance` is not exported; `balanceSource` not mapped).

- [ ] **Step 3: Implement.**
`liabilityLedger.ts` (replace the stub):
```ts
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { liabilities, liabilityPayments, liabilityPurchases } from '../schema';
import { deriveRemaining } from '@/engine/outstanding';

/**
 * Called after a liability's purchases or payments changed (and by the receipts lane after a refund or an undo). The open remainders are
 * derived (oldest purchase first, never below zero); the balance follows them unless the owner typed it; with no purchase known and none
 * typed it is unknown (shown as "balance unknown · Edit", counted as 0).
 */
export async function afterLiabilityChange(db: Db, liabilityId: number, now: Date): Promise<void> {
  const [l] = await db.select().from(liabilities).where(eq(liabilities.id, liabilityId));
  if (!l) return;
  const purchases = await db.select().from(liabilityPurchases).where(eq(liabilityPurchases.liabilityId, liabilityId));
  const [paid] = await db.select({ c: sql<number>`coalesce(sum(${liabilityPayments.amountCents}), 0)`.mapWith(Number) }).from(liabilityPayments).where(eq(liabilityPayments.liabilityId, liabilityId));
  const { remaining, balanceCents } = deriveRemaining(purchases.map((p) => ({ id: p.id, amountCents: p.amountCents, createdAt: p.createdAt })), paid?.c ?? 0);
  for (const p of purchases) if (remaining.get(p.id) !== p.remainingCents) await db.update(liabilityPurchases).set({ remainingCents: remaining.get(p.id)! }).where(eq(liabilityPurchases.id, p.id));
  if (l.balanceSource === 'owner') return;
  const total = purchases.reduce((a, p) => a + p.amountCents, 0);
  await db.update(liabilities).set(purchases.length
    ? { balanceSource: 'derived' as const, currentBalanceCents: balanceCents, openingBalanceCents: total, updatedAt: now.toISOString() }
    : { balanceSource: 'unknown' as const, currentBalanceCents: 0, updatedAt: now.toISOString() }).where(eq(liabilities.id, liabilityId));
}
```
`liabilities.ts`:
- imports: drop `alerts`, `settings`, `band`, `purchases as purchasesTable`; add `getSetting`, `deleteSetting` (`./settings`), `afterLiabilityChange`, `scheduleOf`, `LiabilityFacts`.
- `LiabilityRow`: replace `needsBalance` by `balanceSource`; `listLiabilities` drops the `flags` query and `needsBalanceKey`; maps `balanceSource: l.balanceSource`.
- `export const dismissedLiabilityKey = (provider: string) => \`liability.dismissed.${provider}\`;`
- `liabilityFor(db, provider, label, merchantRuleId): Promise<{ id: number; created: boolean } | null>`: the active one, else `if (await getSetting<boolean>(db, dismissedLiabilityKey(provider))) return null;` then insert with `balanceSource: 'unknown'`. `liabilityForProvider(…)` the same (returns the id or null).
- `addLiabilityPurchase`: remove the two balance increments (the `cur`/`update liabilities` lines); end with `await afterLiabilityChange(db, i.liabilityId, now); return p.id;`; its input gains `receiptId?: number | null` stored in the insert (T1 added the optional param; keep).
- `updateLiabilitiesFromInstalments`: remove the `needsBalanceKey` flag, the `setSetting`, the `alerts` insert and the `if (l.created)` question; per payment:
```ts
    const l = await liabilityFor(db, provider, label, t.ruleId);
    if (!l) continue; // the owner deleted this provider
    if (l.created) out.created++;
    const paid = -t.amountCents;
    const [p] = await db.insert(liabilityPayments).values({ liabilityId: l.id, transactionId: t.id, amountCents: paid, date: t.date }).onConflictDoNothing().returning({ id: liabilityPayments.id });
    if (!p) continue;
    out.payments++;
    const [cur] = await db.select().from(liabilities).where(eq(liabilities.id, l.id));
    const days = (await db.select({ date: liabilityPayments.date }).from(liabilityPayments).where(eq(liabilityPayments.liabilityId, l.id))).map((r) => Number(r.date.slice(8, 10)));
    const shared = days.find((d, i) => days.indexOf(d) !== i);
    await db.update(liabilities).set({
      instalmentCents: paid, dueDay: shared ?? cur.dueDay, updatedAt: now.toISOString(),
      ...(cur.balanceSource === 'owner' && { currentBalanceCents: Math.max(0, cur.currentBalanceCents - paid) }), // a typed balance still falls with each payment
    }).where(eq(liabilities.id, l.id));
    await afterLiabilityChange(db, l.id, now);
```
- `setBalance(db, id, cents, instalmentCents, dueDay)`:
```ts
export async function setBalance(db: Db, liabilityId: number, cents: number | null, instalmentCents: number | null, dueDay: number | null): Promise<void> {
  const [l] = await db.select().from(liabilities).where(eq(liabilities.id, liabilityId));
  if (!l) return;
  await db.update(liabilities).set({
    ...(cents != null && { currentBalanceCents: cents, openingBalanceCents: l.openingBalanceCents || cents, balanceSource: 'owner' as const }),
    instalmentCents: instalmentCents ?? l.instalmentCents, dueDay: dueDay ?? l.dueDay, updatedAt: getClock()().toISOString(),
  }).where(eq(liabilities.id, liabilityId));
}
export async function clearBalance(db: Db, liabilityId: number): Promise<void> {
  await db.update(liabilities).set({ balanceSource: 'derived' }).where(eq(liabilities.id, liabilityId));
  await afterLiabilityChange(db, liabilityId, getClock()());
}
export async function addLiability(db: Db, i: { label: string; balanceCents: number | null; instalmentCents: number | null; dueDay: number | null }): Promise<number> {
  const now = getClock()();
  const label = i.label.trim();
  const provider = normaliseName(label).toLowerCase() || label.toLowerCase();
  await deleteSetting(db, dismissedLiabilityKey(provider)); // adding it by hand again is the owner's own word
  const [have] = await db.select({ id: liabilities.id }).from(liabilities).where(and(eq(liabilities.provider, provider), eq(liabilities.active, 1)));
  const id = have?.id ?? (await db.insert(liabilities).values({ label, provider, openingBalanceCents: 0, currentBalanceCents: 0, balanceSource: 'unknown', updatedAt: now.toISOString() }).returning({ id: liabilities.id }))[0].id;
  await setBalance(db, id, i.balanceCents, i.instalmentCents, i.dueDay);
  return id;
}
export async function renameLiability(db: Db, liabilityId: number, label: string): Promise<void> {
  await db.update(liabilities).set({ label: label.trim(), updatedAt: getClock()().toISOString() }).where(eq(liabilities.id, liabilityId));
}
export async function deleteLiability(db: Db, liabilityId: number): Promise<void> {
  const [l] = await db.select({ provider: liabilities.provider }).from(liabilities).where(eq(liabilities.id, liabilityId));
  if (!l) return;
  await atomic(db, async () => {
    await setSetting(db, dismissedLiabilityKey(l.provider), true);
    await db.delete(liabilityPayments).where(eq(liabilityPayments.liabilityId, liabilityId));
    await db.delete(liabilityPurchases).where(eq(liabilityPurchases.liabilityId, liabilityId));
    await db.delete(liabilities).where(eq(liabilities.id, liabilityId));
  });
}
export async function updatePurchase(db: Db, id: number, v: { merchant: string; amountCents: number }): Promise<void> {
  const [p] = await db.update(liabilityPurchases).set({ merchant: v.merchant.trim(), amountCents: v.amountCents }).where(eq(liabilityPurchases.id, id)).returning({ liabilityId: liabilityPurchases.liabilityId, transactionId: liabilityPurchases.transactionId, source: liabilityPurchases.source });
  if (!p) return;
  if (p.source === 'manual' && p.transactionId != null) await db.update(transactions).set({ amountCents: -v.amountCents, displayName: v.merchant.trim() }).where(eq(transactions.id, p.transactionId));
  await afterLiabilityChange(db, p.liabilityId, getClock()());
}
export async function deletePurchase(db: Db, id: number): Promise<void> {
  const [p] = await db.select().from(liabilityPurchases).where(eq(liabilityPurchases.id, id));
  if (!p) return;
  await atomic(db, async () => {
    await db.delete(liabilityPurchases).where(eq(liabilityPurchases.id, id));
    if (p.source === 'manual' && p.transactionId != null) await db.delete(transactions).where(eq(transactions.id, p.transactionId)); // its own spend row; a mail order's receipt and spend stay
  });
  await afterLiabilityChange(db, p.liabilityId, getClock()());
}
export async function loadInstalmentFacts(db: Db): Promise<LiabilityFacts[]> {
  const ls = await db.select().from(liabilities).where(eq(liabilities.active, 1));
  if (!ls.length) return [];
  const ps = await db.select().from(liabilityPurchases).where(inArray(liabilityPurchases.liabilityId, ls.map((l) => l.id)));
  return ls.map((l) => ({
    id: l.id, label: l.label, balanceKnown: l.balanceSource !== 'unknown', balanceCents: l.currentBalanceCents, instalmentCents: l.instalmentCents, dueDay: l.dueDay,
    schedule: ps.filter((p) => p.liabilityId === l.id).flatMap((p) => scheduleOf({ amountCents: p.amountCents, plan: p.plan, firstDue: p.firstDue, scheduleJson: p.scheduleJson }).map((s) => ({ merchant: p.merchant, ...s }))),
  }));
}
```
(imports `atomic` from `../atomic`, `setSetting`, `getClock`.) `deleteSetting` exists in `./settings` (used by `repo.ts`). Note that a transaction deleted with a purchase's spend row must first be unlinked from a receipt link — hand-added purchases have none.
- `addPurchase`: delete its manual increment block (`const [cur]…update liabilities`) and call `afterLiabilityChange(db, l.id, now)` after `recordPurchase` (`liabilityFor` may now be null: `const l = await liabilityFor(…); if (!l) throw new Error('provider deleted')` — a hand-added purchase for a deleted provider first re-adds the provider: call `addLiability(db, { label: PROVIDER_LABEL[provider] ?? provider, balanceCents: null, instalmentCents: null, dueDay: null })` instead of `liabilityFor` so the owner's action clears the memory).
- `assignUnknownPurchase`: delete the `flag`/`needsBalanceKey` block; after `recordPurchase` call `afterLiabilityChange`.
- `listLiabilityPurchases`: drop the `purchasesTable` left join and select `liabilityPurchaseId: p.id`, `receiptId: p.receiptId`; `route: p.receiptId != null ? \`/receipts/${p.receiptId}\` : null` (T13 changed the route expression; keep one); drop `purchaseId`.
- `src/data/demo/liabilities.ts` `LiabilityPurchaseRaw`: replace `purchaseId?: number` by `receiptId?: number; liabilityPurchaseId?: number`.
All other call sites of `needsBalance` (`useLiabilities.ts`, tests) move to `balanceSource` — the compiler lists them; `useLiabilities.ts` is finished in T25, so here only keep it compiling by mapping `needsBalance: l.balanceSource === 'unknown'` until T25 replaces the field.

- [ ] **Step 4: Run to verify it passes** — `npx jest src/data/repos src/hooks/__tests__/liabilitiesReal.test.ts src/integrations/liabilities` → PASS; `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "feat(c1): liabilities: balance derived from purchases and payments, unknown without them, owner balance wins; add, rename, delete (remembered), edit and delete purchases"
```

---

## Task 22: An uncertain pay-later debit is recorded anyway; recategorising it away removes it

**Files:**
- Modify: `src/data/repos/liabilities.ts` (`updateLiabilitiesFromInstalments` filter; new `removeNonOutstandingPayments`), `src/data/repos/rules.ts` (`changeCategory` ~l.51–72, `answerPayLater`), `src/integrations/llm/tasks/categorise.ts` (~l.123–135 and ~l.255–265), `src/services/sync/steps/repairs.ts`
- Create: `src/services/sync/steps/repairOutstanding.ts`
- Test: `src/data/repos/__tests__/payLaterRecorded.test.ts` (create); update `src/integrations/ai/__tests__/payLater.test.ts` and any categorise test that expects the question

**Interfaces:**
- Consumes: T21 (`afterLiabilityChange`, `liabilityFor` null), `closePayLaterQuestion` (`./payLater`).
- Produces:
```ts
export function removeNonOutstandingPayments(db: Db, now: Date): Promise<number>;   // liability_payments whose debit is no longer in Openstaand go; empty unknown liabilities go; the others recompute
export function repairOutstanding(db: Db, now: Date): Promise<{ answered: number; recomputed: number }>;   // once: open pay-later questions applied as Yes; every liability recomputed
```
`raisePayLaterQuestion` is no longer called anywhere; `paylater_question` alerts already open are applied by the repair.

- [ ] **Step 1: Write the failing test** — `src/data/repos/__tests__/payLaterRecorded.test.ts`:

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { alerts, categories, liabilities, liabilityPayments, merchantRules, transactions } from '@/data/schema';
import { getSetting } from '../settings';
import { insertTransactions, upsertAccount } from '../import';
import { changeCategory } from '../rules';
import { listLiabilities, updateLiabilitiesFromInstalments } from '../liabilities';
import { repairOutstanding } from '@/services/sync/steps/repairOutstanding';

const now = new Date('2026-09-13T12:00:00+02:00');
async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const cat = async (key: string) => (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, key)))[0].id;
  const debit = async (categoryId: number | null) => (await insertTransactions(db, [{ accountId, bookingDate: '2026-09-05', amountCents: -10300, currency: 'EUR', descriptionRaw: 'Klarna', merchantKey: 'name:KLARNA', displayName: 'Klarna', categoryId, categorySource: categoryId ? 'llm' : null, source: 'camt', dedupeHash: 'k1' }])).inserted[0];
  return { db, cat, debit };
}

test('a pay-later guess below the act band is recorded anyway: a liability and a payment, no question', async () => {
  const { db, cat, debit } = await setup();
  const openstaand = await cat('openstaand');
  await db.insert(merchantRules).values({ merchantKey: 'name:KLARNA', displayName: 'Klarna', categoryId: openstaand, confidence: 0.6, source: 'llm', createdAt: 'now', updatedAt: 'now' });
  const tx = await debit(openstaand);
  expect(await updateLiabilitiesFromInstalments(db, [tx], now)).toEqual({ created: 1, payments: 1 });
  expect(await db.select().from(liabilityPayments)).toHaveLength(1);
  expect(await db.select().from(alerts)).toEqual([]);
});

test('recategorising the debit away removes the payment, the empty provider, and remembers the answer', async () => {
  const { db, cat, debit } = await setup();
  const openstaand = await cat('openstaand');
  const tx = await debit(openstaand);
  await updateLiabilitiesFromInstalments(db, [tx], now);
  expect(await listLiabilities(db, now)).toHaveLength(1);
  await changeCategory(db, { txId: tx, categoryId: await cat('overig'), applyToEarlier: true });
  expect(await db.select().from(liabilityPayments)).toEqual([]);
  expect(await listLiabilities(db, now)).toEqual([]);
  expect(await getSetting(db, 'paylater.answer:name:KLARNA')).toBe('no');
  expect((await db.select().from(transactions).where(eq(transactions.id, tx)))[0].categoryId).toBe(await cat('overig'));
});

test('a provider that still has a typed balance or a purchase survives the removal of one payment', async () => {
  const { db, cat, debit } = await setup();
  const openstaand = await cat('openstaand');
  const tx = await debit(openstaand);
  await updateLiabilitiesFromInstalments(db, [tx], now);
  await db.update(liabilities).set({ balanceSource: 'owner', currentBalanceCents: 20000 });
  await changeCategory(db, { txId: tx, categoryId: await cat('overig'), applyToEarlier: false });
  expect(await listLiabilities(db, now)).toHaveLength(1);
});

test('the repair applies a pay-later question that was open as a Yes, once, and recomputes every liability', async () => {
  const { db, cat, debit } = await setup();
  await debit(null);
  await db.insert(alerts).values({ kind: 'paylater_question', dedupeKey: 'paylater_question:name:KLARNA', payloadJson: JSON.stringify({ merchantKey: 'name:KLARNA', payee: 'Klarna Bank AB', label: 'Klarna', route: null }), severity: 'info', createdAt: now.toISOString() });
  expect(await repairOutstanding(db, now)).toMatchObject({ answered: 1 });
  expect((await listLiabilities(db, now))[0]).toMatchObject({ provider: 'klarna', balanceSource: 'unknown' });
  expect((await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, 'name:KLARNA')))[0]).toMatchObject({ categoryId: await cat('openstaand'), source: 'manual' });
  expect((await db.select().from(alerts))[0].acknowledgedAt).not.toBeNull();
  expect(await repairOutstanding(db, now)).toEqual({ answered: 0, recomputed: 0 });
});
```
(In the third test `changeCategory(..., applyToEarlier: false)` only changes that one row.)
Also update `src/integrations/ai/__tests__/payLater.test.ts`: read it first; the cases "a guess in the check band raises `paylater_question` and sets `needsReview`" become "is filed under Openstaand by the rule (`source = 'llm'`), no `paylater_question` alert, `needs_review` stays 0"; the case "the owner's No is respected" (`payLaterAnswer = 'no'` → never Openstaand) stays unchanged.

- [ ] **Step 2: Run to verify it fails** — `npx jest src/data/repos/__tests__/payLaterRecorded.test.ts` → FAIL (the first test: the debit is not recorded below the act band; the module `repairOutstanding` is missing).

- [ ] **Step 3: Implement.**
1. `liabilities.ts` — `updateLiabilitiesFromInstalments`: delete the `confirmed` helper and `confident`, filter `rows.filter((r) => r.amountCents < 0)`; drop `ruleSource`/`ruleConfidence`/`categorySource` from the select if nothing else uses them. Add:
```ts
/** A debit the owner moved out of Openstaand is no instalment any more: its payments go; a provider left with nothing known goes; the others recompute. */
export async function removeNonOutstandingPayments(db: Db, now: Date): Promise<number> {
  const stale = await db.select({ id: liabilityPayments.id, liabilityId: liabilityPayments.liabilityId }).from(liabilityPayments)
    .leftJoin(transactions, eq(transactions.id, liabilityPayments.transactionId)).leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(sql`${categories.key} is null or ${categories.key} <> ${CATEGORY_KEY.outstanding}`);
  if (!stale.length) return 0;
  await db.delete(liabilityPayments).where(inArray(liabilityPayments.id, stale.map((s) => s.id)));
  for (const liabilityId of new Set(stale.map((s) => s.liabilityId))) {
    const [l] = await db.select().from(liabilities).where(eq(liabilities.id, liabilityId));
    const [{ n }] = await db.select({ n: sql<number>`(select count(*) from liability_payments where liability_id = ${liabilityId}) + (select count(*) from liability_purchases where liability_id = ${liabilityId})`.mapWith(Number) }).from(liabilities).where(eq(liabilities.id, liabilityId));
    if (l && l.balanceSource === 'unknown' && n === 0) await db.delete(liabilities).where(eq(liabilities.id, liabilityId));
    else await afterLiabilityChange(db, liabilityId, now);
  }
  return stale.length;
}
```
2. `rules.ts` `changeCategory`: after the category update (before the `keyed` block's later code), add
```ts
  // Out of Openstaand: the debit is no pay-later instalment. Its payment goes (an empty provider with it) and the merchant's answer is remembered as No,
  // so a later guess never files it there again (recategorising it away removes it, decision 7).
  if (keyOf(tx.categoryId) === CATEGORY_KEY.outstanding && keyOf(i.categoryId) !== CATEGORY_KEY.outstanding) {
    await removeNonOutstandingPayments(db, getClock()());
    if (tx.merchantKey !== '') await closePayLaterQuestion(db, tx.merchantKey, 'no', getClock()());
  }
```
placed after `applyRuleToRows` has run (so an applyToEarlier sweep is included): put it at the end of the function, before `return { applied }`.
3. `categorise.ts`: at the first site replace
```ts
    if (pay && bandOf(pay.confidence) === 'act') {
      await apply(m, openstaand!.id, label, pay.confidence, pay.version);
      continue;
    }
    // Check band: ask the owner; …
    if (pay) {
      await raisePayLaterQuestion(…);
      await setNeedsReview(…);
    }
```
by
```ts
    // Decision 7.2: an uncertain pay-later guess is recorded anyway (editable: recategorising the debit away removes it); no waiting, no question.
    if (pay) {
      await apply(m, openstaand!.id, label, pay.confidence, pay.version);
      continue;
    }
```
(`apply` already flags `needs_review` for a confidence below the act band — keep: the "?" chip is the quiet note); at the second site delete the `else if (bandOf(confidence) !== 'act') { … continue; }` block (the `payLaterAnswer === 'no'` branch above it stays); remove the now-unused `raisePayLaterQuestion` import.
4. `answerPayLater` (`rules.ts`) is unchanged (the repair uses it).
5. `repairOutstanding.ts`:
```ts
import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { alerts, liabilities } from '@/data/schema';
import { afterLiabilityChange } from '@/data/repos/liabilityLedger';
import { answerPayLater } from '@/data/repos/rules';
import { getSetting, setSetting } from '@/data/repos/settings';

export const OUTSTANDING_MARKER = 'liabilities.derived.v1';

/** Clarity C1 decision 7, once: a pay-later question still open is applied as Yes (nothing waits any more), and every liability's remainders and balance are derived. */
export async function repairOutstanding(db: Db, now: Date): Promise<{ answered: number; recomputed: number }> {
  if ((await getSetting<string>(db, OUTSTANDING_MARKER)) === 'done') return { answered: 0, recomputed: 0 };
  const open = await db.select({ id: alerts.id }).from(alerts).where(and(eq(alerts.kind, 'paylater_question'), isNull(alerts.acknowledgedAt)));
  for (const q of open) await answerPayLater(db, q.id, true, now);
  const ls = await db.select({ id: liabilities.id }).from(liabilities).where(eq(liabilities.active, 1));
  for (const l of ls) await afterLiabilityChange(db, l.id, now);
  await setSetting(db, OUTSTANDING_MARKER, 'done');
  return { answered: open.length, recomputed: ls.length };
}
```
and call it from `runRepairs` (`await repairOutstanding(db, now).catch((e) => log.warn('outstanding repair failed', String(e).slice(0, 120)));`).

- [ ] **Step 4: Run to verify it passes** — `npx jest src/data/repos src/integrations/ai src/integrations/llm src/services/sync` → PASS; `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "feat(c1): an uncertain pay-later debit is recorded anyway; recategorising it away removes it; open questions are applied by a repair"
```

---

## Task 23: Instalments due count in left to spend, and the explain lists them

**Files:**
- Modify: `src/engine/budget.ts` (`BudgetInput` ~l.4, `safeToSpend` ~l.17, `CycleInputs` ~l.41, `CycleQuantities` ~l.51, `cycleQuantities` ~l.105–131), `src/data/repos/engineInputs.ts` (`loadCycleInputs`: the variable-spend subquery and the new instalments), `src/data/repos/cycleBatch.ts` (`loadCycleInputsMany`: the same two changes), `src/data/repos/today.ts` (`todayCounts` + `TodayCounts`), `src/hooks/useToday.ts` (`TodayInput`, `buildToday`, the loader), `src/test-utils/cycleInputs.ts`
- Test: `src/engine/__tests__/budget.test.ts` (add), `src/data/repos/__tests__/instalmentsInCycle.test.ts` (create), `src/hooks/__tests__/useToday.test.ts` (add + update one assertion)

**Interfaces:**
- Consumes: `instalmentsDue`, `DueInstalment` (T20), `loadInstalmentFacts` (T21).
- Produces:
```ts
// budget.ts
export interface BudgetInput { …existing…; instalmentsDueCents?: number }     // subtracted from the free amount (default 0)
export interface CycleInputs { …existing…; instalments: { label: string; date: string; amountCents: number }[] }
export interface CycleQuantities { …existing…; instalmentsDueCents: number; instalments: { label: string; date: string; amountCents: number }[] }
// useToday.ts
TodayInput.instalmentsDueCents?: number; TodayInput.instalments?: { label: string; date: string; amountCents: number }[]; TodayInput.liabilitiesUnknown?: boolean;
TodayModel.explain gains: instalmentsCents: number; instalments: { label: string; date: string; amountCents: number }[];
TodayModel.liabilitiesUnknown: boolean;
```

- [ ] **Step 1: Write the failing tests.**

In `src/engine/__tests__/budget.test.ts` (it imports `inputs` from `@/test-utils/cycleInputs`; add `instalments: []` to that fixture first so existing tests keep compiling):
```ts
test('instalments due in the cycle lower the free amount, once, and are listed', () => {
  const base = cycleQuantities(inputs);
  const q = cycleQuantities({ ...inputs, instalments: [{ label: 'Klarna · bol.com', date: '2026-09-18', amountCents: 10300 }, { label: 'Riverty', date: '2026-09-20', amountCents: 2000 }] });
  expect(q.instalmentsDueCents).toBe(12300);
  expect(q.safeCents).toBe(base.safeCents - 12300);
  expect(q.instalments.map((i) => i.label)).toEqual(['Klarna · bol.com', 'Riverty']);
  expect(base.instalmentsDueCents).toBe(0);
});
test('safeToSpend takes the instalments off like any other due amount', () => {
  const a = { incomeCents: 330000, fixedDueCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableSpentCents: 64270, cycle: demoCycle };
  expect(safeToSpend({ ...a, instalmentsDueCents: 10300 }).safeCents).toBe(safeToSpend(a).safeCents - 10300);
});
```
(`demoCycle` is exported from the same fixture module.)

`src/data/repos/__tests__/instalmentsInCycle.test.ts`:
```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { categories, transactions } from '@/data/schema';
import { cycleFor } from '@/engine/cycle';
import { upsertAccount } from '../import';
import { addPurchase } from '../liabilities';
import { loadCycleInputs } from '../engineInputs';
import { loadCycleInputsMany } from '../cycleBatch';

const cycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00')); // 24 Aug – 23 Sep

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const kleding = (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'kleding')))[0].id;
  return { db, accountId, kleding };
}

test('a pay-later purchase counts through its instalments, not also as spend; other variable spend still counts', async () => {
  const { db, accountId, kleding } = await setup();
  await db.insert(transactions).values({ accountId, bookingDate: '2026-09-02', amountCents: -5000, descriptionRaw: 'Zara', merchantKey: 'name:ZARA', categoryId: kleding, categorySource: 'manual', source: 'camt', dedupeHash: 'z1', createdAt: 'now' });
  await addPurchase(db, { provider: 'klarna', merchant: 'Coolblue', amountCents: 20000, plan: 'in_3', categoryId: kleding, firstDue: '2026-09-11', date: '2026-09-11' });
  const one = await loadCycleInputs(db, cycle);
  expect(one.variableSpentCents).toBe(5000);                                    // the Coolblue spend row is not counted twice
  expect(one.instalments).toEqual([{ label: 'Klarna · Coolblue', date: '2026-09-11', amountCents: 6667 }]); // the 11 Oct and 10 Nov parts fall in later cycles
  const [many] = await loadCycleInputsMany(db, [cycle]);
  expect(many.variableSpentCents).toBe(one.variableSpentCents);
  expect(many.instalments).toEqual(one.instalments);
});

test('the next cycle holds the next instalment, and the Coolblue spend row is still not variable spend there', async () => {
  const { db, kleding } = await setup();
  await addPurchase(db, { provider: 'klarna', merchant: 'Coolblue', amountCents: 20000, plan: 'in_3', categoryId: kleding, firstDue: '2026-09-11', date: '2026-09-11' });
  const next = cycleFor(24, new Date('2026-10-05T12:00:00+02:00')); // 24 Sep – 23 Oct
  const inputs = await loadCycleInputs(db, next);
  expect(inputs.instalments.map((i) => [i.date, i.amountCents])).toEqual([['2026-10-11', 6667]]);
  expect(inputs.variableSpentCents).toBe(0);
});
```
In `useToday.test.ts`: update the `explain` assertion of the first test to include `instalmentsCents: 0, instalments: []`, and add
```ts
test('instalments due lower the hero and are listed in the explain; an unknown balance is flagged', () => {
  const instalments = [{ label: 'Klarna · bol.com', date: '2026-09-18', amountCents: 10300 }];
  const m = buildToday({ ...base(), instalmentsDueCents: 10300, instalments, liabilitiesUnknown: true });
  expect(m.hero?.safeCents).toBe(41230 - 10300);
  expect(m.explain).toMatchObject({ instalmentsCents: 10300, instalments, freeCents: 41230 - 10300 });
  expect(m.liabilitiesUnknown).toBe(true);
  expect(buildToday(base()).liabilitiesUnknown).toBe(false);
});
```

- [ ] **Step 2: Run to verify they fail** — `npx jest src/engine/__tests__/budget.test.ts src/data/repos/__tests__/instalmentsInCycle.test.ts src/hooks/__tests__/useToday.test.ts` → FAIL.

- [ ] **Step 3: Implement.**
1. `budget.ts`: `BudgetInput.instalmentsDueCents?: number`; `safeToSpend`: `const safeCents = i.incomeCents - i.fixedDueCents - (i.instalmentsDueCents ?? 0) - i.provisionsCents - i.savingsCents - i.variableSpentCents;`; `CycleInputs.instalments: { label: string; date: string; amountCents: number }[]`; `CycleQuantities` gains `instalmentsDueCents` and `instalments`; in `cycleQuantities`: `const instalmentsDueCents = i.instalments.reduce((a, x) => a + x.amountCents, 0);` pass it to `safeToSpend` and return both. `src/test-utils/cycleInputs.ts`: add `instalments: [],` and grep other `CycleInputs` literals (`grep -rn "pendingPurchasesCents" src --include=*.ts*`) to add the field.
2. `engineInputs.ts` `loadCycleInputs`: in the variable subquery add the exclusion — `… where t.booking_date >= ${s} and t.booking_date <= ${e} and k.kind = 'variable' and t.commitment_id is null and t.id not in (select transaction_id from liability_purchases where transaction_id is not null)),` — and before `return`: `const instalments = instalmentsDue(await loadInstalmentFacts(db), cycle);` returned as `instalments` (import from `@/engine/outstanding` and `./liabilities`).
3. `cycleBatch.ts` `loadCycleInputsMany`: in the `sums` statement change the variable expression to `coalesce(-sum(case when k.kind = 'variable' and t.commitment_id is null and t.id not in (select transaction_id from liability_purchases where transaction_id is not null) then t.amount_cents end), 0)`; once before the return `const facts = await loadInstalmentFacts(db);` and per cycle `instalments: instalmentsDue(facts, cycle)`.
4. `today.ts` `todayCounts`: add `liabilitiesUnknown: number` (`(select count(*) from liabilities where active = 1 and balance_source = 'unknown')`) at the end of the statement and tuple, `TodayCounts.liabilitiesUnknown: boolean` = `Number(v[9]) > 0`.
5. `useToday.ts`: `TodayInput` gains the three optionals; in `buildToday`: `const instalmentsDueCents = input.instalmentsDueCents ?? 0;` passed to `safeToSpend({ …, instalmentsDueCents })`; `explain` gains `instalmentsCents: instalmentsDueCents, instalments: input.instalments ?? []`; model gains `liabilitiesUnknown: input.liabilitiesUnknown ?? state === 'outstanding-unknown'`; the loader passes `instalmentsDueCents: q?.instalmentsDueCents, instalments: q?.instalments, liabilitiesUnknown: counts.liabilitiesUnknown`. (`explain` in `TodayModel` and its other producers — demo fixtures in `src/hooks/__tests__/views.ts` — get the two new fields; the compiler lists them.)
6. `src/integrations/llm/tools/read.ts` (the `get_period_summary`-style tool that returns `q.fixedDueCents …`): add `instalments_due_cents: q.instalmentsDueCents` next to `fixed_due_cents` (grep `fixed_due_cents`), so Jev's figures agree with the screen.

- [ ] **Step 4: Run to verify they pass** — `npx jest src/engine src/data/repos src/hooks src/integrations/llm` → PASS; `npx tsc --noEmit`. (Tests that compared `cycleQuantities` outputs to literal objects gain `instalmentsDueCents: 0, instalments: []`.)

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "feat(c1): instalments due in the cycle count in left to spend (a pay-later spend row no longer counts twice) and are listed in the explain"
```

---

## Task 24: Migration 0039 — balance source for existing liabilities, the question and its flag go

**Files:**
- Modify: `src/data/migrations/0039_c1_outstanding_data.sql`
- Test: `src/data/__tests__/c1OutstandingMigration.test.ts` (create)

**Interfaces:**
- Consumes: `dbAt`, `applyMigration` (T1).
- Produces: after 0039 each liability has a `balance_source`: `unknown` where the "balance needed" flag was set; `owner` where there is no purchase, or where the stored balance differs from `opening − payments` (the owner typed it); otherwise `derived`; the settings `liability.<id>.needsBalance` are deleted; open `liability_needs_balance` alerts are acknowledged. (The runtime repair of T22 then derives the remainders.)

- [ ] **Step 1: Write the failing test** — `src/data/__tests__/c1OutstandingMigration.test.ts`:

```ts
import { applyMigration, dbAt } from './migrateTo';

const ID = 39;
test('0039 assigns a balance source to every liability and removes the balance question', () => {
  const { raw } = dbAt(ID - 1);
  const x = (s: string) => raw.exec(s);
  x(`insert into accounts (id, provider, name, currency, role, in_budget, created_at) values (1, 'camt', 'x', 'EUR', 'current', 1, 'now')`);
  x(`insert into liabilities (id, label, provider, opening_balance_cents, current_balance_cents, updated_at) values
    (1, 'Klarna', 'klarna', 0, 0, 'now'),
    (2, 'Riverty', 'riverty', 25000, 25000, 'now'),
    (3, 'in3', 'in3', 30000, 20000, 'now'),
    (4, 'Afterpay', 'afterpay', 30000, 12345, 'now')`);
  x(`insert into liability_purchases (liability_id, merchant, amount_cents, plan, instalments, remaining_cents, source, created_at) values (3, 'a', 30000, 'in_3', 3, 30000, 'mail', 'now'), (4, 'b', 30000, 'in_3', 3, 30000, 'mail', 'now')`);
  x(`insert into transactions (id, account_id, booking_date, amount_cents, description_raw, merchant_key, source, dedupe_hash, created_at) values (1, 1, '2026-09-05', -10000, 'd', 'k', 'camt', 'h1', 'now')`);
  x(`insert into liability_payments (liability_id, transaction_id, amount_cents, date) values (3, 1, 10000, '2026-09-05')`);
  x(`insert into settings (key, value, updated_at) values ('liability.1.needsBalance', '1', 'now'), ('liability.2.needsBalance', '0', 'now'), ('payday', '24', 'now')`);
  x(`insert into alerts (kind, dedupe_key, payload_json, severity, created_at) values ('liability_needs_balance', 'liability_needs_balance:1', '{}', 'info', 'now'), ('liability_due', 'ld1', '{}', 'warn', 'now')`);
  applyMigration(raw, ID);
  const src = Object.fromEntries((raw.prepare('select id, balance_source s from liabilities').all() as { id: number; s: string }[]).map((r) => [r.id, r.s]));
  expect(src).toEqual({ 1: 'unknown', 2: 'owner', 3: 'derived', 4: 'owner' });
  expect((raw.prepare(`select key from settings order by key`).all() as { key: string }[]).map((s) => s.key)).toEqual(['payday']);
  expect((raw.prepare(`select kind, acknowledged_at is not null a from alerts order by id`).all() as { kind: string; a: number }[])).toEqual([{ kind: 'liability_needs_balance', a: 1 }, { kind: 'liability_due', a: 0 }]);
});
```

- [ ] **Step 2: Run to verify it fails** — `npx jest --clearCache && npx jest src/data/__tests__/c1OutstandingMigration.test.ts` → FAIL (every row is still `derived`).

- [ ] **Step 3: Write the migration** — `src/data/migrations/0039_c1_outstanding_data.sql`:

```sql
-- Clarity C1, decision 7: Outstanding is derived. A liability that was waiting for its balance is unknown; one with no purchase, or whose stored balance is not what its purchases and payments make, was typed by the owner.
UPDATE `liabilities` SET `balance_source` = 'unknown' WHERE `id` IN (SELECT CAST(substr(`key`, 11, instr(substr(`key`, 11), '.') - 1) AS integer) FROM `settings` WHERE `key` LIKE 'liability.%.needsBalance' AND `value` = '1');--> statement-breakpoint
UPDATE `liabilities` SET `balance_source` = 'owner' WHERE `balance_source` = 'derived' AND NOT EXISTS (SELECT 1 FROM `liability_purchases` lp WHERE lp.`liability_id` = `liabilities`.`id`);--> statement-breakpoint
UPDATE `liabilities` SET `balance_source` = 'owner' WHERE `balance_source` = 'derived' AND `current_balance_cents` <> max(0, `opening_balance_cents` - COALESCE((SELECT sum(p.`amount_cents`) FROM `liability_payments` p WHERE p.`liability_id` = `liabilities`.`id`), 0));--> statement-breakpoint
DELETE FROM `settings` WHERE `key` LIKE 'liability.%.needsBalance';--> statement-breakpoint
UPDATE `alerts` SET `acknowledged_at` = datetime('now') WHERE `kind` = 'liability_needs_balance' AND `acknowledged_at` IS NULL;
```
(`liability.` is 10 characters, so the id starts at character 11.)

- [ ] **Step 4: Run to verify it passes** — `npx jest --clearCache && npx jest src/data/__tests__/c1OutstandingMigration.test.ts src/data` → PASS.

- [ ] **Step 5: Commit**

```bash
git add src/data/migrations/0039_c1_outstanding_data.sql src/data/__tests__/c1OutstandingMigration.test.ts
git commit -m "feat(c1): migration 0039 gives every liability a balance source and drops the balance question"
```

---

## Task 25: UI — Outstanding shows "balance unknown · Edit", add / edit / delete, and the explain lists the instalments

**Needs T4.** **Files:**
- Create: `src/components/sheets/LiabilityAdd.tsx`, `src/components/sheets/PurchaseEdit.tsx`
- Modify: `src/hooks/useLiabilities.ts`, `src/screens/PlanLiabilities.tsx`, `src/components/LiabilityCard.tsx`, `src/components/sheets/LiabilityEdit.tsx`, `src/components/sheets/HeroExplain.tsx`, `src/screens/Today.tsx` (both Outstanding tiles, ~l.318), `src/hooks/useLiabilityWrites.ts`, `src/components/sheets/index.ts`, `src/state/overlay.ts` (`SheetId`, `SHEET_IDS`, `DialogId`), `src/data/demo/liabilities.ts`, `src/data/repos/today.ts` (`firstUnknownLiability`), `src/hooks/useToday.ts`, `tools/design-sync/tests/routes.json`
- Test: `src/screens/__tests__/PlanLiabilities.test.tsx` (add + update), `src/components/sheets/__tests__/outstandingSheets.test.tsx` (create), `src/components/sheets/__tests__/heroExplain.test.tsx` (create), `src/hooks/__tests__/liabilitiesReal.test.ts` (update)

**Interfaces:**
- Consumes: T21 writes (`setBalance(db, id, cents|null, …)`, `clearBalance`, `addLiability`, `deleteLiability`, `updatePurchase`, `deletePurchase`), T23's explain fields, prototype ids from T4 (`balance-unknown-edit`, `use-the-calculated-balance`, `instalments-due`, `add-provider`, `delete-provider`, `delete-this-provider`, `provider-deleted`, `delete-purchase`, `delete-this-purchase`, `purchase-deleted`, `its-purchases-are-removed-with-it-kompas-will-not-add-it-again`, `it-is-removed-from-what-you-owe-the-receipt-stays`).
- Produces:
```ts
// useLiabilities.ts
LiabilityModel: { …; balanceUnknown: boolean; outstandingCents: number; edit: { liabilityId: number; label: string; currentBalanceCents: number; balanceSource: 'derived' | 'owner' | 'unknown'; instalmentCents: number | null; dueDay: number | null; firstPaymentDate: string | null } }   // needsBalance is gone
LiabilityPurchaseModel: { …; receiptId?: number; liabilityPurchaseId?: number }   // purchaseId is gone
// useLiabilityWrites.ts
useSetBalance(): mutate { liabilityId; cents: number | null; instalmentCents; dueDay }; useClearBalance(); useAddLiability(); useDeleteLiability(); useUpdatePurchase(); useDeletePurchase()
// overlay ids
SheetId += 'liability-add' | 'purchase-edit';   DialogId += 'delete-liability' | 'delete-purchase';
// today.ts
firstUnknownLiability(db): Promise<{ liabilityId: number; label: string; currentBalanceCents: number; balanceSource: 'unknown'; instalmentCents: number | null; dueDay: number | null; firstPaymentDate: string | null } | null>;
TodayModel.unknownLiability: that shape | null
```

- [ ] **Step 1: Write the failing tests.**

`PlanLiabilities.test.tsx`: update `model()` — the Klarna card gets `balanceUnknown: false` (drop `needsBalance`), `edit` gets `balanceSource: 'derived'`; purchases that had `purchaseId` use `receiptId`/`liabilityPurchaseId`; the bol.com `route` is `'/receipts/4'`; then append:
```tsx
test('a liability whose balance is unknown says so, with Edit in place of the amount', async () => {
  const m = model();
  m.liabilities = [{ ...m.liabilities[0], id: 2, label: 'Riverty', initials: 'RV', balanceUnknown: true, outstandingCents: 0, edit: { ...m.liabilities[0].edit, liabilityId: 2, balanceSource: 'unknown', currentBalanceCents: 0 } }];
  useSession.setState({ lang: 'en', demo: false });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseLiabilities.mockReturnValue({ data: m });
  const { getByText, queryByText } = await render(<PlanLiabilities />);
  expect(queryByText('€ 0')).toBeNull();
  await fireEvent.press(getByText('balance unknown · Edit'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'liability' });
});

test('Add provider opens the add sheet; a hand-added purchase opens its edit sheet', async () => {
  const m = model();
  m.purchases = [{ name: 'Coolblue', initials: 'CB', categoryKey: 'overig', amountCents: 20000, note: '3 × € 66,67', chip: null, route: null, liabilityPurchaseId: 9 }];
  useSession.setState({ lang: 'en', demo: false });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseLiabilities.mockReturnValue({ data: m });
  const { getByText } = await render(<PlanLiabilities />);
  await fireEvent.press(getByText('Add provider'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'liability-add' });
  await fireEvent.press(getByText('Coolblue'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'purchase-edit' });
});
```
(The Dutch assertions already in the file stay as they are; the card's "Adjust balance" button now reads `Edit`/`Wijzig`: update the one assertion that presses `Saldo aanpassen` to `Wijzig`.)

`outstandingSheets.test.tsx` (harness like `candidateContract.test.tsx`; mock `@/hooks/useLiabilityWrites`):
```tsx
const mockSet = jest.fn(async (_v: unknown) => undefined);
const mockClear = jest.fn(async (_id: number) => undefined);
const mockAddL = jest.fn(async (_v: unknown) => 3);
const mockDelL = jest.fn(async (_id: number) => undefined);
const mockUpdP = jest.fn(async (_v: unknown) => undefined);
const mockDelP = jest.fn(async (_id: number) => undefined);
jest.mock('@/hooks/useLiabilityWrites', () => ({
  useSetBalance: () => ({ mutateAsync: mockSet }), useClearBalance: () => ({ mutateAsync: mockClear }), useAddLiability: () => ({ mutateAsync: mockAddL }),
  useDeleteLiability: () => ({ mutateAsync: mockDelL }), useUpdatePurchase: () => ({ mutateAsync: mockUpdP }), useDeletePurchase: () => ({ mutateAsync: mockDelP }), useAddPurchase: () => ({ mutateAsync: jest.fn() }),
}));
// renderSheet, beforeEach and afterEach as in candidateContract.test.tsx (lang 'en', demo false)

test('an unknown balance is saved only when the owner types one; left empty it keeps the balance unknown', async () => {
  const { getByText } = await renderSheet(<LiabilityEdit liabilityId={2} label="Riverty" currentBalanceCents={0} balanceSource="unknown" instalmentCents={5000} dueDay={8} firstPaymentDate="2026-09-02" />);
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSet).toHaveBeenCalledWith({ liabilityId: 2, cents: null, instalmentCents: 5000, dueDay: 8 });
});

test('an owner balance can be given back to the calculation; the button only shows for one', async () => {
  const a = await renderSheet(<LiabilityEdit liabilityId={2} label="Riverty" currentBalanceCents={25000} balanceSource="owner" instalmentCents={5000} dueDay={8} firstPaymentDate={null} />);
  await act(async () => { fireEvent.press(a.getByText('Use the calculated balance')); });
  expect(mockClear).toHaveBeenCalledWith(2);
  a.unmount();
  const b = await renderSheet(<LiabilityEdit liabilityId={2} label="Riverty" currentBalanceCents={25000} balanceSource="derived" instalmentCents={null} dueDay={null} firstPaymentDate={null} />);
  expect(b.queryByText('Use the calculated balance')).toBeNull();
});

test('Delete provider asks first; the dialog\'s Delete removes it', async () => {
  const { getByText } = await renderSheet(<LiabilityEdit liabilityId={2} label="Riverty" currentBalanceCents={0} balanceSource="unknown" instalmentCents={null} dueDay={null} firstPaymentDate={null} />);
  await act(async () => { fireEvent.press(getByText('Delete provider')); });
  const d = useOverlay.getState().dialog!;
  expect(d.id).toBe('delete-liability');
  expect(mockDelL).not.toHaveBeenCalled();
  await act(async () => { await d.actions.find((a) => a.label === 'Delete')!.onPress(); });
  expect(mockDelL).toHaveBeenCalledWith(2);
});

test('Add provider needs a name; a balance is optional', async () => {
  const { getByText, getByTestId } = await renderSheet(<LiabilityAdd />);
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(getByText('Enter a provider.')).toBeTruthy();
  expect(mockAddL).not.toHaveBeenCalled();
  await fireEvent.changeText(getByTestId('liability-add-name'), 'Riverty');
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockAddL).toHaveBeenCalledWith({ label: 'Riverty', balanceCents: null, instalmentCents: null, dueDay: null });
});

test('editing a purchase saves its shop and amount; Delete purchase asks first', async () => {
  const { getByText, getByTestId } = await renderSheet(<PurchaseEdit liabilityPurchaseId={9} merchant="Coolblue" amountCents={20000} />);
  await fireEvent.changeText(getByTestId('purchase-edit-shop'), 'Coolblue.nl');
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockUpdP).toHaveBeenCalledWith({ id: 9, merchant: 'Coolblue.nl', amountCents: 20000 });
  await act(async () => { fireEvent.press(getByText('Delete purchase')); });
  expect(useOverlay.getState().dialog?.id).toBe('delete-purchase');
  expect(mockDelP).not.toHaveBeenCalled();
});
```
(imports: `LiabilityEdit`, `LiabilityAdd`, `PurchaseEdit` from `../…`; `AmountInput` has an accessibility label — set the amount fields through the same handle the existing `sheets.test.tsx` LiabilityEdit test uses at ~l.697 when a case needs an amount.)

`heroExplain.test.tsx`:
```tsx
import { render } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { HeroExplain } from '../HeroExplain';
import { useToday } from '@/hooks/useToday';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/hooks/useToday', () => ({ useToday: jest.fn() }));
const mockUseToday = useToday as unknown as jest.Mock;
const explain = (o: object) => ({ incomeCents: 330000, fixedCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableCents: 64270, instalmentsCents: 0, instalments: [], freeCents: 41230, perDayCents: 3748, days: 11, ...o });
const show = () => render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant><HeroExplain /></Sheet>)));
beforeEach(() => { useSession.setState({ lang: 'en', demo: false }); });

test('the explain lists the instalments due, each with its day, when there are some', async () => {
  mockUseToday.mockReturnValue({ data: { explain: explain({ instalmentsCents: 10300, instalments: [{ label: 'Klarna · bol.com', date: '2026-09-18', amountCents: 10300 }], freeCents: 30930 }) } });
  const { getByText } = await show();
  expect(getByText('Instalments due')).toBeTruthy();
  expect(getByText('Klarna · bol.com · 18 Sep')).toBeTruthy();
});

test('without instalments the explain has no such row', async () => {
  mockUseToday.mockReturnValue({ data: { explain: explain({}) } });
  const { queryByText } = await show();
  expect(queryByText('Instalments due')).toBeNull();
});
```

- [ ] **Step 2: Run to verify they fail** — `npx jest src/screens/__tests__/PlanLiabilities.test.tsx src/components/sheets/__tests__/outstandingSheets.test.tsx src/components/sheets/__tests__/heroExplain.test.tsx` → FAIL.

- [ ] **Step 3: Implement.**
1. `useLiabilities.ts`: `LiabilityModel` per Interfaces — `balanceUnknown: l.balanceSource === 'unknown'`, `edit.balanceSource`, the meta total counts unknown as 0 and `outstandingAtProvider(...)` is unchanged; `LiabilityPurchaseModel` carries `receiptId`/`liabilityPurchaseId`; the real-data branch calls `shareView(db, 'receipt', receiptIds)` and `shareFields(receiptId, …)`; the demo state `unknown` returns `buildLiabilities` over `DEMO_LIABILITY_UNKNOWN` and `DEMO_UNKNOWN_PURCHASES` (both added to `src/data/demo/liabilities.ts`: one Riverty `LiabilityRow` with `balanceSource: 'unknown'`, `currentBalanceCents: 0`, `nextDue: { date: '2026-10-08', cents: 5000 }`, and the single "Riverty (purchase unknown)" purchase row with `chip: 'unknown'`).
2. `LiabilityCard.tsx`: props gain `balanceUnknown: boolean`; the headline slot renders `<Press onPress={onAdjust}><Txt weight="500" color={color.brand}>{t('balance-unknown-edit', lang)}</Txt></Press>` instead of `MoneyText` when unknown; the left button's label is `t('edit', lang)` (was `adjust-balance`).
3. `PlanLiabilities.tsx`: header `right={<Button label={t('add-provider', lang)} variant="text" onPress={() => openSheet('liability-add')} />}`; `LiabilityCard` gets `balanceUnknown={l.balanceUnknown}`; `pressPurchase`: `p.receiptId != null` → `openSheet('share-item', { type: 'receipt', localId: p.receiptId, edit: { route: p.route } })` as before; else `p.liabilityPurchaseId != null` → `openSheet('purchase-edit', { liabilityPurchaseId: p.liabilityPurchaseId, merchant: p.name, amountCents: p.amountCents })`; else the existing assign branch.
4. `LiabilityEdit.tsx`: new prop `balanceSource`; `outstandingCents` starts `null` for `'unknown'` (empty field), the typed value otherwise; `onSave` → `save.mutateAsync({ liabilityId, cents: outstandingCents, instalmentCents, dueDay: d })` (a null balance keeps an unknown balance unknown); sticky bar: Save, plus (real only) `balanceSource === 'owner'` → text button `t('use-the-calculated-balance', lang)` → `clear.mutateAsync(liabilityId)` then toast `t('using-the-calculated-balance', lang)`; and a danger text button `t('delete-provider', lang)` opening `openDialog('delete-liability', { title: t('delete-this-provider', lang), body: t('its-purchases-are-removed-with-it-kompas-will-not-add-it-again', lang), actions: [Cancel (safe, autofocus), Delete → remove.mutateAsync(liabilityId); closeSheet(); toast(t('provider-deleted', lang))] })` (the `ContractEdit` dialog block is the model).
5. `LiabilityAdd.tsx` (prototype `Sheet/LiabilityAdd`): `TextField` `testID="liability-add-name"` (`t('provider', lang)`), two `AmountInput`s (balance optional, instalment optional), the day field; Save validates a non-empty name (`t('enter-a-provider', lang)` exists) and calls `useAddLiability().mutateAsync({ label, balanceCents, instalmentCents, dueDay })`, closes, toast `t('saved', lang)`; demo only closes and toasts. `PurchaseEdit.tsx` (prototype `Sheet/PurchaseEdit`): props `{ liabilityPurchaseId, merchant, amountCents }`, `TextField testID="purchase-edit-shop"`, `AmountInput`, Save → `useUpdatePurchase`, `Delete purchase` danger text button → dialog `delete-purchase` (`t('delete-this-purchase')`, `t('it-is-removed-from-what-you-owe-the-receipt-stays')`) → `useDeletePurchase`, toast `t('purchase-deleted', lang)`. Register both in `sheets/index.ts` (`'liability-add': () => require('./LiabilityAdd').LiabilityAdd`, `'purchase-edit': …`) and add the ids to `SheetId`, `SHEET_IDS`, `DialogId` in `overlay.ts`.
6. `useLiabilityWrites.ts`: `useSetBalance` takes `cents: number | null`; new hooks, each `useLiabilityWrite((db, v) => repoFn(db, …))`: `useClearBalance` (`clearBalance`), `useAddLiability` (`addLiability`), `useDeleteLiability` (`deleteLiability`), `useUpdatePurchase` (`updatePurchase(db, v.id, v)`), `useDeletePurchase` (`deletePurchase`).
7. `HeroExplain.tsx`: after the `fixed-costs-3` row, when `e.instalmentsCents > 0`, a row `{ label: t('instalments-due', lang), amountCents: e.instalmentsCents, onPress: () => { closeSheet(); router.push('/plan/outstanding'); } }`, and under it one quiet line per `e.instalments` entry: `<View …><Txt style="meta" color={color['ink-2']}>{\`${i.label} · ${formatDay(i.date, lang)}\`}</Txt><MoneyText cents={i.amountCents} size="meta" color={color['ink-2']} /></View>` (same borders as the neighbouring rows).
8. `today.ts` `firstUnknownLiability(db)` (one select of the first active liability with `balance_source = 'unknown'` plus its first payment date); `useToday.ts` puts it in `TodayModel.unknownLiability` (demo state `outstanding-unknown` gives the demo Riverty literal); `Today.tsx`: both `FigureTile kicker={t('outstanding', lang)}` tiles show, when `model.liabilitiesUnknown && model.unknownLiability`, `<Press onPress={() => openSheet('liability', model.unknownLiability)}><Txt weight="500" color={color.brand}>{t('balance-unknown-edit', lang)}</Txt></Press>` instead of the amount.
9. `routes.json`: `plan-liabilities-unknown` and `today-outstanding-unknown` → `"status": "done"`.

- [ ] **Step 4: Run to verify they pass** — `npx jest src/screens src/components src/hooks src/data` → PASS (update the tests the compiler/Jest flags for `needsBalance`, `purchaseId`, and the card's button label); `node tools/design-sync/check-drift.mjs`; `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add -A src tools
git commit -m "feat(c1): Outstanding shows balance unknown with Edit, add/edit/delete providers and purchases, and the explain lists the instalments due"
```

---

## Closing tasks — after every lane has landed (serial): T26 → T28

---

## Task 26: Delete the old machinery — pending purchases, placeholders, the order-match and stale passes, the questions, the pending term

**Files:**
- Modify: `src/data/repos/purchases.ts` (delete `insertPurchase`, `pendingPurchaseCents`, `settlePurchaseOffBank`, `dismissPurchase`, `removePlaceholder`, `setPurchaseStatus`, `countMailPurchasesBetween`, `purchasesByIds` where no caller is left; keep `ownPurchases`, `ensurePurchaseForTransaction`, `getPurchaseByTransaction`, `memberPurchasesAt`, `getPurchase` if still used), `src/data/repos/engineInputs.ts` and `cycleBatch.ts` (the `purchases … status = 'pending'` subquery), `src/engine/budget.ts` + `src/test-utils/cycleInputs.ts` + every fixture (rename `pendingPurchasesCents` to `pendingWishesCents`), `src/integrations/mail/methodCheck.ts` (`raisePaymentMethodQuestion`, `answerPaymentMethodQuestion`, `extractionOf`), `src/services/alerts/answers.ts` and `src/hooks/useInbox.ts` (the `payment_method_question` and the `paylater_question` answer entries; the alert kinds stay in `AlertKind` and `copy.ts` so stored rows still render read-only), `src/data/repos/payLater.ts` (`raisePayLaterQuestion`), `src/integrations/mail/matchQuestions.ts` (delete) and every `ORDER_MATCH`/`orderMatch` reference (`config/classifier.json`, `src/integrations/classifier/**`, eval areas), `src/integrations/mail/sync.ts` (`syncAllMail` no longer returns `stale`) and its callers, `src/services/reset.ts`, `src/services/history.ts`, `src/hooks/queryKeys.ts` if it names a purchases key only they used
- Test: `src/data/repos/__tests__/noPendingPurchases.test.ts` (create), `src/integrations/liabilities/__tests__/refundOnce.test.ts` (create), `src/services/__tests__/resetReceipts.test.ts` (extend; grep the existing reset test file under `src/services/__tests__`)

**Interfaces:**
- Consumes: every lane. Produces: no new exports. `CycleInputs.pendingWishesCents` (was `pendingPurchasesCents`): a wish marked bought, until its debit arrives; `syncAllMail(...)` returns `{ stored, matched, tasks }`.

- [ ] **Step 1: Write the failing tests.**

`noPendingPurchases.test.ts`:
```ts
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(__dirname, '../../..');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? (e.name === '__tests__' || e.name === 'migrations' ? [] : files(p)) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
});

// Clarity C1 decision 4: no placeholder transaction, no pending purchase, no order-match or stale pass, no payment-method or pay-later question.
test('the machinery for pending own orders is gone', () => {
  const banned = /\b(pendingPurchaseCents|pendingPurchasesCents|settlePurchaseOffBank|dismissPurchase|removePlaceholder|flagStalePurchases|rematchPurchases|insertPurchase|raisePaymentMethodQuestion|answerPaymentMethodQuestion|raisePayLaterQuestion|ORDER_MATCH_TASK|purchase_pending_stale)\b/;
  const offenders = files(SRC).filter((f) => banned.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(SRC, f).replace(/\\/g, '/'));
  // The alert kind names stay readable in AlertKind and the copy for rows stored before C1.
  expect(offenders.filter((f) => !['services/alerts/types.ts', 'services/alerts/copy.ts', 'services/alerts/rules.ts'].includes(f))).toEqual([]);
});
```
`refundOnce.test.ts` (Review Focus 5):
```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { liabilityPurchases, receipts, transactions } from '@/data/schema';
import { upsertAccount } from '@/data/repos/import';
import { insertMailReceipt } from '@/data/repos/receipts';
import { listLiabilities } from '@/data/repos/liabilities';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { cycleQuantities } from '@/engine/budget';
import { cycleFor } from '@/engine/cycle';
import { applyRefund } from '@/integrations/mail/match';
import { applyMailPurchase } from '../bnplCommon';
import type { Extraction } from '@/integrations/mail/extract';

const now = new Date('2026-09-13T12:00:00+02:00');
const cycle = cycleFor(24, now); // 24 Aug – 23 Sep
const mail = (o: Partial<Extraction>): Extraction => ({ kind: 'purchase', merchant: 'bol.com', order_id: '1027', purchased_at: '2026-09-11', total_cents: 10300, currency: 'EUR', payment_method: 'klarna', items: [], bnpl: { plan: 'pay_in_3', instalments: [] }, subscription: null, refund_of_order_id: null, confidence: 1, ...o });

async function order() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const id = (await insertMailReceipt(db, { merchant: 'bol.com', orderId: '1027', purchasedAt: '2026-09-11', totalCents: 10300, paymentMethod: 'klarna', messageRef: 'm', rawJson: '{}', items: [] }, now))!.id;
  await applyMailPurchase(db, { id: 'klarna', displayName: 'Klarna' }, id, mail({}), now);
  return { db, id };
}

test('a pay-later order is subtracted from left to spend once (its first instalment), not also as spend', async () => {
  const { db } = await order();
  const inputs = await loadCycleInputs(db, cycle);
  const q = cycleQuantities(inputs);
  expect(inputs.variableSpentCents).toBe(0);
  expect(q.instalmentsDueCents).toBe(3434);
  expect(q.safeCents).toBe(cycleQuantities({ ...inputs, instalments: [] }).safeCents - 3434);
});

test('a refunded pay-later order lowers what is owed once, drops its spend row and its instalments, and a second refund mail changes nothing', async () => {
  const { db, id } = await order();
  expect((await listLiabilities(db, now))[0]).toMatchObject({ currentBalanceCents: 10300, balanceSource: 'derived' });
  const refund = mail({ kind: 'refund', purchased_at: '2026-09-14', refund_of_order_id: '1027', order_id: null, bnpl: null });
  await applyRefund(db, refund, now);
  await applyRefund(db, refund, now);
  expect((await listLiabilities(db, now))[0]).toMatchObject({ currentBalanceCents: 0, balanceSource: 'unknown' });
  expect(await db.select().from(liabilityPurchases)).toHaveLength(0);
  expect(await db.select().from(transactions)).toHaveLength(0);
  expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0].refundedAt).toBe('2026-09-14');
  const inputs = await loadCycleInputs(db, cycle);
  expect([inputs.instalments, inputs.variableSpentCents]).toEqual([[], 0]);
});
```
Extend the reset test: after `resetArea(db, 'mail')` no `receipts` row with `source = 'mail'` is left, a pay-later spend transaction with dedupe `receipt:<id>` is gone, `liability_purchases.receipt_id` is null, and the setting `receipt.dismissed.x` survives a mail reset but not a receipts reset; `resetArea(db, 'transactions')` leaves each liability's balance recomputed (a derived balance does not keep payments that were deleted).

- [ ] **Step 2: Run to verify they fail** — `npx jest src/data/repos/__tests__/noPendingPurchases.test.ts src/integrations/liabilities/__tests__/refundOnce.test.ts src/services/__tests__` → FAIL (the banned names are still defined; reset still deletes `purchases`).

- [ ] **Step 3: Implement.** Work from the failing ban test — `npx jest src/data/repos/__tests__/noPendingPurchases.test.ts` lists the offending files; delete each banned symbol and what only it used, then let `npx tsc --noEmit` list the dangling imports. Specifics:
- `engineInputs.ts` / `cycleBatch.ts`: remove the `(select coalesce(sum(total_cents), 0) from purchases where origin = 'own' and status = 'pending' …)` subquery (and its tuple slot); `pendingPurchasesCents: boughtWishes ?? 0` is renamed `pendingWishesCents` everywhere (`grep -rln pendingPurchasesCents src` — engine, loaders, `cycleInputs.ts`, fixtures, tests).
- `sync.ts`: `syncAllMail` returns `{ stored, matched: linked, tasks }`; fix its callers (`grep -rn "\.stale" src`).
- `answers.ts` / `useInbox.ts`: drop the two question kinds from `QUESTION_KINDS` and the answer switch / the button list (the alerts that exist are read already: migrations 0037 and T22 acknowledged them).
- `methodCheck.ts`: keep `decideMethod`, `checkPaymentMethods`, `MethodDecision` (the ask data is what makes `recordedMethod` record the debt side); delete the question functions and `extractionOf` and the `purchases` import.
- `reset.ts`:
  - `resetPlan`: remove `sql\`update purchases set liability_id = null\``;
  - `resetReceipts`: also `dropSettings(db, 'receipt.dismissed.%')`; `update liability_purchases set receipt_id = null` and `delete from transactions where dedupe_hash like 'receipt:%'` run before `delete from receipts` (after unlinking `liability_purchases.transaction_id` of those rows);
  - `resetMail`: replace the two `purchases` deletes by
```ts
    sql`update liability_purchases set transaction_id = null, receipt_id = null where receipt_id in (select id from receipts where source = 'mail')`,
    sql`delete from transactions where dedupe_hash in (select 'receipt:' || id from receipts where source = 'mail')`,
    sql`update transactions set receipt_id = null where receipt_id in (select id from receipts where source = 'mail')`,
    sql`delete from receipt_items where receipt_id in (select id from receipts where source = 'mail')`,
    sql`delete from receipts where source = 'mail'`,
```
  and `dropSettings(db, 'mailTriage%')` (the `orderMatch.%` pattern goes);
  - `resetTransactions`: after the statements, `for (const l of await db.select({ id: liabilities.id }).from(liabilities)) await afterLiabilityChange(db, l.id, getClock()());`.
- `history.ts` `pruneHistory`: add `await db.run(sql\`update liability_purchases set receipt_id = null where receipt_id in ${oldReceipts}\`);` before `delete from receipt_items`.
- The classifier's `orderMatch` task: remove it from `config/classifier.json`, `classifierTasks`, eval areas and fixtures (`grep -rn "orderMatch\|ORDER_MATCH" config src tools`), then `npx jest src/integrations/classifier` must stay green.

- [ ] **Step 4: Run to verify they pass** — `npx tsc --noEmit`, then `npx jest src` (the whole suite: this task touches the engine, repos, mail, alerts, reset and history).
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A src config
git commit -m "refactor(c1): delete the pending-purchase, placeholder, order-match, stale and question machinery; reset and history follow receipts"
```

---

## Task 27: Drop the `contracts` table (migration 0040)

**Files:**
- Modify: `src/data/schema.ts` (delete the `contracts` table and its entry in `schema = {…}`), `src/data/demo/seed.ts` (the table lists ~l.14), `src/data/demo/fixture.ts` (the `contracts` rows if any remain), `src/data/migrations/migrations.js`
- Create (generated): `src/data/migrations/0040_drop_contracts.sql`, its snapshot
- Test: `src/data/__tests__/c1DropContracts.test.ts` (create), `src/data/__tests__/schema.test.ts` (extend)

**Interfaces:**
- Consumes: 0038 has moved every contract's facts (it reads `contracts`, so the table must still exist when 0038 runs). Produces: no `contracts` table.

- [ ] **Step 1: Write the failing tests.** In `schema.test.ts`: `test('contracts are gone: they are fixed costs now', () => { const { raw } = makeTestDb(); expect(raw.prepare("select name from sqlite_master where name = 'contracts'").all()).toEqual([]); });`. `c1DropContracts.test.ts`:
```ts
import { applyMigration, dbAt } from './migrateTo';

test('a database that still has contracts keeps their facts on the fixed costs when the table goes', () => {
  const { raw } = dbAt(37);
  raw.exec(`insert into categories (id, key, name, kind) values (1, 'energie', 'Energie', 'fixed')`);
  raw.exec(`insert into commitments (id, label, amount_cents, cadence, due_day, category_id, confirmed, active) values (1, 'Energie · Eneco', 14500, 'monthly', 1, 1, 1, 1)`);
  raw.exec(`insert into contracts (id, label, kind, provider, commitment_id, end_date, notice_days, active) values (1, 'Energie · Eneco', 'energie', 'Eneco', 1, '2027-03-01', 30, 1)`);
  applyMigration(raw, 38);
  applyMigration(raw, 39);
  applyMigration(raw, 40);
  expect(raw.prepare(`select type, provider, end_date e, notice_days n from commitments`).all()).toEqual([{ type: 'energy', provider: 'Eneco', e: '2027-03-01', n: 30 }]);
  expect(raw.prepare(`select name from sqlite_master where name = 'contracts'`).all()).toEqual([]);
});
```

- [ ] **Step 2: Run to verify they fail** — `npx jest src/data/__tests__/schema.test.ts src/data/__tests__/c1DropContracts.test.ts` → FAIL (the table exists; migration 40 has no SQL).

- [ ] **Step 3: Implement.** Delete the `contracts` table from `schema.ts` (and from the `schema` object), then `npx drizzle-kit generate --name drop_contracts` → `0040_drop_contracts.sql` (`DROP TABLE \`contracts\`;`, nothing else — open it and check), register `m0040` in `migrations.js`. Remove `'contracts'` from the demo seed's table list(s) and any leftover demo rows; `grep -rn "contracts" src --include=*.ts --include=*.tsx | grep -v "__tests__\|migrations"` must show only prose.

- [ ] **Step 4: Run to verify they pass** — `npx jest --clearCache && npx jest src/data src/integrations/backup src/services`; `npx drizzle-kit generate --name verify_noop` → "No schema changes". The backup golden fixture (`tests/fixtures/backup-golden/kmp3.b64`) is an old-shape database: its restore test must still pass (it runs every migration forward, 0036–0040 included); if it fails, the failing migration statement is named in the error — fix the migration SQL, never the fixture. `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "feat(c1): migration 0040 drops the contracts table (their facts live on the fixed costs)"
```

---

## Task 28: Gates — tsc, drift, routes, Jest, visual references and suite, emulator

**Files:**
- Modify (generated): `design/reference/{en,nl,ar}/*.png` for the screens named below; `tools/design-sync/tests/routes.json` (statuses)
- No product code. A failing gate is fixed in the task that owns the code (named in the failure), then this task is rerun.

**Interfaces:** none.

- [ ] **Step 1: Static gates**

Run: `npx tsc --noEmit && node tools/design-sync/check-drift.mjs && node tools/design-sync/gen-routes.mjs && git status --short app tools`
Expected: tsc clean; drift clean; `gen-routes.mjs` creates no stub (an empty `git status` for `app/`); every `routes.json` entry this plan added is `"status": "done"`.

- [ ] **Step 2: Jest, whole suite, serial timing suites included**

Run: `npx jest --clearCache && npm test -- --ci`
Expected: all green (the run serialises the timing suites itself). Note the final counts in the PR description.

- [ ] **Step 3: Capture the visual references for the changed screens, then run the suite.** The ids whose frames changed in T2–T4 are the diff of `design/screens.json`: `git diff main -- design/screens.json | grep '"id"'`. They are: `receipt-detail-mail`, `receipt-detail-paylater`, `receipt-detail`, `receipt-detail-note` (the Lidl label), `plan`, `plan-fixed`, `plan-fixed-ending`, `plan-fixed-detail`, `plan-fixed-detail-contract`, `plan-liabilities`, `plan-liabilities-unknown`, `today`, `today-outstanding-unknown`, `transactions`, the sheets `sh-explain`, `sh-candidate`, `sh-liability`, `sh-liability-add`, `sh-purchase-edit`, the menu (Contracts row gone), the store frames whose chips read `Shop · Lidl`, and the removed ids (their reference PNGs are deleted).

Run, in two terminals:
```
npm run visual:static
KOMPAS_APP_URL=http://localhost:8090 npm run capture
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts
```
(`capture` refreshes the references from the prototype for the listed ids in en, nl and ar; the third command is the suite, which must be green against them. If it reports a difference on a screen this plan did not change, that is a real regression: find it with `git diff main --stat -- src/screens src/components` and fix it in the owning task.)
Expected: the suite is green; `git status --short design/reference` shows only the screens listed above (added, changed, deleted).

- [ ] **Step 4: Emulator pass on the AVD `kompas-p8`** (the Pixel 7 AVD clips the status bar itself; use `kompas-p8`; Kaspersky breaks emulator TLS — pause it for live mail checks). Build and install the debug app, then walk through, in English, Dutch and Arabic (RTL), on the demo first, then on a real-shaped database restored from the old golden backup:
  1. Restore `tests/fixtures/backup-golden/kmp3.b64`'s backup (Settings → Backup → Restore): the app opens after migrations 0036–0040; Plan → Fixed costs shows the former contracts as fixed costs with an end date; Plan has no Contracts row; the side menu has none.
  2. Fixed costs → "With an end date": rows in notice order; a row with "amount unknown · Edit" opens its detail; Edit → the contract section saves type, provider, dates, notice; an end date shows the reminder sentence; the detail shows the filled section.
  3. Receipts → an order mail receipt reads "Email · bol.com" (with the name isolated in Arabic) and "Not linked to a payment yet"; add a bank debit of the same amount within three days (Add transaction or a CAMT import) and sync: the receipt links; a pay-later receipt shows the plan card and "Not pay later" removes the debt.
  4. Outstanding: a provider seen on the bank shows "balance unknown · Edit"; Edit → type a balance → "Use the calculated balance" returns to the derived figure; Add provider; delete a provider and a purchase (dialogs ask first).
  5. Today: the Outstanding tile says "balance unknown · Edit" for an unknown balance; the hero's "How is this calculated?" lists "Instalments due" with each instalment, and left to spend moved by exactly that amount.
  6. Back from every screen above returns to the previous screen.
  Record anything off as a defect in the task that owns it (T5–T25) and rerun Steps 1–4.

- [ ] **Step 5: Commit**

```bash
git add design tools/design-sync
git commit -m "test(c1): visual references for the receipts, fixed-cost and Outstanding screens"
```
(The merge to main is the orchestrator's, on these local gates, as `docs/superpowers/plans/README.md` describes.)

---

## Spec coverage

| Spec text (auto-record, 4 Oct 2026) | Where |
|---|---|
| Decision 4: an order email is a receipt (source mail), unlinked until the debit; matcher as store receipts (±1 cent, ±3 days, name/alias); the sync's rematch retries it | T5 (writer), T8 (mail step), T9 (matcher, intermediary names, rematch after the mail step) |
| Decision 4: no placeholder transaction, no pending purchase; spend counts when the debit books; `pendingPurchasesCents` no longer includes own mail orders | T8, T13 (pending variant and route gone), T26 (the pending term deleted) |
| Decision 4: pay-later orders keep their liability (amount owed, due date) and also get the receipt | T7 |
| Decision 4: `split-tx:` purchases unchanged | T10 (anchors kept, splits re-pointed), T11 |
| Decision 4: one-time migration (merged → receipt linked to the debit; pending → unlinked receipt, placeholder deleted; shared records keep working) | T10, T11 |
| Decision 5 (carried in): every receipt shows its source; ruling `Shop · <shop display name>`, `receiptSourceLabel` the only producer | T6 (+ prototype T2) |
| Decision 6: one concept — a fixed cost with optional type, provider, start/end date, notice, notes | T1 (columns), T14, T15, T18 |
| Decision 6: an end date turns on the notice reminder | T16 |
| Decision 6: detection suggests type and provider, never an end date; health-insurance year end only for health insurance; delete remembered | T14, T15, T16 |
| Decision 6: migration (contract fields onto the linked commitment; a contract with no commitment becomes one, amount from debits else 0 and marked; reminders keep firing; contracts table dropped) | T17, T27 |
| Decision 6 UI: contract section in the fixed-cost detail and sheet; Contracts becomes a Fixed-costs filter "With an end date" sorted by next notice; chat tools, alerts, backup and sharing follow | T3, T18, T19 (chat tool, alerts in T16), backup follows the migrations (T27 restore check); sharing of fixed costs is by commitment id and unchanged |
| Decision 7.1: balance derived from open purchases minus payments; unknown with Edit and no question; an owner balance wins until cleared | T1, T20, T21, T24, T25 |
| Decision 7.2: an uncertain pay-later debit is recorded anyway; recategorising away removes it | T22 (bank side), T8 (mail side, `recordedMethod`) |
| Decision 7.3: instalments due in the cycle count in left to spend (`instalmentsDueCents`) | T20, T23 |
| Decision 7.4: add, edit, delete for liabilities and their purchases; delete remembered | T21, T25 |
| Decision 7.5: prototype first: "balance unknown · Edit" on the Outstanding screen and the Today card; the explain sheet lists the instalments | T4, T25 |
| Clarity C1 row: gates, order, prototype first, visual gate green on the new frames | T28 |

