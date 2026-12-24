import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { seedTestRules } from '@/data/__tests__/testDb';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { postProcessNew } from '../postProcess';
import { setTaskConfig } from '@/integrations/model';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') })); // no TypeSafe key: the model classifies (Task 4b)

const row = (desc: string, cents: number, hash: string, accountId: number) => ({ accountId, bookingDate: '2026-09-12', amountCents: cents, currency: 'EUR', descriptionRaw: desc, merchantKey: '', source: 'camt' as const, dedupeHash: hash, needsReview: 0, createdAt: 't' });

// The rows are from September 2026 and rematchReceipts looks back 60 days from today: the clock is fixed so the suite does not age out.
beforeAll(() => { jest.useFakeTimers({ now: new Date('2026-09-13T10:00:00Z'), doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterAll(() => { jest.useRealTimers(); });

test('seed rule hit → category without LLM; unknown → LLM → rule cached; low confidence → needs_review', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  await setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   ALBERT HEIJN 1633,PAS1   NR:X, 12.09.26/14:31', -6742, 'h1', acc), row('BEA, Betaalpas   BAKKERIJ VAN DIJK,PAS1   NR:X, 12.09.26/08:00', -420, 'h2', acc), row('SEPA Overboeking   Naam: J. Jansen', -2500, 'h3', acc)]);
  const bodies: any[] = [];
  // J. Jansen is named by a transfer's "Naam:" line without a legal form: the model sees it only as a `ref:` alias.
  const fetchImpl = (async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); const ref = init.body.match(/ref:\d+/)?.[0]; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ merchant_key: 'name:BAKKERIJ VAN DIJK', display_name: 'Bakkerij Van Dijk', category: 'Coffee/Snacks', subcategory: null, confidence: 0.92 }, { merchant_key: ref, display_name: 'J. Jansen', category: 'Other', subcategory: null, confidence: 0.5 }]) } }] }) }; }) as any;
  const r = await postProcessNew(db, inserted, { fetchImpl });
  expect(r).toMatchObject({ ruled: 1, llm: 2, review: 1 });
  const sent = JSON.stringify(bodies[0].messages);
  expect(sent).not.toMatch(/NL00ABNA|Jansen|JANSEN/); expect(sent).toContain('name:BAKKERIJ VAN DIJK');
  // second run: the bakery is now a rule, no LLM call
  const { inserted: more } = await insertTransactions(db, [row('BEA, Betaalpas   BAKKERIJ VAN DIJK,PAS1   NR:Y, 13.09.26/08:00', -420, 'h4', acc)]);
  const r2 = await postProcessNew(db, more, { fetchImpl });
  expect(r2).toMatchObject({ ruled: 1, llm: 0 }); expect(bodies).toHaveLength(1);
});
test('LLM unreachable → rows stay uncategorised and skippedLlm is set', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  await setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   ONBEKEND,PAS1   NR:X, 12.09.26/14:31', -100, 'h9', acc)]);
  const r = await postProcessNew(db, inserted, { fetchImpl: (async () => { throw new Error('offline'); }) as any });
  expect(r.skippedLlm).toBe('network'); expect(r.llm).toBe(0);
});

// Phase 2 Task 4: after new rows are categorised, the recurring detector fills the confirm queue.
test('three monthly debits of one merchant become a fixed-cost candidate', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const month = (d: string, h: string) => ({ ...row('SEPA Incasso   Naam: ZIGGO SERVICES BV', -5200, h, acc), bookingDate: d });
  const { inserted } = await insertTransactions(db, [month('2026-07-10', 'z1'), month('2026-08-10', 'z2'), month('2026-09-10', 'z3')]);
  const r = await postProcessNew(db, inserted, { fetchImpl: (async () => { throw new Error('offline'); }) as any });
  expect(r.candidates).toBe(1);
  const { listRecorded } = require('@/test-utils/recorded');
  expect((await listRecorded(db)).map((c: any) => [c.kind, c.amountCents, c.day])).toEqual([['commitment', 5200, 10]]);
});

