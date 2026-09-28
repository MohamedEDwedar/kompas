import { insertPurchase } from '@/data/repos/purchases';
import { recordVariant, setAlias } from '@/data/repos/stores';
import { setSetting } from '@/data/repos/settings';
import { liabilitySources } from '@/integrations/liabilities/registry';
import type { Extraction } from '@/integrations/mail/extract';
import { CYCLE, NOW, TODAY, storeDb } from '@/test-utils/storeFixture';
import { storePurchases } from '../purchases';
import { listStores, storeDetail } from '../queries';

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

test('sort: spend by this cycle, recent by last date, A–Z by name with the locale compare', async () => {
  const { db } = await shops();
  expect((await listStores(db, O('spend'))).map((r) => r.name)).toEqual(['Albert Heijn', 'Ziggo', 'Étos']);
  expect((await listStores(db, O('recent'))).map((r) => r.name)).toEqual(['Étos', 'Albert Heijn', 'Ziggo']);
  expect((await listStores(db, O('az'))).map((r) => r.name)).toEqual(['Albert Heijn', 'Étos', 'Ziggo']);
  const [ah] = await listStores(db, O('spend'));
  expect(ah).toEqual({ key: 'name:ALBERT HEIJN', name: 'Albert Heijn', categoryKey: 'boodschappen', cycleCents: 6742, yearCents: 9742, count: 2, lastDate: '2026-09-12', sources: ['bank'] });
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
  expect(d.topItems).toEqual([{ name: 'item 0', count: 1, cents: 100 }, { name: 'item 1', count: 1, cents: 100 }]);
  expect(await storeDetail(db, 'name:NEVER SEEN', { cycle: CYCLE, today: TODAY })).toBeNull();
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
