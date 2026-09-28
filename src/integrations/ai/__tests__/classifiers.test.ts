import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { findAlias, subcategoryByName, upsertAlias, upsertProduct } from '@/data/repos/products';
import { nameNorm } from '@/normalise/item';
import { getSetting } from '@/data/repos/settings';
import { SUBCATEGORIES } from '@/data/seed/subcategories';
import { categories, llmCalls, merchantRules, receiptItems, receipts, transactions } from '@/data/schema';
import { setTaskConfig } from '@/integrations/llm/settings';
import { categoriseMerchants, categoriseWithModel } from '@/integrations/llm/tasks/categorise';
import { classifyItems } from '@/integrations/receipts/classify';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { failingClassifierFetch, fakeClassifierFetch, type FakeOutcome } from '@/integrations/classifier/testing';
import { ITEM_OPTIONS, NAME_WITHHELD } from '../classifyQuestions';
import type { Db } from '@/data/db';

// Task 4b: category and receipt-line subcategory on TypeSafe Jev. Bands: ≥ 0.80 applied; 0.50–0.80 applied with
// review; below 0.50 the model prompt when one is set up, else left for the owner.
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? 'ts-key' : 'sk') }));

const MODEL = { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' };
const catId = async (db: Db, key: string) => (await db.select().from(categories).where(eq(categories.key, key)))[0].id;

async function bankDb(merchants: { key: string; name: string | null; desc: string; cents: number }[]) {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, merchants.map((m, i) => ({ accountId: acc, bookingDate: '2026-09-01', amountCents: m.cents, currency: 'EUR', descriptionRaw: m.desc, merchantKey: m.key, displayName: m.name, source: 'camt' as const, dedupeHash: `h${i}`, needsReview: 0, createdAt: 't' })));
  return db;
}
const KAPSALON = { key: 'name:KAPSALON ZUID', name: 'Kapsalon Zuid', desc: 'BEA, Betaalpas   KAPSALON ZUID,PAS1', cents: -2500 };
// The category question for a merchant is `m<n>`; the pay-later ones `m<n>_credit` / `m<n>_provider` stay "no".
const category = (answers: Record<string, { choice: string; confidence: number }>): Pick => (id, _q, state) => (typeof state[id] === 'string' ? answers[state[id]] : undefined);

