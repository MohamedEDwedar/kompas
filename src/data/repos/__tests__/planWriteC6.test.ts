import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { applyMigration, dbAt } from '@/data/__tests__/migrateTo';
import migrations from '@/data/migrations/migrations';
import { seedTaxonomy } from '@/data/seed';
import { alerts, categories, commitments, transactions } from '@/data/schema';
import { cycleQuantities } from '@/engine/budget';
import { cycleFor } from '@/engine/cycle';
import type { Candidate } from '@/engine/recurring';
import { insertAlerts } from '../alerts';
import { yearlyCostsFromCalendar } from '../calendar';
import { loadCycleInputs } from '../engineInputs';
import { upsertAccount } from '../import';
import { deactivateCommitment, deleteCommitment, listDismissedKeys, saveCommitment, saveIncome, upsertCandidates, withdrawCandidates } from '../planWrite';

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

// Rulings T5-a and T5-e: an estimate and a detected debit of the same name and frequency are one cost. The bank gives its key, day and month; only the
// amount of a seeded cost still at the calendar's figure is a guess, and gives way to the bank's.
describe("the bank's debit and an estimate of the same name", () => {
  const KEY = 'iban:NL00BNGH0000000055';
  const estimate = async (db: Db, over: Partial<typeof commitments.$inferInsert>) => {
    const [{ id: categoryId }] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'belastingen'));
    return (await db.insert(commitments).values({ label: 'Waterschapsbelasting', amountCents: 21200, cadence: 'yearly', dueDay: 1, dueMonth: 3, categoryId, confirmed: 1, active: 1, merchantKey: 'calendar:waterschapsbelasting', detectedJson: '{"origin":"calendar"}', ...over }).returning({ id: commitments.id }))[0].id;
  };
  const EDITED = '{"origin":"provision","edited":true}';
  const keysOf = async (db: Db) => (await db.select().from(commitments)).map((c) => [c.id, c.merchantKey]);

  test("a seeded one takes the bank's key, day, month and amount; its name and category stay, and the seed does not come back", async () => {
    const { db, cat } = await setup();
    await yearlyCostsFromCalendar(db);
    const { id } = await named(db, 'Waterschapsbelasting');
    expect(await upsertCandidates(db, [yearly()], new Set())).toEqual({ inserted: 0, updated: 1 });
    expect(await one(db, id)).toMatchObject({ label: 'Waterschapsbelasting', amountCents: 23900, reserveCents: null, categoryId: cat.belastingen, merchantKey: KEY, dueDay: 26, dueMonth: 2, lastSeen: '2026-02-26' });
    expect(await db.select().from(commitments)).toHaveLength(6);
    await saveCommitment(db, { id, label: 'Water board', amountCents: 23900, cadence: 'yearly', dueDay: 26, dueMonth: 2, categoryId: cat.belastingen });
    expect(await yearlyCostsFromCalendar(db)).toBe(0);
  });

  test.each<[string, Partial<typeof commitments.$inferInsert>, number]>([
    ['a provision typed by hand, never edited since', { merchantKey: 'provision:9', detectedJson: '{"origin":"provision"}', amountCents: 60000 }, 60000],
    ['a provision that happens to have the amount of the calendar', { merchantKey: 'provision:9', detectedJson: '{"origin":"provision"}' }, 21200],
    ['a seeded one whose amount the owner changed before C6', { detectedJson: '{"origin":"provision"}', amountCents: 25000 }, 25000],
    ['a seeded one with an amount from an invoice', { amountCents: 24100 }, 24100],
    ['a seeded one of which only the name was edited', { detectedJson: '{"origin":"calendar","edited":true}' }, 23900],
  ])('the amount after joining, %s', async (_name, over, cents) => {
    const { db } = await setup();
    const id = await estimate(db, over);
    await upsertCandidates(db, [yearly()], new Set());
    expect(await one(db, id)).toMatchObject({ merchantKey: KEY, amountCents: cents, dueDay: 26, dueMonth: 2 });
  });

  test('deleted after joining, it does not come back: not from the bank, not from the calendar', async () => {
    const { db } = await setup();
    await yearlyCostsFromCalendar(db);
    await upsertCandidates(db, [yearly()], new Set());
    await deleteCommitment(db, (await named(db, 'Waterschapsbelasting')).id);
    expect(await upsertCandidates(db, [yearly({ lastSeen: '2027-02-26' })], await listDismissedKeys(db))).toEqual({ inserted: 0, updated: 0 });
    expect(await yearlyCostsFromCalendar(db)).toBe(0);
    expect(await db.select().from(commitments)).toHaveLength(5);
  });

  test.each([1500, 0])('a reserve of its own (%i) stays', async (reserveCents) => {
    const { db } = await setup();
    const id = await estimate(db, { reserveCents });
    await upsertCandidates(db, [yearly()], new Set());
    expect(await one(db, id)).toMatchObject({ amountCents: 23900, reserveCents, merchantKey: KEY });
  });

  test.each(['yearly', 'quarterly'] as const)('one the owner edited (%s) keeps the name, category, amount and reserve, also after the next payment', async (cadence) => {
    const { db, cat } = await setup();
    const id = await estimate(db, { cadence, amountCents: 30000, reserveCents: 2000, categoryId: cat.wonen, detectedJson: EDITED });
    expect(await upsertCandidates(db, [yearly({ cadence })], new Set())).toEqual({ inserted: 0, updated: 1 });
    await upsertCandidates(db, [yearly({ cadence, medianAmountCents: 24500, lastSeen: '2027-02-26' })], new Set());
    expect(await db.select().from(commitments)).toHaveLength(1);
    expect(await one(db, id)).toMatchObject({ label: 'Waterschapsbelasting', amountCents: 30000, reserveCents: 2000, categoryId: cat.wonen, merchantKey: KEY, dueDay: 26, dueMonth: 2, lastSeen: '2027-02-26' });
    expect(JSON.parse((await one(db, id)).detectedJson!)).toMatchObject({ edited: true, seen: 3 });
  });

  test('detection that finds nothing new does not write a joined cost again', async () => {
    const { db } = await setup();
    await estimate(db, { detectedJson: EDITED });
    await upsertCandidates(db, [yearly()], new Set());
    expect(await upsertCandidates(db, [yearly()], new Set())).toEqual({ inserted: 0, updated: 0 });
  });

  test.each([null, EDITED])('a debit whose month is not known leaves the cost without one (%s): the month of the estimate was not that of the bill', async (detectedJson) => {
    const { db } = await setup();
    const id = await estimate(db, detectedJson ? { detectedJson } : {});
    await upsertCandidates(db, [yearly({ typicalMonth: null })], new Set());
    expect(await one(db, id)).toMatchObject({ dueDay: 26, dueMonth: null, merchantKey: KEY });
  });

  test('a name that only begins the same is another cost', async () => {
    const { db } = await setup();
    await yearlyCostsFromCalendar(db);
    expect(await upsertCandidates(db, [yearly({ displayName: 'Vakantiepark De Berk', merchantKey: 'name:B' })], new Set())).toEqual({ inserted: 1, updated: 0 });
    expect(await named(db, 'Vakantie')).toMatchObject({ merchantKey: 'calendar:vakantie', dueDay: 1, dueMonth: 7 });
  });

  test('two estimates of one name, apart from the case: the one nearest in amount joins, the other waits for its own debit', async () => {
    const { db } = await setup();
    const small = await estimate(db, { label: 'verzekering', amountCents: 30000, merchantKey: 'provision:1', detectedJson: EDITED });
    const large = await estimate(db, { label: 'VERZEKERING', amountCents: 52000, merchantKey: 'provision:2' });
    await upsertCandidates(db, [yearly({ displayName: 'Verzekering', medianAmountCents: 51000, merchantKey: 'name:CAR' })], new Set());
    expect(await keysOf(db)).toEqual([[small, 'provision:1'], [large, 'name:CAR']]);
    await upsertCandidates(db, [yearly({ displayName: 'Verzekering', medianAmountCents: 60000, merchantKey: 'name:HOME' })], new Set());
    expect(await keysOf(db)).toEqual([[small, 'name:HOME'], [large, 'name:CAR']]);
    expect([(await one(db, small)).amountCents, (await one(db, large)).amountCents]).toEqual([30000, 52000]);
  });

  test('two debits of one name were both paid, so they stay two costs: the first joins the estimate, the second is recorded beside it', async () => {
    const { db } = await setup();
    const id = await estimate(db, { label: 'Verzekering', amountCents: 40000 });
    const debits = [yearly({ displayName: 'Verzekering', medianAmountCents: 51000, merchantKey: 'name:CAR' }), yearly({ displayName: 'verzekering', medianAmountCents: 39000, merchantKey: 'name:HOME' })];
    expect(await upsertCandidates(db, debits, new Set())).toEqual({ inserted: 1, updated: 1 });
    expect(await keysOf(db)).toEqual([[id, 'name:CAR'], [expect.any(Number), 'name:HOME']]);
    expect((await db.select().from(commitments)).map((c) => c.amountCents)).toEqual([40000, 39000]);
  });

  test('a cost the bank already pays joins nothing: an estimate of its name stays beside it', async () => {
    const { db } = await setup();
    const paid = await estimate(db, { merchantKey: KEY, detectedJson: '{"seen":3}', amountCents: 23900 });
    const other = await estimate(db, {});
    await upsertCandidates(db, [yearly({ lastSeen: '2027-02-26' })], new Set());
    expect(await keysOf(db)).toEqual([[paid, KEY], [other, 'calendar:waterschapsbelasting']]);
  });

  test('an estimate of exactly the name goes before a cost typed by hand whose name only begins the same', async () => {
    const { db, cat } = await setup();
    const water = await saveCommitment(db, { label: 'Water', amountCents: 23900, cadence: 'yearly', dueDay: 1, dueMonth: 6, categoryId: cat.wonen });
    const id = await estimate(db, {});
    await upsertCandidates(db, [yearly()], new Set());
    expect(await keysOf(db)).toEqual([[water, null], [id, KEY]]);
  });

  // Payday the 24th: the debit of 26 February falls in 24 Feb – 23 Mar.
  describe('Left to spend sets the cost aside once, before and after', () => {
    const PAID = cycleFor(24, new Date('2026-03-10T12:00:00Z')), NEXT = cycleFor(24, new Date('2026-04-10T12:00:00Z'));
    async function figures(over: Partial<typeof commitments.$inferInsert>) {
      const { db, cat } = await setup();
      await estimate(db, over);
      const accountId = await upsertAccount(db, { iban: 'NL00TEST0000000001', provider: 'camt', currency: 'EUR' });
      await db.insert(transactions).values({ accountId, bookingDate: '2026-02-26', amountCents: -23900, descriptionRaw: 'x', merchantKey: KEY, categoryId: cat.overig, source: 'camt', dedupeHash: 'h1', createdAt: 't' });
      const of = async (c: typeof PAID) => { const q = cycleQuantities(await loadCycleInputs(db, c)); return { aside: q.setAsideCents, inFull: q.fixedForLeftCents, variable: q.variableSpentCents, left: q.safeCents }; };
      const before = [await of(PAID), await of(NEXT)];
      await upsertCandidates(db, [yearly()], new Set());
      return { before, after: [await of(PAID), await of(NEXT)] };
    }
    const row = (aside: number, inFull: number, variable: number) => ({ aside, inFull, variable, left: 0 - aside - inFull - variable });

    test("a guess: a twelfth of the bank's amount instead of a twelfth of the guess, and the debit is no variable spend any more", async () => {
      expect(await figures({})).toEqual({ before: [row(1767, 0, 23900), row(1767, 0, 0)], after: [row(1992, 0, 0), row(1992, 0, 0)] });
    });
    test('an amount the owner typed: the same is set aside', async () => {
      expect(await figures({ amountCents: 30000, detectedJson: EDITED })).toEqual({ before: [row(2500, 0, 23900), row(2500, 0, 0)], after: [row(2500, 0, 0), row(2500, 0, 0)] });
    });
    test('the owner sets nothing aside: the bill counts in full in the period it was paid, once', async () => {
      expect(await figures({ reserveCents: 0 })).toEqual({ before: [row(0, 0, 23900), row(0, 0, 0)], after: [row(0, 23900, 0), row(0, 0, 0)] });
    });
  });
});

