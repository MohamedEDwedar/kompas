import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { categories } from '@/data/schema';
import { upsertAccount, insertTransactions } from '../import';
import { insertReceipt, linkReceipt } from '../receipts';
import { setSetting } from '../settings';
import { subcategoryByName, upsertProduct } from '../products';
import { cycleFor } from '@/engine/cycle';
import { spendTree } from '@/engine/itemAnalytics';
import { products, receiptItems } from '../../schema';
import { getComparison, getGroceries, getGroceriesTree, getMovers, getProduct, getProducts, getSubcategoryExtras, getWithoutReceipt, loadAnalyticsInput } from '../analytics';

const cycle = cycleFor(24, new Date('2026-10-10T12:00:00+02:00')); // 24 Sep – 23 Oct

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const cat = async (k: string) => (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, k)))[0].id;
  const [groceries, eatingOut] = [await cat('boodschappen'), await cat('uiteten')];
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const tx = (h: string, d: string, cents: number, categoryId: number) => ({ accountId: acc, bookingDate: d, amountCents: cents, currency: 'EUR', descriptionRaw: h, merchantKey: `name:${h}`, categoryId, source: 'camt' as const, dedupeHash: h, needsReview: 0, createdAt: 't' });
  const { inserted: [ah, lidl, , , ahPrev] } = await insertTransactions(db, [
    tx('AH', '2026-09-26', -1000, groceries), tx('LIDL', '2026-10-03', -800, groceries), tx('JUMBO', '2026-10-05', -500, groceries), tx('REST', '2026-10-06', -2450, eatingOut), tx('AH2', '2026-09-05', -700, groceries),
  ]);
  const sub = async (n: string) => (await subcategoryByName(db, 'boodschappen', n))!;
  const [fruit, snacks, zuivel] = [await sub('Fruit'), await sub('Snacks & zoet'), await sub('Zuivel & eieren')];
  const product = { banaan: await upsertProduct(db, 'banaan', fruit, 'kg'), chips: await upsertProduct(db, 'paprika chips', snacks, 'pc'), melk: await upsertProduct(db, 'halfvolle melk', zuivel, 'l') };
  const receipt = async (merchant: string, date: string, txId: number, lines: [keyof typeof product, number, number, number | null, string | null][]) => {
    const total = lines.reduce((a, l) => a + l[1], 0);
    const { id, itemIds } = await insertReceipt(db, { source: 'photo', merchant, store: null, purchasedAt: date, totalCents: total, imagePath: null, rawJson: '{}', status: 'parsed' }, lines.map(([, cents]) => ({ name: 'x', qty: 1, unitPriceCents: null, lineTotalCents: cents, discountCents: 0 })));
    for (const [n, [p, , subId, qty, unit]] of lines.entries()) await db.update(receiptItems).set({ productId: product[p], subcategoryId: subId, quantityNorm: qty, unitNorm: unit }).where(eq(receiptItems.id, itemIds[n]));
    await linkReceipt(db, id, txId, 1);
  };
  await receipt('Albert Heijn', '2026-09-26', ah, [['banaan', 204, fruit, 1, 'kg'], ['chips', 796, snacks, null, null]]);
  await receipt('Lidl', '2026-10-03', lidl, [['banaan', 400, fruit, 2, 'kg'], ['melk', 400, zuivel, 2, 'l']]);
  await receipt('Albert Heijn', '2026-09-05', ahPrev, [['banaan', 179, fruit, 1, 'kg'], ['chips', 521, snacks, null, null]]);
  return db;
}

