import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { upsertAccount, insertTransactions, type NewTransaction } from '@/data/repos/import';
import { listCandidates } from '@/data/repos/candidates';
import { dismissCandidate } from '@/data/repos/planWrite';
import { upsertRule } from '@/data/repos/rules';
import { categories } from '@/data/schema';
import { monthly } from '@/test-utils/recurringSeries';
import { detectRecurringCandidates } from '../detectRecurring';

const now = new Date('2026-09-13T12:00:00+02:00');

async function imported() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const series = [...monthly('name:ZIGGO', 5200, 10), ...monthly('iban:NL00RABO0000077777', 245000, 24).map((t) => ({ ...t, amountCents: -t.amountCents, displayName: 'Werkgever B.V.' }))];
  const rows: NewTransaction[] = series.map((t, i) => ({
    accountId, bookingDate: t.bookingDate, valueDate: t.bookingDate, amountCents: t.amountCents, currency: 'EUR', counterpartyName: t.displayName, counterpartyIban: null,
    descriptionRaw: t.displayName, merchantKey: t.merchantKey, displayName: t.displayName, source: 'camt', externalRef: null, dedupeHash: `h${i}`, needsReview: 0, createdAt: '2026-09-13T00:00:00.000Z',
  }));
  await insertTransactions(db, rows);
  return db;
}

test('after an import, Ziggo and the salary appear as candidates once; a re-run inserts 0', async () => {
  const db = await imported();
  expect(await detectRecurringCandidates(db, now)).toEqual({ inserted: 2, updated: 0 });
  expect(await detectRecurringCandidates(db, now)).toEqual({ inserted: 0, updated: 2 });
  const list = await listCandidates(db, false);
  expect(list.map((c) => [c.kind, c.name, c.amountCents, c.day, c.sure])).toEqual([
    ['commitment', 'Ziggo', 5200, 10, true],
    ['income', 'Werkgever B.V.', 245000, 24, true],
  ]);
  expect(list[1].role).toBe('primary-income');
});

test('a merchant rule decides the suggested category; a dismissed merchant is not proposed again', async () => {
  const db = await imported();
  const [internet] = await db.select({ id: categories.id }).from(categories).where(require('drizzle-orm').eq(categories.key, 'internet-tv'));
  await upsertRule(db, { merchantKey: 'name:ZIGGO', displayName: 'Ziggo', categoryId: internet.id, confidence: 1, source: 'manual' });
  await detectRecurringCandidates(db, now);
  const ziggo = (await listCandidates(db, false)).find((c) => c.kind === 'commitment')!;
  expect(ziggo.categoryKey).toBe('internet-tv');
  await dismissCandidate(db, 'commitment', ziggo.id);
  expect(await detectRecurringCandidates(db, now)).toEqual({ inserted: 0, updated: 1 });
  expect((await listCandidates(db, false)).map((c) => c.kind)).toEqual(['income']);
});

// Performance A: after a sync only the merchants with new rows (and the income merchants, for the main-income role)
// are looked at again, each over its whole history; the confirm queue ends up as a full rescan leaves it.
test("a sync's new rows: the same candidates as a rescan of everything, from the new merchants' rows only", async () => {
  const full = await imported();
  const part = await imported();
  await detectRecurringCandidates(full, now);
  await detectRecurringCandidates(part, now);
  const add = async (db: Awaited<ReturnType<typeof imported>>) => {
    const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
    const rows: NewTransaction[] = [...monthly('name:NEWSTREAM', 1299, 3, 3), ...monthly('name:ZIGGO', 5400, 10, 1)].map((t, i) => ({
      accountId, bookingDate: t.bookingDate, valueDate: t.bookingDate, amountCents: t.amountCents, currency: 'EUR', counterpartyName: t.displayName, counterpartyIban: null,
      descriptionRaw: t.displayName, merchantKey: t.merchantKey, displayName: t.displayName, source: 'camt', externalRef: null, dedupeHash: `new${i}`, needsReview: 0, createdAt: '2026-09-13T00:00:00.000Z',
    }));
    return (await insertTransactions(db, rows)).inserted;
  };
  await add(full);
  const ids = await add(part);
  await detectRecurringCandidates(full, now);
  expect((await detectRecurringCandidates(part, now, ids)).inserted).toBe(1);
  expect(await listCandidates(part, false)).toEqual(await listCandidates(full, false));
  expect(await detectRecurringCandidates(part, now, [])).toEqual({ inserted: 0, updated: 0 });
});