describe('category bands', () => {
  test.each([
    [0.8, 'verzorging', 0],
    [0.79, 'verzorging', 1],
    [0.5, 'verzorging', 1],
    [0.49, null, 1],
  ] as const)('confidence %s → category %s, review %s (no model set up)', async (confidence, key, review) => {
    const db = await bankDb([KAPSALON]);
    const sent: any[] = [];
    const r = await categoriseMerchants(db, [KAPSALON.key], { fetchImpl: classifierFetch(category({ 'Kapsalon Zuid': { choice: 'verzorging', confidence } }), sent) });
    expect(r).toEqual({ rulesCreated: key ? 1 : 0, needsReview: review, skipped: null });
    const [tx] = await db.select().from(transactions);
    expect([tx.categoryId, tx.needsReview]).toEqual([key ? await catId(db, key) : null, review]);
    const rules = await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, KAPSALON.key));
    expect(rules.map((x) => [x.source, x.promptVersion, x.confidence, x.displayName])).toEqual(key ? [['llm', 'categorise.jev@v3', confidence, 'Kapsalon Zuid']] : []);
    if (key) expect(tx).toMatchObject({ categorySource: 'llm', promptVersion: 'categorise.jev@v3' });
  });

  test('"unknown" at any confidence is never applied', async () => {
    const db = await bankDb([KAPSALON]);
    const r = await categoriseMerchants(db, [KAPSALON.key], { fetchImpl: classifierFetch(category({ 'Kapsalon Zuid': { choice: 'unknown', confidence: 0.95 } }), []) });
    expect(r).toEqual({ rulesCreated: 0, needsReview: 1, skipped: null });
    expect((await db.select().from(transactions))[0].categoryId).toBeNull();
  });

  test('below 0.50 the model prompt decides when a model is set up; only those merchants go to it', async () => {
    const db = await bankDb([KAPSALON, { key: 'name:ALBERTO', name: 'Alberto', desc: 'BEA, Betaalpas   ALBERTO,PAS1', cents: -1800 }]);
    await setTaskConfig(db, 'default', MODEL);
    const modelBodies: any[] = [];
    const model = (body: any) => { modelBodies.push(body); return [{ merchant_key: 'name:ALBERTO', display_name: 'Alberto', category: 'Eating out', subcategory: null, confidence: 0.9 }]; };
    const pick = category({ 'Kapsalon Zuid': { choice: 'verzorging', confidence: 0.92 }, Alberto: { choice: 'overig', confidence: 0.3 } });
    const r = await categoriseMerchants(db, [KAPSALON.key, 'name:ALBERTO'], { fetchImpl: classifierFetch(pick, [], model) });
    expect(r).toEqual({ rulesCreated: 2, needsReview: 0, skipped: null });
    expect(modelBodies).toHaveLength(1);
    expect(JSON.stringify(modelBodies[0].messages)).toContain('name:ALBERTO');
    expect(JSON.stringify(modelBodies[0].messages)).not.toContain('KAPSALON');
    const rules = await db.select().from(merchantRules);
    expect(rules.find((x) => x.merchantKey === 'name:ALBERTO')).toMatchObject({ promptVersion: 'categorise@v3', categoryId: await catId(db, 'uiteten') });
    expect(rules.find((x) => x.merchantKey === KAPSALON.key)).toMatchObject({ promptVersion: 'categorise.jev@v3' });
  });

  test('credits are asked over the income categories; the calls are logged as categorise', async () => {
    const db = await bankDb([{ key: 'name:WERKGEVER BV', name: 'Werkgever BV', desc: 'SEPA Overboeking Naam: Werkgever BV Salaris', cents: 310000 }]);
    const sent: any[] = [];
    await categoriseMerchants(db, ['name:WERKGEVER BV'], { fetchImpl: classifierFetch(category({ 'Werkgever BV': { choice: 'inkomen', confidence: 0.97 } }), sent) });
    expect(sent).toHaveLength(1); // no pay-later question for money coming in
    expect(Object.keys(sent[0].questions.m0.options)).toEqual(expect.arrayContaining(['inkomen', 'toeslagen', 'terugbetaling', 'unknown']));
    expect(Object.keys(sent[0].questions.m0.options)).not.toContain('boodschappen');
    expect((await db.select().from(transactions))[0].categoryId).toBe(await catId(db, 'inkomen'));
    expect((await db.select().from(llmCalls)).map((c) => [c.task, c.provider, c.promptVersion])).toEqual([['categorise', 'typesafe', 'categorise.jev@v3']]);
  });

  test('the category request holds merchant names only; no request carries an IBAN', async () => {
    const db = await bankDb([KAPSALON, { key: 'iban:NL99BANK0000009876', name: 'Woningstichting Zuid', desc: 'SEPA Incasso Naam: Woningstichting Zuid IBAN: NL99BANK0000009876 Huur', cents: -95000 }]);
    const sent: any[] = [];
    await categoriseMerchants(db, [KAPSALON.key, 'iban:NL99BANK0000009876'], { fetchImpl: classifierFetch(() => undefined, sent) });
    const cat = sent.find((b) => b.questions.m0.kind === 'choice' && 'boodschappen' in b.questions.m0.options);
    // An iban: key's name is the bank's counterparty name (maybe a private person): Jev gets descriptions only.
    expect(cat.state).toEqual({ m0: 'Kapsalon Zuid', m1: { payee: NAME_WITHHELD, descriptions: [expect.stringContaining('Huur')] } });
    expect(Object.keys(cat.questions).sort()).toEqual(['m0', 'm1']);
    for (const b of sent) expect(JSON.stringify(b)).not.toMatch(/NL99BANK|NL00ABNA|iban:/);
    // The rows keep their merchant-rule key; nothing was decided at the default 0.9 "unknown".
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBeNull();
  });

  test('an iban: key sends Jev no counterparty name: PII-stripped descriptions and a placeholder payee', async () => {
    const PRIVATE = { key: 'iban:NL11INGB0001234567', name: 'Jan de Vries', desc: 'SEPA Overboeking IBAN: NL11INGB0001234567 BIC: INGBNL2A Naam: Jan de Vries Omschrijving: Huur september', cents: -45000 };
    const db = await bankDb([PRIVATE]);
    const sent: any[] = [];
    await categoriseMerchants(db, [PRIVATE.key], { fetchImpl: classifierFetch(() => undefined, sent) });
    expect(sent).toHaveLength(2); // category, and pay-later for a debit
    for (const b of sent) {
      expect(JSON.stringify(b)).not.toMatch(/Jan|Vries|NL11INGB/);
      expect(b.state.m0).toMatchObject({ payee: NAME_WITHHELD, descriptions: [expect.stringContaining('Omschrijving: Huur september')] });
    }
    // The category question says the name is withheld and points at the descriptions.
    const cat = sent.find((b) => 'm0' in b.questions);
    expect(cat.questions.m0.prompt).toContain('`m0.descriptions`');
  });

  test.each([
    ['J. de Vries', /de Vries/],
    ['Jan de Vries', /Jan|Vries/],
    ['Abeba', /Abeba/],
  ])('an iban: key named %s (no legal form) is withheld from Jev', async (name, leak) => {
    const m = { key: 'iban:NL11INGB0001234567', name, desc: `SEPA Overboeking Naam: ${name} Omschrijving: Huur september`, cents: -45000 };
    const db = await bankDb([m]);
    const sent: any[] = [];
    await categoriseMerchants(db, [m.key], { fetchImpl: classifierFetch(() => undefined, sent) });
    expect(sent).toHaveLength(2);
    for (const b of sent) {
      expect(b.state.m0.payee).toBe(NAME_WITHHELD);
      expect(JSON.stringify(b.state)).not.toMatch(leak);
    }
  });

  test('an iban: key with a legal form keeps its name, for Jev and in the model samples alike', async () => {
    const m = { key: 'iban:NL99BANK0000009876', name: 'Ziggo Services BV', desc: 'SEPA Incasso Omschrijving: Ziggo Services BV klantnr 1234', cents: -6500 };
    const db = await bankDb([m]);
    const sent: any[] = [];
    await categoriseMerchants(db, [m.key], { fetchImpl: classifierFetch(() => undefined, sent) });
    const cat = sent.find((b) => 'm0' in b.questions);
    expect(cat.state.m0).toBe('Ziggo Services BV');
    expect(cat.questions.m0.prompt).not.toContain('withheld');
    expect(sent.find((b) => 'm0_credit' in b.questions).state.m0).toMatchObject({ payee: 'Ziggo Services BV', descriptions: [expect.stringContaining('Ziggo Services BV klantnr')] });
    await setTaskConfig(db, 'default', MODEL);
    const bodies: any[] = [];
    await categoriseWithModel(db, [m.key], { fetchImpl: classifierFetch(() => undefined, [], (b) => { bodies.push(b); return []; }) });
    const merchantsLine = String(bodies[0].messages[1].content).split('\n').find((l: string) => l.startsWith('MERCHANTS: '));
    expect(merchantsLine).toContain('Ziggo Services BV klantnr');
  });

  test('the model path gets the same stripped descriptions for an iban: key', async () => {
    const PRIVATE = { key: 'iban:NL11INGB0001234567', name: 'Jan de Vries', desc: 'SEPA Overboeking Naam: Jan de Vries Omschrijving: Huur september', cents: -45000 };
    const db = await bankDb([PRIVATE]);
    const bodies: any[] = [];
    await setTaskConfig(db, 'default', MODEL);
    await categoriseWithModel(db, [PRIVATE.key], { fetchImpl: classifierFetch(() => undefined, [], (b) => { bodies.push(b); return []; }) });
    expect(bodies).toHaveLength(1);
    // The fixed examples mention "J. de Vries"; the merchants line is what this row sends.
    const merchantsLine = String(bodies[0].messages[1].content).split('\n').find((l: string) => l.startsWith('MERCHANTS: '));
    expect(merchantsLine).toContain('Huur september');
    expect(merchantsLine).not.toMatch(/Jan|Vries/);
  });

  test('a refused key stops Jev: the rows wait and the key is marked refused', async () => {
    const db = await bankDb([KAPSALON]);
    const f = failingClassifierFetch('auth');
    expect(await categoriseMerchants(db, [KAPSALON.key], { fetchImpl: f })).toEqual({ rulesCreated: 0, needsReview: 0, skipped: 'network' });
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(true);
    expect((await db.select().from(transactions))[0]).toMatchObject({ categoryId: null, needsReview: 0 });
  });
});