// Phase 4 Task 4: a receipt scanned before its bank row is linked once the row arrives.
test('a new Albert Heijn debit is linked to the receipt waiting for it', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  const { receipts } = require('@/data/schema');
  await db.insert(receipts).values({ source: 'photo', merchant: 'Albert Heijn', purchasedAt: '2026-09-12', totalCents: 6742, status: 'parsed', createdAt: 't' });
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   ALBERT HEIJN 1633,PAS1   NR:X, 12.09.26/14:31', -6742, 'r1', acc)]);
  const r = await postProcessNew(db, inserted, { fetchImpl: (async () => { throw new Error('offline'); }) as any });
  expect(r.receiptsLinked).toBe(1);
  const [rc] = await db.select().from(receipts);
  expect([rc.transactionId, rc.matchConfidence]).toEqual([inserted[0], 1]);
});

test('a rule with a subcategory passes it to the transaction (Shell → Brandstof)', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   SHELL,PAS1   NR:X, 12.09.26/14:31', -6000, 's1', acc)]);
  await postProcessNew(db, inserted, { fetchImpl: (async () => { throw new Error('offline'); }) as any });
  const { transactions } = require('@/data/schema');
  const { subcategoryByName } = require('@/data/repos/products');
  const [tx] = await db.select().from(transactions);
  expect(tx.subcategoryId).toBe(await subcategoryByName(db, 'vervoer', 'Brandstof'));
});

test('receipt items the LLM could not classify before are retried after a sync', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  await setTaskConfig(db, 'itemKinds', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const { receipts, receiptItems } = require('@/data/schema');
  const [rc] = await db.insert(receipts).values({ source: 'photo', merchant: 'AH', purchasedAt: '2026-09-01', totalCents: 219, status: 'parsed', createdAt: 't' }).returning({ id: receipts.id });
  await db.insert(receiptItems).values({ receiptId: rc.id, name: 'Doritos nacho', lineTotalCents: 219 });
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   SHELL,PAS1   NR:X, 12.09.26/14:31', -6000, 'p1', acc)]);
  const answer = [{ name_norm: 'doritos nacho', product_canonical: 'tortilla chips', subcategory: 'Snacks & zoet', confidence: 0.9 }];
  await postProcessNew(db, inserted, { fetchImpl: (async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(answer) } }] }) })) as any });
  const [item] = await db.select().from(receiptItems);
  expect(item.canonicalName).toBe('tortilla chips');
});

test('a Klarna instalment in the import creates its liability', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('SEPA Incasso   Naam: KLARNA', -10300, 'k1', acc)]);
  const r = await postProcessNew(db, inserted, { fetchImpl: (async () => { throw new Error('offline'); }) as any });
  expect(r.liabilities).toEqual({ created: 1, payments: 1 });
  const { listLiabilities } = require('@/data/repos/liabilities');
  expect((await listLiabilities(db)).map((l: any) => [l.label, l.balanceSource])).toEqual([['Klarna', 'unknown']]);
});

// Phase 5 Task 9: a transfer between two owned accounts at different banks is an own transfer, not spend.
test('a transfer from bunq to the owner\'s ABN AMRO account is an own transfer', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const bunq = await upsertAccount(db, { iban: 'NL00BUNQ0000009012', provider: 'enablebanking', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [{ ...row('Naar eigen rekening', -20000, 'own1', bunq), counterpartyIban: 'NL00ABNA0000001234' }]);
  await postProcessNew(db, inserted, { fetchImpl: (async () => { throw new Error('offline'); }) as any });
  const { transactions, categories } = require('@/data/schema');
  const { eq } = require('drizzle-orm');
  const [tx] = await db.select({ key: categories.key, kind: categories.kind, merchantKey: transactions.merchantKey }).from(transactions).innerJoin(categories, eq(categories.id, transactions.categoryId));
  expect(tx).toEqual({ key: 'overboeking', kind: 'transfer', merchantKey: 'transfer:own' });
});

