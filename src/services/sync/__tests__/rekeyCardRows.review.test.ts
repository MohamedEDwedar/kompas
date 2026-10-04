import { asc, eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { decidePair, pairDecision } from '@/data/repos/stores';
import { commitments, incomeSources, merchantAliases, merchantRules, purchases, storePairDecisions, transactions } from '@/data/schema';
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

// One old key whose rows read as two shops: every row gets its own new key; the references follow the key most of the
// rows got, and on a tie the alphabetically first (deterministic, whatever order the rows come back in).
const JUMBO_DESC = 'BEA, Google Pay Jumbo 12 Veghel,PAS123 NR:1K691C 30.05.26/10:00';
test.each([
  [[LIDL_DESC, JUMBO_DESC], ['name:LIDL', 'name:JUMBO'], 'name:JUMBO'],
  [[LIDL_DESC, JUMBO_DESC, JUMBO_DESC], ['name:LIDL', 'name:JUMBO', 'name:JUMBO'], 'name:JUMBO'],
  [[JUMBO_DESC, LIDL_DESC, LIDL_DESC], ['name:JUMBO', 'name:LIDL', 'name:LIDL'], 'name:LIDL'],
])('one old key whose rows normalise to two new keys: rows get their own, references the most common (tie: first alphabetically)', async (descs, rowKeys, refKey) => {
  const db = await setup(descs);
  await db.insert(commitments).values({ label: 'x', amountCents: 1, cadence: 'monthly', categoryId: 1, merchantKey: OLD });
  expect(await rekeyCardRows(db)).toEqual({ rows: descs.length, keys: 1 });
  expect((await db.select().from(transactions).orderBy(asc(transactions.id))).map((t) => t.merchantKey)).toEqual(rowKeys);
  expect((await db.select().from(commitments))[0].merchantKey).toBe(refKey);
});

// Review B3: an alias onto the new key must not end in a two-hop chain when the old key's own alias moves to it.
test('an alias onto the new key follows the moved alias, so no two-hop chain is made', async () => {
  const db = await setup();
  await db.insert(merchantAliases).values([
    { aliasKey: OLD, merchantKey: 'name:X', source: 'manual', confidence: 1, createdAt: 't' },
    { aliasKey: 'name:A', merchantKey: 'name:LIDL', source: 'link', confidence: 1, createdAt: 't' },
  ]);
  await rekeyCardRows(db);
  expect((await db.select().from(merchantAliases)).map((a) => [a.aliasKey, a.merchantKey]).sort()).toEqual([['name:A', 'name:X'], ['name:LIDL', 'name:X']]);
});

// Review B3: other writers (importStatements) leave the name of a row a fixed cost or income has claimed, and a manual rule's name stays.
test('the display name is kept on a fixed-cost row, an income row and a row of a key with a manual rule; other rows get the new name', async () => {
  const db = await setup([LIDL_DESC, LIDL_DESC, LIDL_DESC]);
  const [c] = await db.insert(commitments).values({ label: 'Lidl', amountCents: 1, cadence: 'monthly', categoryId: 1, merchantKey: OLD }).returning({ id: commitments.id });
  const [i] = await db.insert(incomeSources).values({ label: 'Pay', amountCents: 1, cadence: 'monthly', merchantKey: OLD }).returning({ id: incomeSources.id });
  const [t1, t2, t3] = await db.select().from(transactions).orderBy(asc(transactions.id));
  await db.update(transactions).set({ commitmentId: c.id, displayName: 'My rent' }).where(eq(transactions.id, t1.id));
  await db.update(transactions).set({ incomeSourceId: i.id, displayName: 'My pay' }).where(eq(transactions.id, t2.id));
  await rekeyCardRows(db);
  const names = (await db.select().from(transactions).orderBy(asc(transactions.id))).map((t) => [t.merchantKey, t.displayName]);
  expect(names).toEqual([['name:LIDL', 'My rent'], ['name:LIDL', 'My pay'], ['name:LIDL', expect.not.stringContaining('Bea')]]);
  expect(t3.displayName).toContain('Bea');
  const ruled = await setup([LIDL_DESC]);
  await rule(ruled, OLD, 'manual');
  await rekeyCardRows(ruled);
  expect((await ruled.select().from(transactions))[0]).toMatchObject({ merchantKey: 'name:LIDL', displayName: 'Bea Google Pay Lidl Veghel Nr' });
});

// Review B3: a manual old rule that takes over from a non-manual new one: what pointed at the replaced rule follows.
test('a fixed cost on the replaced new-key rule points at the manual old rule that took its place', async () => {
  const db = await setup();
  const oldRule = await rule(db, OLD, 'manual');
  const newRule = await rule(db, 'name:LIDL', 'llm');
  await db.insert(commitments).values({ label: 'Lidl', amountCents: 1000, cadence: 'monthly', categoryId: 1, merchantKey: 'name:LIDL', merchantRuleId: newRule });
  await rekeyCardRows(db);
  expect((await db.select().from(commitments))[0].merchantRuleId).toBe(oldRule);
  expect((await db.select().from(merchantRules)).map((r) => [r.id, r.merchantKey])).toEqual([[oldRule, 'name:LIDL']]);
});
