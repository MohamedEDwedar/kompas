import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { upsertAccount } from '@/data/repos/import';
import { insertReceipt, setReceiptStore } from '@/data/repos/receipts';
import { addPurchase } from '@/data/repos/liabilities';
import { storeVariants } from '@/data/schema';
import { variantsOfStore } from '@/data/repos/stores';
import { storePurchase } from '@/integrations/mail/sync';
import { liabilitySources } from '@/integrations/liabilities/registry';
import type { Extraction } from '@/integrations/mail/extract';
import type { ReceiptSource } from '@/integrations/receipts/source';
import { syncOneSource } from '@/services/sync/syncReceipts';

// Winkels Task 2 (stores spec §2.1): every source records the spelling it saw, keyed like a bank row
// ('name:' + normaliseName), so the store page can show every name and where it came from.
const NOW = new Date('2026-09-20T10:00:00Z');

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'enablebanking', currency: 'EUR' });
  return db;
}
const all = async (db: Awaited<ReturnType<typeof setup>>) =>
  (await db.select().from(storeVariants)).map((v) => [v.aliasKey, v.rawName, v.source, v.firstSeen, v.seenCount]);

test('a Lidl app receipt records one app variant', async () => {
  const db = await setup();
  const lidl = {
    id: 'lidl', displayName: 'Lidl Plus', auth: 'webview_oauth', merchantAliases: [],
    listReceipts: async () => [{ externalId: 'L1', purchasedAt: '2026-09-18' }],
    getReceipt: async () => ({ merchant: 'Lidl', store: 'Veghel', purchased_at: '2026-09-18T17:02:00', total_cents: 2345, items: [] }),
  } as unknown as ReceiptSource;
  await syncOneSource(db, lidl, new Date('2026-09-01'));
  expect(await all(db)).toEqual([['name:LIDL', 'Lidl', 'app', '2026-09-18', 1]]);
});

test('a photo receipt records one photo variant, also when the owner names the store afterwards', async () => {
  const db = await setup();
  await insertReceipt(db, { source: 'photo', merchant: 'BAKKERIJ VAN DIJK', store: null, purchasedAt: '2026-09-17', totalCents: 420, imagePath: null, rawJson: '{}', status: 'parsed' }, []);
  expect(await all(db)).toEqual([['name:BAKKERIJ VAN DIJK', 'BAKKERIJ VAN DIJK', 'photo', '2026-09-17', 1]]);
  const { id } = await insertReceipt(db, { source: 'photo', merchant: '', store: null, purchasedAt: '2026-09-18', totalCents: 0, imagePath: null, rawJson: null, status: 'needs_review' }, []);
  expect(await all(db)).toHaveLength(1); // an unnamed receipt has no spelling yet
  await setReceiptStore(db, id, { merchant: 'Kruidvat', store: 'Uden' });
  expect((await variantsOfStore(db, 'name:KRUIDVAT')).map((v) => [v.rawName, v.source, v.firstSeen])).toEqual([['Kruidvat', 'photo', '2026-09-18']]);
});

const order = (o: Partial<Extraction> = {}): Extraction => ({
  kind: 'purchase', merchant: 'bol.com', order_id: 'B1', purchased_at: '2026-09-15', total_cents: 2999, currency: 'EUR', payment_method: 'ideal', items: [],
  bnpl: null, subscription: null, refund_of_order_id: null, confidence: 0.9, ...o,
});

test('a mail purchase records one mail variant; the same order read twice counts once', async () => {
  const db = await setup();
  await storePurchase(db, order(), { messageRef: 'gmail_api:1:a', receivedAt: '2026-09-15T08:00:00Z' }, NOW);
  await storePurchase(db, order(), { messageRef: 'gmail_api:1:a', receivedAt: '2026-09-15T08:00:00Z' }, NOW);
  expect(await all(db)).toEqual([['name:BOL.COM', 'bol.com', 'mail', '2026-09-15', 1]]);
});

test('a Klarna purchase records a bnpl variant next to the mail one; a hand-added one too', async () => {
  const db = await setup();
  const e = order({ merchant: 'Zalando', order_id: 'Z1', payment_method: 'klarna', bnpl: { plan: 'pay_later_30', instalments: [] } });
  const id = await storePurchase(db, e, { messageRef: 'gmail_api:1:z', receivedAt: '2026-09-15T08:00:00Z' }, NOW);
  await liabilitySources.forPaymentMethod('klarna')!.onMailPurchase(db, id, e, NOW);
  expect((await variantsOfStore(db, 'name:ZALANDO')).map((v) => [v.rawName, v.source]).sort()).toEqual([['Zalando', 'bnpl'], ['Zalando', 'mail']]);
  await addPurchase(db, { provider: 'klarna', merchant: 'Wehkamp', amountCents: 5000, plan: 'pay_later_30', categoryId: null, firstDue: '2026-10-19', date: '2026-09-19' });
  expect((await variantsOfStore(db, 'name:WEHKAMP')).map((v) => [v.rawName, v.source, v.firstSeen])).toEqual([['Wehkamp', 'bnpl', '2026-09-19']]);
});
