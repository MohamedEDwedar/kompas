import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { getSetting, setSetting } from '@/data/repos/settings';
import { merchantAliases, merchantRules, storeVariants, transactions } from '@/data/schema';
import { excludedSettingKey, nameBySettingKey } from '@/services/stores/queries';
import { isLegacyCardKey, moveKey, REKEY_MARKER, rekeyCardRows } from '../steps/rekeyCardRows';

const OLD = 'name:BEA GOOGLE PAY LIDL VEGHEL NR 30 05 26';
async function setup(source: 'camt' | 'enablebanking', categorySource: string | null) {
  const { db } = makeTestDb(); await seedTaxonomy(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [{ accountId: acc, bookingDate: '2026-06-01', amountCents: -1234, currency: 'EUR', descriptionRaw: 'BEA, Google Pay Lidl 109 Veghel,PAS123 NR:1K691C 30.05.26/10:00', merchantKey: OLD, displayName: 'Bea Google Pay Lidl Veghel Nr', source, dedupeHash: 'h1', needsReview: 0, createdAt: 't' }]);
  if (categorySource) await db.update(transactions).set({ categoryId: 1, categorySource: categorySource as any });
  return { db, id: inserted[0], acc };
}

test('the old card-line key shapes are recognised; normal keys are not', () => {
  expect(isLegacyCardKey(OLD)).toBe(true);
  expect(isLegacyCardKey('name:ECOM APPLE PAY BOL COM NR 2')).toBe(true);
  expect(isLegacyCardKey('name:LIDL')).toBe(false);
  expect(isLegacyCardKey('iban:NL91ABNA0417164300')).toBe(false);
});

// Shops repair Task 7: every source, owner-filed rows too; the category stays; references move.
test.each(['camt', 'enablebanking'] as const)('a %s row filed by hand gets name:LIDL and keeps its category', async (source) => {
  const { db, id } = await setup(source, 'manual');
  await db.insert(merchantAliases).values({ aliasKey: OLD, merchantKey: 'name:LIDL', source: 'manual', confidence: 1, createdAt: 't' });
  await db.insert(storeVariants).values({ aliasKey: OLD, rawName: 'BEA GOOGLE PAY LIDL', source: 'bank', firstSeen: '2026-06-01', lastSeen: '2026-06-01', seenCount: 1 });
  expect(await rekeyCardRows(db)).toEqual({ rows: 1, keys: 1 });
  const [t] = await db.select().from(transactions);
  expect([t.id, t.merchantKey, t.categorySource, t.categoryId]).toEqual([id, 'name:LIDL', 'manual', 1]);
  expect(await db.select().from(merchantAliases)).toHaveLength(0); // an alias of name:LIDL onto itself is dropped
  expect((await db.select().from(storeVariants)).map((v) => v.aliasKey)).toEqual(['name:LIDL']);
  expect(await rekeyCardRows(db)).toEqual({ rows: 0, keys: 0 });
});

test('a manual rule on the old key moves to the new key when that has none', async () => {
  const { db } = await setup('camt', null);
  await db.insert(merchantRules).values({ merchantKey: OLD, displayName: 'Lidl Veghel', categoryId: 1, confidence: 1, source: 'manual', createdAt: 't', updatedAt: 't' });
  await rekeyCardRows(db);
  expect((await db.select().from(merchantRules)).map((r) => [r.merchantKey, r.displayName])).toEqual([['name:LIDL', 'Lidl Veghel']]);
});

test('store settings of the old key move to the new key; one the new key already has wins', async () => {
  const { db } = await setup('camt', null);
  await setSetting(db, excludedSettingKey(OLD), false);
  await setSetting(db, nameBySettingKey(OLD), 'jev');
  await setSetting(db, nameBySettingKey('name:LIDL'), 'owner');
  await rekeyCardRows(db);
  expect(await getSetting(db, excludedSettingKey('name:LIDL'))).toBe(false);
  expect(await getSetting(db, nameBySettingKey('name:LIDL'))).toBe('owner');
  expect(await getSetting(db, excludedSettingKey(OLD))).toBeNull();
  expect(await getSetting(db, nameBySettingKey(OLD))).toBeNull();
});

// Fix round 1: the owner's own choices win, and the work is bounded and resumable.
type TestDb = Awaited<ReturnType<typeof setup>>['db'];
const alias = (db: TestDb, aliasKey: string, merchantKey: string, source: 'manual' | 'link' | 'ai') =>
  db.insert(merchantAliases).values({ aliasKey, merchantKey, source, confidence: 1, createdAt: 't' });
const rule = (db: TestDb, merchantKey: string, displayName: string, source: 'manual' | 'llm' | 'seed') =>
  db.insert(merchantRules).values({ merchantKey, displayName, categoryId: 1, confidence: 1, source, createdAt: 't', updatedAt: 't' });
const aliases = async (db: TestDb) => (await db.select().from(merchantAliases)).map((a) => [a.aliasKey, a.merchantKey, a.source]).sort();
const rules = async (db: TestDb) => (await db.select().from(merchantRules)).map((r) => [r.merchantKey, r.displayName, r.source]).sort();

