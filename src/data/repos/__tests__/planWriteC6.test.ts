import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { applyMigration, dbAt } from '@/data/__tests__/migrateTo';
import migrations from '@/data/migrations/migrations';
import { seedTaxonomy } from '@/data/seed';
import { alerts, categories, commitments } from '@/data/schema';
import type { Candidate } from '@/engine/recurring';
import { insertAlerts } from '../alerts';
import { yearlyCostsFromCalendar } from '../calendar';
import { deactivateCommitment, deleteCommitment, listDismissedKeys, saveCommitment, upsertCandidates } from '../planWrite';

// Clarity C6, Task 5: a fixed cost with its own reserve, the six Dutch yearly costs, and the bank's yearly debit that joins one of them.
const NOW = new Date('2026-12-25T10:00:00Z');

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  return { db, cat };
}
type Db = Awaited<ReturnType<typeof setup>>['db'];
const one = async (db: Db, id: number) => (await db.select().from(commitments).where(eq(commitments.id, id)))[0];
const named = async (db: Db, label: string) => (await db.select().from(commitments).where(eq(commitments.label, label)))[0];
const yearly = (over: Partial<Candidate> = {}): Candidate => ({
  kind: 'commitment', merchantKey: 'iban:NL00BNGH0000000055', displayName: 'WATERSCHAPSBELASTING', cadence: 'yearly', medianAmountCents: 23900, typicalDay: 26, typicalMonth: 2,
  occurrences: 3, firstSeen: '2024-02-26', lastSeen: '2026-02-26', seen: ['2026-02-26', '2025-02-26', '2024-02-26'], confidence: 0.7, suggestedCategoryId: null, role: null, ...over,
});

test("saveCommitment stores the owner's reserve, keeps it when it is left out, and clears it with null; 0 is a reserve too", async () => {
  const { db, cat } = await setup();
  const base = { label: 'Waterschap', amountCents: 24000, cadence: 'yearly' as const, dueDay: 12, dueMonth: 3, categoryId: cat.wonen };
  const id = await saveCommitment(db, { ...base, reserveCents: 2500 });
  expect((await one(db, id)).reserveCents).toBe(2500);
  await saveCommitment(db, { ...base, id });
  expect((await one(db, id)).reserveCents).toBe(2500);
  await saveCommitment(db, { ...base, id, reserveCents: 0 });
  expect((await one(db, id)).reserveCents).toBe(0);
  await saveCommitment(db, { ...base, id, reserveCents: null });
  expect((await one(db, id)).reserveCents).toBeNull();
});

test('the six seeded yearly costs become fixed costs once: confirmed, a derived reserve, their own category and key', async () => {
  const { db, cat } = await setup();
  expect(await yearlyCostsFromCalendar(db)).toBe(6);
  expect(await yearlyCostsFromCalendar(db)).toBe(0);
  const rows = await db.select().from(commitments);
  expect(rows.map((r) => [r.label, r.cadence, r.dueMonth, r.dueDay, r.amountCents, r.categoryId]).sort()).toEqual([
    ['APK & onderhoud', 'yearly', 4, 1, 40000, cat.vervoer], ['Eigen risico', 'yearly', 1, 1, 38500, cat.gezondheid], ['Gemeentelijke belastingen', 'yearly', 2, 1, 38000, cat.belastingen],
    ['Sinterklaas & kerst', 'yearly', 12, 1, 30000, cat.cadeaus], ['Vakantie', 'yearly', 7, 1, 120000, cat.vakantie], ['Waterschapsbelasting', 'yearly', 3, 1, 21200, cat.belastingen],
  ]);
  for (const r of rows) expect(r).toMatchObject({ confirmed: 1, active: 1, reserveCents: null, detectedJson: '{"origin":"calendar"}' });
});

