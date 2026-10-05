# Clarity C8: Sharing in the flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make partner sharing part of the everyday flow: pairing from setup and from Plan by link, QR or Wi-Fi code with no account; a Shared switch on fixed costs, receipts, transactions and shopping lists with a default share per category; your share in every figure; a balance line on Today and Plan; Settle up; sync status; and `wifi.enabled` switched on only after the two-phone check.

**Architecture:** S2 already has the shared-record engine (`src/sharing/*`, `src/data/repos/split.ts`): splits, settle-ups, the balance (`loadBalance`) and your-share for fixed costs (`applyShares`). C8 adds what S2 left out: (1) your share of shared *purchases* in the spend figures, through one SQL fragment and one partner-share reader in `src/data/repos/myShare.ts`; (2) a settle step that links the payer's own debit and records an exact bank credit without a confirm step; (3) one `setShared` write over four targets; (4) per-category default splits stored in `settings`; (5) pure helpers for the invite link, the sync line and the Mine/Shared/All filter; (6) the UI, prototype first. Nothing new is stored on a server and no new record type is shared.

**Tech Stack:** Expo SDK 57, React Native 0.86, expo-router, drizzle + expo-sqlite (better-sqlite3 in Jest), TanStack Query, Jest (`jest-expo`), Playwright visual suite, noble crypto (existing).

**Spec:** `docs/superpowers/specs/2026-10-05-clarity-design.md` section 7 (Sharing in the flow), sections 1 (Today, Plan, Money), 2 (names) and the Security section. Base code: S2 on main (`src/sharing/*`, `src/data/repos/split.ts`). Sharing-e2e lane: `C:\Work\Kompas\.superpowers\sdd\sharing-e2e\` (at writing time it holds only `brief.md` and empty `shots/`; no report and no commits exist yet).

## Rulings

- Ruling: **the sharing-e2e findings are intake, not design** — at writing time the lane had produced nothing, so this plan cannot quote them. Preflight step P2 makes every failed step of its `report.md` a failing test inside the task that owns the code (Task 3 for settle, Task 12 for pairing). Cost if wrong: one task re-opened.
- Ruling: **"by a short code" is a same-Wi-Fi join** — with no server, a typed code can only be a rendezvous on the local network. A typed code does not carry the household's invite (a public key and a nonce are about 250 bytes); it unlocks it over the Wi-Fi carrier (Task 9). The **link** (`kompas://join?p=…`, also shown as a QR on the inviter's phone) works over any carrier today and is the live path. The code entry is hidden while `wifi.enabled` is false. Cost if wrong: Task 9 and the code field in Task 12.
- Ruling: **a default share per category is a prefill, never an auto-share** — it only chooses the split the Shared sheet opens with. Silently sharing a new item would leak money data. Stored per phone in `settings` key `share.defaults` and not synced. Cost if wrong: one repo function and the sheet's initial state.
- Ruling: **your share counts in the left-to-spend family** — left to spend, spent, category budgets, Today's daily spend and Money's out/kept; shop totals (Shops, Products) stay at the bank's full amount so they match the statement and receipts. A shared purchase I paid counts my share; a shared purchase my partner paid counts my share on its day; the settle-up transfer between us is not spending. Cost if wrong: `myAmount`, `partnerShares` and their five call sites.
- Ruling: **cash is not shared in a figure** — a cash log has no split record; a cash payment can only be shared as a transaction row, which cash is not. Cost if wrong: a later migration of `cash_log` into transactions.
- Ruling: **no confirm step for a matching bank credit** (auto-record spec, "no confirm step anywhere"). S2's "proposals" become automatic when exactly one credit equals exactly one amount owed within 14 days; the Inbox gets one quiet line and the creditor can delete the settle-up on Plan → Shared. Several equal credits stay a proposal on the Settle up sheet. Cost if wrong: one wrongly settled balance, undone by deleting the row.
- Ruling: **the debtor cannot record a settle-up** (S2 ruling 8 stays). The debtor's Settle up sheet says how much to pay and that Sara's phone records it when the money arrives; the debtor's own debit is linked to the settle-up when it arrives so it is not counted twice. Cost if wrong: a new shared "paid" claim type (not recommended).
- Ruling: **the Shared switch on a shopping list is the inverse of the row's Private flag**; turning it on while the Shopping lists share type is off turns that type on (the existing `setSharedType`). Cost if wrong: Task 5 list branch.
- Ruling: **C3 names win** — Today, Plan, Money and Settings are the C3 screens. Where this plan says `src/screens/Plan.tsx` or `/plan/shared`, run `grep -rn "SharingSplit" src app` first; if C3 renamed or moved the file, use its new name and skip the move in Task 12 step 6.

## Global Constraints

- "No account, no server" for pairing; QR "carries no secret beyond the existing pairing payload"; "Sharing pairing codes are single-use and short-lived" (config `qrTtlSeconds` 600).
- "Every figure counts only your share of a shared item (left to spend, spent, Due, Can I afford it?). Money's filter is Mine · Shared · All."
- Balance copy: "You owe Sara € 42" / "Sara owes you € 42" / "You're even". Sync copy: "Synced 5 min ago", or "Waiting for Sara's phone".
- "`wifi.enabled` is switched on only after" the two-emulator run and the owner's two real phones.
- One name per idea: Shared, Your share, Household, Settle up, Transaction, Receipt, Fixed cost (EN/NL/AR from the spec table; Jouw deel / حصتك, Huishouden / الأسرة).
- Never log tokens, keys, pairing secrets, invite payloads, mail bodies or receipt raw text; log an error class name only.
- Storage key strings for secrets stay byte-identical. No hex or rgb outside `theme/`; no inline user-facing text; three languages always (AGENTS.md section 3).
- Never hand-edit `theme/`, `i18n/`, `design/`. Never take design values from `kompas-build-spec.md` section 12.2.
- Repos depend on nothing above them (AGENTS section 6): `src/data/repos/*` may import `src/sharing/*` only where S2 already does (`split.ts`); new repo code imports no service, hook or integration.
- Performance budgets (AGENTS section 7): a screen query is at most 15 statements and 10 ms on the perf seed; a phone with no split runs exactly its old statements (the `exists` short circuit in `myAmount`).
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A partner-paid shared purchase counts once.** The settle-up debit that pays it back must not count again as spending (Task 3 links it, Task 2 excludes the transfer).
2. **Removing a member mid-period.** Occurrences after removal are not split; past shared purchases still count my share. Test in Task 2 against `removeMember`.
3. **A shared debit whose bank row arrives after the split.** `ensurePurchaseForTransaction` is idempotent (`split-tx:<id>`); sharing twice, or a re-import of the same debit, must not double the share (Task 5).
4. **A phone with no household and a phone with a household but no split.** Both run the old statements and the old figures (Task 2 equality test).
5. **Both phones sync while one is offline for days.** The sync line says "Waiting for Sara's phone" and never "Synced" with a stale time (Task 7), and the balance never changes on a link (Task 3).

---

## Preflight (before Task 1)

- [ ] **P1: Branch and baseline.** From the worktree run `git status` (clean), `npx tsc --noEmit`, `npm test -- --ci`, `node tools/design-sync/check-drift.mjs`. Expected: all green. Record any red as pre-existing before editing anything.
- [ ] **P2: Intake the sharing-e2e report.** If `C:\Work\Kompas\.superpowers\sdd\sharing-e2e\report.md` exists, read it. For each step marked fail, or any fix commit on branch `sharing-e2e` (`git -C C:\Work\Kompas log --oneline main..sharing-e2e`), check that it has landed on main; if it has not, merge `sharing-e2e` first. Write each still-open finding as a failing test in the task named in the Rulings above. If the report does not exist, continue and re-check before Task 17.
- [ ] **P3: Confirm the symbols this plan relies on** (they were read at plan time; C1 to C7 may have moved them): `grep -n "export" src/data/repos/split.ts src/sharing/settle.ts src/sharing/repo.ts` shows `setSplit`, `recordSettlement`, `matchSettlements`, `loadBalance`, `setSharedType`, `setPrivate`, `getHousehold`. `grep -n "variable" src/data/repos/engineInputs.ts` shows the `variable` scalar subquery. If a name differs, use the new name in every task below.

---

### Task 1: The your-share SQL fragment and partner shares

**Files:**
- Create: `src/data/repos/myShare.ts`
- Create: `src/sharing/__tests__/harness.ts`
- Modify: `src/data/schema.ts` (the `shareSplits` table gets an index)
- Create: `src/data/migrations/NNNN_share_splits_attached_idx.sql` (generated), modify `src/data/migrations/migrations.js` (generated entry plus import)
- Test: `src/data/repos/__tests__/myShare.test.ts`

**Interfaces:**
- Consumes: `pair2`, `on`, `NOW`, `EARLY`, `Phone` from `src/sharing/testHelpers.ts`; `setSplit` from `src/data/repos/split.ts`; `ensurePurchaseForTransaction(db, transactionId, now): Promise<number>` from `src/data/repos/purchases.ts`.
- Produces:
  - `myAmount(alias?: string): SQL` — a SQL expression for a transaction row's cents as its owner counts them; equals `<alias>.amount_cents` when the row is not a shared purchase I paid.
  - `interface PartnerShare { day: string; categoryKey: string | null; cents: number }`
  - `partnerShares(db: Db, from: string, to: string): Promise<PartnerShare[]>` — my share of shared purchases another member paid, dated `since` (else the day of `updatedAt`), `from` to `to` inclusive; `[]` with no purchase split (one indexed select).
  - Test harness: `secretsMock(): object` (the module factory for `@/integrations/secrets/registry`), `seedPhone(p: Phone): Promise<{ accountId: number }>`, `debit(p, o: { accountId: number; day: string; cents: number; categoryKey?: string; key?: string }): Promise<number>`, `sharePurchase(p, txId: number, o: { payerId: string; shares: Record<string, number>; day: string }): Promise<number>`.

- [ ] **Step 1: Write the harness and the failing test**

`src/sharing/__tests__/harness.ts`:

```ts
import { eq } from 'drizzle-orm';
import { seedTaxonomy } from '@/data/seed';
import { categories, transactions } from '@/data/schema';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { ensurePurchaseForTransaction } from '@/data/repos/purchases';
import { setSplit } from '@/data/repos/split';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { NOW, on, phoneStore, type Phone } from '../testHelpers';

/** `jest.mock('@/integrations/secrets/registry', () => require('./harness').secretsMock())` in a test file that pairs phones. */
export const secretsMock = () => ({
  secretStore: () => ({
    get: async (k: string) => phoneStore().get(k) ?? null,
    set: async (k: string, v: string) => { phoneStore().set(k, v); },
    delete: async (k: string) => { phoneStore().delete(k); },
  }),
});

let n = 0;
export async function seedPhone(p: Phone): Promise<{ accountId: number }> {
  await seedTaxonomy(p.db);
  return { accountId: await upsertAccount(p.db, { iban: `NL00ABNA00000${++n}`, provider: 'camt', currency: 'EUR' }) };
}

export async function debit(p: Phone, o: { accountId: number; day: string; cents: number; categoryKey?: string; key?: string }): Promise<number> {
  const cat = (await p.db.select({ id: categories.id }).from(categories).where(eq(categories.key, o.categoryKey ?? CATEGORY_KEY.groceries)))[0].id;
  const { inserted } = await insertTransactions(p.db, [{
    accountId: o.accountId, bookingDate: o.day, amountCents: -Math.abs(o.cents), currency: 'EUR', counterpartyName: null, descriptionRaw: 'x',
    merchantKey: o.key ?? 'name:x', displayName: 'x', source: 'camt', dedupeHash: `d${++n}`, needsReview: 0, createdAt: 't', categoryId: cat, categorySource: 'manual',
  }]);
  return inserted[0];
}

/** Shares the bank debit `txId` as a purchase split: `shares` (member id to cents) must add up to the debit. */
export async function sharePurchase(p: Phone, txId: number, o: { payerId: string; shares: Record<string, number>; day: string }): Promise<number> {
  const total = Object.values(o.shares).reduce((a, b) => a + b, 0);
  const attachedId = await on(p, () => ensurePurchaseForTransaction(p.db, txId, NOW));
  return on(p, () => setSplit(p.db, { kind: 'purchase', attachedId, label: 'Groceries', amountCents: total, payerId: o.payerId, mode: 'custom', shares: o.shares, percents: Object.fromEntries(Object.entries(o.shares).map(([k, v]) => [k, (v / total) * 100])), since: o.day, categoryKey: CATEGORY_KEY.groceries }, NOW));
}

export const txRow = (p: Phone, id: number) => p.db.select().from(transactions).where(eq(transactions.id, id)).then((r) => r[0]);
```

`src/data/repos/__tests__/myShare.test.ts`:

```ts
import { sql } from 'drizzle-orm';
import { pair2, on, EARLY, NOW } from '@/sharing/testHelpers';
import { debit, seedPhone, sharePurchase } from '@/sharing/__tests__/harness';
import { myAmount, partnerShares } from '../myShare';

jest.mock('@/integrations/secrets/registry', () => require('@/sharing/__tests__/harness').secretsMock());

async function twoPhones() {
  const t = await pair2([], EARLY);
  const a = await seedPhone(t.a), b = await seedPhone(t.b);
  return { ...t, A: t.a.memberId!, B: t.b.memberId!, aAcc: a.accountId, bAcc: b.accountId };
}
const cents = async (p: { db: import('@/data/db').Db }, id: number) =>
  Number((await p.db.values<[number]>(sql`select ${myAmount('t')} from transactions t where t.id = ${id}`))[0][0]);

test('a debit I paid and shared 50/50 counts my half; an unshared debit counts in full', async () => {
  const t = await twoPhones();
  const shared = await debit(t.a, { accountId: t.aAcc, day: '2026-10-02', cents: 10000 });
  const plain = await debit(t.a, { accountId: t.aAcc, day: '2026-10-02', cents: 2500 });
  await sharePurchase(t.a, shared, { payerId: t.A, shares: { [t.A]: 5000, [t.B]: 5000 }, day: '2026-10-02' });
  expect(await cents(t.a, shared)).toBe(-5000);
  expect(await cents(t.a, plain)).toBe(-2500);
});

test('a phone with no purchase split reads the bank amount untouched', async () => {
  const t = await twoPhones();
  const id = await debit(t.a, { accountId: t.aAcc, day: '2026-10-02', cents: 4000 });
  expect(await cents(t.a, id)).toBe(-4000);
});

test('the other phone sees my purchase as a partner share, dated and categorised', async () => {
  const t = await twoPhones();
  const id = await debit(t.a, { accountId: t.aAcc, day: '2026-10-02', cents: 10000 });
  await sharePurchase(t.a, id, { payerId: t.A, shares: { [t.A]: 7000, [t.B]: 3000 }, day: '2026-10-02' });
  const { syncBoth } = require('@/sharing/testHelpers');
  await syncBoth(t.a, t.b, t.carrier);
  const got = await on(t.b, () => partnerShares(t.b.db, '2026-09-24', '2026-10-23'));
  expect(got).toEqual([{ day: '2026-10-02', categoryKey: 'boodschappen', cents: 3000 }]);
  expect(await on(t.a, () => partnerShares(t.a.db, '2026-09-24', '2026-10-23'))).toEqual([]); // I paid it: my side is myAmount
  expect(await on(t.b, () => partnerShares(t.b.db, '2026-10-03', '2026-10-23'))).toEqual([]); // outside the window
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/data/repos/__tests__/myShare.test.ts`
Expected: FAIL with "Cannot find module '../myShare'".