test('a manual store merge on the old key follows it; aliases onto the old key follow too', async () => {
  const { db } = await setup('camt', null);
  await alias(db, OLD, 'name:X', 'manual');
  await alias(db, 'name:Y', OLD, 'manual');
  await rekeyCardRows(db);
  expect(await aliases(db)).toEqual([['name:LIDL', 'name:X', 'manual'], ['name:Y', 'name:LIDL', 'manual']]);
});

test('an alias of the new key onto the old key is dropped (it would be a self-alias)', async () => {
  const { db } = await setup('camt', null);
  await alias(db, 'name:LIDL', OLD, 'ai');
  await rekeyCardRows(db);
  expect(await aliases(db)).toEqual([]);
});

test('a manual old alias replaces an AI one on the new key; an AI old alias loses to a manual new one', async () => {
  const a = await setup('camt', null);
  await alias(a.db, OLD, 'name:X', 'manual');
  await alias(a.db, 'name:LIDL', 'name:Z', 'ai');
  await rekeyCardRows(a.db);
  expect(await aliases(a.db)).toEqual([['name:LIDL', 'name:X', 'manual']]);
  const b = await setup('camt', null);
  await alias(b.db, OLD, 'name:X', 'ai');
  await alias(b.db, 'name:LIDL', 'name:Z', 'manual');
  await rekeyCardRows(b.db);
  expect(await aliases(b.db)).toEqual([['name:LIDL', 'name:Z', 'manual']]);
});

test('rules: a non-manual old rule goes when the new key has one; a manual old rule replaces a non-manual new one; two manual keep the new key', async () => {
  const a = await setup('camt', null);
  await rule(a.db, OLD, 'Old AI', 'llm');
  await rule(a.db, 'name:LIDL', 'Lidl', 'llm');
  await rekeyCardRows(a.db);
  expect(await rules(a.db)).toEqual([['name:LIDL', 'Lidl', 'llm']]);
  const b = await setup('camt', null);
  await rule(b.db, OLD, 'Lidl Veghel', 'manual');
  await rule(b.db, 'name:LIDL', 'Lidl', 'llm');
  await rekeyCardRows(b.db);
  expect(await rules(b.db)).toEqual([['name:LIDL', 'Lidl Veghel', 'manual']]);
  const c = await setup('camt', null);
  await rule(c.db, OLD, 'Lidl Veghel', 'manual');
  await rule(c.db, 'name:LIDL', 'Lidl Mine', 'manual');
  await rekeyCardRows(c.db);
  expect(await rules(c.db)).toEqual([['name:LIDL', 'Lidl Mine', 'manual']]);
});

test('with a cap below the number of old keys, the first call does part, the second finishes; the marker comes last', async () => {
  const { db, acc } = await setup('camt', null);
  await insertTransactions(db, [{ accountId: acc, bookingDate: '2026-06-02', amountCents: -500, currency: 'EUR', descriptionRaw: 'BEA, Apple Pay Albert Heijn 1234 Veghel,PAS123 NR:XY12 01.06.26/11:00', merchantKey: 'name:BEA APPLE PAY ALBERT HEIJN VEGHEL NR XY12', displayName: 'x', source: 'camt', dedupeHash: 'h2', needsReview: 0, createdAt: 't' }]);
  const legacyLeft = async () => (await db.select().from(transactions)).filter((t) => isLegacyCardKey(t.merchantKey)).length;
  expect(await rekeyCardRows(db, { maxKeys: 1 })).toEqual({ rows: 1, keys: 1 });
  expect(await legacyLeft()).toBe(1);
  expect(await getSetting(db, REKEY_MARKER)).toBeNull();
  expect(await rekeyCardRows(db, { maxKeys: 1 })).toEqual({ rows: 1, keys: 1 });
  expect(await legacyLeft()).toBe(0);
  expect(await getSetting(db, REKEY_MARKER)).toBe('done');
  expect(await rekeyCardRows(db, { maxKeys: 1 })).toEqual({ rows: 0, keys: 0 });
});

test('interrupted after the references moved but before the rows: the next run finishes, nothing is orphaned', async () => {
  const { db } = await setup('camt', 'manual');
  await alias(db, OLD, 'name:X', 'manual');
  await rule(db, OLD, 'Lidl Veghel', 'manual');
  await setSetting(db, excludedSettingKey(OLD), false);
  await moveKey(db, OLD, 'name:LIDL'); // the run stops here
  expect((await db.select().from(transactions))[0].merchantKey).toBe(OLD);
  expect(await rekeyCardRows(db)).toEqual({ rows: 1, keys: 1 });
  const [t] = await db.select().from(transactions);
  expect([t.merchantKey, t.categorySource, t.categoryId]).toEqual(['name:LIDL', 'manual', 1]);
  expect(await aliases(db)).toEqual([['name:LIDL', 'name:X', 'manual']]);
  expect(await rules(db)).toEqual([['name:LIDL', 'Lidl Veghel', 'manual']]);
  expect(await getSetting(db, excludedSettingKey('name:LIDL'))).toBe(false);
});