describe('a cost typed by hand that the bank matches', () => {
  const typed = async (over: Partial<Parameters<typeof saveCommitment>[1]> = {}) => {
    const { db, cat } = await setup();
    const id = await saveCommitment(db, { label: 'Waterschapsbelasting', amountCents: 25000, cadence: 'yearly', dueDay: 1, dueMonth: 3, categoryId: cat.wonen, reserveCents: 2000, ...over });
    return { db, cat, id };
  };

  test.each(['yearly', 'quarterly'] as const)('%s: the day and month of the bank, everything else as typed', async (cadence) => {
    const { db, cat, id } = await typed({ cadence });
    expect(await upsertCandidates(db, [yearly({ cadence, typicalMonth: 5 })], new Set())).toEqual({ inserted: 0, updated: 1 });
    expect(await one(db, id)).toMatchObject({ label: 'Waterschapsbelasting', amountCents: 25000, reserveCents: 2000, categoryId: cat.wonen, merchantKey: 'iban:NL00BNGH0000000055', dueDay: 26, dueMonth: 5 });
  });

  test('a name that begins the same is enough for the same frequency, as before', async () => {
    const { db, id } = await typed({ label: 'Waterschap' });
    await upsertCandidates(db, [yearly()], new Set());
    expect(await db.select().from(commitments)).toHaveLength(1);
    expect(await one(db, id)).toMatchObject({ merchantKey: 'iban:NL00BNGH0000000055', dueDay: 26, dueMonth: 2 });
  });

  // Ruling F-5: without its day Due lists the 1st, and on the 6th the app asks whether a cost of the 15th was cancelled.
  test.each<[string, number | null, number, number]>([
    ['none typed: the bank\'s day', null, 15, 15], ['more than 7 days off: the bank\'s day', 3, 15, 15], ['8 days off', 3, 11, 11], ['7 days off: as typed', 3, 10, 3],
    ['close, across the month\'s end: as typed', 1, 29, 1], ['the other way round', 31, 2, 31], ['far, across the month\'s end', 3, 26, 26],
  ])('monthly: a monthly debit gives the key, the amount stays as typed; %s', async (_name, dueDay, typicalDay, day) => {
    const { db, id } = await typed({ label: 'Water', cadence: 'monthly', amountCents: 2000, dueDay, dueMonth: null, reserveCents: null });
    await upsertCandidates(db, [yearly({ displayName: 'Waterbedrijf', cadence: 'monthly', typicalDay, typicalMonth: null, medianAmountCents: 2100 })], new Set());
    expect(await db.select().from(commitments)).toHaveLength(1);
    expect(await one(db, id)).toMatchObject({ label: 'Water', cadence: 'monthly', amountCents: 2000, dueDay: day, dueMonth: null, merchantKey: 'iban:NL00BNGH0000000055' });
  });

  test.each(['monthly', 'yearly'] as const)('%s: it was certain and stays certain when the bank recognises it, also after the next payment', async (cadence) => {
    const { db, id } = await typed({ cadence, dueMonth: cadence === 'monthly' ? null : 3 });
    const certain = async () => (await loadCycleInputs(db, cycleFor(24, NOW))).commitments.find((c) => c.id === id)!.certain;
    expect(await certain()).toBe(true);
    const bank = yearly({ cadence, typicalMonth: cadence === 'monthly' ? null : 2 });
    await upsertCandidates(db, [bank], new Set());
    expect(await certain()).toBe(true);
    await upsertCandidates(db, [{ ...bank, lastSeen: '2027-02-26' }], new Set());
    expect(await certain()).toBe(true);
  });

  test('a debit of another frequency is another cost: the yearly tax does not become the monthly water bill, nor the other way round', async () => {
    const monthly = await typed({ label: 'Water', cadence: 'monthly', amountCents: 2000, dueDay: 3, dueMonth: null, reserveCents: null });
    expect(await upsertCandidates(monthly.db, [yearly()], new Set())).toEqual({ inserted: 1, updated: 0 });
    expect(await one(monthly.db, monthly.id)).toMatchObject({ merchantKey: null, dueDay: 3 });
    const once = await typed();
    expect(await upsertCandidates(once.db, [yearly({ cadence: 'monthly', typicalMonth: null })], new Set())).toEqual({ inserted: 1, updated: 0 });
    expect(await one(once.db, once.id)).toMatchObject({ merchantKey: null, dueDay: 1, dueMonth: 3 });
  });
});