- [ ] **Step 3: Write the implementation and the index**

`src/data/repos/myShare.ts`:

```ts
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';

// Household sharing, "your share counts": a shared purchase's frozen shares (share_splits.shares_json, member id to cents) say what each
// member's part of it is. Two readers: myAmount for a bank debit this phone's owner paid, partnerShares for a shared purchase another member paid.

const ME = sql`(select my_member_id from share_household limit 1)`;

/**
 * A transaction row's cents as its owner counts them. A debit I paid that is the bank row of a shared purchase counts my frozen share (negative);
 * every other row, and every phone with no purchase split, reads `<alias>.amount_cents` (the uncorrelated `not exists` is evaluated once).
 * `alias` is a SQL identifier chosen by the caller, never user input.
 */
export const myAmount = (alias = 't'): SQL => {
  const a = sql.raw(alias);
  return sql`case when not exists (select 1 from share_splits where kind = 'purchase') then ${a}.amount_cents else coalesce(
    (select case when s.payer_id = ${ME} then -cast(json_extract(s.shares_json, '$."' || ${ME} || '"') as integer) end
       from purchases p join share_splits s on s.kind = 'purchase' and s.attached_id = p.id
      where p.transaction_id = ${a}.id and p.origin = 'own' and s.shares_json is not null limit 1),
    ${a}.amount_cents) end`;
};

export interface PartnerShare { day: string; categoryKey: string | null; cents: number }

/** My share of the shared purchases another member paid, by day, inside [from, to]. They cost me money the bank row of mine never shows. */
export async function partnerShares(db: Db, from: string, to: string): Promise<PartnerShare[]> {
  if (!(await db.values(sql`select 1 from share_splits where kind = 'purchase' limit 1`)).length) return [];
  const rows = await db.values<[string, string | null, number | null]>(sql`
    select coalesce(s.since, substr(s.updated_at, 1, 10)), s.category_key, cast(json_extract(s.shares_json, '$."' || ${ME} || '"') as integer)
    from share_splits s
    where s.kind = 'purchase' and s.payer_id <> ${ME} and s.shares_json is not null
      and coalesce(s.since, substr(s.updated_at, 1, 10)) >= ${from} and coalesce(s.since, substr(s.updated_at, 1, 10)) <= ${to}
    order by 1, s.id`);
  return (rows as unknown as [string, string | null, number | null][]).flatMap(([day, categoryKey, cents]) => (cents && cents > 0 ? [{ day, categoryKey, cents: Number(cents) }] : []));
}
```

In `src/data/schema.ts` change the end of `shareSplits` from `});` to:

```ts
}, (t) => [index('share_splits_attached_idx').on(t.kind, t.attachedId)]);
```

