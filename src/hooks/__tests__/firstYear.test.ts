import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { applyMigration, dbAt } from '@/data/__tests__/migrateTo';
import type { Db } from '@/data/db';
import { loadCycleInputsMany } from '@/data/repos/cycleBatch';
import { currentCycle, loadCycleInputs, loadPlanInputs } from '@/data/repos/engineInputs';
import { loadDue } from '@/data/repos/payments';
import { saveCommitment, upsertCandidates } from '@/data/repos/planWrite';
import { schema } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { cycleQuantities } from '@/engine/budget';
import { cycleFor } from '@/engine/cycle';
import type { Candidate } from '@/engine/recurring';
import { runTool } from '@/integrations/llm/tools';
import '@/integrations/llm/tools/read';
import { buildAlertContext } from '@/services/alerts/context';
import { runRules } from '@/services/alerts/rules';
import { loadToday } from '../useToday';

// Clarity C6, ruling F-1, on the household of the final review: on the day of the update (25 December) Left to spend was 1.050. Setting the two bills
// aside from now on would make it 1.570, and a week later the app would warn that the insurance cannot be paid.
type Raw = Database.Database;
const on = (day: string) => { const now = new Date(`${day}T11:00:00Z`); jest.setSystemTime(now); return now; };
beforeEach(() => { jest.useFakeTimers({ now: new Date('2026-12-25T11:00:00Z'), doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { jest.useRealTimers(); });

/** A phone on main: salary 3.000 on the 24th, rent 1.000 (paid), energy 150, savings 200, water 90 a quarter that never got its month, car insurance 600 a year. */
async function old() {
  const { raw, db } = dbAt(44);
  await seedTaxonomy(db);
  raw.exec(`insert into settings (key, value, updated_at) values ('payday', '24', 't');
    insert into accounts (id, provider, iban, name, balance_cents, in_budget, created_at) values (1, 'camt', 'NL00TEST0000000001', 'R', 210000, 1, 't');
    insert into income_sources (id, label, amount_cents, cadence, day_of_month, is_primary, confirmed, active) values (1, 'Salaris', 300000, 'monthly', 24, 1, 1, 1);
    insert into goals (label, target_cents, monthly_contribution_cents, is_buffer, active) values ('Buffer', 500000, 20000, 1, 1);`);
  const cost = (id: number, label: string, cents: number, cadence: string, day: number, month: number | null, seen: string) => raw.prepare(`insert into commitments (id, label, amount_cents, cadence, due_day, due_month, category_id, confirmed, active, merchant_key, detected_json, last_seen)
    values (?, ?, ?, ?, ?, ?, (select id from categories where key = 'wonen'), 1, 1, ?, ?, ?)`).run(id, label, cents, cadence, day, month, `name:${label}`, JSON.stringify({ seen: 4, lastSeen: seen, sure: true, dates: [seen] }), seen);
  cost(1, 'Huur', 100000, 'monthly', 24, null, '2026-12-24');
  cost(2, 'Energie', 15000, 'monthly', 1, null, '2026-12-01');
  cost(3, 'Water', 9000, 'quarterly', 28, null, '2026-09-28');
  cost(4, 'Autoverzekering', 60000, 'yearly', 15, 1, '2026-01-15');
  raw.exec(`insert into transactions (account_id, booking_date, amount_cents, currency, description_raw, merchant_key, commitment_id, source, dedupe_hash, created_at) values (1, '2026-12-24', -100000, 'EUR', 'x', 'name:Huur', 1, 'camt', 'h1', 't')`);
  return { raw, db };
}
const since = (raw: Raw, day: string) => raw.exec(`update commitments set reserve_since = '${day}' where reserve_since is not null`);
const inPeriod = async (db: Db, day: string) => {
  const cycle = cycleFor(24, new Date(`${day}T12:00:00Z`));
  const inputs = await loadCycleInputs(db, cycle);
  const q = cycleQuantities(inputs);
  expect(cycleQuantities((await loadCycleInputsMany(db, [cycle]))[0])).toEqual(q);
  return q;
};
const parts = (q: { fixedForLeft: { label: string; amountCents: number }[] }) => q.fixedForLeft.map((r) => [r.label, r.amountCents]);

test('on the day of the update Left to spend does not jump up by a bill that is still due, and every place says the same', async () => {
  const { raw, db } = await old();
  applyMigration(raw, 45);
  const now = on('2026-12-25');
  const LEFT = 300000 - 115000 - 8000 - 20000 - 6000 - 55000; // 960: the 1.050 of before, less the water that was counted in no period
  const { cycle } = await currentCycle(db, now);
  expect([cycle.start, cycle.end, cycle.left]).toEqual(['2026-12-24', '2027-01-23', 30]);
  const today = await loadToday(db, { now, lang: 'en', demo: false, state: null });
  expect(today.hero).toEqual({ safeCents: LEFT, perDayEuros: 32, negative: false });
  // The sheet adds up, with the bills by their own name; under Yearly fixed costs they stand with what is set aside.
  expect(today.explain!.fixedParts!.map((p) => [p.id, p.label, p.cents])).toEqual([[1, 'Huur', 100000], [4, 'Autoverzekering', 55000], [2, 'Energie', 15000], [3, 'Water', 6000]]);
  expect(today.explain!.yearlyParts!.map((p) => [p.label, p.cents])).toEqual([['Autoverzekering', 5000], ['Water', 3000]]);
  expect([today.explain!.fixedCents, today.explain!.provisionsCents, today.explain!.freeCents, today.explain!.perDayCents]).toEqual([176000, 8000, LEFT, 3200]);
  const { q } = await loadDue(db, now);
  expect([q.safeCents, q.perDayCents]).toEqual([LEFT, 3200]);
  const alerts = await buildAlertContext(db, now, { newTransactionIds: [] });
  expect([alerts.safeCents, alerts.perDayCents]).toEqual([LEFT, 3200]);
  const tool = await runTool('get_cycle_summary', '{}', { db, now, payday: 24, lang: 'en' });
  expect(tool.ok && JSON.parse(tool.json)).toMatchObject({ safe_cents: LEFT, per_day_cents: 3200, fixed_monthly_due_cents: 176000, set_aside_cents: 8000 });
});

test('a week before the insurance nobody warns that it cannot be paid, when he spent what the app said', async () => {
  const { raw, db } = await old();
  applyMigration(raw, 45);
  raw.exec(`insert into transactions (account_id, booking_date, amount_cents, currency, description_raw, merchant_key, commitment_id, source, dedupe_hash, created_at) values
    (1, '2026-12-28', -9000, 'EUR', 'x', 'name:Water', 3, 'camt', 'h2', 't'), (1, '2027-01-01', -15000, 'EUR', 'x', 'name:Energie', 2, 'camt', 'h3', 't')`);
  raw.exec(`insert into transactions (account_id, booking_date, amount_cents, currency, description_raw, merchant_key, category_id, source, dedupe_hash, created_at) values
    (1, '2027-01-08', -48000, 'EUR', 'x', 'name:shop', (select id from categories where key = 'boodschappen'), 'camt', 'h4', 't')`);
  raw.exec('update accounts set balance_cents = 210000 - 9000 - 15000 - 48000');
  const drafts = runRules(await buildAlertContext(db, on('2027-01-09'), { newTransactionIds: [] }));
  expect(drafts.filter((d) => d.kind === 'commitment_risk')).toEqual([]);
});

test('later periods: the bill that comes back has been saved for', async () => {
  const { raw, db } = await old();
  applyMigration(raw, 45);
  since(raw, '2026-12-25');
  expect(parts(await inPeriod(db, '2027-01-10'))).toEqual([['Huur', 100000], ['Water', 6000], ['Energie', 15000], ['Autoverzekering', 55000]]);
  expect(parts(await inPeriod(db, '2027-04-10'))).toEqual([['Huur', 100000], ['Energie', 15000]]); // the water of 28 March, after three periods
  expect(parts(await inPeriod(db, '2028-01-10'))).toEqual([['Huur', 100000], ['Energie', 15000]]);
});

test("Due: the later periods' ordinary amount per day leaves the part of this period out", async () => {
  const rows = async (known: boolean) => {
    const { raw, db } = await old();
    applyMigration(raw, 45);
    if (!known) raw.exec('update commitments set reserve_since = null');
    const { items, q } = await loadDue(db, on('2026-12-25'));
    return { q, items: items.map((i) => [i.label, i.day, i.leftAfterCents!] as const) };
  };
  const [with_, without] = [await rows(true), await rows(false)];
  expect(with_.items.map((i) => i.slice(0, 2))).toEqual(without.items.map((i) => i.slice(0, 2)));
  const last = with_.items.length - 1;
  expect(with_.items[last][1] > '2027-01-24').toBe(true);
  // After this period only what it leaves unspent makes a difference: 30 days of the two amounts per day.
  expect(with_.items[last][2] - without.items[last][2]).toBe(30 * (without.q.perDayCents - with_.q.perDayCents));
});

test('the plan proposal counts it too, and its costs add up', async () => {
  const { raw, db } = await old();
  applyMigration(raw, 45);
  const plan = await loadPlanInputs(db, cycleFor(24, new Date('2026-12-25T12:00:00Z')), cycleFor(24, new Date('2026-12-10T12:00:00Z')));
  expect([plan.fixedDueCents, plan.provisionsCents]).toEqual([176000, 8000]);
  expect(plan.commitments.reduce((a, c) => a + c.amountCents, 0)).toBe(184000);
});

describe('a cost that comes later', () => {
  const typed = { label: 'Contributie', amountCents: 24000, cadence: 'yearly' as const, dueDay: 10, dueMonth: 4 };
  const wonen = async (db: Db) => (await db.select().from(schema.categories)).find((c) => c.key === 'wonen')!.id;
  const row = async (db: Db, label: string) => parts(await inPeriod(db, '2027-04-10')).filter(([l]) => l === label);

  test('typed by hand: from its own day on, not from the update', async () => {
    const { raw, db } = await old();
    applyMigration(raw, 45);
    since(raw, '2026-12-25');
    on('2027-03-01');
    await saveCommitment(db, { ...typed, categoryId: await wonen(db) });
    expect(await row(db, 'Contributie')).toEqual([['Contributie', 20000]]); // two periods of 20
  });

  test('recorded from the bank: the same', async () => {
    const { raw, db } = await old();
    applyMigration(raw, 45);
    on('2027-03-01');
    const c: Candidate = { kind: 'commitment', merchantKey: 'name:SPORTBOND', displayName: 'Sportbond', cadence: 'yearly', medianAmountCents: 12000, typicalDay: 10, typicalMonth: 4, occurrences: 3, firstSeen: '2024-04-10', lastSeen: '2026-04-10', seen: ['2026-04-10', '2025-04-10', '2024-04-10'], confidence: 0.9, suggestedCategoryId: null, role: null };
    await upsertCandidates(db, [c], new Set());
    expect(await row(db, 'Sportbond')).toEqual([['Sportbond', 10000]]);
  });

  test('a cost that starts to set aside starts there: monthly before, or nothing set aside before', async () => {
    const { raw, db } = await old();
    applyMigration(raw, 45);
    const categoryId = await wonen(db);
    const monthly = await saveCommitment(db, { ...typed, label: 'Monthly', cadence: 'monthly', dueMonth: null, categoryId });
    const nothing = await saveCommitment(db, { ...typed, label: 'Nothing', reserveCents: 0, categoryId });
    const same = await saveCommitment(db, { ...typed, label: 'Same', categoryId });
    since(raw, '2026-12-25');
    on('2027-03-01');
    await saveCommitment(db, { ...typed, id: monthly, label: 'Monthly', categoryId });
    await saveCommitment(db, { ...typed, id: nothing, label: 'Nothing', reserveCents: null, categoryId });
    await saveCommitment(db, { ...typed, id: same, label: 'Same', amountCents: 12000, categoryId });
    expect([await row(db, 'Monthly'), await row(db, 'Nothing'), await row(db, 'Same')]).toEqual([[['Monthly', 20000]], [['Nothing', 20000]], [['Same', 8000]]]); // four periods of 10
  });
});

describe('a shared cost', () => {
  const household = (raw: Raw, joined = '2026-01-01T09:00:00.000Z') => raw.exec(`insert into share_household (id, name, my_member_id, created_at) values ('h', 'Home', 'me', 't');
    insert into share_members (id, name, color, public_key, joined_at) values ('me', 'me', 'brand', 'AAAA', '${joined}'), ('sa', 'sa', 'brand', 'AAAA', '2026-01-01T09:00:00.000Z');`);
  const split = (raw: Raw, id: string, o: { payer: string; attached?: number; cents?: number; from?: string; until?: string; month?: number; label?: string }) => raw.prepare(`insert into share_splits (share_id, kind, attached_id, label, amount_cents, payer_id, mode, since, until, cadence, due_day, due_month, category_key)
    values (?, 'commitment', ?, ?, ?, ?, 'equal', ?, ?, 'yearly', 15, ?, 'wonen')`).run(id, o.attached ?? null, o.label ?? 'Opstal', o.cents ?? 60000, o.payer, o.from ?? '2026-03-01', o.until ?? null, o.month ?? 1);
  /** The day of the update, as if it had been 25 December whatever today is. */
  const updated = (raw: Raw) => { applyMigration(raw, 45); since(raw, '2026-12-25'); raw.exec(`update settings set value = '"2026-12-25"' where key = 'reserve.since'`); };

  test('counts your share only, on the phone of the one who pays and on the other', async () => {
    const mine = await old();
    household(mine.raw);
    split(mine.raw, 's1', { payer: 'me', attached: 4 });
    updated(mine.raw);
    const q = await inPeriod(mine.db, '2027-01-10');
    expect(parts(q).at(-1)).toEqual(['Autoverzekering', 27500]);
    expect(q.setAsideCents).toBe(3000 + 2500);

    const theirs = await old();
    household(theirs.raw);
    split(theirs.raw, 's1', { payer: 'sa' });
    updated(theirs.raw);
    expect(parts(await inPeriod(theirs.db, '2027-01-10')).at(-1)).toEqual(['Opstal', 27500]); // shared since March, set aside since the update
    expect(parts(await inPeriod(theirs.db, '2028-01-10')).map(([l]) => l)).toEqual(['Huur', 'Energie']);
  });

  test('on the other phone it counts on through a change of the split, and from the day you joined', async () => {
    const changed = await old();
    household(changed.raw);
    split(changed.raw, 's1', { payer: 'sa', month: 4, until: '2027-03-01' });
    split(changed.raw, 's2', { payer: 'sa', month: 4, from: '2027-03-01', cents: 72000 });
    updated(changed.raw);
    expect(parts(await inPeriod(changed.db, '2027-04-10')).at(-1)).toEqual(['Opstal', 36000 - 4 * 3000]);

    const joined = await old();
    household(joined.raw, '2027-03-01T09:00:00.000Z');
    updated(joined.raw);
    split(joined.raw, 's1', { payer: 'sa', month: 4 });
    expect(parts(await inPeriod(joined.db, '2027-04-10')).at(-1)).toEqual(['Opstal', 30000 - 2 * 2500]);
  });
});

test('a backup keeps the day of the update; one from before the update gets the day it is opened', async () => {
  const { raw, db } = await old();
  const before = new Database(raw.serialize());
  applyMigration(raw, 45);
  since(raw, '2026-12-25');
  const open = (r: Raw) => drizzle(r, { schema }) as unknown as Db;
  const april = parts(await inPeriod(db, '2027-04-10'));
  expect(parts(await inPeriod(open(new Database(raw.serialize())), '2027-04-10'))).toEqual(april);
  applyMigration(before, 45);
  since(before, '2027-04-02');
  expect(parts(await inPeriod(open(before), '2027-04-10'))).toEqual([['Huur', 100000], ['Water', 6000], ['Energie', 15000]]);
});
