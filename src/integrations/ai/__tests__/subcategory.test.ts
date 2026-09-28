import { eq } from 'drizzle-orm';
import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { subcategoryByName } from '@/data/repos/products';
import { llmCalls, merchantRules, subcategories, transactions } from '@/data/schema';
import { setTaskConfig } from '@/integrations/llm/settings';
import { categoriseMerchants } from '@/integrations/llm/tasks/categorise';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { SUBCATEGORY_OPTIONS } from '../classifyQuestions';
import type { Db } from '@/data/db';

// M7 (Jev everywhere, spec §3): after Jev files a merchant under a category with subcategories (eating out, transport),
// a Choice over that category's subcategories. ≥ 0.80 sets the subcategory on the rule and the rows (the eating-out
// split reads it); below, none, as today. The model path and no key: no subcategory, as today.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : 'sk') }));
beforeEach(() => { mockKey = 'ts-key'; });

const HAVEN = { key: 'name:RESTAURANT DE HAVEN', name: 'Restaurant De Haven', desc: 'BEA, Betaalpas RESTAURANT DE HAVEN,PAS1', cents: -6400 };
async function bankDb(ms: (typeof HAVEN)[]): Promise<Db> {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, ms.map((m, i) => ({ accountId: acc, bookingDate: '2026-09-01', amountCents: m.cents, currency: 'EUR', descriptionRaw: m.desc, merchantKey: m.key, displayName: m.name, source: 'camt' as const, dedupeHash: `h${i}`, needsReview: 0, createdAt: 't' })));
  return db;
}
// The category question is `m<n>`; the subcategory question `m<n>_sub`; the pay-later ones stay "no".
const answers = (cat: [string, number], sub?: [string, number]): Pick => (id) => (/^m\d+$/.test(id) ? { choice: cat[0], confidence: cat[1] } : /^m\d+_sub$/.test(id) && sub ? { choice: sub[0], confidence: sub[1] } : undefined);
const subId = async (db: Db, cat: string, name: string) => (await subcategoryByName(db, cat, name))!;

test('a restaurant gets the subcategory Restaurant; the rule keeps it for the next rows', async () => {
  const db = await bankDb([HAVEN]);
  const sent: any[] = [];
  await categoriseMerchants(db, [HAVEN.key], { fetchImpl: classifierFetch(answers(['uiteten', 0.95], ['restaurant', 0.9]), sent) });
  const [tx] = await db.select().from(transactions);
  expect(tx.subcategoryId).toBe(await subId(db, 'uiteten', 'Restaurant'));
  const [rule] = await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, HAVEN.key));
  expect(rule.subcategoryId).toBe(await subId(db, 'uiteten', 'Restaurant'));
  // The subcategory request: the same state as the category (the name), the category's own options.
  const req = sent.find((b) => 'm0_sub' in b.questions);
  expect(req.state).toEqual({ m0: 'Restaurant De Haven' });
  expect(Object.keys(req.questions.m0_sub.options)).toEqual([...Object.keys(SUBCATEGORY_OPTIONS.uiteten), 'unknown']);
  expect((await db.select().from(llmCalls)).map((c) => c.promptVersion)).toContain('subcategory.jev@v1');
});

test('the eating-out split fills in: a fast-food chain lands on the discretionary Fastfood', async () => {
  const db = await bankDb([{ ...HAVEN, key: 'name:MCDONALDS', name: "McDonald's" }]);
  await categoriseMerchants(db, ['name:MCDONALDS'], { fetchImpl: classifierFetch(answers(['uiteten', 0.95], ['fast_food', 0.92]), []) });
  const [tx] = await db.select().from(transactions);
  const [sub] = await db.select().from(subcategories).where(eq(subcategories.id, tx.subcategoryId!));
  expect([sub.name, sub.discretionary]).toEqual(['Fastfood', 1]);
});

test.each([
  [0.8, true],
  [0.79, false],
  [0.5, false],
  [0.49, false],
] as const)('band edge %s: subcategory set %s', async (confidence, set) => {
  const db = await bankDb([HAVEN]);
  await categoriseMerchants(db, [HAVEN.key], { fetchImpl: classifierFetch(answers(['uiteten', 0.95], ['restaurant', confidence]), []) });
  expect((await db.select().from(transactions))[0].subcategoryId).toBe(set ? await subId(db, 'uiteten', 'Restaurant') : null);
});

test('a category without subcategories asks nothing more', async () => {
  const db = await bankDb([{ ...HAVEN, key: 'name:KAPSALON', name: 'Kapsalon Zuid' }]);
  const sent: any[] = [];
  await categoriseMerchants(db, ['name:KAPSALON'], { fetchImpl: classifierFetch(answers(['verzorging', 0.95]), sent) });
  expect(sent.filter((b) => Object.keys(b.questions).some((k) => k.endsWith('_sub')))).toEqual([]);
});

test('a failed subcategory call keeps the category and leaves the subcategory empty', async () => {
  const db = await bankDb([HAVEN]);
  const inner = classifierFetch(answers(['uiteten', 0.95]), []);
  const f = (async (url: string, init: { body: string }) => {
    if (Object.keys(JSON.parse(init.body).questions).some((k) => k.endsWith('_sub'))) throw new Error('offline');
    return inner(url, init as RequestInit);
  }) as unknown as typeof fetch;
  await categoriseMerchants(db, [HAVEN.key], { fetchImpl: f });
  const [tx] = await db.select().from(transactions);
  expect(tx.categoryId).not.toBeNull();
  expect(tx.subcategoryId).toBeNull();
});

test('no key: the model files the restaurant with no subcategory, as today', async () => {
  mockKey = null;
  const db = await bankDb([HAVEN]);
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const f = (async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ merchant_key: HAVEN.key, display_name: 'Restaurant De Haven', category: 'Eating out', subcategory: 'Restaurant', confidence: 0.95 }]) } }] }) })) as unknown as typeof fetch;
  await categoriseMerchants(db, [HAVEN.key], { fetchImpl: f });
  const [tx] = await db.select().from(transactions);
  expect(tx.categoryId).not.toBeNull();
  expect(tx.subcategoryId).toBeNull();
});