test('loadAnalyticsInput: 13 cycles back from the current one, lines and spend with their cycle', async () => {
  const db = await setup();
  const i = await loadAnalyticsInput(db, cycle);
  expect(i.cycles).toHaveLength(13);
  expect(i.cycles[12]).toEqual({ idx: 12, start: '2026-09-24', end: '2026-10-23' });
  expect(i.cycles[11]).toEqual({ idx: 11, start: '2026-08-24', end: '2026-09-23' });
  expect(i.current).toBe(12);
  expect(i.items).toHaveLength(6);
  expect(i.items.find((l) => l.productName === 'banaan' && l.cycleIdx === 11)).toMatchObject({ date: '2026-09-05', store: 'Albert Heijn', categoryKey: 'boodschappen', subcategoryName: 'Fruit', lineTotalCents: 179, quantityNorm: 1, unitNorm: 'kg' });
  expect(i.transactions.map((t) => [t.categoryKey, t.cycleIdx, t.amountCents, t.receiptId != null])).toEqual(expect.arrayContaining([['boodschappen', 12, -500, false], ['uiteten', 12, -2450, false], ['boodschappen', 11, -700, true]]));
});

test('the groceries tree: subcategories with share, delta and trend, then the spend without a receipt', async () => {
  const db = await setup();
  expect(await getGroceriesTree(db, cycle, false)).toEqual([
    { name: 'Snacks & zoet', cents: 796, pct: 35, delta: '+ € 2,75', trend: 'up', discretionary: true },
    { name: 'Fruit', cents: 604, pct: 26, delta: '+ € 4,25', trend: 'up', discretionary: false },
    { name: 'Zuivel & eieren', cents: 400, pct: 17, delta: 'new', trend: 'up', discretionary: false },
  ]);
  expect(await getWithoutReceipt(db, cycle, false)).toEqual({ cents: 500, pct: 22 });
  // The groceries screen reads both from one load of the analytics input.
  expect(await getGroceries(db, cycle, false)).toEqual({ subcats: await getGroceriesTree(db, cycle, false), withoutReceipt: { cents: 500, pct: 22 } });
  expect(await getSubcategoryExtras(db, cycle, 'fruit', false)).toEqual({ visits: 2, medianCents: 179 });
});

test('products of a subcategory and one product in detail', async () => {
  const db = await setup();
  expect(await getProducts(db, 'fruit', false, cycle)).toEqual([{ name: 'banaan', nameEn: null, nameAr: null, buys: 2, cents: 604, delta: '+ € 4,25', trend: 'up' }]);
  const p = await getProduct(db, 'fruit', 'banaan', false, cycle);
  expect(p).toMatchObject({ name: 'banaan', sub: 'Fruit', cents: 604, delta: '+ € 4,25 vs last period · rising', kiloprijsNuCents: 201 });
  expect(p.series).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1.79, 6.04]);
  expect(p.pattern).toEqual([
    ['Bought', '2× this period · usually Saturday'],
    ['Per buy', '1 kg · € 2,04'],
    ['Price per kg now', '€ 2,01'],
    ['Price per kg 6 periods ago', '—'],
    ['Same month last year', '—'],
  ]);
  expect(p.stores.map((s) => [s.name, s.fraction, s.perKg])).toEqual([['Lidl', 1, '€ 2,00'], ['Albert Heijn', 0.9575, '€ 1,92']]);
  expect(p.latestItem).toMatchObject({ name: 'x', priceCents: 400 });
});

test('a product priced per litre says so', async () => {
  const db = await setup();
  const p = await getProduct(db, 'zuivel-eieren', 'halfvolle melk', false, cycle);
  expect(p.pattern[2]).toEqual(['Price per litre now', '€ 2,00']);
  expect(p.pattern[3][0]).toBe('Price per litre 6 periods ago');
});

test('movers: subcategories and products against the previous cycle, with their category', async () => {
  const db = await setup();
  const { up, down } = await getMovers(db, cycle, false);
  expect(up.slice(0, 2)).toEqual([
    { name: 'Fruit', nameEn: undefined, nameAr: undefined, category: 'Boodschappen', deltaCents: 425, colorKey: 'boodschappen' },
    { name: 'banaan', nameEn: null, nameAr: null, category: 'Boodschappen', deltaCents: 425, colorKey: 'boodschappen' },
  ]);
  expect(down).toEqual([]);
});