// Ruling T5-h: one bill, counted in another frequency in the plan than at the bank.
describe('a cost of the same name in another frequency', () => {
  type Row = Partial<typeof commitments.$inferInsert>;
  const water = (over: Partial<Candidate>) => yearly({ displayName: 'WATER', merchantKey: 'name:WATER', cadence: 'quarterly', typicalDay: 20, typicalMonth: 3, medianAmountCents: 8700, ...over });
  async function plan(...rows: Row[]) {
    const { db, cat } = await setup();
    const ids: number[] = [];
    for (const r of rows) ids.push((await db.insert(commitments).values({ label: 'Water', amountCents: 2900, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryId: cat.wonen, confirmed: 1, active: 1, ...r }).returning({ id: commitments.id }))[0].id);
    return { db, cat, ids };
  }
  const CONVERTED: Row = { cadence: 'yearly', amountCents: 34800, dueMonth: 6, merchantKey: 'provision:9', detectedJson: '{"origin":"provision"}' };

  test.each<[string, Row, Partial<Candidate>, Row]>([
    ['the same a time: the frequency was wrong, the amount stays as typed', {}, { medianAmountCents: 2900 }, { cadence: 'quarterly', amountCents: 2900 }],
    ['the same a time within 2 %', {}, { medianAmountCents: 2958 }, { cadence: 'quarterly', amountCents: 2900 }],
    ['the same a year, monthly for quarterly', { reserveCents: 1000 }, {}, { cadence: 'quarterly', amountCents: 8700, reserveCents: 1000 }],
    ['the same a year, a converted provision for quarterly', { ...CONVERTED, reserveCents: 3000 }, {}, { cadence: 'quarterly', amountCents: 8700, reserveCents: 3000 }],
    ['the same a year, yearly for monthly', { ...CONVERTED, merchantKey: null, detectedJson: null }, { cadence: 'monthly', typicalMonth: null, medianAmountCents: 2910 }, { cadence: 'monthly', amountCents: 2910, dueMonth: null }],
    ["a guess of the calendar, whatever the amounts", { ...CONVERTED, amountCents: 21200, merchantKey: 'calendar:waterschapsbelasting' }, {}, { cadence: 'quarterly', amountCents: 8700 }],
  ])('is the same bill: %s', async (_name, row, bank, want) => {
    const { db, cat, ids } = await plan(row);
    expect(await upsertCandidates(db, [water(bank)], new Set())).toEqual({ inserted: 0, updated: 1 });
    expect(await db.select().from(commitments)).toHaveLength(1);
    expect(await one(db, ids[0])).toMatchObject({ label: 'Water', categoryId: cat.wonen, merchantKey: 'name:WATER', dueDay: 20, dueMonth: 3, reserveCents: null, ...want });
    expect(await withdrawCandidates(db, [water(bank)])).toBe(0);
  });

  test.each<[string, Row, Partial<Candidate>]>([
    ['amounts that agree neither a time nor a year', {}, { medianAmountCents: 9500 }],
    ['more than 2 % apart', {}, { medianAmountCents: 2960 }],
    ['a name that only begins the same', { label: 'Waterbedrijf' }, {}],
    ['an amount that is not known', { amountCents: 0, amountUnknown: 1 }, {}],
    ["a cost with a bank's key", { merchantKey: 'name:OTHER' }, {}],
  ])('is another cost, and both stay: %s', async (_name, row, bank) => {
    const { db, ids } = await plan(row);
    const before = await one(db, ids[0]);
    expect(await upsertCandidates(db, [water(bank)], new Set())).toEqual({ inserted: 1, updated: 0 });
    expect(await one(db, ids[0])).toEqual(before);
  });

  test('of two that agree, the one that agrees a time goes first; one of the same frequency goes before both', async () => {
    const two = await plan(CONVERTED, { amountCents: 8700 });
    await upsertCandidates(two.db, [water({})], new Set());
    expect((await two.db.select().from(commitments)).map((c) => [c.id, c.cadence, c.merchantKey])).toEqual([[two.ids[0], 'yearly', 'provision:9'], [two.ids[1], 'quarterly', 'name:WATER']]);
    const three = await plan({ amountCents: 8700 }, { cadence: 'quarterly', amountCents: 9900, dueMonth: 1 });
    await upsertCandidates(three.db, [water({})], new Set());
    expect((await three.db.select().from(commitments)).map((c) => [c.cadence, c.amountCents, c.merchantKey])).toEqual([['monthly', 8700, null], ['quarterly', 9900, 'name:WATER']]);
  });

  test('Left to spend counts the bill once: € 29 a month due before, € 29 a month set aside after', async () => {
    const { db } = await plan({});
    const of = async () => { const q = cycleQuantities(await loadCycleInputs(db, cycleFor(24, new Date('2026-04-10T12:00:00Z')))); return [q.fixedForLeftCents, q.setAsideCents, q.safeCents]; };
    expect(await of()).toEqual([2900, 0, -2900]);
    await upsertCandidates(db, [water({})], new Set());
    expect(await of()).toEqual([0, 2900, -2900]);
  });
});

