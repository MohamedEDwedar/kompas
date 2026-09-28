import { textOf } from '@/integrations/model';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { transactions, merchantRules } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { categoriseMerchants } from '../tasks/categorise';
import { buildCategoriseMessages, CategoriseSchema, CATEGORY_NAMES } from '../prompts/categorise.v1';
jest.mock('../secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') })); // no TypeSafe key: the model classifies (Task 4b)

const reply = (rows: object[]) => (async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(rows) } }] }) })) as unknown as typeof fetch;

async function setup(desc: string, key: string) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, [{ accountId: acc, bookingDate: '2026-09-01', amountCents: -1500, currency: 'EUR', descriptionRaw: desc, merchantKey: key, source: 'camt', dedupeHash: key, needsReview: 0, createdAt: 't' }]);
  return db;
}

test('the prompt carries the build spec system text, the category list and the schema, never an IBAN', () => {
  const msgs = buildCategoriseMessages({ categories: [{ name: 'Groceries', key: 'boodschappen', definition: 'x' }], merchants: [{ merchant_key: 'name:X', samples: ['BEA X'], typical_amount_cents: 100, count: 1 }], examples: [] });
  expect(textOf(msgs[0])).toMatch(/^You classify Dutch bank transaction counterparties/);
  expect(textOf(msgs[1])).toMatch(/^CATEGORIES: /);
  expect(textOf(msgs[1])).toContain('SCHEMA: [{"merchant_key":string');
});

test('the schema accepts a taxonomy name or unknown and trims display names to 40 characters', () => {
  const [row] = CategoriseSchema.parse([{ merchant_key: 'k', display_name: 'x'.repeat(50), category: 'Groceries', subcategory: null, confidence: 0.9 }]);
  expect(row.display_name).toHaveLength(40);
  expect(() => CategoriseSchema.parse([{ merchant_key: 'k', display_name: 'x', category: 'Boodschappen', subcategory: null, confidence: 0.9 }])).toThrow();
  expect(CATEGORY_NAMES).toContain('unknown');
});

test('a SEPA Incasso sample on a variable category loses 0.2 confidence: 0.8 becomes review', async () => {
  const db = await setup('SEPA Incasso algemeen doorlopend Naam: Fitness Vijf', 'name:FITNESS VIJF');
  // A direct debit's "Naam:" line without a legal form may be a person's: the model sees the key as `ref:1`.
  const r = await categoriseMerchants(db, ['name:FITNESS VIJF'], { fetchImpl: reply([{ merchant_key: 'ref:1', display_name: 'Fitness Vijf', category: 'Hobbies', subcategory: null, confidence: 0.8 }]) });
  expect(r).toEqual({ rulesCreated: 0, needsReview: 1, skipped: null });
  const [tx] = await db.select().from(transactions);
  expect(tx.categoryId).toBeNull();
  expect(tx.needsReview).toBe(1);
});

test('0.7-0.85 creates the rule and categorises, but still flags review; a key the model invented is ignored', async () => {
  const db = await setup('BEA, Betaalpas   KAPSALON ZUID,PAS1', 'name:KAPSALON ZUID');
  const r = await categoriseMerchants(db, ['name:KAPSALON ZUID'], { fetchImpl: reply([{ merchant_key: 'name:KAPSALON ZUID', display_name: 'Kapsalon Zuid', category: 'Personal care', subcategory: null, confidence: 0.8 }, { merchant_key: 'name:ELSE', display_name: 'Else', category: 'Other', subcategory: null, confidence: 0.99 }]) });
  expect(r).toEqual({ rulesCreated: 1, needsReview: 1, skipped: null });
  const [tx] = await db.select().from(transactions);
  expect(tx).toEqual(expect.objectContaining({ categorySource: 'llm', promptVersion: 'categorise@v3', needsReview: 1 }));
  expect((await db.select().from(merchantRules)).find((x) => x.merchantKey === 'name:ELSE')).toBeUndefined();
});

// Phone spec §4.2: never an IBAN in a request. A key built from a counterparty IBAN goes out as `ref:<n>`
// and the answer is mapped back onto the real key.
test('an iban: merchant key is sent under an alias and mapped back', async () => {
  const db = await setup('SEPA Overboeking Naam: Woningstichting Omschrijving: Huur', 'iban:NL99BANK0000009876');
  const sent: string[] = [];
  const fetchImpl = (async (_u: string, init: { body: string }) => { sent.push(init.body); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ merchant_key: 'ref:1', display_name: 'Woningstichting', category: 'Rent/Mortgage', subcategory: null, confidence: 0.95 }]) } }] }) }; }) as unknown as typeof fetch;
  expect(await categoriseMerchants(db, ['iban:NL99BANK0000009876'], { fetchImpl })).toEqual({ rulesCreated: 1, needsReview: 0, skipped: null });
  expect(sent[0]).not.toMatch(/NL99BANK/);
  expect((await db.select().from(merchantRules)).find((r) => r.merchantKey === 'iban:NL99BANK0000009876')).toEqual(expect.objectContaining({ source: 'llm', displayName: 'Woningstichting' }));
});