test('comparison per category: previous cycle, same cycle last year, median of earlier cycles with data', async () => {
  const db = await setup();
  expect(await getComparison(db, cycle, 'previous', false)).toEqual({ boodschappen: 700 });
  expect(await getComparison(db, cycle, 'year', false)).toEqual({});
  expect(await getComparison(db, cycle, 'median', false)).toEqual({ boodschappen: 700 });
});

test('demo mode keeps the demo analytics', async () => {
  const db = await setup();
  expect((await getGroceriesTree(db, cycle, true))[0].name).toBe('Fruit');
  expect((await getGroceries(db, cycle, true)).subcats[0].name).toBe('Fruit');
});

test('buy-now-pay-later instalments are repayments, not spend: never in the analytics input', async () => {
  const db = await setup();
  const [openstaand] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'openstaand'));
  const acc = (await db.select().from(require('@/data/schema').accounts))[0].id;
  await insertTransactions(db, [{ accountId: acc, bookingDate: '2026-10-05', amountCents: -10300, currency: 'EUR', descriptionRaw: 'Klarna', merchantKey: 'name:KLARNA', categoryId: openstaand.id, source: 'camt', dedupeHash: 'klarna', needsReview: 0, createdAt: 't' }]);
  expect((await loadAnalyticsInput(db, cycle)).transactions.some((t) => t.categoryKey === 'openstaand')).toBe(false);
});

test('the product list carries the translated names for the view to show', async () => {
  const db = await setup();
  await db.update(products).set({ nameEn: 'Banana', nameAr: 'موز' }).where(eq(products.canonicalName, 'banaan'));
  const rows = await getProducts(db, 'fruit', false, cycle);
  expect(rows.find((r) => r.name === 'banaan')).toMatchObject({ nameEn: 'Banana', nameAr: 'موز' });
  expect(await getProduct(db, 'fruit', 'banaan', false, cycle)).toMatchObject({ name: 'banaan', nameEn: 'Banana' });
});

// Q4: a receipt bought on the last day of a cycle and debited on the first day of the next lives in the debit's cycle.
test('a receipt line follows its debit into the next cycle, so the tree is not short of lines and never over the parent', async () => {
  const db = await setup();
  const [groceries] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'boodschappen'));
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted: [t] } = await insertTransactions(db, [{ accountId: acc, bookingDate: '2026-09-24', amountCents: -3000, currency: 'EUR', descriptionRaw: 'PLUS', merchantKey: 'name:plus', categoryId: groceries.id, source: 'camt' as const, dedupeHash: 'PLUS', needsReview: 0, createdAt: 't' }]);
  const fruit = (await subcategoryByName(db, 'boodschappen', 'Fruit'))!;
  const { id, itemIds } = await insertReceipt(db, { source: 'photo', merchant: 'Plus', store: null, purchasedAt: '2026-09-23T17:00:00.000Z', totalCents: 3000, imagePath: null, rawJson: '{}', status: 'parsed' }, [{ name: 'x', qty: 1, unitPriceCents: null, lineTotalCents: 3000, discountCents: 0 }]);
  await db.update(receiptItems).set({ subcategoryId: fruit }).where(eq(receiptItems.id, itemIds[0]));
  await linkReceipt(db, id, t, 1);
  const i = await loadAnalyticsInput(db, cycle);
  const line = i.items.find((l) => l.receiptId === id)!;
  expect(line.cycleIdx).toBe(12); // the debit's cycle (24 Sep), not the purchase day's
  const node = spendTree(i).find((n) => n.key === 'boodschappen')!;
  expect(node.children!.find((c) => c.label === 'Fruit')!.totalCents).toBe(604 + 3000); // the fixture's own fruit plus the moved receipt
  for (const c of node.children!) expect(c.shareOfParent).toBeLessThanOrEqual(1);
});