// Winkels Task 2 (stores spec §2.1, §2.5.5): no preset rules — a new bank merchant records its spelling as a
// `bank` variant, the model's clean name as an `ai` variant, and takes the model's name and category.
test('a new bank merchant gets a bank variant, is categorised by the model and takes its display name', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db);
  await setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   AH TO GO 4412,PAS1   NR:X, 12.09.26/14:31', -645, 'v1', acc)]);
  const fetchImpl = (async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ merchant_key: 'name:AH TO GO', display_name: 'Albert Heijn to go', category: 'Groceries', subcategory: null, confidence: 0.93 }]) } }] }) })) as any;
  const r = await postProcessNew(db, inserted, { fetchImpl });
  expect(r).toMatchObject({ ruled: 0, llm: 1 });
  const { transactions, merchantRules } = require('@/data/schema');
  const { variantsOfStore } = require('@/data/repos/stores');
  const [tx] = await db.select().from(transactions);
  expect([tx.merchantKey, tx.displayName]).toEqual(['name:AH TO GO', 'Albert Heijn to go']);
  const [rule] = await db.select().from(merchantRules);
  expect([rule.displayName, rule.source]).toEqual(['Albert Heijn to go', 'llm']);
  const v = await variantsOfStore(db, 'name:AH TO GO');
  expect(v.map((x: any) => [x.rawName, x.source, x.seenCount]).sort()).toEqual([['AH TO GO 4412', 'bank', 1], ['Albert Heijn to go', 'ai', 1]]);
  expect(v.find((x: any) => x.source === 'bank').firstSeen).toBe('2026-09-12');
});

test('a manual rename is untouched by a later categorise', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db);
  await setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const { categories, merchantRules, transactions } = require('@/data/schema');
  const { eq } = require('drizzle-orm');
  const { upsertRule } = require('@/data/repos/rules');
  const { categoriseMerchants } = require('@/integrations/llm/tasks/categorise');
  const [cat] = await db.select().from(categories).where(eq(categories.key, 'boodschappen'));
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, [{ ...row('BEA, Betaalpas   AH TO GO 4412,PAS1   NR:X, 12.09.26/14:31', -645, 'm1', acc), merchantKey: 'name:AH TO GO', displayName: 'Ah To Go' }]);
  await upsertRule(db, { merchantKey: 'name:AH TO GO', displayName: 'Mijn AH', categoryId: cat.id, confidence: 1, source: 'manual' });
  const fetchImpl = (async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ merchant_key: 'name:AH TO GO', display_name: 'Albert Heijn', category: 'Coffee/Snacks', subcategory: null, confidence: 0.95 }]) } }] }) })) as any;
  await categoriseMerchants(db, ['name:AH TO GO'], { fetchImpl });
  const [rule] = await db.select().from(merchantRules);
  expect([rule.displayName, rule.categoryId, rule.source]).toEqual(['Mijn AH', cat.id, 'manual']);
  const [tx] = await db.select().from(transactions);
  expect([tx.displayName, tx.categoryId]).toEqual(['Mijn AH', cat.id]);
});

// Stores follow-up 1 (stores spec §2.1): with no rule and no AI at all, a new row is filed under Overig with the
// "?" marker (needs_review), so it shows in Overig and in the review flow. A later key re-files it.
test('no keys: a row without a rule is filed under Overig and marked for review; the model re-files it later', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db);
  const { transactions, categories } = require('@/data/schema');
  const { eq } = require('drizzle-orm');
  const { listUncategorised } = require('@/data/repos/transactions');
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   BAKKERIJ VAN DIJK,PAS1   NR:X, 12.09.26/08:00', -420, 'o1', acc)]);
  const r = await postProcessNew(db, inserted, { fetchImpl: (async () => { throw new Error('no call expected'); }) as any });
  expect(r.skippedLlm).toBe('not-configured');
  const cat = async () => (await db.select({ key: categories.key, source: transactions.categorySource, review: transactions.needsReview, name: transactions.displayName }).from(transactions).innerJoin(categories, eq(categories.id, transactions.categoryId)))[0];
  expect(await cat()).toEqual({ key: 'overig', source: null, review: 1, name: 'Bakkerij Van Dijk' });
  // A model set up later: the row is open again (recategoriseOpenRows reads listUncategorised) and the model files it.
  expect((await listUncategorised(db)).map((x: any) => x.id)).toEqual(inserted);
  await setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const fetchImpl = (async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ merchant_key: 'name:BAKKERIJ VAN DIJK', display_name: 'Bakkerij Van Dijk', category: 'Coffee/Snacks', subcategory: null, confidence: 0.95 }]) } }] }) })) as any;
  await postProcessNew(db, inserted, { fetchImpl });
  expect(await cat()).toEqual({ key: 'koffie', source: 'llm', review: 0, name: 'Bakkerij Van Dijk' });
  const { variantsOfStore } = require('@/data/repos/stores');
  expect((await variantsOfStore(db, 'name:BAKKERIJ VAN DIJK')).find((v: any) => v.source === 'bank').seenCount).toBe(1); // re-filing is not a new sighting
});

