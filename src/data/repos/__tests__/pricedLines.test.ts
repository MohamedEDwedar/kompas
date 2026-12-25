import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertReceipt } from '@/data/repos/receipts';
import { receiptItems } from '@/data/schema';
import { getBasket } from '@/data/repos/analytics';
import { chainOf, listPricedLines, paidLines, storeLabel, upsertProduct, type PaidLine } from '../products';
import { subcategories } from '@/data/schema';
import { eq } from 'drizzle-orm';

// Phase 9 Task 3: receipt lines with a product become priced lines; the store is the chain (Lidl, AH, Jumbo) or,
// for a photographed receipt, its merchant.
async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
  const banana = await upsertProduct(db, 'Bananen', sub.id, 'kg');
  const milk = await upsertProduct(db, 'Halfvolle melk', sub.id, 'l');
  const receipt = async (source: 'lidl' | 'ah' | 'jumbo' | 'photo', merchant: string, day: string, lines: [number, number, number][]) => {
    const { itemIds } = await insertReceipt(db, { source, externalId: `${source}-${day}-${merchant}`, merchant, store: null, purchasedAt: day, totalCents: 1, imagePath: null, rawJson: null }, lines.map(([, cents]) => ({ name: 'x', qty: 1, unitPriceCents: null, lineTotalCents: cents, discountCents: 0 })));
    for (const [i, [productId, , q]] of lines.entries()) await db.update(receiptItems).set({ productId, quantityNorm: q, unitNorm: productId === banana ? 'kg' : 'l' }).where(eq(receiptItems.id, itemIds[i]));
  };
  return { db, banana, milk, receipt };
}

test('listPricedLines: product lines since a date, the chain as the store', async () => {
  const { db, banana, milk, receipt } = await setup();
  await receipt('lidl', 'Lidl', '2026-09-01', [[banana, 199, 1], [milk, 109, 1]]);
  await receipt('photo', 'Albert Heijn', '2026-09-02T10:00:00', [[banana, 470, 2]]);
  await receipt('jumbo', 'Jumbo', '2025-01-01', [[banana, 150, 1]]);
  const lines = await listPricedLines(db, '2025-09-13');
  expect(lines.map((l) => [l.store, l.productId, l.date, l.lineTotalCents, l.quantityNorm, l.unitNorm])).toEqual([
    ['lidl', banana, '2026-09-01', 199, 1, 'kg'], ['lidl', milk, '2026-09-01', 109, 1, 'l'], ['ah', banana, '2026-09-02', 470, 2, 'kg'],
  ]);
  expect([storeLabel('lidl'), storeLabel('ah'), storeLabel('jumbo'), storeLabel('Plus Veghel')]).toEqual(['Lidl', 'Albert Heijn', 'Jumbo', 'Plus Veghel']);
});

// Clarity C11: the receipts as a price source.
test('paidLines: what was paid for a product, or for a printed name, between two days: the newest line first, with its chain', async () => {
  const { db, banana, milk, receipt } = await setup();
  await receipt('lidl', 'Lidl', '2026-09-01', [[banana, 199, 1], [milk, 109, 1]]);
  await receipt('photo', 'Albert Heijn', '2026-09-02T10:00:00', [[banana, 470, 2]]);
  await receipt('photo', 'Bakkerij Jansen', '2026-08-31', [[banana, 90, 1], [banana, -50, 1], [banana, 95, 1]]);
  const from = (day: string) => ({ from: day, to: '2026-09-02' });
  const shown = (lines: PaidLine[]) => lines.map((l) => [l.chain, l.name, l.at, l.qty, l.lineTotalCents, l.quantityNorm, l.unitNorm]);
  expect(shown(await paidLines(db, { product: 'Bananen' }, from('2026-08-31')))).toEqual([
    ['ah', 'x', '2026-09-02T10:00:00', 1, 470, 2, 'kg'], ['lidl', 'x', '2026-09-01', 1, 199, 1, 'kg'],
    ['Bakkerij Jansen', 'x', '2026-08-31', 1, 95, 1, 'kg'], ['Bakkerij Jansen', 'x', '2026-08-31', 1, 90, 1, 'kg'], // a refund is no price
  ]);
  expect((await paidLines(db, { product: 'Bananen' }, from('2026-09-01'))).map((l) => l.chain)).toEqual(['ah', 'lidl']); // the last day counts, at any hour
  expect((await paidLines(db, { product: 'Bananen' }, { from: '2026-08-31', to: '2026-09-01' })).map((l) => l.chain)).toEqual(['lidl', 'Bakkerij Jansen', 'Bakkerij Jansen']);
  expect(await paidLines(db, { product: 'Kaas' }, from('2026-08-31'))).toEqual([]);
  expect((await paidLines(db, { nameNorm: 'x' }, from('2026-09-01'))).map((l) => l.lineTotalCents)).toEqual([470, 109, 199]);
  expect(await paidLines(db, { nameNorm: '' }, from('2026-08-31'))).toEqual([]);
});

test('getBasket: the stores with enough coverage, labelled, coverage in whole percent', async () => {
  const { db, banana, milk, receipt } = await setup();
  await receipt('lidl', 'Lidl', '2026-09-01', [[banana, 199, 1], [milk, 109, 1]]);
  await receipt('ah', 'Albert Heijn', '2026-09-02', [[banana, 235, 1], [milk, 119, 1]]);
  await receipt('jumbo', 'Jumbo', '2026-09-03', [[banana, 219, 1]]);
  expect(await getBasket(db, new Date('2026-09-13T12:00:00Z'), false)).toEqual({ staples: 2, rows: [{ store: 'Lidl', coverage: 100, cents: 308 }, { store: 'Albert Heijn', coverage: 100, cents: 354 }] });
  expect((await getBasket(db, new Date('2026-09-13T12:00:00Z'), true)).staples).toBe(30); // the demo's own basket
});

test('a photographed receipt naming a chain belongs to that chain; a store receipt to its source', () => {
  expect(chainOf('photo', 'LIDL VEGHEL')).toBe('lidl');
  expect(chainOf('ah', 'whatever')).toBe('ah');
  expect(chainOf('photo', 'Bakkerij Jansen')).toBe('Bakkerij Jansen');
  expect(storeLabel('ah')).toBe('Albert Heijn');
});

// A store switched off in config keeps its chain and label: its stored receipts still belong to it.
test('chainOf and storeLabel still know a store disabled in config', () => {
  jest.isolateModules(() => {
    jest.doMock('../../../../config/receipts.json', () => ({ sources: [{ id: 'photo' }, { id: 'lidl', enabled: false }, { id: 'ah' }, { id: 'jumbo' }, { id: 'mail' }] }));
    const p = require('../products');
    expect(p.chainOf('lidl', 'whatever')).toBe('lidl');
    expect(p.chainOf('photo', 'LIDL VEGHEL')).toBe('lidl');
    expect(p.storeLabel('lidl')).toBe('Lidl');
  });
});