// Task 4b fallback: a classifier outage (network, timeout, 5xx, 422, 429) must not stop classification while the
// owner's model works; a refused key (401) is marked and the model takes the same call.
type JevFailure = 'network' | 401 | 422 | 429 | 503;
const OUTCOME: Record<JevFailure, FakeOutcome> = { network: 'network', 401: 'auth', 422: 'invalid', 429: 'rateLimited', 503: 'unavailable' };
function failingJev(failure: JevFailure, model?: (body: any) => object[]): { f: typeof fetch; jevCalls: () => number; modelCalls: () => number } {
  let jev = 0;
  let calls = 0;
  const owner = (async (_url: string, init: { body: string }) => {
    if (!model) throw new Error('offline');
    calls++;
    const content = JSON.stringify(model(JSON.parse(init.body)));
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ choices: [{ message: { content } }] }) };
  }) as unknown as typeof fetch;
  const f = fakeClassifierFetch(() => { jev++; return { fail: OUTCOME[failure], retryAfterS: 0 }; }, owner);
  return { f, jevCalls: () => jev, modelCalls: () => calls };
}

describe('Jev failure falls back to the model', () => {
  const kapsalonAnswer = () => [{ merchant_key: KAPSALON.key, display_name: 'Kapsalon Zuid', category: 'Personal care', subcategory: null, confidence: 0.9 }];

  test.each<JevFailure>(['network', 422, 429, 503])('categorise: Jev %s → the model files the merchant in the same call', async (failure) => {
    const db = await bankDb([KAPSALON]);
    await setTaskConfig(db, 'default', MODEL);
    const { f, jevCalls, modelCalls } = failingJev(failure, kapsalonAnswer);
    const r = await categoriseMerchants(db, [KAPSALON.key], { fetchImpl: f });
    expect(jevCalls()).toBeGreaterThan(0);
    expect(modelCalls()).toBe(1);
    expect(r).toEqual({ rulesCreated: 1, needsReview: 0, skipped: null });
    expect((await db.select().from(transactions))[0]).toMatchObject({ categoryId: await catId(db, 'verzorging'), promptVersion: 'categorise@v3' });
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBeNull();
  });

  test('categorise: a refused key is marked and the model takes the same call', async () => {
    const db = await bankDb([KAPSALON]);
    await setTaskConfig(db, 'default', MODEL);
    const { f, modelCalls } = failingJev(401, kapsalonAnswer);
    expect(await categoriseMerchants(db, [KAPSALON.key], { fetchImpl: f })).toEqual({ rulesCreated: 1, needsReview: 0, skipped: null });
    expect(modelCalls()).toBe(1);
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(true);
  });

  test.each<JevFailure>(['network', 422])('categorise: Jev %s without a model → the rows wait, as before', async (failure) => {
    const db = await bankDb([KAPSALON]);
    const { f, modelCalls } = failingJev(failure);
    expect(await categoriseMerchants(db, [KAPSALON.key], { fetchImpl: f })).toEqual({ rulesCreated: 0, needsReview: 0, skipped: 'network' });
    expect(modelCalls()).toBe(0);
    expect((await db.select().from(transactions))[0]).toMatchObject({ categoryId: null, needsReview: 0 });
  });

  async function milkDb() {
    const { db } = makeTestDb();
    await seedTaxonomyAndRules(db);
    const [r] = await db.insert(receipts).values({ source: 'photo', merchant: 'Albert Heijn', purchasedAt: '2026-09-12', totalCents: 139, status: 'parsed', createdAt: 't' }).returning({ id: receipts.id });
    const [it] = await db.insert(receiptItems).values({ receiptId: r.id, name: 'AH HV MELK 1L', lineTotalCents: 139 }).returning({ id: receiptItems.id });
    return { db, items: [{ receiptItemId: it.id, name: 'AH HV MELK 1L', store: 'Albert Heijn', priceCents: 139 }] };
  }
  const milkAnswer = () => [{ name_norm: nameNorm('AH HV MELK 1L'), product_canonical: 'halfvolle melk', subcategory: 'Zuivel & eieren', confidence: 0.95 }];

  test.each<JevFailure>(['network', 422, 429, 401])('receipt lines: Jev %s → the model classifies them in the same call', async (failure) => {
    const { db, items } = await milkDb();
    await setTaskConfig(db, 'default', MODEL);
    const { f, modelCalls } = failingJev(failure, milkAnswer);
    expect(await classifyItems(db, items, { fetchImpl: f })).toEqual({ classified: 1, needsReview: 0, llmCalls: 1 });
    expect(modelCalls()).toBe(1);
    const [row] = await db.select().from(receiptItems);
    expect([row.canonicalName, row.kindSource, row.subcategoryId]).toEqual(['halfvolle melk', 'llm', await subcategoryByName(db, 'boodschappen', 'Zuivel & eieren')]);
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(failure === 401 ? true : null);
  });

  test('receipt lines: Jev down without a model → the lines wait, as before', async () => {
    const { db, items } = await milkDb();
    const { f } = failingJev('network');
    expect(await classifyItems(db, items, { fetchImpl: f })).toEqual({ classified: 0, needsReview: 0, llmCalls: 0 });
    expect((await db.select().from(receiptItems))[0]).toMatchObject({ subcategoryId: null, needsReview: 0 });
  });
});

