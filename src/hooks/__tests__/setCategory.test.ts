import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { upsertAccount, insertTransactions } from '@/data/repos/import';
import { changeCategory, upsertRule } from '@/data/repos/rules';
import { corrections, merchantRules, transactions } from '@/data/schema';

async function twoLlmRows() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const row = (hash: string, source: 'llm' | 'manual' | null) => ({ accountId: acc, bookingDate: '2026-09-01', amountCents: -420, currency: 'EUR', descriptionRaw: 'BEA X', merchantKey: 'name:X', categoryId: source ? 1 : null, categorySource: source, source: 'camt' as const, dedupeHash: hash, needsReview: 0, createdAt: 't' });
  const { inserted } = await insertTransactions(db, [row('a', 'llm'), row('b', 'llm'), row('c', 'manual')]);
  await upsertRule(db, { merchantKey: 'name:X', displayName: 'X', categoryId: 1, confidence: 0.9, source: 'llm', promptVersion: 'categorise@v1' });
  return { db, ids: inserted };
}
const cat = async (db: Awaited<ReturnType<typeof twoLlmRows>>['db'], id: number) => (await db.select().from(transactions).where(eq(transactions.id, id)))[0];

test('manual change becomes a manual rule, re-applies to llm rows, records a correction', async () => {
  const { db, ids: [a, b, c] } = await twoLlmRows();
  expect(await changeCategory(db, { txId: a, categoryId: 4, applyToEarlier: true })).toEqual({ applied: 1 });
  expect(await cat(db, a)).toEqual(expect.objectContaining({ categoryId: 4, categorySource: 'manual' }));
  expect((await cat(db, b)).categoryId).toBe(4);
  expect((await cat(db, c)).categoryId).toBe(1); // a hand-set row keeps its own category
  const [rule] = await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, 'name:X'));
  expect(rule).toEqual(expect.objectContaining({ categoryId: 4, source: 'manual' }));
  const corr = await db.select().from(corrections);
  expect(corr).toHaveLength(1);
  expect(corr[0]).toEqual(expect.objectContaining({ task: 'categorise' }));
  await upsertRule(db, { merchantKey: 'name:X', displayName: 'X', categoryId: 1, confidence: 0.99, source: 'llm' });
  expect((await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, 'name:X')))[0].categoryId).toBe(4);
});

test('without applyToEarlier only the row changes; a manual row\'s change records no correction', async () => {
  const { db, ids: [a, b, c] } = await twoLlmRows();
  expect(await changeCategory(db, { txId: c, categoryId: 4, applyToEarlier: false })).toEqual({ applied: 0 });
  expect((await cat(db, a)).categoryId).toBe(1);
  expect((await cat(db, b)).categoryId).toBe(1);
  expect(await db.select().from(corrections)).toHaveLength(0);
});

test('K12: a row without a merchant key changes alone: no rule for "" and no other keyless row moves', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const row = (hash: string) => ({ accountId: acc, bookingDate: '2026-09-01', amountCents: -420, currency: 'EUR', descriptionRaw: 'BEA X', merchantKey: '', categoryId: null, categorySource: null, source: 'camt' as const, dedupeHash: hash, needsReview: 0, createdAt: 't' });
  const { inserted: [a, b] } = await insertTransactions(db, [row('a'), row('b')]);
  expect(await changeCategory(db, { txId: a, categoryId: 4, applyToEarlier: true })).toEqual({ applied: 0 });
  expect((await cat(db, a)).categoryId).toBe(4);
  expect((await cat(db, b)).categoryId).toBeNull();
  expect(await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, ''))).toHaveLength(0);
});