describe('a later "no fixed cost" from the classifier', () => {
  const seeded = { merchantKey: 'calendar:waterschapsbelasting', detectedJson: '{"origin":"calendar"}' }, converted = { merchantKey: 'provision:9', detectedJson: '{"origin":"provision"}' }, typed = { merchantKey: null, detectedJson: null };
  test.each([['seeded', seeded], ['a converted provision', converted], ['typed by hand', typed]])('does not take a joined cost away: %s', async (_name, over) => {
    const { db, cat } = await setup();
    await db.insert(commitments).values({ label: 'Waterschapsbelasting', amountCents: 21200, cadence: 'yearly', dueDay: 1, dueMonth: 3, categoryId: cat.wonen, confirmed: 1, active: 1, ...over });
    await upsertCandidates(db, [yearly()], new Set());
    await upsertCandidates(db, [yearly({ lastSeen: '2027-02-26' })], new Set());
    expect(await withdrawCandidates(db, [yearly()])).toBe(0);
    expect(await db.select().from(commitments)).toHaveLength(1);
  });

  test('takes a monthly one typed by hand no more either, and still takes one that only detection made', async () => {
    const { db, cat } = await setup();
    await saveCommitment(db, { label: 'Sport', amountCents: 3000, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryId: cat.wonen });
    const both = [yearly({ displayName: 'Sport', cadence: 'monthly', typicalMonth: null, merchantKey: 'name:SPORT' }), yearly({ merchantKey: 'name:ONLY' })];
    await upsertCandidates(db, both, new Set());
    expect(await withdrawCandidates(db, both)).toBe(1);
    expect((await db.select().from(commitments)).map((c) => c.merchantKey)).toEqual(['name:SPORT']);
  });
});

