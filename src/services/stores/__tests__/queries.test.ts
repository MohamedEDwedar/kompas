import { products, receiptItems, subcategories } from '@/data/schema';
import { insertPurchase } from '@/data/repos/purchases';
import { recordVariant, setAlias } from '@/data/repos/stores';
import { setSetting } from '@/data/repos/settings';
import { liabilitySources } from '@/integrations/liabilities/registry';
import type { Extraction } from '@/integrations/mail/extract';
import { CYCLE, NOW, TODAY, storeDb } from '@/test-utils/storeFixture';
import { storePurchases } from '../purchases';
import { listStores, storeDetail } from '../queries';
import { mergeStores } from '../manual';

// Winkels Task 4 (stores spec §2.2–§2.4): the list and the detail, computed from the existing tables.
const O = (sort: 'spend' | 'recent' | 'az', query = '') => ({ cycle: CYCLE, sort, query, today: TODAY });

async function shops() {
  const s = await storeDb();
  const { bank, rule } = s;
  await rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  await rule('name:ZIGGO', 'Ziggo', 'internet-tv');
  await rule('name:ETOS', 'Étos', 'verzorging');
  await bank('name:ALBERT HEIJN', '2026-09-12', -6742);
  await bank('name:ALBERT HEIJN', '2026-08-02', -3000); // last cycle
  await bank('name:ZIGGO', '2026-09-01', -5200);
  await bank('name:ETOS', '2026-09-19', -899);
  return s;
}

test('listStores leaves out keys that are not stores', async () => {
  const s = await shops();
  const { bank, rule } = s;
  await bank('atm', '2026-09-10', -5000);
  await rule('name:WERKGEVER BV', 'Werkgever', 'inkomen');
  await bank('name:WERKGEVER BV', '2026-09-24', 250000);
  await rule('iban:NL00RABO0000000001', 'Woningstichting', 'wonen');
  await bank('iban:NL00RABO0000000001', '2026-09-01', -95000);
  await bank('name:TIKKIE', '2026-09-05', -1250);
  await bank('iban:NL99BANK0000009876', '2026-09-06', -2500, { displayName: 'J. Jansen' }); // a person
  await rule('name:SPAARREKENING', 'Spaarrekening', 'sparen');
  await bank('name:SPAARREKENING', '2026-09-06', -10000);
  // Jev's payee-type answer (Task 5) can exclude an ambiguous key.
  await bank('name:VERENIGING X', '2026-09-07', -1500);
  await setSetting(s.db, 'store.excluded.name:VERENIGING X', true);
  expect((await listStores(s.db, O('az'))).map((r) => r.key)).toEqual(['name:ALBERT HEIJN', 'name:ETOS', 'name:ZIGGO']);
});

test('sort: spend by the all-time total, this cycle breaks the tie, recent by last date, A–Z by name with the locale compare', async () => {
  const { db } = await shops();
  expect((await listStores(db, O('spend'))).map((r) => r.name)).toEqual(['Albert Heijn', 'Ziggo', 'Étos']);
  expect((await listStores(db, O('recent'))).map((r) => r.name)).toEqual(['Étos', 'Albert Heijn', 'Ziggo']);
  expect((await listStores(db, O('az'))).map((r) => r.name)).toEqual(['Albert Heijn', 'Étos', 'Ziggo']);
  const [ah] = await listStores(db, O('spend'));
  expect(ah).toEqual({ key: 'name:ALBERT HEIJN', name: 'Albert Heijn', categoryKey: 'boodschappen', cycleCents: 6742, yearCents: 9742, allCents: 9742, allCount: 2, count: 2, lastDate: '2026-09-12', sources: ['bank'] });
});

test('query matches the name and any variant spelling, ignoring case and accents', async () => {
  const { db } = await shops();
  await recordVariant(db, 'name:AH TO GO', 'AH to go', 'app', '2026-09-01');
  await setAlias(db, 'name:AH TO GO', 'name:ALBERT HEIJN', 'link', null, NOW);
  expect((await listStores(db, O('az', 'etos'))).map((r) => r.name)).toEqual(['Étos']);
  expect((await listStores(db, O('az', 'to go'))).map((r) => r.name)).toEqual(['Albert Heijn']);
  expect(await listStores(db, O('az', 'nothing like it'))).toEqual([]);
});