describe('receipt-line subcategory', () => {
  async function receiptDb(names: string[]) {
    const { db } = makeTestDb();
    await seedTaxonomyAndRules(db);
    const [r] = await db.insert(receipts).values({ source: 'photo', merchant: 'Albert Heijn', purchasedAt: '2026-09-12', totalCents: 747, status: 'parsed', createdAt: 't' }).returning({ id: receipts.id });
    const ids = await db.insert(receiptItems).values(names.map((name) => ({ receiptId: r.id, name, lineTotalCents: 100 }))).returning({ id: receiptItems.id });
    return { db, items: names.map((name, i) => ({ receiptItemId: ids[i].id, name, store: 'Albert Heijn', priceCents: 139 })) };
  }
  const lines = (answers: Record<string, { choice: string; confidence: number }>): Pick => (id, _q, state) => (id === 'store' ? undefined : answers[state[id]]);

  test('the Choice offers exactly the 17 grocery subcategories', () => {
    const grocery = SUBCATEGORIES.filter((s) => s.category === 'boodschappen').map((s) => s.name);
    expect(grocery).toHaveLength(17);
    expect(Object.values(ITEM_OPTIONS).map((o) => o.sub).sort()).toEqual([...grocery].sort());
  });

  test.each([
    [0.8, 'Zuivel & eieren', 0],
    [0.79, 'Zuivel & eieren', 1],
    [0.5, 'Zuivel & eieren', 1],
    [0.49, null, 1],
  ] as const)('confidence %s → subcategory %s, review %s (no model set up)', async (confidence, sub, review) => {
    const { db, items } = await receiptDb(['AH HV MELK 1L']);
    const r = await classifyItems(db, items, { fetchImpl: classifierFetch(lines({ 'AH HV MELK 1L': { choice: 'dairy_eggs', confidence } }), []) });
    expect(r).toEqual({ classified: sub ? 1 : 0, needsReview: review, llmCalls: 0 });
    const [row] = await db.select().from(receiptItems);
    expect([row.subcategoryId, row.itemKind, row.needsReview, row.productId]).toEqual([sub ? await subcategoryByName(db, 'boodschappen', sub) : null, sub ? 'staple' : null, review, null]);
    if (sub) expect([row.kindSource, row.quantityNorm, row.unitNorm]).toEqual(['jev', 1, 'l']);
  });

  test('below 0.50 the model decides the line; above, Jev keeps the subcategory and the model only names the product', async () => {
    const { db, items } = await receiptDb(['AH HV MELK 1L', 'DORITOS NACHO']);
    await setTaskConfig(db, 'default', MODEL);
    const modelBodies: any[] = [];
    // The model would file the milk under Voorraad: Jev's subcategory wins, the product is the model's.
    const model = (body: any) => { modelBodies.push(body); return [
      { name_norm: 'ah halfvolle melk', product_canonical: 'halfvolle melk', subcategory: 'Voorraad', confidence: 0.5 },
      { name_norm: 'doritos nacho', product_canonical: 'tortilla chips', subcategory: 'Snacks & zoet', confidence: 0.95 },
    ]; };
    const r = await classifyItems(db, items, { fetchImpl: classifierFetch(lines({ 'AH HV MELK 1L': { choice: 'dairy_eggs', confidence: 0.95 }, 'DORITOS NACHO': { choice: 'unknown', confidence: 0.4 } }), [], model) });
    expect(r).toEqual({ classified: 2, needsReview: 0, llmCalls: 1 });
    const sentToModel = JSON.parse(modelBodies[0].messages[1].content.split('\n')[0]); // the JSON rule rides on a second line
    expect(sentToModel.items.map((i: any) => i.name)).toEqual(['AH HV MELK 1L', 'DORITOS NACHO']);
    const rows = await db.select().from(receiptItems).orderBy(receiptItems.id);
    const dairy = await subcategoryByName(db, 'boodschappen', 'Zuivel & eieren');
    expect(rows.map((x) => [x.canonicalName, x.subcategoryId === dairy, x.itemKind, x.kindSource, x.needsReview, x.productId != null])).toEqual([
      ['halfvolle melk', true, 'staple', 'jev', 0, true],
      ['tortilla chips', false, 'snack', 'llm', 0, true],
    ]);
    // The product step made an alias: the next receipt maps the milk without Jev or the model.
    expect(await findAlias(db, nameNorm('AH HV MELK 1L'))).toMatchObject({ canonicalName: 'halfvolle melk' });
  });

  test('a line whose name has an alias keeps its product with a Jev key: no Jev question, no model call', async () => {
    const { db, items } = await receiptDb(['BANANEN', 'AH HV MELK 1L']);
    const fruit = (await subcategoryByName(db, 'boodschappen', 'Fruit'))!;
    const banaan = await upsertProduct(db, 'banaan', fruit, 'kg');
    await upsertAlias(db, nameNorm('BANANEN'), banaan, null, 'manual');
    const sent: any[] = [];
    const r = await classifyItems(db, items, { fetchImpl: classifierFetch(lines({ 'AH HV MELK 1L': { choice: 'dairy_eggs', confidence: 0.9 } }), sent) });
    expect(r).toEqual({ classified: 2, needsReview: 0, llmCalls: 0 });
    expect(Object.values(sent[0].state)).toEqual(['Albert Heijn', 'AH HV MELK 1L']);
    const rows = await db.select().from(receiptItems).orderBy(receiptItems.id);
    expect(rows.map((x) => [x.productId, x.canonicalName, x.kindSource])).toEqual([[banaan, 'banaan', 'alias'], [null, null, 'jev']]);
  });

  test('a model that is away leaves the Jev lines as Jev decided them', async () => {
    const { db, items } = await receiptDb(['AH HV MELK 1L']);
    await setTaskConfig(db, 'default', MODEL);
    const r = await classifyItems(db, items, { fetchImpl: classifierFetch(lines({ 'AH HV MELK 1L': { choice: 'dairy_eggs', confidence: 0.9 } }), []) }); // no model reply: offline
    expect(r).toEqual({ classified: 1, needsReview: 0, llmCalls: 0 });
    const [row] = await db.select().from(receiptItems);
    expect([row.itemKind, row.kindSource, row.productId, row.needsReview]).toEqual(['staple', 'jev', null, 0]);
  });

  test('one request per receipt holds the store and item names only, and is logged as itemKinds', async () => {
    const { db, items } = await receiptDb(['AH HV MELK 1L', 'BANANEN', 'AH HV MELK 1L']);
    const sent: any[] = [];
    await classifyItems(db, items, { fetchImpl: classifierFetch(() => undefined, sent) });
    expect(sent).toHaveLength(1);
    expect(sent[0].state).toEqual({ store: 'Albert Heijn', i0: 'AH HV MELK 1L', i1: 'BANANEN' });
    expect(Object.keys(sent[0].questions)).toEqual(['i0', 'i1']);
    expect((await db.select().from(llmCalls)).map((c) => [c.task, c.promptVersion])).toEqual([['itemKinds', 'itemKinds.jev@v1']]);
  });
});
