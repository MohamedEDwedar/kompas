import { asc } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { decidePair, pairDecision } from '@/data/repos/stores';
import { commitments, incomeSources, merchantRules, purchases, storePairDecisions, transactions } from '@/data/schema';
import { rekeyCardRows } from '../steps/rekeyCardRows';

// Final review I4: the references moveKey moves that rekeyCardRows.test.ts never checked.
const OLD = 'name:BEA GOOGLE PAY LIDL VEGHEL NR 30 05 26';
const LIDL_DESC = 'BEA, Google Pay Lidl 109 Veghel,PAS123 NR:1K691C 30.05.26/10:00';
async function setup(descs: string[] = [LIDL_DESC]) {
  const { db } = makeTestDb(); await seedTaxonomy(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, descs.map((d, i) => ({ accountId: acc, bookingDate: `2026-06-0${i + 1}`, amountCents: -1234, currency: 'EUR', descriptionRaw: d, merchantKey: OLD, displayName: 'Bea Google Pay Lidl Veghel Nr', source: 'camt' as const, dedupeHash: `h${i}`, needsReview: 0, createdAt: 't' })));
  return db;
}
const rule = async (db: Awaited<ReturnType<typeof setup>>, merchantKey: string, source: 'manual' | 'llm') =>
  (await db.insert(merchantRules).values({ merchantKey, displayName: merchantKey, categoryId: 1, confidence: 1, source, createdAt: 't', updatedAt: 't' }).returning({ id: merchantRules.id }))[0].id;

test('a fixed cost, an income and an order on the old key move to the new key; the dropped rule points at the kept one', async () => {
  const db = await setup();
  const oldRule = await rule(db, OLD, 'llm');
  const newRule = await rule(db, 'name:LIDL', 'manual');
  await db.insert(commitments).values({ label: 'Lidl', amountCents: 1000, cadence: 'monthly', categoryId: 1, merchantKey: OLD, merchantRuleId: oldRule });
  await db.insert(incomeSources).values({ label: 'Lidl pay', amountCents: 1000, cadence: 'monthly', merchantKey: OLD, merchantRuleId: oldRule });
  await db.insert(purchases).values({ source: 'mail', merchant: 'Lidl', merchantKey: OLD, purchasedAt: '2026-06-01', totalCents: 1234, status: 'pending', createdAt: 't' });
  await rekeyCardRows(db);
  const [c] = await db.select().from(commitments);
  const [i] = await db.select().from(incomeSources);
  const [p] = await db.select().from(purchases);
  expect([c.merchantKey, i.merchantKey, p.merchantKey]).toEqual(['name:LIDL', 'name:LIDL', 'name:LIDL']);
  expect([c.merchantRuleId, i.merchantRuleId]).toEqual([newRule, newRule]);
  expect((await db.select().from(merchantRules)).map((r) => r.id)).toEqual([newRule]);
});

// Spec Part 3.1: the owner's pair answers move to the new key, re-ordered so a_key < b_key.
test('a pair decision on the old key moves to the new key', async () => {
  const db = await setup();
  await decidePair(db, OLD, 'name:X', true, 'manual', new Date('2026-06-01'));
  await decidePair(db, OLD, 'name:A', false, 'ai', new Date('2026-06-01'), 0.7); // name:A sorts before name:LIDL: re-ordered
  await rekeyCardRows(db);
  expect(await db.select().from(storePairDecisions)).toHaveLength(2);
  expect(await pairDecision(db, 'name:LIDL', 'name:X')).toMatchObject({ same: true, source: 'manual', answered: true });
  expect(await pairDecision(db, 'name:A', 'name:LIDL')).toMatchObject({ same: false, source: 'ai', confidence: 0.7 });
  expect(await pairDecision(db, OLD, 'name:X')).toBeNull();
});

test('a moved pair decision that duplicates an existing one: the existing stays unless the moved one is manual and it is not', async () => {
  const db = await setup();
  await decidePair(db, OLD, 'name:X', true, 'ai', new Date('2026-06-01'), 0.5);
  await decidePair(db, 'name:LIDL', 'name:X', false, 'manual', new Date('2026-06-01'));
  await decidePair(db, OLD, 'name:Y', true, 'manual', new Date('2026-06-01'));
  await decidePair(db, 'name:LIDL', 'name:Y', false, 'ai', new Date('2026-06-01'), 0.5);
  await decidePair(db, OLD, 'name:Z', true, 'ai', new Date('2026-06-01'), 0.5);
  await decidePair(db, 'name:LIDL', 'name:Z', false, 'ai', new Date('2026-06-01'), 0.9);
  await rekeyCardRows(db);
  expect(await db.select().from(storePairDecisions)).toHaveLength(3);
  expect(await pairDecision(db, 'name:LIDL', 'name:X')).toMatchObject({ same: false, source: 'manual' });
  expect(await pairDecision(db, 'name:LIDL', 'name:Y')).toMatchObject({ same: true, source: 'manual' });
  expect(await pairDecision(db, 'name:LIDL', 'name:Z')).toMatchObject({ same: false, confidence: 0.9 });
});

test('a pair decision between the old key and the new key itself is dropped', async () => {
  const db = await setup();
  await decidePair(db, OLD, 'name:LIDL', true, 'manual', new Date('2026-06-01'));
  await rekeyCardRows(db);
  expect(await db.select().from(storePairDecisions)).toHaveLength(0);
});

// One old key whose rows read as two shops: the references follow the FIRST row's key (the plan's `to`), and every
// row still gets its own new key.
test('one old key whose rows normalise to two new keys: references go to the first row\'s key, rows to their own', async () => {
  const db = await setup([LIDL_DESC, 'BEA, Google Pay Jumbo 12 Veghel,PAS123 NR:1K691C 30.05.26/10:00']);
  await db.insert(commitments).values({ label: 'x', amountCents: 1, cadence: 'monthly', categoryId: 1, merchantKey: OLD });
  expect(await rekeyCardRows(db)).toEqual({ rows: 2, keys: 1 });
  const keys = (await db.select().from(transactions).orderBy(asc(transactions.id))).map((t) => t.merchantKey);
  expect(keys).toEqual(['name:LIDL', 'name:JUMBO']);
  expect((await db.select().from(commitments))[0].merchantKey).toBe('name:LIDL');
});