test('a card key and an iban: key joined by a link are one row, counted once', async () => {
  const { db, bank } = await shops();
  await bank('iban:NL00RABO0123456789', '2026-09-14', -24900, { displayName: 'Albert Heijn B.V.', counterpartyName: 'Albert Heijn B.V.' });
  await setAlias(db, 'iban:NL00RABO0123456789', 'name:ALBERT HEIJN', 'link', null, NOW);
  const rows = await listStores(db, O('spend'));
  expect(rows.filter((r) => r.name === 'Albert Heijn')).toHaveLength(1);
  expect(rows[0]).toMatchObject({ key: 'name:ALBERT HEIJN', cycleCents: 6742 + 24900, count: 3 });
});

test('storeDetail totals equal the sum of its purchases; the average is the year over its charged purchases', async () => {
  const { db, bank, receipt } = await shops();
  await bank('name:ALBERT HEIJN', '2026-09-15', 1000); // a refund
  await receipt('Albert Heijn', '2026-09-19', 2500, { source: 'ah', lines: 3 }); // pending
  await bank('name:ALBERT HEIJN', '2025-06-01', -7777); // older than 12 months
  const d = (await storeDetail(db, 'name:ALBERT HEIJN', { cycle: CYCLE, today: TODAY }))!;
  const sum = (from: string, to: string) => d.purchases.filter((p) => p.date >= from && p.date <= to).reduce((a, p) => a + p.cents, 0);
  expect(d.cycleCents).toBe(sum(CYCLE.start, CYCLE.end));
  expect(d.cycleCents).toBe(6742 - 1000 + 2500);
  expect(d.yearCents).toBe(sum('2025-10-01', TODAY));
  expect(d.yearCents).toBe(6742 - 1000 + 2500 + 3000);
  expect(d.avgCents).toBe(Math.round(d.yearCents / 2)); // two charged purchases in 12 months
  expect(d.months).toHaveLength(12);
  expect(d.months[0].month).toBe('2025-10');
  expect(d.months[11]).toEqual({ month: '2026-09', cents: 6742 - 1000 + 2500 });
  expect(d.months.reduce((a, m) => a + m.cents, 0)).toBe(d.yearCents);
  expect(d).toMatchObject({ key: 'name:ALBERT HEIJN', name: 'Albert Heijn', nameSource: 'llm', categoryKey: 'boodschappen', aliases: [] });
  expect(await storePurchases(db, 'name:ALBERT HEIJN', { from: '2000-01-01', to: '2100-01-01' })).toHaveLength(d.purchases.length);
});

test('storeDetail: top items from receipt and mail lines; the owner\'s name is manual; an unknown key is null', async () => {
  const { db, bank, receipt, rule } = await shops();
  const tx = await bank('name:ALBERT HEIJN', '2026-09-16', -300);
  const rid = await receipt('Albert Heijn', '2026-09-16', 300, { source: 'ah', lines: 2, tx });
  void rid;
  await rule('name:ALBERT HEIJN', 'Mijn AH', 'boodschappen', 'manual');
  const d = (await storeDetail(db, 'name:ALBERT HEIJN', { cycle: CYCLE, today: TODAY }))!;
  expect(d.nameSource).toBe('manual');
  expect(d.name).toBe('Mijn AH');
  expect(d.topItems).toMatchObject([{ name: 'item 0', count: 1, cents: 100, nameEn: null }, { name: 'item 1', count: 1, cents: 100 }]);
  expect(await storeDetail(db, 'name:NEVER SEEN', { cycle: CYCLE, today: TODAY })).toBeNull();
});

test('storeDetail: top items carry their product names for the language', async () => {
  const { db, bank, receipt } = await shops();
  const tx = await bank('name:ALBERT HEIJN', '2026-09-16', -300);
  await receipt('Albert Heijn', '2026-09-16', 300, { source: 'ah', lines: 1, tx });
  const [sub] = await db.select().from(subcategories).limit(1);
  const [p] = await db.insert(products).values({ subcategoryId: sub.id, canonicalName: 'vijg', nameEn: 'Fresh figs', nameAr: 'تين طازج', unit: 'pc', createdAt: 't' }).returning({ id: products.id });
  await db.update(receiptItems).set({ productId: p.id });
  const d = (await storeDetail(db, 'name:ALBERT HEIJN', { cycle: CYCLE, today: TODAY }))!;
  expect(d.topItems[0]).toMatchObject({ canonicalName: 'vijg', nameEn: 'Fresh figs', nameAr: 'تين طازج' });
});