test('with a model: unchanged — an unreachable model leaves the row open, nothing goes to Overig by default', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db);
  await setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const { transactions } = require('@/data/schema');
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   ONBEKEND,PAS1   NR:X, 12.09.26/14:31', -100, 'o2', acc)]);
  const r = await postProcessNew(db, inserted, { fetchImpl: (async () => { throw new Error('offline'); }) as any });
  expect(r.skippedLlm).toBe('network');
  const [tx] = await db.select().from(transactions);
  expect([tx.categoryId, tx.needsReview]).toEqual([null, 0]); // waits for the next run, as before
});

// Performance B: the writes go per merchant; what each row ends up with is the same.
test('two card rows of one shop: one spelling seen twice with both dates, each row its own display name', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  const { storeVariants, transactions } = require('@/data/schema');
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const lidl = (d: string, h: string) => ({ ...row('BEA, Google Pay LIDL VEGHEL,PAS123 NR:1 01.09.26/10:00', -1234, h, acc), bookingDate: d });
  const xfer = (name: string, h: string) => ({ ...row(`SEPA Overboeking   IBAN: NL91ABNA0417164300   Naam: ${name}`, -2500, h, acc), counterpartyIban: 'NL91ABNA0417164300', counterpartyName: name });
  const { inserted } = await insertTransactions(db, [lidl('2026-09-01', 'l1'), lidl('2026-09-05', 'l2'), xfer('J. de Vries', 'x1'), xfer('Jan de Vries', 'x2')]);
  await postProcessNew(db, inserted, { fetchImpl: (async () => { throw new Error('offline'); }) as any });
  const v = (await db.select().from(storeVariants)).filter((r: any) => r.aliasKey === 'name:LIDL');
  expect(v.map((r: any) => [r.rawName, r.source, r.seenCount, r.firstSeen, r.lastSeen])).toEqual([['LIDL VEGHEL', 'bank', 2, '2026-09-01', '2026-09-05']]);
  const rows = await db.select().from(transactions);
  const transfers = rows.filter((r: any) => r.dedupeHash.startsWith('x'));
  expect(new Set(transfers.map((r: any) => r.merchantKey)).size).toBe(1);
  expect(transfers[0].merchantKey).toMatch(/^iban:/);
  expect(transfers.map((r: any) => r.displayName).sort()).toEqual(['J. de Vries', 'Jan de Vries']);
});

// Shopping lists: the tick-off runs after classifyPending (the new lines have no product before it).
test('a list item is ticked off by a line classifyPending just classified; the next run changes nothing', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  await setTaskConfig(db, 'itemKinds', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const { receipts, receiptItems, subcategories } = require('@/data/schema');
  const { upsertProduct } = require('@/data/repos/products');
  const { createList, addItem, listItems } = require('@/data/repos/shopping');
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories);
  const chips = await upsertProduct(db, 'tortilla chips', sub.id, null);
  const at = new Date('2026-09-10T08:00:00Z');
  const list = await createList(db, { name: 'G', rhythm: 'month', startsOn: '2026-09-01', endsOn: '2026-09-30', stores: [] }, at);
  await addItem(db, { listId: list, text: 'chips', productId: chips, origin: 'typed' }, at);
  const [rc] = await db.insert(receipts).values({ source: 'photo', merchant: 'AH', purchasedAt: '2026-09-09', totalCents: 219, status: 'parsed', createdAt: 't' }).returning({ id: receipts.id });
  await db.insert(receiptItems).values({ receiptId: rc.id, name: 'Doritos nacho', lineTotalCents: 219 });
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   SHELL,PAS1   NR:X, 12.09.26/14:31', -6000, 'p1', acc)]);
  const answer = [{ name_norm: 'doritos nacho', product_canonical: 'tortilla chips', subcategory: 'Snacks & zoet', confidence: 0.9 }];
  const fetchImpl = (async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(answer) } }] }) })) as any;
  const r = await postProcessNew(db, inserted, { fetchImpl });
  expect(r.listsChecked).toBe(1);
  expect(await listItems(db, list)).toMatchObject([{ checked: 1, paidCents: 219 }]);
  const { inserted: more } = await insertTransactions(db, [row('BEA, Betaalpas   SHELL,PAS1   NR:X, 13.09.26/14:31', -100, 'p2', acc)]);
  expect((await postProcessNew(db, more, { fetchImpl })).listsChecked).toBe(0);
});

