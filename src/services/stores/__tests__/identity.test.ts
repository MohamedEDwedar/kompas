import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { insertPurchase } from '@/data/repos/purchases';
import { insertReceipt } from '@/data/repos/receipts';
import { aliasesOf, resolveStore, resolveStores, setAlias } from '@/data/repos/stores';
import { merchantAliases, transactions } from '@/data/schema';
import { rematchPurchases } from '@/integrations/mail/match';
import { rematchReceipts } from '@/services/sync/steps/rematchReceipts';
import { isExcludedKey, linkAlias } from '../identity';

// Winkels Task 3 (stores spec §2.1–§2.2): which keys are stores, and the aliases a link between a receipt or
// purchase and its bank row writes.
const NOW = new Date('2026-09-20T10:00:00Z');
const cat = (key: string, kind: string) => ({ key, kind });
const SHOP = cat('boodschappen', 'variable');

describe('isExcludedKey', () => {
  test('a cash withdrawal is not a store', () => expect(isExcludedKey('atm', null, false)).toBe(true));
  test('an own transfer is not a store', () => expect(isExcludedKey('transfer:own', cat('overboeking', 'transfer'), false)).toBe(true));
  test.each(['income', 'savings', 'transfer', 'ignore'])('a key in a category of kind %s is not a store', (kind) => {
    expect(isExcludedKey('name:WERKGEVER BV', cat('x', kind), true)).toBe(true);
  });
  test.each(['wonen', 'belastingen', 'lening'])('a key in %s is not a store', (key) => {
    expect(isExcludedKey('iban:NL00RABO0123456789', cat(key, 'fixed'), true)).toBe(true);
  });
  test('a Tikkie or a payment request is not a store', () => {
    expect(isExcludedKey('name:TIKKIE', cat('overboeking', 'transfer'), false)).toBe(true);
    expect(isExcludedKey('name:TIKKIE ID 0001234', cat('overig', 'variable'), false)).toBe(true);
    expect(isExcludedKey('name:BETAALVERZOEK J JANSEN', cat('overig', 'variable'), false)).toBe(true);
  });
  test('a person\'s IBAN (no card payment, receipt or purchase, filed under Overig) is not a store', () => {
    expect(isExcludedKey('iban:NL99BANK0000009876', cat('overig', 'variable'), false)).toBe(true);
    expect(isExcludedKey('iban:NL99BANK0000009876', null, false)).toBe(true); // uncategorised shows as Overig
    expect(isExcludedKey('iban:NL99BANK0000009876', cat('overig', 'variable'), true)).toBe(false); // it sold something
    expect(isExcludedKey('iban:NL99BANK0000009876', cat('energie', 'fixed'), false)).toBe(false); // a utility
  });
  test('a shop name: key is a store, filed or not', () => {
    expect(isExcludedKey('name:ALBERT HEIJN', SHOP, true)).toBe(false);
    expect(isExcludedKey('name:BAKKERIJ VAN DIJK', null, false)).toBe(false);
    expect(isExcludedKey('name:ACTION', cat('overig', 'variable'), false)).toBe(false);
  });
});

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'enablebanking', currency: 'EUR' });
  const bank = async (o: Partial<typeof transactions.$inferInsert>) => (await insertTransactions(db, [{
    accountId, bookingDate: '2026-09-12', amountCents: -6742, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:X', source: 'enablebanking',
    dedupeHash: `eb:${Math.random()}`, needsReview: 0, createdAt: 't', ...o,
  }])).inserted[0];
  return { db, bank };
}

test('linking a receipt (Albert Heijn) to its bank row (AH TO GO) writes one link alias', async () => {
  const { db, bank } = await setup();
  await bank({ merchantKey: 'name:AH TO GO', displayName: 'Ah To Go' });
  await insertReceipt(db, { source: 'ah', merchant: 'Albert Heijn', store: null, purchasedAt: '2026-09-12', totalCents: 6742, imagePath: null, rawJson: null, status: 'parsed' }, []);
  expect(await rematchReceipts(db, NOW)).toEqual({ linked: 1 });
  expect(await db.select({ a: merchantAliases.aliasKey, m: merchantAliases.merchantKey, s: merchantAliases.source }).from(merchantAliases)).toEqual([{ a: 'name:ALBERT HEIJN', m: 'name:AH TO GO', s: 'link' }]);
});

test('linkAlias writes nothing for equal keys, and follows the bank key to its store', async () => {
  const { db } = await setup();
  await linkAlias(db, 'name:LIDL', 'name:LIDL', NOW);
  expect(await db.select().from(merchantAliases)).toEqual([]);
  await setAlias(db, 'name:LIDL 1234', 'name:LIDL', 'manual', null, NOW);
  await linkAlias(db, 'name:LIDL PLUS', 'name:LIDL 1234', NOW);
  expect(await resolveStore(db, 'name:LIDL PLUS')).toBe('name:LIDL');
  await linkAlias(db, 'name:LIDL', 'name:LIDL 1234', NOW); // already its store
  expect(await resolveStore(db, 'name:LIDL')).toBe('name:LIDL');
});