test('pay-later open shows the liability remainder and the next due date', async () => {
  const { db } = await storeDb();
  const e: Extraction = { kind: 'purchase', merchant: 'Zalando', order_id: 'Z1', purchased_at: '2026-09-05', total_cents: 10300, currency: 'EUR', payment_method: 'klarna', items: [],
    bnpl: { plan: 'pay_in_3', instalments: [{ due: '2026-09-05', amount_cents: 3434 }, { due: '2026-10-05', amount_cents: 3433 }, { due: '2026-11-04', amount_cents: 3433 }] }, subscription: null, refund_of_order_id: null, confidence: 0.9 };
  const pid = await insertPurchase(db, { source: 'mail', merchant: 'Zalando', merchantKey: 'name:ZALANDO', orderId: 'Z1', purchasedAt: '2026-09-05', totalCents: 10300, paymentMethod: 'klarna', categoryId: null, messageRef: 'gmail_api:1:z', rawJson: null, dedupeHash: 'mail:z1', items: [] }, NOW);
  await liabilitySources.forPaymentMethod('klarna')!.onMailPurchase(db, pid, e, NOW);
  const d = (await storeDetail(db, 'name:ZALANDO', { cycle: CYCLE, today: TODAY }))!;
  expect(d.open).toEqual([{ label: 'Klarna', cents: 3433 + 3433, dueDate: '2026-10-05' }]);
  expect(d.cycleCents).toBe(10300);
});

// Shops repair Task 8: a shop last visited months ago shows what was spent there, not this period's €0.
test('a store row carries the all-time total and count beside this period', async () => {
  const s = await storeDb();
  await s.rule('name:LIDL', 'Lidl', 'boodschappen');
  await s.bank('name:LIDL', '2020-06-01', -1234);
  const [row] = await listStores(s.db, O('spend'));
  expect([row.allCents, row.allCount, row.cycleCents, row.lastDate]).toEqual([1234, 1, 0, '2020-06-01']);
});

// Shops repair Task 9: a shop page filters by any period.
test('a store detail over a period counts only that period', async () => {
  const s = await storeDb();
  await s.rule('name:LIDL', 'Lidl', 'boodschappen');
  await s.bank('name:LIDL', '2026-06-01', -1234);
  await s.bank('name:LIDL', '2026-09-30', -500);
  const d = await storeDetail(s.db, 'name:LIDL', { cycle: { start: '2026-09-24', end: '2026-10-23' }, today: '2026-10-03', period: { from: '2026-06-01', to: '2026-06-30' } });
  expect([d!.periodCents, d!.purchases.map((p) => p.date)]).toEqual([1234, ['2026-06-01']]);
});

test('Often bought follows the period', async () => {
  const s = await storeDb();
  await s.rule('name:LIDL', 'Lidl', 'boodschappen');
  await s.receipt('Lidl', '2026-06-10', 300, { source: 'lidl', lines: 3 });
  await s.receipt('Lidl', '2026-09-10', 200, { source: 'lidl', lines: 1 });
  const o = { cycle: { start: '2026-09-24', end: '2026-10-23' }, today: '2026-10-03' };
  const june = await storeDetail(s.db, 'name:LIDL', { ...o, period: { from: '2026-06-01', to: '2026-06-30' } });
  expect(june!.topItems.map((i) => [i.name, i.count])).toEqual([['item 0', 1], ['item 1', 1], ['item 2', 1]]);
  const all = await storeDetail(s.db, 'name:LIDL', o);
  expect(all!.topItems.find((i) => i.name === 'item 0')!.count).toBe(2);
});

// Shops repair Task 12: single counting and the merged store's category.
test('a purchase seen as a receipt and as its bank row counts once', async () => {
  const { db, bank, rule, receipt } = await storeDb();
  await rule('name:LIDL', 'Lidl', 'boodschappen');
  const tx = await bank('name:LIDL', '2026-09-12', -674);
  await receipt('Lidl', '2026-09-12', 674, { source: 'lidl', tx });
  const rows = (await listStores(db, O('spend'))).filter((r) => r.name === 'Lidl');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ allCount: 1, allCents: 674 });
});

test('a merged store keeps the category of the store it was merged into', async () => {
  const { db, bank, rule } = await storeDb();
  await rule('name:LIDL', 'Lidl', 'boodschappen');
  await rule('name:LIDL VEGHEL', 'Lidl Veghel', 'verzorging');
  await bank('name:LIDL', '2026-09-12', -674);
  await bank('name:LIDL VEGHEL', '2026-09-13', -500);
  expect(await mergeStores(db, 'name:LIDL VEGHEL', 'name:LIDL', NOW)).toBe(true);
  expect((await storeDetail(db, 'name:LIDL', { cycle: CYCLE, today: TODAY }))!.categoryKey).toBe('boodschappen');
});
