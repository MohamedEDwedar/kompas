import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { transactions } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { categoriseMerchants } from '@/integrations/llm/tasks/categorise';
import { PROMPT_VERSION } from '@/integrations/llm/prompts/categorise.v1';
import { classifierFetch } from '@/test-utils/classifierFetch';
import { CATEGORISE_JEV_VERSION, PAYLATER_JEV_VERSION } from '../classifyQuestions';
import { descriptionSamples, maskHolderBeforeIban } from '../samples';

// A payment request's remittance names the account holder right before their IBAN (Tikkie). The shared sample
// cleaner masks that name for every classifier: categorise (Jev and the model), pay-later and recurring.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : 'sk') }));
beforeEach(() => { mockKey = 'ts-key'; });

const TIKKIE_DESC = '/TRTP/iDEAL/IBAN/NL44ABNA0000000001/NAME/AAB INZ TIKKIE/REMI/Tikkie ID 000412337781, Boodschappen huis, Sanne de Boer, NL12INGB0001234567/EREF/X';
const LEAK = /Sanne|Boer|NL12INGB|NL44ABNA/;

async function tikkieDb() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  // Not the seeded name:TIKKIE key, so no seed rule decides it before a classifier sees it.
  await insertTransactions(db, [{ accountId: acc, bookingDate: '2026-09-01', amountCents: -4500, currency: 'EUR', descriptionRaw: TIKKIE_DESC, merchantKey: 'name:AAB INZ TIKKIE', displayName: 'AAB INZ Tikkie', source: 'camt' as const, dedupeHash: 'h0', needsReview: 0, createdAt: 't' }]);
  return db;
}

test('the cleaner masks the name before a masked IBAN', () => {
  expect(descriptionSamples('name:AAB INZ TIKKIE', [{ descriptionRaw: TIKKIE_DESC, displayName: 'AAB INZ Tikkie' }])).toEqual([expect.stringContaining('Boodschappen huis, [naam], IBAN')]);
  expect(maskHolderBeforeIban('Tikkie ID 1, Etentje, J. Jansen, IBAN')).toBe('Tikkie ID 1, Etentje, [naam], IBAN');
});

test('categorise on Jev: neither the category nor the pay-later request carries the housemate\'s name', async () => {
  const db = await tikkieDb();
  const sent: any[] = [];
  await categoriseMerchants(db, ['name:AAB INZ TIKKIE'], { fetchImpl: classifierFetch(() => undefined, sent) });
  expect(sent).toHaveLength(2);
  for (const b of sent) expect(JSON.stringify(b)).not.toMatch(LEAK);
  expect(JSON.stringify(sent)).toContain('[naam], IBAN');
});

// A structured /NAME/ is a transfer name like "Naam:" (it may be a person's), so the key goes out as an opaque ref.
test('categorise on the model (no key): the samples carry no name either', async () => {
  mockKey = null;
  const db = await tikkieDb();
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const bodies: any[] = [];
  const f = (async (_u: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ merchant_key: 'ref:1', display_name: 'Tikkie', category: 'Internal transfer', subcategory: null, confidence: 0.9 }]) } }] }) };
  }) as unknown as typeof fetch;
  await categoriseMerchants(db, ['name:AAB INZ TIKKIE'], { fetchImpl: f });
  expect(bodies).toHaveLength(1);
  expect(JSON.stringify(bodies[0])).not.toMatch(LEAK);
  expect(JSON.stringify(bodies[0])).toContain('[naam], IBAN');
  expect((await db.select().from(transactions))[0].promptVersion).toBe(PROMPT_VERSION);
});

// A `name:` key built from a SEPA transfer's "Naam:" line (stores' transferNamedKeys) may be a private person's, like an
// `iban:` counterparty: categorise sends its name only with a legal form (maySendName), on Jev and on the model.
async function transferDb() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const row = (i: number, key: string, name: string) => ({ accountId: acc, bookingDate: '2026-09-0' + (i + 1), amountCents: -4500, currency: 'EUR', descriptionRaw: `SEPA Overboeking   Naam: ${name}   Omschrijving: fiets`, merchantKey: key, displayName: name, source: 'camt' as const, dedupeHash: `t${i}`, needsReview: 0, createdAt: 't' });
  await insertTransactions(db, [row(0, 'name:Q. ZWARTKRUIS', 'Q. Zwartkruis'), row(1, 'name:ZIGGO SERVICES B.V.', 'Ziggo Services B.V.')]);
  return db;
}
const PERSON = /Zwartkruis|ZWARTKRUIS/;

test('categorise on Jev: a transfer-named person is withheld as the payee and in the samples; a business is sent', async () => {
  const db = await transferDb();
  const sent: any[] = [];
  await categoriseMerchants(db, ['name:Q. ZWARTKRUIS', 'name:ZIGGO SERVICES B.V.'], { fetchImpl: classifierFetch(() => undefined, sent) });
  expect(sent.length).toBeGreaterThan(0);
  const wire = JSON.stringify(sent);
  expect(wire).not.toMatch(PERSON);
  expect(wire).toContain('(name withheld)');
  expect(wire).toContain('Ziggo Services B.V.');
});

test('categorise on the model: a transfer-named person goes out under a ref: alias; a business keeps its key', async () => {
  mockKey = null;
  const db = await transferDb();
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const bodies: any[] = [];
  const f = (async (_u: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ merchant_key: 'ref:1', display_name: 'Fiets', category: 'Other', subcategory: null, confidence: 0.9 }]) } }] }) };
  }) as unknown as typeof fetch;
  await categoriseMerchants(db, ['name:Q. ZWARTKRUIS', 'name:ZIGGO SERVICES B.V.'], { fetchImpl: f });
  expect(bodies).toHaveLength(1);
  const wire = JSON.stringify(bodies[0]);
  expect(wire).not.toMatch(PERSON);
  expect(wire).toContain('ref:1');
  expect(wire).toContain('name:ZIGGO SERVICES B.V.');
});

test('the prompt versions moved on with the sample change', () => {
  expect([PROMPT_VERSION, CATEGORISE_JEV_VERSION, PAYLATER_JEV_VERSION]).toEqual(['categorise@v3', 'categorise.jev@v3', 'paylater.jev@v3']);
});