test('linking when a manual alias exists changes nothing', async () => {
  const { db, bank } = await setup();
  await setAlias(db, 'name:ALBERT HEIJN', 'name:JUMBO', 'manual', null, NOW); // the owner's own (odd) choice
  await bank({ merchantKey: 'name:AH TO GO', displayName: 'Ah To Go' });
  await insertReceipt(db, { source: 'ah', merchant: 'Albert Heijn', store: null, purchasedAt: '2026-09-12', totalCents: 6742, imagePath: null, rawJson: null, status: 'parsed' }, []);
  await rematchReceipts(db, NOW);
  expect(await db.select({ a: merchantAliases.aliasKey, m: merchantAliases.merchantKey, s: merchantAliases.source }).from(merchantAliases)).toEqual([{ a: 'name:ALBERT HEIJN', m: 'name:JUMBO', s: 'manual' }]);
});

test('a receipt linked on amount alone (no name agrees) writes no alias', async () => {
  const { db, bank } = await setup();
  await bank({ merchantKey: 'iban:NL99BANK0000009876', displayName: 'J. Jansen' });
  await insertReceipt(db, { source: 'photo', merchant: 'Bakkerij Van Dijk', store: null, purchasedAt: '2026-09-12', totalCents: 6742, imagePath: null, rawJson: null, status: 'parsed' }, []);
  expect(await rematchReceipts(db, NOW)).toEqual({ linked: 1 });
  expect(await db.select().from(merchantAliases)).toEqual([]);
});

// Review Focus 2: the same shop paid by card (name:) and by direct debit or transfer (iban:) is one store once a
// link joins them.
test('a card key and an iban: key of the same shop are joined by a link, and resolve to one store', async () => {
  const { db, bank } = await setup();
  await bank({ merchantKey: 'name:COOLBLUE', displayName: 'Coolblue', bookingDate: '2026-09-02', amountCents: -1999, descriptionRaw: 'BEA, Betaalpas   COOLBLUE,PAS1' });
  const ideal = await bank({ merchantKey: 'iban:NL00RABO0123456789', displayName: 'Coolblue B.V.', counterpartyName: 'Coolblue B.V.', counterpartyIban: 'NL00RABO0123456789', bookingDate: '2026-09-12', amountCents: -24900, descriptionRaw: 'iDEAL Coolblue order 88' });
  await insertPurchase(db, { source: 'mail', merchant: 'Coolblue', merchantKey: 'name:COOLBLUE', orderId: '88', purchasedAt: '2026-09-11', totalCents: 24900, paymentMethod: 'ideal', categoryId: null, messageRef: 'gmail_api:1:c', rawJson: null, dedupeHash: 'mail:c88', items: [] }, NOW);
  expect(await rematchPurchases(db, [ideal])).toEqual({ matched: 1, upgraded: 0 });
  const m = await resolveStores(db, ['name:COOLBLUE', 'iban:NL00RABO0123456789']);
  expect(new Set(m.values()).size).toBe(1);
  expect(await aliasesOf(db, 'iban:NL00RABO0123456789')).toEqual([{ aliasKey: 'name:COOLBLUE', source: 'link', confidence: null }]);
});

// Review Focus 1's identity side: a shop paid through Mollie takes the shop's key on its bank row; the shop is
// never aliased to the intermediary.
test('a purchase matched to a Mollie row writes no alias to Mollie', async () => {
  const { db, bank } = await setup();
  const mollie = await bank({ merchantKey: 'name:MOLLIE PAYMENTS B.V.', displayName: 'Mollie Payments B.V.', counterpartyName: 'Mollie Payments B.V.', descriptionRaw: 'MOLLIE 1027443188 bol.com', amountCents: -10300 });
  await insertPurchase(db, { source: 'mail', merchant: 'bol.com', merchantKey: 'name:BOL.COM', orderId: '1027443188', purchasedAt: '2026-09-11', totalCents: 10300, paymentMethod: 'ideal', categoryId: null, messageRef: 'gmail_api:1:m', rawJson: null, dedupeHash: 'mail:b1', items: [] }, NOW);
  expect(await rematchPurchases(db, [mollie])).toEqual({ matched: 1, upgraded: 1 });
  expect(await db.select().from(merchantAliases)).toEqual([]);
  await linkAlias(db, 'name:BOL.COM', 'name:MOLLIE PAYMENTS B.V.', NOW); // even when asked directly
  expect(await db.select().from(merchantAliases)).toEqual([]);
});