describe('a yearly cost not seeded because the owner has one of that name', () => {
  const income = (db: Db) => saveIncome(db, { label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 25, month: null, makePrimary: true });
  const labels = async (db: Db) => (await db.select().from(commitments)).filter((c) => /water|vakantie/i.test(c.label)).map((c) => c.label);

  test('is not seeded later, when the bank cost of that name was renamed', async () => {
    const { db, cat } = await setup();
    await upsertCandidates(db, [yearly()], new Set());
    await income(db);
    await saveCommitment(db, { id: (await named(db, 'WATERSCHAPSBELASTING')).id, label: 'Water board', amountCents: 23900, cadence: 'yearly', dueDay: 26, dueMonth: 2, categoryId: cat.wonen });
    await income(db);
    expect(await labels(db)).toEqual(['Water board', 'Vakantie']);
  });

  test.each(['deleted', 'no longer active'])('nor when the one typed by hand is %s', async (how) => {
    const { db, cat } = await setup();
    const id = await saveCommitment(db, { label: 'vakantie', amountCents: 100000, cadence: 'yearly', dueDay: 1, dueMonth: 7, categoryId: cat.vakantie });
    await income(db);
    await (how === 'deleted' ? deleteCommitment(db, id) : deactivateCommitment(db, id));
    await income(db);
    expect((await labels(db)).filter((l) => l === 'Vakantie')).toEqual([]);
  });

  test('accents and punctuation make no other name', async () => {
    const { db } = await setup();
    await upsertCandidates(db, [yearly({ displayName: 'Eigen-Risico', merchantKey: 'name:EIGEN' })], new Set());
    await income(db);
    expect((await db.select().from(commitments)).filter((c) => /risico/i.test(c.label)).map((c) => c.label)).toEqual(['Eigen-Risico']);
  });
});