Then generate the migration (the brief's recipe): `npx drizzle-kit generate --name share_splits_attached_idx`. Open the generated `.sql`; it must contain only `CREATE INDEX share_splits_attached_idx ON share_splits (kind, attached_id);` (no data part). Add its import and entry to `src/data/migrations/migrations.js` exactly like the previous entry. Run `npx jest --clearCache` (Jest caches `.sql` files). Verify: `npx drizzle-kit generate --name verify_noop` must create no new file (delete it if it did, and fix the schema or the migration).

- [ ] **Step 4: Run the test to see it pass**

Run: `npx jest src/data/repos/__tests__/myShare.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Commit**

```bash
git add src/data/repos/myShare.ts src/data/repos/__tests__/myShare.test.ts src/sharing/__tests__/harness.ts src/data/schema.ts src/data/migrations
git commit -m "Sharing: your share of a shared purchase as one SQL fragment and a partner-share reader" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Your share in left to spend, spent, budgets and daily spend

**Files:**
- Modify: `src/data/repos/engineInputs.ts` (`loadCycleInputs`, the two `transactions` sums and the return)
- Modify: `src/data/repos/cycleBatch.ts` (`loadCycleInputsMany`, `categoryActualsMany`, `categorySpendMany`)
- Modify: `src/data/repos/budgets.ts` (`listBudgetsWithSpend`)
- Modify: `src/data/repos/today.ts` (`dailySpend`)
- Test: `src/data/repos/__tests__/myShareFigures.test.ts`

**Interfaces:**
- Consumes: `myAmount`, `partnerShares` (Task 1); `harness` (Task 1); `loadCycleInputs(db, cycle): Promise<CycleInputs>`, `loadCycleInputsMany(db, cycles): Promise<CycleInputs[]>`, `listBudgetsWithSpend(db, start, end, household?)`, `dailySpend(db, cycleStart, today): Promise<number[]>`.
- Produces: no new exports. Behavioural contract: `CycleInputs.variableSpentCents`, `BudgetWithSpend.spentCents` and `dailySpend` count `myAmount` for own debits plus `partnerShares` for the same window; results are identical to today for a phone with no purchase split.

- [ ] **Step 1: Write the failing test**

`src/data/repos/__tests__/myShareFigures.test.ts`:

```ts
import { pair2, on, syncBoth, EARLY } from '@/sharing/testHelpers';
import { debit, seedPhone, sharePurchase } from '@/sharing/__tests__/harness';
import { loadCycleInputs } from '../engineInputs';
import { loadCycleInputsMany } from '../cycleBatch';
import { listBudgetsWithSpend } from '../budgets';
import { dailySpend } from '../today';
import { removeMember } from '@/sharing/household';

jest.mock('@/integrations/secrets/registry', () => require('@/sharing/__tests__/harness').secretsMock());

const cycle = { start: '2026-09-24', end: '2026-10-23', days: 30, elapsed: 10, left: 20, nextPayday: '2026-10-24' };

async function shared() {
  const t = await pair2([], EARLY);
  const a = await seedPhone(t.a), b = await seedPhone(t.b);
  const A = t.a.memberId!, B = t.b.memberId!;
  const own = await debit(t.a, { accountId: a.accountId, day: '2026-10-02', cents: 10000 });            // A pays 100,00, A's half is 50,00
  await debit(t.a, { accountId: a.accountId, day: '2026-10-03', cents: 2000 });                          // plain, 20,00
  await sharePurchase(t.a, own, { payerId: A, shares: { [A]: 5000, [B]: 5000 }, day: '2026-10-02' });
  await syncBoth(t.a, t.b, t.carrier);
  return { ...t, A, B, b };
}

test('the payer counts their half, plain debits in full', async () => {
  const t = await shared();
  const q = await on(t.a, () => loadCycleInputs(t.a.db, cycle));
  expect(q.variableSpentCents).toBe(5000 + 2000);
  const many = (await on(t.a, () => loadCycleInputsMany(t.a.db, [cycle])))[0];
  expect(many.variableSpentCents).toBe(7000);
});

test('the other member counts their half of what the payer bought, on its day and in its category', async () => {
  const t = await shared();
  expect((await on(t.b, () => loadCycleInputs(t.b.db, cycle))).variableSpentCents).toBe(5000);
  expect((await on(t.b, () => loadCycleInputsMany(t.b.db, [cycle])))[0].variableSpentCents).toBe(5000);
  const groceries = (await on(t.b, () => listBudgetsWithSpend(t.b.db, cycle.start, cycle.end))).find((x) => x.key === 'boodschappen');
  if (groceries) expect(groceries.spentCents).toBe(5000);
  const days = await on(t.b, () => dailySpend(t.b.db, '2026-10-01', '2026-10-03'));
  expect(days).toEqual([0, 5000, 0]);
});

test('without any split the figures are exactly the bank rows', async () => {
  const t = await pair2([], EARLY);
  const a = await seedPhone(t.a);
  await debit(t.a, { accountId: a.accountId, day: '2026-10-02', cents: 10000 });
  expect((await on(t.a, () => loadCycleInputs(t.a.db, cycle))).variableSpentCents).toBe(10000);
  expect(await on(t.a, () => dailySpend(t.a.db, '2026-10-01', '2026-10-03'))).toEqual([0, 10000, 0]);
});

test('a member who left: the past shared purchase still counts my share', async () => {
  const t = await shared();
  await on(t.a, () => removeMember(t.a.db, t.B, t.carrier, new Date('2026-10-05T10:00:00Z')));
  expect((await on(t.a, () => loadCycleInputs(t.a.db, cycle))).variableSpentCents).toBe(7000);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/data/repos/__tests__/myShareFigures.test.ts`
Expected: FAIL (payer's `variableSpentCents` is 12000, the other member's is 0).

- [ ] **Step 3: Implement at the five sites**

`src/data/repos/engineInputs.ts`: add `import { myAmount, partnerShares } from './myShare';`. In the scalar block replace the two `transactions t join categories k` subqueries (the variable one and the cash one) so that `sum(t.amount_cents)` becomes `sum(${myAmount('t')})`:

```ts
    (select coalesce(-sum(${myAmount('t')}), 0) from transactions t join categories k on k.id = t.category_id where t.booking_date >= ${s} and t.booking_date <= ${e} and k.kind = 'variable' and t.commitment_id is null),
```

(keep the rest of that line exactly as it is today; the cash subquery on `k.key = contant` stays on raw `amount_cents`, an ATM withdrawal is never shared). After the destructuring of `received, variable, …` add:

```ts
  const owedShare = (await partnerShares(db, s, e)).reduce((a, x) => a + x.cents, 0);
```

and in the returned object change `variableSpentCents: Math.max(0, (variable ?? 0) - (cash ? atm ?? 0 : 0)),` to:

```ts
    variableSpentCents: Math.max(0, (variable ?? 0) - (cash ? atm ?? 0 : 0)) + owedShare,
```

`src/data/repos/cycleBatch.ts` (`loadCycleInputsMany`): import the same two names; in the `sums` statement change the `variable` column to `coalesce(-sum(case when k.kind = 'variable' and t.commitment_id is null then ${myAmount('t')} end), 0)`. Before the final `cycles.map`, add:

```ts
  const owed = await partnerShares(db, cycles.reduce((m, c) => (c.start < m ? c.start : m), cycles[0].start), cycles.reduce((m, c) => (c.end > m ? c.end : m), cycles[0].end));
  const owedIn = (c: Cycle) => owed.filter((x) => x.day >= c.start && x.day <= c.end).reduce((a, x) => a + x.cents, 0);
```

and the return line becomes `variableSpentCents: Math.max(0, variable - (cash ? atm : 0)) + owedIn(cycle),`. In `categoryActualsMany` and `categorySpendMany` replace `-coalesce(sum(t.amount_cents), 0)` by `-coalesce(sum(${myAmount('t')}), 0)` and add the partner share of the same category and window to `spent` (for `categoryActualsMany`: after the cash loop, `for (const x of owed) { const i = cycles.findIndex((c) => x.day >= c.start && x.day <= c.end); const id = x.categoryKey ? catId.get(x.categoryKey) : undefined; if (i >= 0 && id != null) add(i, id, x.cents); }` where `owed` is read as above and `catId` is `new Map(rowsOf<[number, string]>(await db.values(sql\`select id, key from categories\`)).map(([id, key]) => [key, id]))`; for `categorySpendMany` add the cents whose `categoryKey === categoryKey`).

`src/data/repos/budgets.ts` (`listBudgetsWithSpend`): replace `-coalesce(sum(t.amount_cents), 0)` with `-coalesce(sum(${myAmount('t')}), 0)`, import `myAmount, partnerShares`, and after `rows` is read add `const owed = await partnerShares(db, cycleStart, cycleEnd);`. In the final `.map` change `spentCents: Number(spent) + Number(cash)` to `spentCents: Number(spent) + Number(cash) + owed.filter((x) => x.categoryKey === key).reduce((a, x) => a + x.cents, 0)`.

`src/data/repos/today.ts` (`dailySpend`): change `-sum(t.amount_cents)` to `-sum(${myAmount('t')})`, import both names, and after the `for` loop that fills `out` add:

```ts
  for (const x of await partnerShares(db, cycleStart, today)) { const i = daysBetween(cycleStart, x.day); if (i >= 0 && i < out.length) out[i] += x.cents; }
```

- [ ] **Step 4: Run the tests and the perf suites**

Run: `npx jest src/data/repos/__tests__/myShareFigures.test.ts src/data/repos/__tests__/myShare.test.ts`
Expected: PASS.
Run: `npx jest --runInBand --testPathIgnorePatterns=/node_modules/ src/hooks/__tests__/hooks.perf.test.ts`
Expected: PASS within the existing budgets (a phone with no split runs the old statements; the new ones add at most one indexed select).

- [ ] **Step 5: Commit**

```bash
git add src/data/repos src/sharing/__tests__
git commit -m "Sharing: left to spend, budgets and daily spend count your share of shared purchases" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Settle-up step: link the payer's debit, record an exact credit, delete

**Files:**
- Modify: `src/sharing/settle.ts` (add `matchSettlementDebits`, `autoSettleFromCredits`, `settleStep`)
- Modify: `src/data/repos/split.ts` (add `deleteSettlement`)
- Modify: `src/services/sync/appSync.ts:68-70` (wire `settleStep`)
- Modify: `src/services/alerts/types.ts`, `rules.ts`, `copy.ts`, `src/services/notifications/settings.ts` (the `settle_recorded` kind)
- Test: `src/sharing/__tests__/settleStep.test.ts`

**Interfaces:**
- Consumes: `matchSettlements(db, now): Promise<{ linked: number }>`, `loadBalance(db, now)`, `proposeCredits(owed, credits)`, `linkSettlement(db, settleId, transactionId)`, `recordSettlement(db, s, now)` (S2); `raiseAlert(db, draft, now)` from `src/data/repos/alerts.ts`; `listCreditsAround(db, date, days)`.
- Produces:
  - `matchSettlementDebits(db: Db, now: Date): Promise<{ linked: number }>` — the debtor's side: links each unlinked settle-up *from me* to my own debit of the same amount within `MATCH_WINDOW_DAYS`, claimed by nothing, and files it as a transfer when it was uncategorised.
  - `autoSettleFromCredits(db: Db, now: Date): Promise<{ recorded: number }>` — the creditor's side: for each member who owes me, when exactly one unclaimed credit equals the amount owed (and no other credit does), records and links the settle-up and raises one `settle_recorded` Inbox line.
  - `settleStep(db: Db, now: Date): Promise<{ linked: number }>` — runs the three matchers in that order and returns the number of rows linked or recorded.
  - `deleteSettlement(db: Db, shareId: string, now: Date): Promise<void>` — the creditor deletes a settle-up they recorded (a tombstone for the others).
  - `AlertKind` gains `'settle_recorded'`; payload `{ name: string; amountCents: number }`, route `'/plan/shared'`, Inbox only.

- [ ] **Step 1: Write the failing tests**

`src/sharing/__tests__/settleStep.test.ts`:

```ts
import { eq } from 'drizzle-orm';
import { alerts, shareSettlements } from '@/data/schema';
import { listSettlements } from '@/data/repos/split';
import { debit, seedPhone, sharePurchase, txRow } from './harness';
import { EARLY, NOW, on, pair2, syncBoth } from '../testHelpers';
import { insertTransactions } from '@/data/repos/import';
import { autoSettleFromCredits, loadBalance, matchSettlementDebits, settleStep } from '../settle';
import { deleteSettlement } from '@/data/repos/split';

jest.mock('@/integrations/secrets/registry', () => require('./harness').secretsMock());

async function aOwesNothingBOwesA() {
  const t = await pair2([], EARLY);
  const a = await seedPhone(t.a), b = await seedPhone(t.b);
  const A = t.a.memberId!, B = t.b.memberId!;
  const tx = await debit(t.a, { accountId: a.accountId, day: '2026-10-01', cents: 8000 });
  await sharePurchase(t.a, tx, { payerId: A, shares: { [A]: 4000, [B]: 4000 }, day: '2026-10-01' }); // B owes A 40,00
  await syncBoth(t.a, t.b, t.carrier);
  return { ...t, A, B, aAcc: a.accountId, bAcc: b.accountId };
}
const credit = (p: Parameters<typeof insertTransactions>[0], accountId: number, day: string, cents: number, n: string) =>
  insertTransactions(p, [{ accountId, bookingDate: day, amountCents: cents, currency: 'EUR', counterpartyName: null, descriptionRaw: 'x', merchantKey: 'name:x', displayName: 'x', source: 'camt', dedupeHash: n, needsReview: 0, createdAt: 't' }]).then((r) => r.inserted[0]);

test('one credit equal to what B owes is recorded and linked at once, with one quiet Inbox line', async () => {
  const t = await aOwesNothingBOwesA();
  const id = await credit(t.a.db, t.aAcc, '2026-10-03', 4000, 'c1');
  const r = await on(t.a, () => autoSettleFromCredits(t.a.db, NOW));
  expect(r.recorded).toBe(1);
  const s = (await listSettlements(t.a.db))[0];
  expect(s).toMatchObject({ fromId: t.B, toId: t.A, amountCents: 4000, transactionId: id });
  expect((await loadBalance(t.a.db, NOW))!.rows[0].cents).toBe(0);
  expect((await t.a.db.select().from(alerts).where(eq(alerts.kind, 'settle_recorded'))).length).toBe(1);
  expect((await on(t.a, () => autoSettleFromCredits(t.a.db, NOW))).recorded).toBe(0); // idempotent
});

test('two equal credits are not guessed: nothing is recorded', async () => {
  const t = await aOwesNothingBOwesA();
  await credit(t.a.db, t.aAcc, '2026-10-03', 4000, 'c1');
  await credit(t.a.db, t.aAcc, '2026-10-04', 4000, 'c2');
  expect((await on(t.a, () => autoSettleFromCredits(t.a.db, NOW))).recorded).toBe(0);
  expect((await listSettlements(t.a.db)).length).toBe(0);
});

test('the debtor: after the settle-up arrives, B own debit of that amount is linked and filed as a transfer, so it is not spending', async () => {
  const t = await aOwesNothingBOwesA();
  await credit(t.a.db, t.aAcc, '2026-10-03', 4000, 'c1');
  await on(t.a, () => autoSettleFromCredits(t.a.db, NOW));
  await syncBoth(t.a, t.b, t.carrier);
  const paid = await debit(t.b, { accountId: t.bAcc, day: '2026-10-03', cents: 4000, categoryKey: 'overig' });
  const r = await on(t.b, () => matchSettlementDebits(t.b.db, NOW));
  expect(r.linked).toBe(1);
  expect((await t.b.db.select().from(shareSettlements))[0].transactionId).toBe(paid);
  expect((await txRow(t.b, paid)).categoryId).not.toBeNull();
  expect((await on(t.b, () => matchSettlementDebits(t.b.db, NOW))).linked).toBe(0);
});

test('settleStep runs all three and the creditor can delete the row; the balance returns', async () => {
  const t = await aOwesNothingBOwesA();
  await credit(t.a.db, t.aAcc, '2026-10-03', 4000, 'c1');
  expect((await on(t.a, () => settleStep(t.a.db, NOW))).linked).toBeGreaterThan(0);
  const s = (await listSettlements(t.a.db))[0];
  await on(t.a, () => deleteSettlement(t.a.db, s.shareId!, NOW));
  expect((await listSettlements(t.a.db)).length).toBe(0);
  expect((await loadBalance(t.a.db, NOW))!.rows[0].cents).toBe(4000);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/sharing/__tests__/settleStep.test.ts`
Expected: FAIL with "autoSettleFromCredits is not a function" (and `settle_recorded` not an AlertKind at the type level).

- [ ] **Step 3: Implement**

`src/sharing/settle.ts`, append (imports: `lt`, `eq`, `and`, `isNull`, `gte`, `between` already come from `drizzle-orm` there; add `raiseAlert` from `@/data/repos/alerts`, `recordSettlement` from `@/data/repos/split` if not imported, `transactions`, `shareSettlements`, `categories` from the schema):

```ts
const claimed = (db: Db) => db.select({ id: shareSettlements.transactionId }).from(shareSettlements).where(isNotNull(shareSettlements.transactionId));

/** The debtor's side of a settle-up: my own debit of the same amount, within the match window, claimed by nothing, is linked and (when nobody categorised it) filed as a transfer. */
export const matchSettlementDebits = (db: Db, now: Date): Promise<{ linked: number }> => withShareLock(async () => {
  const h = await getHousehold(db);
  if (!h) return { linked: 0 };
  const open = await db.select().from(shareSettlements).where(and(eq(shareSettlements.fromId, h.myMemberId), isNull(shareSettlements.transactionId), gte(shareSettlements.day, addDays(amsterdamDay(now), -(MATCH_WINDOW_DAYS + 7))))).orderBy(asc(shareSettlements.id));
  if (!open.length) return { linked: 0 };
  const taken = new Set((await claimed(db)).map((r) => r.id));
  const transfer = (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, CATEGORY_KEY.transfer)).limit(1))[0]?.id ?? null;
  let linked = 0;
  for (const s of open) {
    const rows = await db.select({ id: transactions.id, categoryId: transactions.categoryId, categorySource: transactions.categorySource }).from(transactions)
      .where(and(eq(transactions.amountCents, -s.amountCents), gte(transactions.bookingDate, addDays(s.day, -MATCH_WINDOW_DAYS)), lte(transactions.bookingDate, addDays(s.day, MATCH_WINDOW_DAYS)))).orderBy(asc(transactions.id));
    const c = rows.find((r) => !taken.has(r.id));
    if (!c) continue;
    await db.update(shareSettlements).set({ transactionId: c.id }).where(eq(shareSettlements.id, s.id));
    if (transfer != null && (c.categoryId == null || c.categorySource == null)) await db.update(transactions).set({ categoryId: transfer, categorySource: 'rule', promptVersion: null }).where(eq(transactions.id, c.id));
    taken.add(c.id);
    linked++;
  }
  return { linked };
});

/** The creditor's side without a confirm step: exactly one unclaimed credit equal to exactly what one member owes is recorded and linked, and said once in the Inbox. */
export const autoSettleFromCredits = (db: Db, now: Date): Promise<{ recorded: number }> => withShareLock(async () => {
  const v = await loadBalance(db, now);
  if (!v) return { recorded: 0 };
  const owed = v.rows.filter((r) => r.cents > 0);
  if (!owed.length) return { recorded: 0 };
  const taken = new Set((await claimed(db)).map((r) => r.id));
  const today = amsterdamDay(now);
  const credits = (await listCreditsAround(db, addDays(today, -7), 7)).filter((c) => !taken.has(c.id));
  let recorded = 0;
  for (const r of owed) {
    if (owed.filter((o) => o.cents === r.cents).length !== 1) continue; // two members owe the same: ambiguous
    const same = credits.filter((c) => c.amountCents === r.cents);
    if (same.length !== 1) continue; // none, or several equal credits: the Settle up sheet proposes, nobody guesses
    const c = same[0];
    const id = await recordSettlement(db, { fromId: r.memberId, toId: v.me, amountCents: c.amountCents, day: c.bookingDate }, now);
    await linkSettlementNow(db, id, c);
    await raiseAlert(db, { kind: 'settle_recorded', dedupeKey: `settle_recorded:${id}`, severity: 'info', payload: { name: r.name, amountCents: c.amountCents }, scheduleAt: null, route: '/plan/shared' }, now);
    recorded++;
  }
  return { recorded };
});

/** The three matchers in order; the number is what the sync summary counts as moved. */
export async function settleStep(db: Db, now: Date): Promise<{ linked: number }> {
  const a = await matchSettlements(db, now);
  const b = await matchSettlementDebits(db, now);
  const c = await autoSettleFromCredits(db, now);
  return { linked: a.linked + b.linked + c.recorded };
}
```

One helper detail: `recordSettlement` and `linkSettlement` both take `withShareLock`, which is not re-entrant, so inside the lock use a local `linkSettlementNow(db, settleId, credit)` that is `link(db, settleId, credit, transferId)` with the transfer category looked up as in `linkSettlement` (extract the three lines that find `transfer` into a `transferId(db)` helper used by all four callers) and call the *inner* of record: split `recordSettlementNow` is not exported today, so export it from `src/data/repos/split.ts` (`export async function recordSettlementNow`) and call that.

`src/data/repos/split.ts`, add:

```ts
/** The member who recorded a settle-up deletes it (a mistaken credit match, a settle-up undone): a tombstone for the others, then the row goes. The balance reads the table, so it returns. */
export async function deleteSettlement(db: Db, shareId: string, now: Date): Promise<void> {
  await withShareLock(async () => {
    const row = (await db.select({ id: shareSettlements.id, toId: shareSettlements.toId }).from(shareSettlements).where(eq(shareSettlements.shareId, shareId)).limit(1))[0];
    const h = await getHousehold(db);
    if (!row || !h || row.toId !== h.myMemberId) return; // only the receiver's phone owns it
    await recordLocalChange(db, 'settle', row.id, 'deleted', now);
    await db.delete(shareSettlements).where(eq(shareSettlements.id, row.id));
  });
}
```

`src/services/alerts/types.ts`: add `| 'settle_recorded'` to `AlertKind`. `rules.ts`: add `settle_recorded: () => [],` (an event, like `refund_received`). `copy.ts`: add the case `settle_recorded` returning `{ title: c.settleRecorded(str(p.name), eur(p.amountCents, lang), lang), body: t('plan-shared-shows-the-balance', lang), ...none }`; the sentence goes in `src/i18n/compose.ts` as `settleRecorded` ("Sara's € 40 recorded as settled") and its strings are added in Task 11 (prototype first). `notifications/settings.ts`: map `settle_recorded: 'fixed'` is wrong (it is Inbox only); add it to the same group as `refund_received` (read that file and follow the existing entry for `refund_received`).

`src/services/sync/appSync.ts`: change the import to `import { matchSettlements, settleStep } from '@/sharing/settle';` and the two wiring lines to:

```ts
    share: async (db, now) => { const r = await runShareSync(db, await householdCarrier(db), now); return { ...r, linked: (await matchSettlements(db, now)).linked }; },
    settle: (db, now) => settleStep(db, now),
```

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/sharing src/services/alerts src/services/sync`
Expected: PASS (the alert copy test that enumerates every `AlertKind` passes once `settle_recorded` has a copy case; if `copy.test.ts` fails on a missing i18n id, add the id in Task 11 and re-run there).

- [ ] **Step 5: Commit**

```bash
git add src/sharing src/data/repos/split.ts src/services
git commit -m "Sharing: settle-up step links the payer's debit, records an exact credit and can be deleted" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: A default share per category

**Files:**
- Create: `src/sharing/defaults.ts`
- Test: `src/sharing/__tests__/defaults.test.ts`

**Interfaces:**
- Consumes: `getSetting<T>(db, key)`, `setSetting<T>(db, key, value)`, `deleteSetting(db, key)` from `src/data/repos/settings.ts`.
- Produces:
  - `type DefaultSplit = { mode: 'equal' } | { mode: 'income' } | { mode: 'custom'; percents: Record<string, number> }`
  - `getShareDefaults(db: Db): Promise<Record<string, DefaultSplit>>` — by category key.
  - `setShareDefault(db: Db, categoryKey: string, split: DefaultSplit | null): Promise<void>` — `null` clears it.
  - `defaultFor(defaults: Record<string, DefaultSplit>, categoryKey: string | null): DefaultSplit` — the category's default, else `{ mode: 'equal' }`.
  - `SHARE_DEFAULTS_KEY = 'share.defaults'`.

- [ ] **Step 1: Write the failing test**

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { defaultFor, getShareDefaults, setShareDefault, SHARE_DEFAULTS_KEY } from '../defaults';
import { getSetting } from '@/data/repos/settings';

test('a default is stored per category and read back; none means half', async () => {
  const { db } = makeTestDb();
  expect(await getShareDefaults(db)).toEqual({});
  await setShareDefault(db, 'boodschappen', { mode: 'income' });
  await setShareDefault(db, 'uiteten', { mode: 'custom', percents: { a: 60, b: 40 } });
  const d = await getShareDefaults(db);
  expect(defaultFor(d, 'boodschappen')).toEqual({ mode: 'income' });
  expect(defaultFor(d, 'uiteten')).toEqual({ mode: 'custom', percents: { a: 60, b: 40 } });
  expect(defaultFor(d, 'kleding')).toEqual({ mode: 'equal' });
  expect(defaultFor(d, null)).toEqual({ mode: 'equal' });
});

test('clearing removes it; a custom default must add up to 100', async () => {
  const { db } = makeTestDb();
  await setShareDefault(db, 'boodschappen', { mode: 'income' });
  await setShareDefault(db, 'boodschappen', null);
  expect(await getShareDefaults(db)).toEqual({});
  await expect(setShareDefault(db, 'uiteten', { mode: 'custom', percents: { a: 60, b: 30 } })).rejects.toThrow('percents');
  expect(await getSetting(db, SHARE_DEFAULTS_KEY)).toBeNull();
});

test('a stored value that is not a map reads as no defaults', async () => {
  const { db } = makeTestDb();
  const { setSetting } = require('@/data/repos/settings');
  await setSetting(db, SHARE_DEFAULTS_KEY, 'junk');
  expect(await getShareDefaults(db)).toEqual({});
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/sharing/__tests__/defaults.test.ts`
Expected: FAIL with "Cannot find module '../defaults'".

- [ ] **Step 3: Implement**

```ts
import type { Db } from '@/data/db';
import { deleteSetting, getSetting, setSetting } from '@/data/repos/settings';

export const SHARE_DEFAULTS_KEY = 'share.defaults';
export type DefaultSplit = { mode: 'equal' } | { mode: 'income' } | { mode: 'custom'; percents: Record<string, number> };

const valid = (v: unknown): v is DefaultSplit => {
  if (!v || typeof v !== 'object') return false;
  const m = (v as { mode?: unknown }).mode;
  if (m === 'equal' || m === 'income') return true;
  const p = (v as { percents?: unknown }).percents;
  return m === 'custom' && !!p && typeof p === 'object' && Object.values(p as Record<string, unknown>).every((x) => typeof x === 'number' && x >= 0) && Math.abs(Object.values(p as Record<string, number>).reduce((a, b) => a + b, 0) - 100) < 0.001;
};

export async function getShareDefaults(db: Db): Promise<Record<string, DefaultSplit>> {
  const raw = await getSetting<unknown>(db, SHARE_DEFAULTS_KEY);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([, v]) => valid(v))) as Record<string, DefaultSplit>;
}

/** One category's default (null clears it). Local to this phone: it is not a shared record. */
export async function setShareDefault(db: Db, categoryKey: string, split: DefaultSplit | null): Promise<void> {
  if (split && !valid(split)) throw new Error('share defaults: percents must add up to 100');
  const all = await getShareDefaults(db);
  if (split) all[categoryKey] = split; else delete all[categoryKey];
  if (Object.keys(all).length) await setSetting(db, SHARE_DEFAULTS_KEY, all); else await deleteSetting(db, SHARE_DEFAULTS_KEY);
}

export const defaultFor = (d: Record<string, DefaultSplit>, categoryKey: string | null): DefaultSplit => (categoryKey && d[categoryKey]) || { mode: 'equal' };
```

- [ ] **Step 4: Run the test**

Run: `npx jest src/sharing/__tests__/defaults.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Commit**

```bash
git add src/sharing/defaults.ts src/sharing/__tests__/defaults.test.ts
git commit -m "Sharing: a default split per category, stored on this phone" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: One Shared switch over four targets

**Files:**
- Create: `src/sharing/shareTarget.ts`
- Modify: `src/data/repos/purchases.ts` (add `ensurePurchaseForReceipt`)
- Test: `src/sharing/__tests__/shareTarget.test.ts`

**Interfaces:**
- Consumes: `setSplit(db, input: SplitInput, now)`, `removeSplit(db, shareId, now)` (split.ts); `ensurePurchaseForTransaction(db, transactionId, now)` (purchases.ts); `setPrivate(db, type, localId, on)` and `setSharedType(db, type, on)` (repo.ts); `getShareDefaults`, `defaultFor`, `DefaultSplit` (Task 4); `syncCommitmentSplit` (split.ts).
- Produces:
  - `ensurePurchaseForReceipt(db: Db, receiptId: number, now: Date): Promise<number>` — the purchases row of a receipt: the one of its linked bank debit when there is one, else a manual one (`dedupeHash: 'split-rc:<id>'`) with the receipt's items; idempotent.
  - `type ShareTarget = { kind: 'transaction'; id: number } | { kind: 'receipt'; id: number } | { kind: 'commitment'; id: number } | { kind: 'list'; id: number }`
  - `setShared(db: Db, target: ShareTarget, on: boolean, o: { payerId: string; categoryKey?: string | null; split?: DefaultSplit }, now: Date): Promise<void>` — on: marks shared with `o.split` (else the category's default, else half); off: stops sharing (`removeSplit`, or `setPrivate(…, true)` for a list).
  - `isShared(db: Db, target: ShareTarget): Promise<boolean>`.

- [ ] **Step 1: Write the failing test**

```ts
import { eq } from 'drizzle-orm';
import { receipts, shareSplits } from '@/data/schema';
import { listSplits } from '@/data/repos/split';
import { debit, seedPhone } from './harness';
import { EARLY, NOW, on, pair2 } from '../testHelpers';
import { isShared, setShared } from '../shareTarget';
import { setShareDefault } from '../defaults';
import { ensurePurchaseForReceipt } from '@/data/repos/purchases';

jest.mock('@/integrations/secrets/registry', () => require('./harness').secretsMock());

async function phoneWithDebit() {
  const t = await pair2([], EARLY);
  const { accountId } = await seedPhone(t.a);
  const tx = await debit(t.a, { accountId, day: '2026-10-02', cents: 9000 });
  return { ...t, A: t.a.memberId!, B: t.b.memberId!, tx };
}

test('sharing a transaction makes one purchase split with the category default; sharing twice changes nothing', async () => {
  const t = await phoneWithDebit();
  await on(t.a, () => setShareDefault(t.a.db, 'boodschappen', { mode: 'equal' }));
  await on(t.a, () => setShared(t.a.db, { kind: 'transaction', id: t.tx }, true, { payerId: t.A, categoryKey: 'boodschappen' }, NOW));
  await on(t.a, () => setShared(t.a.db, { kind: 'transaction', id: t.tx }, true, { payerId: t.A, categoryKey: 'boodschappen' }, NOW));
  const rows = await listSplits(t.a.db);
  expect(rows).toHaveLength(1);
  expect(JSON.parse(rows[0].sharesJson!)).toEqual({ [t.A]: 4500, [t.B]: 4500 });
  expect(await on(t.a, () => isShared(t.a.db, { kind: 'transaction', id: t.tx }))).toBe(true);
});

test('income default splits by income; off removes it', async () => {
  const t = await phoneWithDebit();
  const { setMyIncome } = require('@/data/repos/split');
  await on(t.a, () => setMyIncome(t.a.db, 300000, NOW));
  await on(t.a, () => setShared(t.a.db, { kind: 'transaction', id: t.tx }, true, { payerId: t.A, split: { mode: 'custom', percents: { [t.A]: 60, [t.B]: 40 } } }, NOW));
  expect(JSON.parse((await listSplits(t.a.db))[0].sharesJson!)).toEqual({ [t.A]: 5400, [t.B]: 3600 });
  await on(t.a, () => setShared(t.a.db, { kind: 'transaction', id: t.tx }, false, { payerId: t.A }, NOW));
  expect(await on(t.a, () => isShared(t.a.db, { kind: 'transaction', id: t.tx }))).toBe(false);
});

test('a receipt linked to a debit shares that debit; an unlinked receipt makes its own purchase with its items; both are idempotent', async () => {
  const t = await phoneWithDebit();
  const rc = (await t.a.db.insert(receipts).values({ source: 'photo', merchant: 'AH', purchasedAt: '2026-10-02', totalCents: 9000, status: 'confirmed', createdAt: 't', transactionId: t.tx } as never).returning({ id: receipts.id }))[0].id;
  const p1 = await ensurePurchaseForReceipt(t.a.db, rc, NOW);
  expect(await ensurePurchaseForReceipt(t.a.db, rc, NOW)).toBe(p1);
  const loose = (await t.a.db.insert(receipts).values({ source: 'photo', merchant: 'Hema', purchasedAt: '2026-10-03', totalCents: 1500, status: 'confirmed', createdAt: 't' } as never).returning({ id: receipts.id }))[0].id;
  const p2 = await ensurePurchaseForReceipt(t.a.db, loose, NOW);
  expect(p2).not.toBe(p1);
  expect(await ensurePurchaseForReceipt(t.a.db, loose, NOW)).toBe(p2);
});

test('a list is shared when it is not Private; turning it on turns the Shopping lists type on', async () => {
  const t = await pair2([], EARLY);
  const { lists } = require('@/data/schema');
  const id = (await t.a.db.insert(lists).values({ name: 'Week', rhythm: 'weekly', startsOn: '2026-10-01', status: 'open', createdAt: 't' } as never).returning({ id: lists.id }))[0].id;
  await on(t.a, () => setShared(t.a.db, { kind: 'list', id }, true, { payerId: t.a.memberId! }, NOW));
  expect(await on(t.a, () => isShared(t.a.db, { kind: 'list', id }))).toBe(true);
  await on(t.a, () => setShared(t.a.db, { kind: 'list', id }, false, { payerId: t.a.memberId! }, NOW));
  expect(await on(t.a, () => isShared(t.a.db, { kind: 'list', id }))).toBe(false);
});
```

(`lists` columns follow the schema; if the insert needs more not-null columns, mirror the fixture in `src/data/repos/__tests__/shopping.test.ts`.)

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/sharing/__tests__/shareTarget.test.ts`
Expected: FAIL with "Cannot find module '../shareTarget'".

- [ ] **Step 3: Implement**

`src/data/repos/purchases.ts`, add after `ensurePurchaseForTransaction`:

```ts
/** The purchase a receipt is shared through: its bank debit's, else one of its own with the receipt's items (never a placeholder transaction). Idempotent. */
export async function ensurePurchaseForReceipt(db: Db, receiptId: number, now: Date): Promise<number> {
  const [r] = await db.select().from(receipts).where(eq(receipts.id, receiptId));
  if (!r) throw new Error('purchase: no such receipt');
  if (r.transactionId != null) return ensurePurchaseForTransaction(db, r.transactionId, now);
  const hash = `split-rc:${receiptId}`;
  const [have] = await db.select({ id: purchases.id }).from(purchases).where(eq(purchases.dedupeHash, hash));
  if (have) return have.id;
  const [row] = await db.insert(purchases).values({
    source: 'manual', merchant: payeeLabel(r.merchant, `name:${r.merchant}`), merchantKey: `name:${r.merchant}`, purchasedAt: r.purchasedAt, totalCents: r.totalCents,
    status: 'matched', receiptId, dedupeHash: hash, createdAt: now.toISOString(),
  }).returning({ id: purchases.id });
  const items = await db.select({ name: receiptItems.name, qty: receiptItems.qty, lineTotalCents: receiptItems.lineTotalCents }).from(receiptItems).where(eq(receiptItems.receiptId, receiptId));
  if (items.length) await db.insert(purchaseItems).values(items.map((i) => ({ purchaseId: row.id, name: i.name, qty: Math.max(1, Math.round(i.qty)), lineTotalCents: i.lineTotalCents })));
  return row.id;
}
```

(add `receiptItems` to the schema import list of that file).

`src/sharing/shareTarget.ts`:

```ts
import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { commitments, lists, purchases, shareMembers, shareSplits, transactions } from '@/data/schema';
import { ensurePurchaseForReceipt, ensurePurchaseForTransaction } from '@/data/repos/purchases';
import { removeSplit, setSplit, type SplitInput } from '@/data/repos/split';
import { shareOf } from '@/engine/split';
import { setPrivate, setSharedType, sharedTypes, getHousehold } from './repo';
import { defaultFor, getShareDefaults, type DefaultSplit } from './defaults';
import { CATEGORY_KEY } from '@/lib/categoryKeys';

export type ShareTarget = { kind: 'transaction'; id: number } | { kind: 'receipt'; id: number } | { kind: 'commitment'; id: number } | { kind: 'list'; id: number };
interface Opts { payerId: string; categoryKey?: string | null; split?: DefaultSplit }

async function members(db: Db): Promise<{ ids: string[]; incomes: Record<string, number | null> }> {
  const rows = await db.select({ id: shareMembers.id, income: shareMembers.splitIncomeCents }).from(shareMembers).where(isNull(shareMembers.removedAt)).orderBy(shareMembers.joinedAt);
  return { ids: rows.map((r) => r.id), incomes: Object.fromEntries(rows.map((r) => [r.id, r.income])) };
}

async function purchaseOf(db: Db, t: Extract<ShareTarget, { kind: 'transaction' | 'receipt' }>, now: Date): Promise<number> {
  return t.kind === 'transaction' ? ensurePurchaseForTransaction(db, t.id, now) : ensurePurchaseForReceipt(db, t.id, now);
}

/** Marks a target shared with a split (the given one, else the category's default, else half) or stops sharing it. Idempotent. */
export async function setShared(db: Db, target: ShareTarget, on: boolean, o: Opts, now: Date): Promise<void> {
  if (target.kind === 'list') {
    if (on && !(await sharedTypes(db)).has('list')) await setSharedType(db, 'list', true);
    await setPrivate(db, 'list', target.id, !on);
    return;
  }
  if (target.kind === 'commitment') {
    const [c] = await db.select().from(commitments).where(eq(commitments.id, target.id));
    if (!c) throw new Error('share: no such fixed cost');
    const live = (await db.select({ shareId: shareSplits.shareId }).from(shareSplits).where(and(eq(shareSplits.kind, 'commitment'), eq(shareSplits.attachedId, target.id), isNull(shareSplits.until))))[0];
    if (!on) { if (live?.shareId) await removeSplit(db, live.shareId, now); return; }
    const split = o.split ?? defaultFor(await getShareDefaults(db), o.categoryKey ?? null);
    await setSplit(db, { kind: 'commitment', attachedId: target.id, label: c.label.slice(0, 200), amountCents: c.amountCents, payerId: o.payerId, mode: split.mode, percents: split.mode === 'custom' ? split.percents : null, cadence: c.cadence as SplitInput['cadence'], dueDay: c.dueDay, dueMonth: c.dueMonth, categoryKey: o.categoryKey ?? null, since: now.toISOString().slice(0, 10) }, now);
    return;
  }
  const purchaseId = await purchaseOf(db, target, now);
  const existing = (await db.select({ shareId: shareSplits.shareId }).from(shareSplits).where(and(eq(shareSplits.kind, 'purchase'), eq(shareSplits.attachedId, purchaseId))))[0];
  if (!on) { if (existing?.shareId) await removeSplit(db, existing.shareId, now); return; }
  if (existing) return; // already shared: the sheet edits the split through setSplit
  const [tx] = target.kind === 'transaction'
    ? await db.select({ cents: transactions.amountCents, day: transactions.bookingDate }).from(transactions).where(eq(transactions.id, target.id))
    : [undefined];
  const [p] = await db.select({ total: purchases.totalCents, day: purchases.purchasedAt }).from(purchases).where(eq(purchases.id, purchaseId));
  const total = tx ? -tx.cents : p.total;
  const split = o.split ?? defaultFor(await getShareDefaults(db), o.categoryKey ?? null);
  const m = await members(db);
  const r = shareOf(total, split.mode === 'custom' ? { mode: 'custom', percents: split.percents } : { mode: split.mode }, m.ids, m.incomes, o.payerId);
  await setSplit(db, { kind: 'purchase', attachedId: purchaseId, label: 'Payment', amountCents: total, payerId: o.payerId, mode: split.mode, percents: split.mode === 'custom' ? split.percents : null, shares: Object.fromEntries(r.shares), since: tx?.day ?? p.day, categoryKey: o.categoryKey ?? CATEGORY_KEY.other }, now);
}

export async function isShared(db: Db, target: ShareTarget): Promise<boolean> {
  if (target.kind === 'list') {
    if (!(await sharedTypes(db)).has('list')) return false;
    const [l] = await db.select({ p: lists.private }).from(lists).where(eq(lists.id, target.id));
    return !!l && l.p === 0;
  }
  if (!(await getHousehold(db))) return false;
  if (target.kind === 'commitment') return (await db.select({ id: shareSplits.id }).from(shareSplits).where(and(eq(shareSplits.kind, 'commitment'), eq(shareSplits.attachedId, target.id), isNull(shareSplits.until))).limit(1)).length > 0;
  const purchaseId = await purchaseOf(db, target, new Date(0)).catch(() => null);
  if (purchaseId == null) return false;
  return (await db.select({ id: shareSplits.id }).from(shareSplits).where(and(eq(shareSplits.kind, 'purchase'), eq(shareSplits.attachedId, purchaseId))).limit(1)).length > 0;
}
```

Make `isShared` read-only before Step 4: replace the line `const purchaseId = await purchaseOf(db, target, new Date(0)).catch(() => null);` with a lookup that never inserts: for a transaction `select id from purchases where transaction_id = <id> and origin = 'own'`; for a receipt first read `receipts.transaction_id` and use the same lookup, else `select id from purchases where dedupe_hash = 'split-rc:<id>'`. Reading the switch must never create a purchase (the test "sharing twice changes nothing" also counts `purchases` rows).

- [ ] **Step 4: Run the test**

Run: `npx tsc --noEmit && npx jest src/sharing/__tests__/shareTarget.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Commit**

```bash
git add src/sharing/shareTarget.ts src/data/repos/purchases.ts src/sharing/__tests__/shareTarget.test.ts
git commit -m "Sharing: one setShared write for fixed costs, receipts, transactions and lists" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: The Mine, Shared, All filter

**Files:**
- Create: `src/sharing/shareFilter.ts`
- Modify: `src/data/repos/transactions.ts` (`TxListFilter` gains `share?: ShareFilter`; `listTransactionsPage` applies it)
- Modify: `src/data/repos/receipts.ts` (the receipts list reader that C5 added; find it with `grep -n "export async function list" src/data/repos/receipts.ts`) to take the same `share` option
- Test: `src/sharing/__tests__/shareFilter.test.ts`

**Interfaces:**
- Consumes: `TxListFilter`, `listTransactionsPage(db, f, cursor, limit)` (transactions.ts).
- Produces:
  - `type ShareFilter = 'mine' | 'shared' | 'all'`
  - `sharedTransactionSql(): SQL` — a SQL condition on `transactions` true when the row is the bank row of a shared purchase (`id in (select p.transaction_id from purchases p join share_splits s on s.kind = 'purchase' and s.attached_id = p.id where p.transaction_id is not null)`) or a commitment row whose commitment has a live split.
  - `shareWhere(f: ShareFilter | undefined): SQL | undefined` — `undefined` for `'all'`/unset, the condition for `'shared'`, its `not(...)` for `'mine'`.

- [ ] **Step 1: Write the failing test**

```ts
import { debit, seedPhone, sharePurchase } from './harness';
import { EARLY, NOW, on, pair2 } from '../testHelpers';
import { listTransactionsPage } from '@/data/repos/transactions';

jest.mock('@/integrations/secrets/registry', () => require('./harness').secretsMock());

test('Mine, Shared and All split the transaction list by whether the row is shared', async () => {
  const t = await pair2([], EARLY);
  const { accountId } = await seedPhone(t.a);
  const A = t.a.memberId!, B = t.b.memberId!;
  const s = await debit(t.a, { accountId, day: '2026-10-02', cents: 4000 });
  const m = await debit(t.a, { accountId, day: '2026-10-03', cents: 1000 });
  await sharePurchase(t.a, s, { payerId: A, shares: { [A]: 2000, [B]: 2000 }, day: '2026-10-02' });
  const ids = async (share: 'mine' | 'shared' | 'all') => (await listTransactionsPage(t.a.db, { share }, null)).rows.map((r) => r.id).sort();
  expect(await ids('shared')).toEqual([s]);
  expect(await ids('mine')).toEqual([m]);
  expect(await ids('all')).toEqual([s, m].sort());
});

test('without a household every row is Mine', async () => {
  const { makeTestDb } = require('@/data/__tests__/testDb');
  const { db } = makeTestDb();
  expect((await listTransactionsPage(db, { share: 'shared' }, null)).rows).toEqual([]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/sharing/__tests__/shareFilter.test.ts`
Expected: FAIL (`share` is not a `TxListFilter` key; with `ts-jest` type errors off, the filter is ignored and `ids('shared')` returns both rows).

- [ ] **Step 3: Implement**

`src/sharing/shareFilter.ts`:

```ts
import { sql, type SQL } from 'drizzle-orm';

export type ShareFilter = 'mine' | 'shared' | 'all';

/** True for the bank row of a shared purchase, and for a fixed-cost row whose fixed cost has a live split. Reads two indexed tables only when the filter is used. */
export const sharedTransactionSql = (): SQL => sql`(transactions.id in (
    select p.transaction_id from purchases p join share_splits s on s.kind = 'purchase' and s.attached_id = p.id where p.transaction_id is not null)
  or transactions.commitment_id in (select attached_id from share_splits where kind = 'commitment' and until is null and attached_id is not null))`;

export const shareWhere = (f: ShareFilter | undefined): SQL | undefined => (f === 'shared' ? sharedTransactionSql() : f === 'mine' ? sql`not ${sharedTransactionSql()}` : undefined);
```

In `src/data/repos/transactions.ts` add `share?: ShareFilter` to `TxListFilter`, import `shareWhere`, and in `listTransactionsPage` and in `listTransactions` push `shareWhere(f.share)` into the existing `and(...)` conditions (look for how `f.categoryId` is added and add the line next to it). For receipts, add an optional `share?: ShareFilter` to the list reader and filter with `shareReceiptWhere`: `receipts.id in (select r.id from receipts r join purchases p on p.receipt_id = r.id or p.transaction_id = r.transaction_id join share_splits s on s.kind = 'purchase' and s.attached_id = p.id)`. Add that second expression to `shareFilter.ts` as `sharedReceiptSql()` with the same `not` for `'mine'`, and one receipt assertion to the test (an unlinked receipt shared through `ensurePurchaseForReceipt` appears under Shared).

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/sharing/__tests__/shareFilter.test.ts src/data/repos/__tests__`
Expected: PASS.
Run the perf test for the list: `npx jest --runInBand --testPathIgnorePatterns=/node_modules/ src/hooks/__tests__/hooks.perf.test.ts`; the `share` condition runs only when the filter is set, so default list statements are unchanged. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/sharing/shareFilter.ts src/sharing/__tests__/shareFilter.test.ts src/data/repos
git commit -m "Money: a Mine, Shared, All filter on transactions and receipts" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: The sync status line

**Files:**
- Create: `src/sharing/syncStatus.ts`
- Modify: `src/hooks/useSharing.ts` (`SharingModel` gains `peer: { name: string; lastSeenAt: string | null } | null`; `loadSharing` fills it)
- Test: `src/sharing/__tests__/syncStatus.test.ts`

**Interfaces:**
- Consumes: `SharingModel` (useSharing.ts): `household.lastSyncAt`, `waiting`, `members` (with `isMe`, `lastSeenAt`).
- Produces:
  - `type SyncLine = { kind: 'never' } | { kind: 'synced'; minutes: number } | { kind: 'waiting'; peerName: string } | { kind: 'problem'; problem: 'auth' | 'folder-gone' | 'file' }`
  - `syncLine(i: { now: Date; lastSyncAt: string | null; waiting: number; peerName: string | null; peerSeenAt: string | null; manual: boolean; problem: 'auth' | 'folder-gone' | 'file' | null }): SyncLine`
  - Rules: a problem wins; `never` when there has never been a sync and nothing waits; `waiting` when changes are waiting for a send, or the peer was last seen more than 24 h before the last sync, or (manual file carrier) nothing has travelled for 24 h while changes wait; otherwise `synced` with whole minutes since `lastSyncAt` (never negative).

- [ ] **Step 1: Write the failing test**

```ts
import { syncLine } from '../syncStatus';

const now = new Date('2026-10-05T12:00:00Z');
const base = { now, lastSyncAt: '2026-10-05T11:55:00Z', waiting: 0, peerName: 'Sara', peerSeenAt: '2026-10-05T11:55:00Z', manual: false, problem: null as null };

test('a fresh sync with nothing waiting reads Synced 5 min ago', () => {
  expect(syncLine(base)).toEqual({ kind: 'synced', minutes: 5 });
});
test('changes waiting, or a peer not seen for a day, read Waiting for Sara', () => {
  expect(syncLine({ ...base, waiting: 2 })).toEqual({ kind: 'waiting', peerName: 'Sara' });
  expect(syncLine({ ...base, peerSeenAt: '2026-10-03T08:00:00Z' })).toEqual({ kind: 'waiting', peerName: 'Sara' });
});
test('never synced and nothing waiting says never; a clock a little ahead is never negative', () => {
  expect(syncLine({ ...base, lastSyncAt: null, waiting: 0 })).toEqual({ kind: 'never' });
  expect(syncLine({ ...base, lastSyncAt: '2026-10-05T12:00:30Z' })).toEqual({ kind: 'synced', minutes: 0 });
});
test('a problem wins over everything', () => {
  expect(syncLine({ ...base, problem: 'auth' })).toEqual({ kind: 'problem', problem: 'auth' });
});
test('a peer that was never seen with nothing waiting is not "waiting for the phone"', () => {
  expect(syncLine({ ...base, peerSeenAt: null })).toEqual({ kind: 'synced', minutes: 5 });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/sharing/__tests__/syncStatus.test.ts`
Expected: FAIL with "Cannot find module '../syncStatus'".

- [ ] **Step 3: Implement**

```ts
export type SyncLine = { kind: 'never' } | { kind: 'synced'; minutes: number } | { kind: 'waiting'; peerName: string } | { kind: 'problem'; problem: 'auth' | 'folder-gone' | 'file' };
const DAY = 24 * 3_600_000;

export function syncLine(i: { now: Date; lastSyncAt: string | null; waiting: number; peerName: string | null; peerSeenAt: string | null; manual: boolean; problem: 'auth' | 'folder-gone' | 'file' | null }): SyncLine {
  if (i.problem) return { kind: 'problem', problem: i.problem };
  const peer = i.peerName ?? '';
  const last = i.lastSyncAt ? Date.parse(i.lastSyncAt) : null;
  if (i.waiting > 0) return { kind: 'waiting', peerName: peer };
  if (last == null) return { kind: 'never' };
  if (i.peerSeenAt && last - Date.parse(i.peerSeenAt) > DAY) return { kind: 'waiting', peerName: peer };
  return { kind: 'synced', minutes: Math.max(0, Math.floor((i.now.getTime() - last) / 60_000)) };
}
```

In `src/hooks/useSharing.ts` add to `SharingModel`: `peer: { name: string; lastSeenAt: string | null } | null;` and in `loadSharing` return `peer: (() => { const p = rows.find((m) => m.id !== h.myMemberId); return p ? { name: p.name, lastSeenAt: p.lastSeenAt } : null; })()` (and `peer: null` in the no-household return). Update `src/screens/settings/__tests__/Sharing.test.tsx` fixtures if they construct `SharingModel` literally (add `peer: null`).

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/sharing/__tests__/syncStatus.test.ts src/screens/settings/__tests__/Sharing.test.tsx src/hooks`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/sharing/syncStatus.ts src/sharing/__tests__/syncStatus.test.ts src/hooks/useSharing.ts src/screens/settings/__tests__
git commit -m "Sharing: the sync status line as a pure function over what the household already knows" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: The invite link

**Files:**
- Create: `src/sharing/inviteLink.ts`
- Modify: `app/+native-intent.tsx` (route `kompas://join?...` to `/join-link`)
- Create: `app/join-link.tsx`
- Modify: `app.json` (scheme `kompas` if only `nl.kompas.app` is registered; read the file first)
- Test: `src/sharing/__tests__/inviteLink.test.ts`, extend `src/__tests__/appConfig.test.ts`

**Interfaces:**
- Consumes: `startJoin(payload: string, lang: Lang): Promise<string | null>` from `src/hooks/pairingFlow.ts`; `inviteCode(db, now)` (household.ts) which returns `qrPayload`.
- Produces:
  - `inviteLink(qrPayload: string): string` — `kompas://join?p=<base64url of the payload>`.
  - `parseInviteLink(url: string): string | null` — the payload back, or `null` for anything that is not exactly that shape (wrong scheme, host, extra path, bad base64, over 2 KB, not JSON with the four invite fields).
  - Route `/join-link` reads the parked payload and calls `startJoin`.

- [ ] **Step 1: Write the failing test**

```ts
import { inviteLink, parseInviteLink } from '../inviteLink';

const payload = JSON.stringify({ householdId: 'h', inviterPublicKey: 'AAAA', nonce: 'BBBB', expiresAt: '2026-10-05T12:10:00.000Z' });

test('a link round-trips the pairing payload and nothing else', () => {
  const link = inviteLink(payload);
  expect(link.startsWith('kompas://join?p=')).toBe(true);
  expect(link).not.toMatch(/[+/=]/); // base64url, safe in a message
  expect(parseInviteLink(link)).toBe(payload);
});

test('anything else is refused', () => {
  expect(parseInviteLink('https://join?p=abc')).toBeNull();
  expect(parseInviteLink('kompas://other?p=abc')).toBeNull();
  expect(parseInviteLink('kompas://join?p=%%%')).toBeNull();
  expect(parseInviteLink('kompas://join?p=' + Buffer.from('not json').toString('base64url'))).toBeNull();
  expect(parseInviteLink('kompas://join?p=' + Buffer.from(JSON.stringify({ householdId: 'h' })).toString('base64url'))).toBeNull();
  expect(parseInviteLink('kompas://join?p=' + 'A'.repeat(4000))).toBeNull();
  expect(parseInviteLink('kompas://join/extra?p=' + Buffer.from(payload).toString('base64url'))).toBeNull();
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/sharing/__tests__/inviteLink.test.ts`
Expected: FAIL with "Cannot find module '../inviteLink'".

- [ ] **Step 3: Implement**

```ts
const SCHEME = 'kompas://join?p=';
const MAX = 2048;
const FIELDS = ['householdId', 'inviterPublicKey', 'nonce', 'expiresAt'] as const;

const b64url = (s: string): string => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s: string): string => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

/** The invite as a link (and as the QR on the inviter's phone): the existing pairing payload and nothing more. Single-use and short-lived like the QR it replaces. */
export const inviteLink = (qrPayload: string): string => SCHEME + b64url(qrPayload);

/** The payload a link carries, or null when it is not exactly an invite link. The caller validates expiry; this checks shape and size. */
export function parseInviteLink(url: string): string | null {
  if (!url.startsWith(SCHEME)) return null;
  const p = url.slice(SCHEME.length);
  if (!p || p.length > MAX || !/^[A-Za-z0-9_-]+$/.test(p)) return null;
  try {
    const payload = unb64url(p);
    const v = JSON.parse(payload) as Record<string, unknown>;
    return v && typeof v === 'object' && FIELDS.every((k) => typeof v[k] === 'string') ? payload : null;
  } catch { return null; }
}
```

`app/+native-intent.tsx`: add before the file branch:

```ts
  if (/^kompas:\/\/join\?/i.test(path)) { parkInviteLink(path); return '/join-link'; }
```

with `parkInviteLink`/`takeInviteLink` in `src/lib/shareOpen.ts` (next to `parkShareUri`; a module variable like `pendingShareUri`). `app/join-link.tsx`:

```tsx
import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { takeInviteLink } from '@/lib/shareOpen';
import { parseInviteLink } from '@/sharing/inviteLink';
import { startJoin } from '@/hooks/pairingFlow';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// A `kompas://join?p=…` link opened on the joining phone: starts the join exactly as a scanned QR does, then shows the six digits.
export default function JoinLink() {
  const router = useRouter();
  useEffect(() => {
    const lang = useSession.getState().lang;
    const payload = parseInviteLink(takeInviteLink() ?? '');
    if (!payload) { useOverlay.getState().showToast(t('this-isn-t-a-kompas-invite', lang)); router.replace('/'); return; }
    void startJoin(payload, lang).then((fail) => { if (fail) { useOverlay.getState().showToast(fail); router.replace('/'); } else router.replace('/settings/sharing/confirm'); });
  }, [router]);
  return null;
}
```

(Use the existing string id for "This isn't a Kompas invite." that `startJoin` already uses through `tr(...)`; call `tr("This isn't a Kompas invite.", lang)` rather than a new id so no string is added.) In `app.json` ensure `"scheme"` includes `kompas` (an array `["nl.kompas.app", "kompas"]` if it is a string today) and extend `src/__tests__/appConfig.test.ts` with `expect([].concat(app.expo.scheme)).toContain('kompas')`.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/sharing/__tests__/inviteLink.test.ts src/__tests__/appConfig.test.ts src/__tests__/routerRoot.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/sharing/inviteLink.ts src/sharing/__tests__/inviteLink.test.ts app/join-link.tsx app/+native-intent.tsx src/lib/shareOpen.ts app.json src/__tests__/appConfig.test.ts
git commit -m "Sharing: an invite link that opens the join on the other phone" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Join by a typed code over the same Wi-Fi

**Files:**
- Create: `src/sharing/carriers/wifi/invite.ts`
- Modify: `src/sharing/carriers/types.ts` (`PeerCarrier` gains `offerInvite` and `fetchInvite`)
- Modify: `src/sharing/carriers/wifi/index.ts` (implement them on the existing connection layer)
- Test: `src/sharing/carriers/wifi/__tests__/invite.test.ts` (pure) and `src/sharing/carriers/wifi/__tests__/wifiInvite.test.ts` (over `FakeLan`)

**Interfaces:**
- Consumes: `FakeLan`, `End` from `src/test-utils/fakeLan.ts`; the wifi carrier's `Net`/`Conn` (`src/sharing/carriers/wifi/net.ts`); `hmac`, `sha256`, `bytesToHex`, `randomBytes` from the noble packages already used in `protocol.ts`; the invite payload string from `inviteCode`.
- Produces:
  - `inviteCodeOf(payload: string): string` — 8 characters of Crockford base32 (no I, L, O, U) from SHA-256 of the payload's `nonce`; grouped `XXXX-XXXX` for display via `formatCode`.
  - `normaliseCode(typed: string): string | null` — upper-cases, drops spaces and dashes, maps `I,L` to `1` and `O` to `0`, returns the 8 characters or `null` when the length or alphabet is wrong.
  - `inviteTag(code: string): string` — what is advertised (8 hex of HMAC over the code), never the code.
  - `PeerCarrier.offerInvite(payload: string, expiresAt: string): () => void` — advertises `_kompas._tcp` with `inviteTag(code)` and answers `invite-hello` frames with the payload sealed under a key derived from the code; returns a stop function; refuses after `expiresAt` and after one successful answer.
  - `PeerCarrier.fetchInvite(code: string): Promise<string | null>` — browses for the tag, asks, opens the sealed payload with the code; `null` when nobody answers within `browseMs`.

- [ ] **Step 1: Write the failing tests**

`invite.test.ts`:

```ts
import { formatCode, inviteCodeOf, inviteTag, normaliseCode } from '../invite';

const payload = JSON.stringify({ householdId: 'h', inviterPublicKey: 'AAAA', nonce: 'nonce-1', expiresAt: '2026-10-05T12:10:00.000Z' });

test('the code is 8 unambiguous characters, stable for a payload and different for another nonce', () => {
  const c = inviteCodeOf(payload);
  expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  expect(inviteCodeOf(payload)).toBe(c);
  expect(inviteCodeOf(payload.replace('nonce-1', 'nonce-2'))).not.toBe(c);
  expect(formatCode(c)).toBe(`${c.slice(0, 4)}-${c.slice(4)}`);
});

test('typing is forgiving about case, spaces, dashes and look-alikes, strict about length', () => {
  const c = inviteCodeOf(payload);
  expect(normaliseCode(` ${c.slice(0, 4).toLowerCase()}-${c.slice(4)} `)).toBe(c);
  expect(normaliseCode('OIL0-1l1O')).toBe('01101110'); // O becomes 0, I and L become 1
  expect(normaliseCode('ABC')).toBeNull();
  expect(normaliseCode('ABCDEFGU')).toBeNull(); // U is not in the alphabet
});

test('the advertised tag does not reveal the code', () => {
  const c = inviteCodeOf(payload);
  const tag = inviteTag(c);
  expect(tag).toMatch(/^[0-9a-f]{8}$/);
  expect(tag).not.toContain(c.toLowerCase().slice(0, 4));
});
```

`wifiInvite.test.ts` (two carriers over `FakeLan`, in the style of the existing `wifi.test.ts`; copy its setup block for `FakeLan`, `createWifiCarrier` and the two phones from that file):

```ts
// Setup copied from wifi.test.ts: two createWifiCarrier instances, one per FakeLan host, with the inviter holding a household.
test('a typed code fetches the invite over the LAN and only once', async () => {
  const { inviter, joiner } = await twoHosts();
  const payload = JSON.stringify({ householdId: 'h', inviterPublicKey: 'AAAA', nonce: 'n1', expiresAt: '2099-01-01T00:00:00.000Z' });
  const stop = inviter.offerInvite(payload, '2099-01-01T00:00:00.000Z');
  const code = inviteCodeOf(payload);
  expect(await joiner.fetchInvite(code)).toBe(payload);
  expect(await joiner.fetchInvite(code)).toBeNull(); // single-use
  stop();
});

test('a wrong code gets nothing and an expired offer answers nobody', async () => {
  const { inviter, joiner } = await twoHosts();
  const payload = JSON.stringify({ householdId: 'h', inviterPublicKey: 'AAAA', nonce: 'n2', expiresAt: '2020-01-01T00:00:00.000Z' });
  inviter.offerInvite(payload, '2020-01-01T00:00:00.000Z');
  expect(await joiner.fetchInvite(inviteCodeOf(payload))).toBeNull();
  const p2 = JSON.stringify({ householdId: 'h', inviterPublicKey: 'AAAA', nonce: 'n3', expiresAt: '2099-01-01T00:00:00.000Z' });
  inviter.offerInvite(p2, '2099-01-01T00:00:00.000Z');
  expect(await joiner.fetchInvite('00000000')).toBeNull();
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/sharing/carriers/wifi/__tests__/invite.test.ts`
Expected: FAIL with "Cannot find module '../invite'".

- [ ] **Step 3: Implement the pure part, then the protocol**

`src/sharing/carriers/wifi/invite.ts`:

```ts
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I, L, O, U
const nonceOf = (payload: string): string => { try { return String((JSON.parse(payload) as { nonce?: unknown }).nonce ?? ''); } catch { return ''; } };

/** The short code a joining phone types: 40 bits of SHA-256 over the invite's single-use nonce. */
export function inviteCodeOf(payload: string): string {
  const h = sha256(utf8ToBytes(`kompas-invite-code|${nonceOf(payload)}`));
  let bits = 0n;
  for (let i = 0; i < 5; i++) bits = (bits << 8n) | BigInt(h[i]);
  let out = '';
  for (let i = 7; i >= 0; i--) out += ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)];
  return out;
}
export const formatCode = (c: string): string => `${c.slice(0, 4)}-${c.slice(4)}`;

export function normaliseCode(typed: string): string | null {
  const c = typed.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  return c.length === 8 && [...c].every((ch) => ALPHABET.includes(ch)) ? c : null;
}

/** What the inviter advertises while its invite is open: a keyed hash of the code, so the network sees no code. */
export const inviteTag = (code: string): string => bytesToHex(hmac(sha256, utf8ToBytes('kompas-invite-tag'), utf8ToBytes(code))).slice(0, 8);
/** The key the payload travels under: only a phone that typed the code can open it. */
export const inviteKey = (code: string): Uint8Array => hmac(sha256, utf8ToBytes('kompas-invite-key'), utf8ToBytes(code));
```

`PeerCarrier` in `types.ts` gains `offerInvite(payload: string, expiresAt: string): () => void;` and `fetchInvite(code: string): Promise<string | null>;`. In `wifi/index.ts` implement both on the existing `Net` (advertise, listen, browse): `offerInvite` registers an advertisement with `inviteTag(code)` in the same `_kompas._tcp` service type and a handler that, on a frame `{ t: 'invite-hello', n: <nonce hex> }` (at most `PRE_AUTH_MAX` bytes, one connection per address like `preAuth`) replies with `xchacha20poly1305(inviteKey(code), randomBytes(24), aad = 'kompas-invite|' + n).encrypt(payload)`; it counts one answer then stops advertising, and answers nothing once `now() > expiresAt`. `fetchInvite` browses for `inviteTag(code)` for `limits.browseMs`, sends the hello, decrypts the reply with `inviteKey(code)` and returns the payload, or `null` on a miss or a failed decrypt (a wrong code never decrypts). Reuse `closeAfter`, `guarded` and the private-address check already in this file; log reasons only (`refuse('invite ...')`), never the payload or the code.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit && npx jest src/sharing/carriers`
Expected: PASS, including the existing wifi suites and the boundary test (`src/sharing/__tests__/boundary.test.ts`); feature code still imports carriers only through the registry.

- [ ] **Step 5: Commit**

```bash
git add src/sharing/carriers
git commit -m "Sharing: join by a typed code over the same Wi-Fi (off until the two-phone check)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Prototype, part A: pairing, setup step and the balance on Today

**Files:**
- Modify: `prototype/parts/2-shell.html` (Today frames: a setup row "Share costs with a partner" in `s-today-setup`; a new `s-today-shared` frame)
- Modify: `prototype/parts/4d-shopping-sharing-screens.html` (Plan → Shared sync line; invite screen with link, QR and code)
- Modify: `prototype/parts/5c-shopping-sharing-sheets.html` (new `sh-share-pair` sheet; `sh-settle-up` sheet)
- Modify: `prototype/parts/10-extra-i18n.html` (NL and AR at the anchors)
- Modify: `tools/design-sync/tests/routes.json`
- Regenerated by the commands (never by hand): `design/`, `i18n/`, `theme/`, `design/reference/**`

**Interfaces:**
- Consumes: the C2 frames for `today`, `today-setup` and the Plan hub (find their ids in `design/screens.json`); existing components `Banner`, `Card`, `KvRow`, `Chip`, `MemberAvatarDot`, `Balance`.
- Produces (frame ids, all added to `routes.json` with `"status": "planned"` until Task 12 implements them): `today-shared` (route `/?state=shared`), `today-shared-owe` (`/?state=sharedOwe`), `today-setup-share` (`/?state=setupShare`), `sharing-invite-link` (`/settings/sharing/invite?state=link`), `sharing-join-code` (`/settings/sharing/join?state=code`), `sh-share-pair` (sheet `share-pair`), `sh-settle-up` and `sh-settle-up-debtor` (sheet `settle-up`, variants `?state=debtor`), `plan-shared-sync` (`/settings/sharing/split?state=sync`) and `plan-shared-waiting` (`?state=waiting`). Component names (`data-component`): `BalanceLine`, `PairChoice`, `SyncLine`, `SettleSheet`.

- [ ] **Step 1: Edit the prototype frames** (no code under `src/` in this task). Concretely:
  1. In `s-today-setup` add a fourth checklist row after the existing steps: title "Share costs with a partner", sub "Optional. No account needed.", chevron, `data-component="SetupStep"`; it opens `sh-share-pair`.
  2. Add `<section class="screen" id="s-today-shared" data-tab="today" data-component="Screen/Today-Shared">` as a copy of the `today` frame plus, directly under the left-to-spend card, `<button class="row two" data-component="BalanceLine" onclick="go('s-sharing-split')"><span class="avatar sm" style="--c:var(--cat-vers)">S</span><div class="main"><div class="l1"><span><span translate="no">Sara</span> owes you</span></div></div><span class="t-amount">€ 42,00</span></button>`; the `-owe` frame reads "You owe Sara"; a settled state reads "You're even" with no amount.
  3. `sh-share-pair`: a sheet titled "Share with a partner" with three `PairChoice` rows: "Show a QR code" (sub "Your partner scans it"), "Send a link" (sub "Any messenger; opens Kompas"), "Type a code" (sub "On the same Wi-Fi", `data-wifi-only`, hidden when the Wi-Fi flag is off), and one line: "No account. Nothing leaves your two phones."
  4. `sharing-invite-link`: the existing invite screen with the QR, a "Send link" button and the code `ABCD-2345` under "On the same Wi-Fi, your partner can type this code" (the code line is `data-wifi-only`).
  5. `sharing-join-code`: a text field "Code from your partner's phone" and the button "Join".
  6. `sh-settle-up` (creditor): amount, from whom, the proposed bank credit when there is one ("Matches € 42,00 received on 3 Oct"), button "Mark as settled". `sh-settle-up-debtor`: "Pay Sara € 42,00 in your bank app. Sara's phone records it when the money arrives." and a "Copy amount" text button.
  7. `plan-shared-sync`: under the Balance card a `SyncLine`: "Synced 5 min ago"; `plan-shared-waiting`: "Waiting for Sara's phone".
- [ ] **Step 2: Add the NL and AR strings** above the anchors in `prototype/parts/10-extra-i18n.html` (`Object.assign(NL, {`, `Object.assign(AR, {`), keyed by the English exactly as written in the frames: "Share costs with a partner" / "Kosten delen met een partner" / "مشاركة التكاليف مع شريك"; "Optional. No account needed." / "Optioneel. Geen account nodig." / "اختياري. لا حاجة لحساب."; "Share with a partner" / "Delen met een partner" / "المشاركة مع شريك"; "Show a QR code" / "Toon een QR-code" / "اعرض رمز QR"; "Your partner scans it" / "Je partner scant hem" / "شريكك يمسحه"; "Send a link" / "Stuur een link" / "أرسل رابطًا"; "Any messenger; opens Kompas" / "Elke chat-app; opent Kompas" / "أي تطبيق مراسلة؛ يفتح كومباس"; "Type a code" / "Typ een code" / "اكتب رمزًا"; "On the same Wi-Fi" / "Op hetzelfde wifi" / "على نفس شبكة الواي فاي"; "No account. Nothing leaves your two phones." / "Geen account. Niets verlaat jullie twee telefoons." / "بلا حساب. لا شيء يغادر هاتفيكما."; "Code from your partner's phone" / "Code van de telefoon van je partner" / "الرمز من هاتف شريكك"; "Join" / "Meedoen" / "انضمام"; "Mark as settled" / "Markeer als vereffend" / "تحديد كمسدَّد"; "Copy amount" / "Kopieer bedrag" / "انسخ المبلغ"; "You're even" / "Jullie staan quitte" / "أنتما متعادلان". Composed sentences get English-anchored rules above the `RULES anchor` and `AR_RULES anchor` (Dutch and Arabic partners at the same index): `owes you` ("Sara owes you € 42,00" / "Sara is jou € 42,00 verschuldigd" / "تدين لك سارة بـ ٤٢٫٠٠ يورو"), `You owe` ("You owe Sara € 42,00" / "Je bent Sara € 42,00 verschuldigd" / "أنت مدين لسارة بـ ٤٢٫٠٠ يورو"), `Synced N min ago` ("Gesynchroniseerd N min geleden" / "تمت المزامنة قبل N دقيقة"), `Waiting for X's phone` ("Wachten op de telefoon van X" / "في انتظار هاتف X"), `Pay X € N in your bank app. X's phone records it when the money arrives.` and `Matches € N received on D`. Wrap the names and amounts in `kept()` as the neighbouring rules do.
- [ ] **Step 3: Rebuild and look**

Run: `python prototype/build.py`
Expected: `prototype/kompas.html` written, no error. Open it in a browser; check all new frames in EN, NL, AR (RTL) and dark; amounts and names never mirror.

- [ ] **Step 4: Regenerate design exports and list the frames**

Run: `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`
Expected: `design/screens.json` lists every new id; `i18n/*.json` carry the new strings. Then add each id from the Produces list to `tools/design-sync/tests/routes.json` with its route, a `group`, a `label` and `"status": "planned"`.

- [ ] **Step 5: Drift check and commit**

Run: `node tools/design-sync/check-drift.mjs`
Expected: `routes.json complete`, all generated files in sync (the capture of reference images happens in Task 12 once the screens exist).

```bash
git add prototype tools/design-sync/tests/routes.json design i18n theme
git commit -m "Prototype: pairing choice, setup step, balance line on Today, settle-up sheets, sync line" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Prototype, part B: the Shared switch, defaults and the Money filter

**Files:**
- Modify: `prototype/parts/4b-extra-screens.html` and `4c-extra-screens.html` (receipt detail, transaction detail, fixed cost detail: one `SharedSwitchRow`)
- Modify: `prototype/parts/4d-shopping-sharing-screens.html` (list detail row; defaults screen `s-sharing-defaults`; the Money transactions frame gets filter chips)
- Modify: `prototype/parts/5c-shopping-sharing-sheets.html` (`sh-share-split` shows the category default note)
- Modify: `prototype/parts/10-extra-i18n.html`, `tools/design-sync/tests/routes.json`

**Interfaces:**
- Consumes: C2/C5 frame ids for the Money transactions list and receipts list, found in `design/screens.json`.
- Produces: component `SharedSwitchRow` (a `Switch` with the label "Shared", a sub line "Your share € 45,00 · 50 / 50" when on, "Only you see this" when off); frames `receipt-detail-share` (`/receipts/demo?state=share`), `tx-detail-share` (`/transactions/demo?state=share`), `plan-fixed-detail-share`, `list-detail-share-switch`, `sharing-defaults` (`/settings/sharing/defaults`), `sharing-defaults-empty`, `transactions-filter` (`<money transactions route>?state=filter`), `receipts-filter`; component `ShareFilter` (a `Segmented` with "Mine", "Shared", "All", shown only when paired).

- [ ] **Step 1: Edit the frames.**
  1. `SharedSwitchRow` as the last card row on receipt detail, transaction detail and fixed cost detail, and as a row under the list's title on list detail; tapping the row text opens `sh-share-split` (fixed cost, purchase) or does nothing more for a list. The old "Split with the household" text button on transaction detail is removed (the row replaces it).
  2. `s-sharing-defaults`: title "Default share", intro "Choose how each kind of cost is shared. You can change it each time.", then one `list card` of category rows (tile in the category colour, name, value "Half" / "By income" / "60 / 40"), each opening `sh-share-split-custom`; empty state "No defaults yet. Every shared cost starts at half." with one button "Choose a category".
  3. `sh-share-split` gains under the mode choice, when a category default exists: "From your default for Groceries".
  4. The Money transactions and receipts frames gain the `ShareFilter` segmented control under the period picker, state `filter` selecting "Shared".
- [ ] **Step 2: NL and AR** at the anchors: "Shared" / "Gedeeld" / "مشترك"; "Only you see this" / "Alleen jij ziet dit" / "أنت وحدك تراه"; "Default share" / "Standaarddeel" / "الحصة الافتراضية"; "Choose how each kind of cost is shared. You can change it each time." / "Kies hoe elk soort kosten wordt gedeeld. Je kunt het elke keer aanpassen." / "اختر كيف تُقسَّم كل فئة من التكاليف. يمكنك تغييرها في كل مرة."; "No defaults yet. Every shared cost starts at half." / "Nog geen standaarden. Elke gedeelde kost begint op de helft." / "لا توجد إعدادات افتراضية بعد. تبدأ كل تكلفة مشتركة بالنصف."; "Choose a category" / "Kies een categorie" / "اختر فئة"; "Half" / "De helft" / "النصف"; "By income" / "Naar inkomen" / "حسب الدخل"; "Mine" / "Van mij" / "لي"; "All" keeps its existing entry. Rules: `Your share € N · R` ("Jouw deel € N · R" / "حصتك N يورو · R"), `From your default for X` ("Uit je standaard voor X" / "من إعدادك الافتراضي لـ X"), `Sara owes you` already exists from Task 10. Settle-up Inbox line rule: `X's € N recorded as settled` ("€ N van X is als vereffend vastgelegd" / "تم تسجيل N يورو من X كمسدَّد") and the line "Plan → Shared shows the balance" is not needed: use the existing "Open" action.
- [ ] **Step 3: Rebuild**: `python prototype/build.py` (Expected: builds). Check EN, NL, AR, dark.
- [ ] **Step 4: Regenerate**: `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`, then add the Produces ids to `routes.json` as `planned`.
- [ ] **Step 5: Verify and commit**

Run: `node tools/design-sync/check-drift.mjs`
Expected: complete.

```bash
git add prototype tools/design-sync/tests/routes.json design i18n theme
git commit -m "Prototype: the Shared switch on four targets, default share per category, Mine/Shared/All" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 12: App: pairing in setup and on Plan

**Files:**
- Create: `src/components/sheets/SharePair.tsx`; modify `src/components/sheets/index.ts` and `src/state/overlay.ts` (`'share-pair'` in `SheetId` and `SHEET_IDS`)
- Modify: `src/screens/settings/SharingInvite.tsx` (link, QR of the link, code line), `src/screens/settings/SharingJoin.tsx` (code field)
- Modify: `src/hooks/useToday.ts` (the setup step `share`) and the Plan hub screen (a "Share costs with a partner" row while not paired)
- Modify: `src/hooks/usePairingFlow.ts` (`useInvite` returns `link` and `code`; a `useJoinByCode`)
- Test: `src/hooks/__tests__/usePairingFlow.test.tsx` (extend), `src/components/sheets/__tests__/SharePair.test.tsx`

**Interfaces:**
- Consumes: `inviteLink`, `parseInviteLink` (Task 8); `inviteCodeOf`, `formatCode`, `normaliseCode` (Task 9); `registry.nearby(): PeerCarrier | null` (null while `wifi.enabled` is false); `startJoin(payload, lang)`; the frames of Tasks 10 and 11.
- Produces: `useInvite()` additionally returns `{ link: string | null; code: string | null }` (`code` null while Wi-Fi is off); `useJoinByCode(): { join(typed: string): Promise<string | null> }` (returns a toast text or null); the sheet id `share-pair`; the setup step key `share` with a route to the sheet.

- [ ] **Step 1: Write the failing tests**

```tsx
// src/components/sheets/__tests__/SharePair.test.tsx
import { render, fireEvent } from '@testing-library/react-native';
import { SharePair } from '../SharePair';

jest.mock('@/sharing/carriers/registry', () => ({ registry: { nearby: () => null, defaultCarrier: () => ({ id: 'file', manual: true }) } }));

test('shows QR and link; the typed-code choice is absent while Wi-Fi sharing is off', () => {
  const { getByText, queryByText } = render(<SharePair />);
  expect(getByText('Show a QR code')).toBeTruthy();
  expect(getByText('Send a link')).toBeTruthy();
  expect(queryByText('Type a code')).toBeNull();
});

test('with Wi-Fi sharing on the code choice is there', () => {
  jest.resetModules();
  jest.doMock('@/sharing/carriers/registry', () => ({ registry: { nearby: () => ({}), defaultCarrier: () => ({ id: 'file', manual: true }) } }));
  const { SharePair: Sheet } = require('../SharePair');
  const { getByText } = render(<Sheet />);
  expect(getByText('Type a code')).toBeTruthy();
});
```

(Add the equivalent assertion on `useInvite`: with `registry.nearby()` returning a stub, `result.current.code` matches `/^[0-9A-HJKMNP-TV-Z]{8}$/` and `link` starts with `kompas://join?p=`; with `nearby()` null, `code` is null and `link` is still set. Follow the harness already used in `src/hooks/__tests__/usePairingFlow.test.tsx`.)

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/components/sheets/__tests__/SharePair.test.tsx`
Expected: FAIL with "Cannot find module '../SharePair'".

- [ ] **Step 3: Build the screens from the frames**
  1. `SharePair.tsx` renders the three `PairChoice` rows with the ids the generated `i18n` gave the Task 10 strings (look them up in `design/strings.json`; never type text); the third row only when `registry.nearby()` is non-null.
  2. `usePairingFlow.ts` `useInvite`: after `issue()` returns, derive `link = inviteLink(invite.qr)` and `code = registry.nearby() ? formatCode(inviteCodeOf(invite.qr)) : null`; when `code` is set also call `registry.nearby()!.offerInvite(invite.qr, invite.expiresAt)` in an effect and call the returned stop function on unmount or on `lapsed`. The QR on `SharingInvite.tsx` now encodes `link` instead of the bare payload (the scanner and `startJoin` accept both: `startJoin` is given the output of `parseInviteLink(scanned) ?? scanned`).
  3. `SharingJoin.tsx`: when `registry.nearby()` is non-null show the code field; `useJoinByCode().join(typed)` does `normaliseCode`, `registry.nearby()!.fetchInvite(code)`, then `startJoin(payload, lang)`; a miss returns the existing "No connection. Try again." text.
  4. `useToday.ts` setup steps: add `{ key: 'share', done: <household exists> }` last; `SetupChecklist` already renders any step; its tap opens `share-pair`. Do not count it in the "of 4" ring (it is optional): keep `total` as is and render the step below the card with the "Optional" sub line from the frame.
  5. Plan hub: a row "Share costs with a partner" visible while there is no household (tap opens `share-pair`); when paired the row becomes "Shared" opening `/plan/shared`.
  6. If C3 has not already moved the screen: `git mv app/(tabs)/settings/sharing/split.tsx app/(tabs)/plan/shared.tsx`, add `app/(tabs)/settings/sharing/split.tsx` as `export { default } from '../../plan/shared'` wrapped in `<Redirect href="/plan/shared" />`, update `routes.json` (`sharing-split*`, `plan-shared-*` routes) and the `Back` origin map.
- [ ] **Step 4: Run, capture references and check drift**

Run: `npx tsc --noEmit && npx jest src/components src/hooks src/screens`
Expected: PASS.
Run: `npm run visual:static` (leave it running), then in another terminal `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "sharing|today-shared|today-setup-share|sh-share-pair|sh-settle-up|plan-shared"` with the reference update flag the config documents in `tools/design-sync/README.md`. Set the matching `routes.json` entries to `"done"`.
Run: `node tools/design-sync/check-drift.mjs`
Expected: complete, no drift.

- [ ] **Step 5: Commit**

```bash
git add src app tools/design-sync design
git commit -m "Pairing from setup and Plan by QR, link or Wi-Fi code" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 13: App: the Shared switch on four targets and the defaults screen

**Files:**
- Create: `src/components/SharedSwitchRow.tsx`, `app/(tabs)/settings/sharing/defaults.tsx`, `src/screens/settings/SharingDefaults.tsx`, `src/hooks/useShareTarget.ts`, `src/hooks/useShareDefaults.ts`
- Modify: `src/screens/ReceiptDetail.tsx`, `src/screens/TransactionDetail.tsx` (remove the `split-with-the-household` button), `src/screens/PlanFixedDetail.tsx`, `src/screens/ListDetail.tsx`, `src/components/sheets/ShareSplit.tsx` (initial split from the category default), `src/hooks/queryKeys.ts` (`WRITE_AREAS.shareSwitch`, `WRITE_AREAS.shareDefaults`)
- Test: `src/hooks/__tests__/useShareTarget.test.tsx`, `src/components/__tests__/SharedSwitchRow.test.tsx`, `src/screens/settings/__tests__/SharingDefaults.test.tsx`

**Interfaces:**
- Consumes: `setShared`, `isShared`, `ShareTarget` (Task 5); `getShareDefaults`, `setShareDefault`, `defaultFor`, `DefaultSplit` (Task 4); frames of Task 11.
- Produces: `useShareTarget(target: ShareTarget | undefined): { shared: boolean; yourShareCents: number | null; ratio: string | null; set(on: boolean): Promise<void> }`; `useShareDefaults(): { defaults: Record<string, DefaultSplit>; set(categoryKey: string, s: DefaultSplit | null): Promise<void> }`; `WRITE_AREAS.shareSwitch: ['plan', 'sharing', 'transactions', 'receipts', 'lists', 'stores']` and `shareDefaults: ['sharing']`; component `SharedSwitchRow({ target, categoryKey? })`.

- [ ] **Step 1: Write the failing tests**

```tsx
// src/components/__tests__/SharedSwitchRow.test.tsx
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { SharedSwitchRow } from '../SharedSwitchRow';

const set = jest.fn(async () => {});
jest.mock('@/hooks/useShareTarget', () => ({ useShareTarget: () => ({ shared: false, yourShareCents: null, ratio: null, set }) }));
jest.mock('@/hooks/useSharing', () => ({ useSharing: () => ({ model: { household: { id: 'h' } } }) }));

test('flipping the switch shares the target', async () => {
  const { getByRole } = render(<SharedSwitchRow target={{ kind: 'transaction', id: 7 }} />);
  fireEvent(getByRole('switch'), 'valueChange', true);
  await waitFor(() => expect(set).toHaveBeenCalledWith(true));
});

test('without a household the row is not shown', () => {
  jest.doMock('@/hooks/useSharing', () => ({ useSharing: () => ({ model: { household: null } }) }));
  jest.resetModules();
  const { SharedSwitchRow: Row } = require('../SharedSwitchRow');
  const { queryByRole } = render(<Row target={{ kind: 'transaction', id: 7 }} />);
  expect(queryByRole('switch')).toBeNull();
});
```

and in `useShareTarget.test.tsx` (harness: `makeTestDb`, a mocked `getDb`, as the neighbouring hook tests): after `set(true)` on a seeded transaction, `shared` is true, `yourShareCents` is half of the debit; after `set(false)` it is false. For `SharingDefaults.test.tsx`: renders one row per category with a default and the empty state with one button when none; choosing "By income" on Groceries calls `setShareDefault('boodschappen', { mode: 'income' })`.

- [ ] **Step 2: Run to see them fail**

Run: `npx jest src/components/__tests__/SharedSwitchRow.test.tsx src/hooks/__tests__/useShareTarget.test.tsx src/screens/settings/__tests__/SharingDefaults.test.tsx`
Expected: FAIL (modules do not exist).

- [ ] **Step 3: Implement**
  1. `useShareTarget.ts`: a `useQuery` keyed `[qk.marker, 'share', target]` calling `isShared` and, when shared, `shareInfos` for the row's `yourShareCents` and `ratio`; `set` calls `setShared(getDb(), target, on, { payerId: (await getHousehold(db))!.myMemberId, categoryKey }, new Date())` and `invalidate(client, 'shareSwitch')`. Add the two `WRITE_AREAS` entries.
  2. `SharedSwitchRow.tsx`: renders nothing without a household; else a `Switch` row from the prototype's `SharedSwitchRow` (label id for "Shared"; sub line pattern ids for "Your share €N · R" and "Only you see this"). Turning it on for a fixed cost or a purchase also opens `share-split` (`share-split-purchase`) so the owner can change the split from the default; turning it on for a list or off for any target needs no sheet.
  3. Place the row: receipt detail (`{ kind: 'receipt', id }`), transaction detail (`{ kind: 'transaction', id }`, only for a bank debit: not a credit or a fixed-cost row, those use the fixed cost's own row), fixed cost detail (`{ kind: 'commitment', id }`, replacing the S2 mark-as-shared entry), list detail (`{ kind: 'list', id }`).
  4. `ShareSplit.tsx`: its initial mode comes from `defaultFor(defaults, categoryKey)` when the sheet is opened to create a split, and shows the "From your default for X" line when a default applied.
  5. `SharingDefaults.tsx` and the route: list of categories that have a default plus "Choose a category" opening `category-pick`, each row opening `share-split-custom` for its percentages; Settings → Household links to it.
- [ ] **Step 4: Run, capture references, check drift**

Run: `npx tsc --noEmit && npx jest src/components src/hooks src/screens`
Expected: PASS.
Run: `npm run visual:static`; in another terminal `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "share|defaults|receipt-detail|tx-detail|plan-fixed-detail|list-detail"` updating the references for the new frames only; set their `routes.json` status to `done`.
Run: `node tools/design-sync/check-drift.mjs`
Expected: complete.

- [ ] **Step 5: Commit**

```bash
git add src app tools/design-sync design
git commit -m "The Shared switch on fixed costs, receipts, transactions and lists, and a default share per category" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 14: App: the balance on Today and Plan, Settle up, sync status

**Files:**
- Create: `src/components/BalanceLine.tsx`, `src/components/SyncLine.tsx`, `src/components/sheets/SettleUp.tsx`, `src/hooks/useBalanceLine.ts`
- Modify: `src/screens/Today.tsx`, `src/screens/Plan.tsx` (BalanceLine), the Plan → Shared screen (`SyncLine`, Settle up opens `settle-up`, delete on a settled row), `src/screens/settings/Sharing.tsx` (Household: `SyncLine`), `src/components/sheets/index.ts`, `src/state/overlay.ts` (`'settle-up'`), `src/hooks/useSharingSplit.ts` (`remove` for a settle-up)
- Test: `src/components/__tests__/BalanceLine.test.tsx`, `src/components/__tests__/SyncLine.test.tsx`, `src/components/sheets/__tests__/SettleUp.test.tsx`

**Interfaces:**
- Consumes: `loadBalance`/`BalanceView` (`rows`, `balanceCents`, `netted`, `canSettle`, `proposals`), `useBalance()` (`useSharingSplit.ts`), `syncLine` (Task 7), `deleteSettlement` (Task 3), `recordSettlement`/`linkSettlement` through `useSharingSplit().settle`.
- Produces: `balanceLineModel(view: BalanceView | null): { kind: 'none' } | { kind: 'even' } | { kind: 'owed'; name: string; cents: number } | { kind: 'owe'; name: string; cents: number } | { kind: 'net'; cents: number }` in `src/hooks/useBalanceLine.ts` (one row: who; several members: the netted total, `net`); `useBalanceLine(): ReturnType<typeof balanceLineModel>`; components `BalanceLine` (hidden for `none`), `SyncLine({ line: SyncLine })`; sheet `settle-up` with props `{ memberId: string; name: string; amountCents: number; proposal?: Proposal; debtor: boolean }`.

- [ ] **Step 1: Write the failing tests**

```ts
// src/hooks/__tests__/useBalanceLine.test.ts
import { balanceLineModel } from '../useBalanceLine';
const view = (rows: { memberId: string; name: string; cents: number }[], netted = false) => ({ rows, balanceCents: rows.reduce((a, r) => a + r.cents, 0), netted }) as never;

test('none without a household, even at zero, owed and owe for one partner', () => {
  expect(balanceLineModel(null)).toEqual({ kind: 'none' });
  expect(balanceLineModel(view([{ memberId: 's', name: 'Sara', cents: 0 }]))).toEqual({ kind: 'even' });
  expect(balanceLineModel(view([{ memberId: 's', name: 'Sara', cents: 4200 }]))).toEqual({ kind: 'owed', name: 'Sara', cents: 4200 });
  expect(balanceLineModel(view([{ memberId: 's', name: 'Sara', cents: -4200 }]))).toEqual({ kind: 'owe', name: 'Sara', cents: 4200 });
});
test('a household of three shows the netted total, never a bilateral debt', () => {
  expect(balanceLineModel(view([{ memberId: 's', name: 'Sara', cents: 8640 }, { memberId: 'c', name: 'Cas', cents: -5640 }], true))).toEqual({ kind: 'net', cents: 3000 });
});
```

Component tests: `BalanceLine` renders "Sara owes you € 42" via the Task 10 composed pattern for `owed`, "You owe Sara € 42" for `owe`, "You're even" for `even`, and nothing for `none`; tapping opens the Plan → Shared route (`router.push('/plan/shared')` mock). `SyncLine` renders "Synced 5 min ago" for `{ kind: 'synced', minutes: 5 }` and "Waiting for Sara's phone" for `waiting`. `SettleUp` creditor: the "Mark as settled" button calls the supplied `settle(memberId, amountCents, day, transactionId?)`; debtor: no record button, the instruction text and "Copy amount" (the clipboard mock receives the amount as `"42.00"`).

- [ ] **Step 2: Run to see them fail**

Run: `npx jest src/hooks/__tests__/useBalanceLine.test.ts src/components/__tests__/BalanceLine.test.tsx src/components/__tests__/SyncLine.test.tsx src/components/sheets/__tests__/SettleUp.test.tsx`
Expected: FAIL (modules do not exist).

- [ ] **Step 3: Implement**

```ts
// src/hooks/useBalanceLine.ts
import type { BalanceView } from '@/sharing/settle';
import { useBalance } from './useSharingSplit';

export type BalanceLineModel = { kind: 'none' } | { kind: 'even' } | { kind: 'owed'; name: string; cents: number } | { kind: 'owe'; name: string; cents: number } | { kind: 'net'; cents: number };

export function balanceLineModel(v: BalanceView | null | undefined): BalanceLineModel {
  if (!v) return { kind: 'none' };
  if (v.netted) return v.balanceCents === 0 ? { kind: 'even' } : { kind: 'net', cents: v.balanceCents };
  const r = v.rows[0];
  if (!r || r.cents === 0) return { kind: 'even' };
  return r.cents > 0 ? { kind: 'owed', name: r.name, cents: r.cents } : { kind: 'owe', name: r.name, cents: -r.cents };
}

export const useBalanceLine = (): BalanceLineModel => balanceLineModel(useBalance().data);
```

`BalanceLine.tsx` and `SyncLine.tsx` follow the prototype's `BalanceLine` and `SyncLine` using only i18n ids and the composed patterns generated in Task 10 (`owesYou`, `youOwe`, `syncedAgo`, `waitingForPhone` in `src/i18n/compose.ts`; add them there next to `memberJoined`). `SettleUp.tsx` takes its props from `openSheet('settle-up', props)`. `Today.tsx` and `Plan.tsx` render `<BalanceLine />` directly under the left-to-spend block per the Task 10 frame. The Plan → Shared screen shows `<SyncLine line={syncLine({ now: getClock()(), lastSyncAt: model.household.lastSyncAt, waiting: model.waiting, peerName: model.peer?.name ?? null, peerSeenAt: model.peer?.lastSeenAt ?? null, manual: carrier.manual, problem: model.problems.carrier?.error ?? (model.problems.file ? 'file' : null) })} />` using `useSharing().model`, and the same line sits in Settings → Household. A settled-up row on Plan → Shared shows a delete action for the creditor, calling `deleteSettlement` through a `useDeleteSettlement` mutation with `invalidate(client, 'settleUp')`. Add `settle_recorded` copy: its Inbox row opens `/plan/shared` (route already in the draft).

- [ ] **Step 4: Run, capture references, check drift**

Run: `npx tsc --noEmit && npx jest src/hooks src/components src/screens src/services`
Expected: PASS (the alert copy test now passes with `settle_recorded`).
Run: `npm run visual:static`; then `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "today-shared|plan-shared|sh-settle-up|sharing-split"`; set statuses to `done`; `node tools/design-sync/check-drift.mjs`.
Expected: complete.

- [ ] **Step 5: Commit**

```bash
git add src app tools/design-sync design
git commit -m "Balance line on Today and Plan, Settle up for both sides, sync status, delete a settle-up" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 15: App: the Money filter

**Files:**
- Create: `src/components/ShareFilter.tsx`
- Modify: the Money transactions and receipts screens (C5's: `grep -rn "listTransactionsPage" src/hooks` finds the hooks) and their hooks to carry `share`
- Test: `src/components/__tests__/ShareFilter.test.tsx`, extend the transactions hook test

**Interfaces:**
- Consumes: `ShareFilter` type (Task 6); `TxListFilter.share`; `Segmented` component.
- Produces: `ShareFilter({ value: ShareFilter; onChange(v: ShareFilter): void })` that renders nothing without a household; the screens' filter state persists in the screen's own state only (not in `settings`).

- [ ] **Step 1: Write the failing test**

```tsx
import { render, fireEvent } from '@testing-library/react-native';
import { ShareFilterBar } from '../ShareFilter';

jest.mock('@/hooks/useSharing', () => ({ useSharing: () => ({ model: { household: { id: 'h' } } }) }));

test('three choices, Shared selects it, and it is hidden without a household', () => {
  const onChange = jest.fn();
  const { getByText } = render(<ShareFilterBar value="all" onChange={onChange} />);
  fireEvent.press(getByText('Shared'));
  expect(onChange).toHaveBeenCalledWith('shared');
  expect(getByText('Mine')).toBeTruthy();
});
```

(plus a second test with the `useSharing` mock returning `household: null`: `queryByText('Mine')` is null).

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/components/__tests__/ShareFilter.test.tsx`
Expected: FAIL with "Cannot find module '../ShareFilter'".

- [ ] **Step 3: Implement** `ShareFilterBar` over `Segmented` with the generated ids for "Mine", "Shared", "All"; pass `share` from the screens' local state into their hooks and from there into `listTransactionsPage`/the receipts reader; the demo (`?demo=1`) renders the frame's `Shared` selection when `state=filter`.
- [ ] **Step 4: Run, capture, check**

Run: `npx tsc --noEmit && npx jest src/components src/hooks src/screens`; `npm run visual:static` and `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "filter"`; set statuses to `done`; `node tools/design-sync/check-drift.mjs`.
Expected: PASS, complete.

- [ ] **Step 5: Commit**

```bash
git add src tools/design-sync design
git commit -m "Money: the Mine, Shared, All filter on transactions and receipts" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 16: `wifi.enabled` only after the two-phone check

**Files:**
- Create: `docs/superpowers/sharing-two-phone-check.md`
- Modify: `config/sharing.json` (`{ "id": "wifi", "enabled": false }` stays false until Step 4)
- Test: `src/sharing/__tests__/wifiGate.test.ts`

**Interfaces:**
- Consumes: `config/sharing.json`; the check record.
- Produces: a test that fails when `wifi.enabled` is true without a record that says `Result: PASS` for the two-emulator run and for the two real phones, each dated and naming the commit it ran on.

- [ ] **Step 1: Write the failing test**

```ts
import fs from 'node:fs';
import path from 'node:path';
import config from '../../../config/sharing.json';

const record = () => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'superpowers', 'sharing-two-phone-check.md'), 'utf8');
const wifi = (config.carriers as { id: string; enabled?: boolean }[]).find((c) => c.id === 'wifi');

test('the check record exists and names both runs', () => {
  const r = record();
  expect(r).toMatch(/^Two emulators: (PASS|PENDING)/m);
  expect(r).toMatch(/^Two real phones: (PASS|PENDING)/m);
});

test('Wi-Fi sharing is on only when both runs passed, each with a date and a commit', () => {
  if (wifi?.enabled !== true) return;
  const r = record();
  expect(r).toMatch(/^Two emulators: PASS \d{4}-\d{2}-\d{2} [0-9a-f]{7,}/m);
  expect(r).toMatch(/^Two real phones: PASS \d{4}-\d{2}-\d{2} [0-9a-f]{7,}/m);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/sharing/__tests__/wifiGate.test.ts`
Expected: FAIL (the record file does not exist).

- [ ] **Step 3: Write the record**

`docs/superpowers/sharing-two-phone-check.md`:

```markdown
# Sharing: the two-phone check

`config/sharing.json` carrier `wifi` stays `"enabled": false` until both lines below read PASS with a date and a commit.

Two emulators: PENDING
Two real phones: PENDING

What each run covers (steps from the sharing-e2e brief): pair both ways; share a fixed cost (50/50, by income, a fixed amount) and see each side's left to spend count only its share; share a receipt and a transaction and see the balance; settle up both ways, including an exact bank credit recorded without a tap; a shared list edited on both phones; remove a member; restart both phones mid-flow; join by link, QR and (Wi-Fi) typed code.
```

- [ ] **Step 4: Run to see it pass**

Run: `npx jest src/sharing/__tests__/wifiGate.test.ts`
Expected: PASS (wifi is false). **Do not set `enabled: true` in this task.** It is switched on in a later commit by the owner after the real-phone run: replace the two PENDING lines with `PASS <date> <short commit>` and set `"enabled": true`; the test then pins that order.

- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/sharing-two-phone-check.md src/sharing/__tests__/wifiGate.test.ts
git commit -m "Sharing: a record the Wi-Fi switch must wait for, pinned by a test" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 17: Gates, the two-emulator pass and the real-phone list

**Files:**
- Modify: `docs/superpowers/sharing-two-phone-check.md` (the emulator line, when it passes)
- No product code.

**Interfaces:**
- Consumes: everything above.
- Produces: green gates; the emulator line in the record.

- [ ] **Step 1: Re-check the sharing-e2e report.** Read `.superpowers/sdd/sharing-e2e/report.md` again; every fail has a test and a fix on this branch or on main. Expected: none open.
- [ ] **Step 2: Gates.** Run in order:
  - `npx tsc --noEmit` — Expected: no errors.
  - `node tools/design-sync/check-drift.mjs` — Expected: complete, no drift.
  - `node tools/design-sync/gen-routes.mjs --check` if the script supports it (read its header), else open `tools/design-sync/tests/routes.json` and confirm no `planned` entry remains for C8's ids — Expected: all `done`.
  - `npm test -- --ci` — Expected: green; name any flake and re-run it alone.
  - `npm run visual:static`, then `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts` — Expected: all pass in EN, NL, AR.
- [ ] **Step 3: Emulator pass on `kompas-p8`.** With Metro on :8081 running with `NODE_OPTIONS=--max-old-space-size=8192`, open the dev client on `kompas-p8`: setup shows the optional share row; the pair sheet shows QR and link (no code row while Wi-Fi is off); the Shared switch appears on a receipt, a transaction, a fixed cost and a list; the Mine, Shared, All bar appears once paired; the status bar is not clipped. Screenshot each into the PR.
- [ ] **Step 4: Two-emulator run.** Use the AVDs `kompas-sa` and `kompas-sb` from the sharing-e2e brief (never `kompas-p8` for this): run its 7-step flow on the final build over the file carrier, plus the link join (open `kompas://join?p=…` with `adb shell am start -a android.intent.action.VIEW -d <link>`). Record in the record file: `Two emulators: PASS <date> <short commit>`; if Wi-Fi cannot work between emulators, say why in one line under it and leave the Wi-Fi code path to the real phones.
- [ ] **Step 5: Commit and hand over**

```bash
git add docs/superpowers/sharing-two-phone-check.md
git commit -m "Sharing in the flow: gates green, two-emulator run recorded" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

The owner's two real phones then run the same list; only after both lines read PASS does a separate commit set `wifi.enabled` to true.

---

## Self-review (written after the plan)

- **Spec coverage:** pairing in setup and on Plan by code or QR with no account (Tasks 8, 9, 10, 12); the Shared switch on fixed costs, receipts, transactions and lists (5, 11, 13); a default share per category (4, 11, 13); your share counted in every figure (1, 2; shop totals deliberately excluded, Rulings); the balance on Today and Plan (10, 14); Settle up, including the creditor's mark and the automatic credit link (3, 14); sync status on Plan → Shared and Settings → Household (7, 14); `wifi.enabled` after the two-phone check (16, 17); Money's Mine · Shared · All (6, 15); the S2 base and the sharing-e2e intake (Preflight, 17). "Due" and "Can I afford it?" read `CycleInputs` (Due, C6) and the afford engine (C7) from `loadCycleInputs`, so they count your share through Task 2; C7's `src/engine/afford.ts` must take its left-to-spend terms from `loadCycleInputs`, which a C7 test in that plan pins.
- **Placeholders:** none; the two spots that name a file to read first (`notifications/settings.ts`, the receipts list reader) say what to look for and the exact entry to copy. Task 3 names two explicit clean-ups inside its own step.
- **Type consistency:** `myAmount(alias)`, `partnerShares(db, from, to)`, `setShared(db, target, on, o, now)`, `ShareTarget`, `DefaultSplit`, `syncLine(...)`, `BalanceLineModel`, `ShareFilter` are spelled the same in every task that uses them.
- **Review Focus:** each of the five lines has a test: 1 and 2 in Task 2 and 3, 3 in Task 5, 4 in Task 2, 5 in Task 7 (syncLine) and Task 3 (balance unchanged by a link).