// A run without a model sorts nothing, so it must not tick anything off either: that ran over every unsorted receipt on
// every sync.
test('without a model nothing is checked off; a later run that sorts the line still ticks the list', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  const { receipts, receiptItems, subcategories } = require('@/data/schema');
  const { upsertProduct } = require('@/data/repos/products');
  const { createList, addItem, listItems } = require('@/data/repos/shopping');
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories);
  const chips = await upsertProduct(db, 'tortilla chips', sub.id, null);
  const milk = await upsertProduct(db, 'melk', sub.id, null);
  const at = new Date('2026-09-10T08:00:00Z');
  const list = await createList(db, { name: 'G', rhythm: 'month', startsOn: '2026-09-01', endsOn: '2026-09-30', stores: [] }, at);
  await addItem(db, { listId: list, text: 'melk', productId: milk, origin: 'typed' }, at);
  await addItem(db, { listId: list, text: 'chips', productId: chips, origin: 'typed' }, at);
  const [rc] = await db.insert(receipts).values({ source: 'photo', merchant: 'AH', purchasedAt: '2026-09-09', totalCents: 319, status: 'parsed', createdAt: 't' }).returning({ id: receipts.id });
  // One line already sorted (not ticked yet), one the model has still to sort.
  await db.insert(receiptItems).values([{ receiptId: rc.id, name: 'Melk', lineTotalCents: 100, productId: milk, subcategoryId: sub.id }, { receiptId: rc.id, name: 'Doritos nacho', lineTotalCents: 219 }]);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  // A sync that brings a row, as post-processing only runs for one.
  const sync = async (hash: string) => (await insertTransactions(db, [row(`BEA, Betaalpas   SHELL,PAS1   NR:X, 12.09.26/14:31`, -100, hash, acc)])).inserted;
  const offline = (async () => { throw new Error('offline'); }) as any;
  expect((await postProcessNew(db, await sync('n1'), { fetchImpl: offline })).listsChecked).toBe(0);
  expect((await listItems(db, list)).map((i: any) => i.checked)).toEqual([0, 0]);
  await setTaskConfig(db, 'itemKinds', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const answer = [{ name_norm: 'doritos nacho', product_canonical: 'tortilla chips', subcategory: 'Snacks & zoet', confidence: 0.9 }];
  const fetchImpl = (async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(answer) } }] }) })) as any;
  expect((await postProcessNew(db, await sync('n2'), { fetchImpl })).listsChecked).toBe(2);
});

// Deep review C1: rows an earlier run left open are retried by the next run, with no new ids at all.
test('C1: an open row is finished by a later run that brings no new ids', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  const { transactions } = require('@/data/schema');
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, [row('BEA, Betaalpas   ALBERT HEIJN 1633,PAS1   NR:X, 12.09.26/14:31', -6742, 'o1', acc)]);
  await postProcessNew(db, [], { fetchImpl: (async () => { throw new Error('offline'); }) as any });
  const [t] = await db.select().from(transactions);
  expect(t.categoryId).not.toBeNull();
});

// Deep review P2: a five-year import's id list is read and written in chunks, never one oversize IN list.
test('P2: 40 000 ids do not blow the variable limit', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db); await seedTestRules(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   ALBERT HEIJN 1633,PAS1   NR:X, 12.09.26/14:31', -6742, 'p1', acc)]);
  const ids = [...inserted, ...Array.from({ length: 40000 }, (_, i) => 1_000_000 + i)];
  await expect(postProcessNew(db, ids, { fetchImpl: (async () => { throw new Error('offline'); }) as any })).resolves.toMatchObject({ ruled: 1 });
});