describe('a notice about a day that is no longer the day of the cost', () => {
  // A yearly cost of 1 March with its 30-day notice in the Inbox and the reminder of two days before still to come.
  async function noticed() {
    const { db, cat } = await setup();
    const row = { label: 'Waterschapsbelasting', amountCents: 25000, cadence: 'yearly' as const, dueDay: 1, dueMonth: 3, categoryId: cat.wonen };
    const [{ id }] = await db.insert(commitments).values({ ...row, confirmed: 1, active: 1, merchantKey: 'provision:9', detectedJson: '{"origin":"provision","edited":true}' }).returning({ id: commitments.id });
    const soon = `calendar_upcoming:c${id}:2027-03-01`, due = `commitment_due:${id}:2027-03-01`;
    const other = `calendar_upcoming:c${id}1:2027-03-01`; // of cost 11, 21, …
    await insertAlerts(db, [soon, due, other].map((dedupeKey) => ({ kind: dedupeKey.split(':')[0], dedupeKey, severity: 'info' as const, payload: {}, scheduleAt: dedupeKey === due ? '2099-02-27T19:00:00' : null, route: null })), NOW);
    const open = async () => (await db.select().from(alerts)).filter((a) => !a.acknowledgedAt).map((a) => a.dedupeKey);
    return { db, id, row, soon, due, other, open };
  }

  test("goes when the bank's debit joins the cost on another day, and stays when the day is the same", async () => {
    const moved = await noticed();
    await upsertCandidates(moved.db, [yearly()], new Set());
    expect(await moved.open()).toEqual([moved.other]);
    const same = await noticed();
    await upsertCandidates(same.db, [yearly({ typicalDay: 1, typicalMonth: 3 })], new Set());
    expect(await same.open()).toEqual([same.soon, same.due, same.other]);
  });

  test.each<[string, object]>([['day', { dueDay: 15 }], ['month', { dueMonth: 4 }], ['frequency', { cadence: 'monthly', dueMonth: null }]])('goes when the owner changes the %s', async (_what, change) => {
    const w = await noticed();
    await saveCommitment(w.db, { ...w.row, id: w.id, ...change });
    expect(await w.open()).toEqual([w.other]);
  });

  test('stays when the owner changes something else; an end date takes only what comes after it', async () => {
    const w = await noticed();
    await saveCommitment(w.db, { ...w.row, id: w.id, label: 'Water board', endDate: null });
    expect(await w.open()).toEqual([w.soon, w.due, w.other]);
    await saveCommitment(w.db, { ...w.row, id: w.id, endDate: '2027-03-01' });
    expect(await w.open()).toEqual([w.soon, w.due, w.other]);
    await saveCommitment(w.db, { ...w.row, id: w.id, endDate: '2027-02-28' });
    expect(await w.open()).toEqual([w.other]);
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