// The names, keys and categories stand in the SQL of 0045 and in calendar.nl.json: they must stay the same six.
test('a seeded cost has the name, key and category migration 0045 gives it', async () => {
  const { db } = await setup();
  await yearlyCostsFromCalendar(db);
  const sql = (migrations.migrations as Record<string, string>).m0045;
  const inMigration = [...sql.matchAll(/\('([^']+)', '(calendar:[^']+)', '([^']+)'\)/g)].map((m) => m.slice(1, 4));
  const seeded = await db.select({ label: commitments.label, key: commitments.merchantKey, category: categories.key }).from(commitments).innerJoin(categories, eq(categories.id, commitments.categoryId));
  expect(inMigration).toHaveLength(6);
  expect(seeded.map((r) => [r.label, r.key, r.category]).sort()).toEqual(inMigration.sort());
});

test('one the owner already has (any case) is not made again, nor one deleted, renamed or no longer active', async () => {
  const { db, cat } = await setup();
  await saveCommitment(db, { label: 'vakantie', amountCents: 100000, cadence: 'yearly', dueDay: 1, dueMonth: 7, categoryId: cat.vakantie });
  expect(await yearlyCostsFromCalendar(db)).toBe(5);
  await deleteCommitment(db, (await named(db, 'APK & onderhoud')).id);
  expect((await listDismissedKeys(db)).has('commitment:calendar:apk-onderhoud')).toBe(true);
  await deactivateCommitment(db, (await named(db, 'Eigen risico')).id);
  await saveCommitment(db, { id: (await named(db, 'Sinterklaas & kerst')).id, label: 'December', amountCents: 30000, cadence: 'yearly', dueDay: 1, dueMonth: 12, categoryId: cat.cadeaus });
  expect(await yearlyCostsFromCalendar(db)).toBe(0);
  expect((await db.select().from(commitments)).map((c) => c.label).sort()).toEqual(['December', 'Eigen risico', 'Gemeentelijke belastingen', 'Waterschapsbelasting', 'vakantie']);
});

test('a phone that went through 0045 gets none of them a second time, whatever became of them there', async () => {
  const { raw, db } = dbAt(44);
  await seedTaxonomy(db);
  const potje = (id: number, label: string, event: string, kind = 'kosten') => raw.exec(`
    insert into provisions (id, label, annual_amount_cents, monthly_set_aside_cents, next_due, category_id, kind, active) values (${id}, '${label}', 12000, 1000, '2027-04-01', (select id from categories where key = 'sparen'), '${kind}', 1);
    insert into calendar_events (label, month, kind, typical_amount_cents, provision_id, seeded) values ('${event}', 4, 'cost', 12000, ${id}, 1);`);
  potje(1, 'Eigen risico', 'Eigen risico');
  potje(2, 'Gemeente', 'Gemeentelijke belastingen'); // renamed
  potje(3, 'Waterschap', 'Waterschapsbelasting'); // becomes the yearly cost of that name the bank already showed
  potje(4, 'APK', 'APK & onderhoud', 'inkomen'); // made an income
  potje(5, 'Vakantie', 'Vakantie', 'admin');
  potje(6, 'Kerst', 'Sinterklaas & kerst');
  raw.exec(`insert into commitments (label, amount_cents, cadence, due_day, due_month, category_id, confirmed, active, merchant_key) values ('Waterschap', 21000, 'yearly', 26, 2, (select id from categories where key = 'wonen'), 1, 1, 'iban:NL00BNGH0000000055')`);
  applyMigration(raw, 45);
  const before = (await db.select().from(commitments)).length;
  expect(await yearlyCostsFromCalendar(db)).toBe(0);
  expect((await db.select().from(commitments)).length).toBe(before);
});

describe("the bank's yearly debit and an estimate of the same name", () => {
  test("the debit joins the estimate: the bank's key, day and month; the name, amount and category stay, and the seed does not come back", async () => {
    const { db, cat } = await setup();
    await yearlyCostsFromCalendar(db);
    const { id } = await named(db, 'Waterschapsbelasting');
    expect(await upsertCandidates(db, [yearly()], new Set())).toEqual({ inserted: 0, updated: 1 });
    expect(await one(db, id)).toMatchObject({ label: 'Waterschapsbelasting', amountCents: 21200, categoryId: cat.belastingen, merchantKey: 'iban:NL00BNGH0000000055', dueDay: 26, dueMonth: 2, lastSeen: '2026-02-26' });
    expect(await db.select().from(commitments)).toHaveLength(6);
    await saveCommitment(db, { id, label: 'Water board', amountCents: 23900, cadence: 'yearly', dueDay: 26, dueMonth: 2, categoryId: cat.belastingen });
    expect(await yearlyCostsFromCalendar(db)).toBe(0);
  });

  test('a debit whose month is not known leaves the cost without one: the first of the estimated month was never its day', async () => {
    const { db } = await setup();
    await yearlyCostsFromCalendar(db);
    await upsertCandidates(db, [yearly({ typicalMonth: null })], new Set());
    expect(await named(db, 'Waterschapsbelasting')).toMatchObject({ dueDay: 26, dueMonth: null, merchantKey: 'iban:NL00BNGH0000000055' });
  });

  test('another cadence, or a name that only begins the same, is another cost', async () => {
    const { db } = await setup();
    await yearlyCostsFromCalendar(db);
    const others = [yearly({ cadence: 'monthly', typicalMonth: null, merchantKey: 'name:A' }), yearly({ displayName: 'Vakantiepark De Berk', merchantKey: 'name:B' })];
    expect(await upsertCandidates(db, others, new Set())).toEqual({ inserted: 2, updated: 0 });
    expect(await named(db, 'Waterschapsbelasting')).toMatchObject({ merchantKey: 'calendar:waterschapsbelasting', dueDay: 1, dueMonth: 3 });
    expect(await named(db, 'Vakantie')).toMatchObject({ merchantKey: 'calendar:vakantie' });
  });
});

test("a cost that ends or is deleted closes its own open 'in 30 days' notice, and no other", async () => {
  const { db, cat } = await setup();
  const cost = (id: number) => ({ id, label: `Cost ${id}`, amountCents: 100, cadence: 'yearly' as const, dueDay: 1, dueMonth: 1, categoryId: cat.wonen, confirmed: 1, active: 1 });
  await db.insert(commitments).values([cost(1), cost(2), cost(12)]);
  const keys = ['calendar_upcoming:c1:2027-01-01', 'calendar_upcoming:c2:2027-01-01', 'calendar_upcoming:c12:2027-01-01', 'calendar_upcoming:1:2027-01-01'];
  await insertAlerts(db, keys.map((dedupeKey) => ({ kind: 'calendar_upcoming', dedupeKey, severity: 'info' as const, payload: {}, scheduleAt: null, route: null })), NOW);
  const open = async () => (await db.select().from(alerts)).filter((a) => !a.acknowledgedAt).map((a) => a.dedupeKey);
  await deactivateCommitment(db, 1);
  expect(await open()).toEqual(keys.slice(1));
  await deleteCommitment(db, 2);
  expect(await open()).toEqual(keys.slice(2));
});
