import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { eq } from 'drizzle-orm';
import { setSetting } from '@/data/repos/settings';
import { products, receiptItems, receipts, shareMembers, subcategories } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { translateProducts } from '../productNames';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => 'sk' }));

async function withProduct() {
  const { db } = makeTestDb(); await seedTaxonomy(db);
  const [sub] = await db.select().from(subcategories).limit(1);
  await db.insert(products).values({ subcategoryId: sub.id, canonicalName: 'vijg', unit: 'pc', createdAt: 't' });
  return db;
}
test('untranslated products get their English and Arabic names in one request; the prompt carries the brand rule', async () => {
  const db = await withProduct();
  await setTaskConfig(db, 'itemKinds', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const bodies: any[] = [];
  const fetchImpl = (async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ id: 1, name_en: 'Fresh figs', name_ar: 'تين طازج' }]) } }] }) }; }) as any;
  expect(await translateProducts(db, { fetchImpl })).toBe(1);
  expect((await db.select().from(products)).map((p) => [p.nameEn, p.nameAr])).toEqual([['Fresh figs', 'تين طازج']]);
  expect(await translateProducts(db, { fetchImpl })).toBe(0);
  expect(bodies).toHaveLength(1);
  expect(bodies[0].messages[0].content).toContain('Keep brand and product-line names exactly as printed');
});
test('no model set up: nothing is sent', async () => {
  const db = await withProduct();
  const fetchImpl = jest.fn() as any;
  expect(await translateProducts(db, { fetchImpl })).toBe(0);
  expect(fetchImpl).not.toHaveBeenCalled();
});

test('a reply that omits or garbles one product still names the others, one request per pass, and the loop ends', async () => {
  const { db } = makeTestDb(); await seedTaxonomy(db);
  const [sub] = await db.select().from(subcategories).limit(1);
  await db.insert(products).values(['a', 'b', 'c'].map((c) => ({ subcategoryId: sub.id, canonicalName: c, unit: 'pc' as const, createdAt: 't' })));
  await setTaskConfig(db, 'itemKinds', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const ids = (await db.select().from(products).orderBy(products.id)).map((p) => p.id);
  let calls = 0;
  const fetchImpl = (async () => { calls++; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ id: ids[0], name_en: 'A', name_ar: 'أ' }, { id: ids[1], name_en: '' }]) } }] }) }; }) as any;
  expect(await translateProducts(db, { fetchImpl })).toBe(1);
  expect(calls).toBe(1);
  expect((await db.select().from(products).where(eq(products.id, ids[0])))[0].nameEn).toBe('A');
});

async function many(n: number) {
  const { db } = makeTestDb(); await seedTaxonomy(db);
  const [sub] = await db.select().from(subcategories).limit(1);
  await db.insert(products).values(Array.from({ length: n }, (_, i) => ({ subcategoryId: sub.id, canonicalName: `p${i}`, unit: 'pc' as const, createdAt: 't' })));
  await setTaskConfig(db, 'itemKinds', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  // The model names every id it is asked about; each request's ids are kept.
  const asked: number[][] = [];
  const fetchImpl = (async (_u: string, init: any) => {
    const ids: number[] = JSON.parse(JSON.parse(init.body).messages[1].content.split('\n')[0]).PRODUCTS.map((p: { id: number }) => p.id);
    asked.push(ids);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(ids.map((id) => ({ id, name_en: `E${id}`, name_ar: `A${id}` }))) } }] }) };
  }) as any;
  return { db, asked, fetchImpl };
}

test('51 untranslated products: the first request carries 50 ids, the next call sends the last one', async () => {
  const { db, asked, fetchImpl } = await many(51);
  expect(await translateProducts(db, { fetchImpl })).toBe(51);
  expect(asked.map((a) => a.length)).toEqual([50, 1]);
  expect(await translateProducts(db, { fetchImpl })).toBe(0);
});

test('200 untranslated products: one call makes at most 3 requests, the rest waits for the next sync', async () => {
  const { db, asked, fetchImpl } = await many(200);
  expect(await translateProducts(db, { fetchImpl })).toBe(150);
  expect(asked).toHaveLength(3);
  expect(await translateProducts(db, { fetchImpl })).toBe(50);
  expect((await db.select().from(products)).filter((p) => p.nameEn === null)).toEqual([]);
});

test('a product the model keeps skipping is sent again on every later call (deferred, not a bug)', async () => {
  const { db } = await many(1);
  let calls = 0;
  const fetchImpl = (async () => { calls++; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '[]' } }] }) }; }) as any;
  expect(await translateProducts(db, { fetchImpl })).toBe(0);
  expect(await translateProducts(db, { fetchImpl })).toBe(0);
  expect(calls).toBe(2);
});

describe('S-71: a product name with a name of the list "Never sent" in it stays on the phone', () => {
  const all = (names: string[], printed: string[] = []) => async () => {
    const { db } = makeTestDb(); await seedTaxonomy(db);
    const [sub] = await db.select().from(subcategories).limit(1);
    await db.insert(products).values(names.map((canonicalName) => ({ subcategoryId: sub.id, canonicalName, unit: 'pc' as const, createdAt: 't' })));
    await setTaskConfig(db, 'itemKinds', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
    for (const [i, name] of printed.entries()) if (name) {
      const [r] = await db.insert(receipts).values({ source: 'ah', externalId: `r${i}`, merchant: 'Dorpswinkel', purchasedAt: '2026-09-01', totalCents: 100, status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
      await db.insert(receiptItems).values({ receiptId: r.id, name, productId: i + 1, lineTotalCents: 100 });
    }
    const sent: string[] = [];
    const fetchImpl = (async (_u: string, init: any) => {
      const rows = JSON.parse(JSON.parse(init.body).messages[1].content.split('\n')[0]).PRODUCTS as { id: number; canonical: string; printed: string }[];
      sent.push(...rows.flatMap((r) => [r.canonical, r.printed]));
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(rows.map((r) => ({ id: r.id, name_en: 'E', name_ar: 'A' }))) } }] }) };
    }) as any;
    return { db, sent, fetchImpl, named: async () => (await db.select().from(products).orderBy(products.id)).map((p) => p.nameEn) };
  };
  test.each<[string, (db: ReturnType<typeof makeTestDb>['db']) => Promise<unknown>]>([
    ['with the switch off', async () => undefined],
    ['with the switch on', async (db) => { await setSetting(db, 'translate.mode', 'mine'); await setSetting(db, 'translate.consent', 'deepseek|https://api.deepseek.com/v1'); }],
  ])('%s: not sent, in its name or in the line as printed, also a first name alone; the others go', async (_what, before) => {
    const { db, sent, fetchImpl, named } = await all(['Taart Noor', 'Verse vijgen', 'Taart', 'Kaart Emre', 'Noorse zalm'], ['', '', 'TAART NOOR DE WIT 12P'])();
    await setSetting(db, 'translate.names', ['Noor de Wit']);
    await db.insert(shareMembers).values({ id: 'a', name: 'Emre', color: 'c1', publicKey: 'k', joinedAt: 't' });
    await before(db);
    expect(await translateProducts(db, { fetchImpl })).toBe(2);
    expect(sent).toEqual(['Verse vijgen', 'Verse vijgen', 'Noorse zalm', 'Noorse zalm']);
    expect(await named()).toEqual([null, 'E', null, null, 'E']);
  });
  test('when each of them holds one there is no request; when the list cannot be read there is none either', async () => {
    const one = await all(['Taart Noor'])();
    await setSetting(one.db, 'translate.names', ['Noor de Wit']);
    expect([await translateProducts(one.db, { fetchImpl: one.fetchImpl }), one.sent]).toEqual([0, []]);
    const two = await all(['Verse vijgen'])();
    await setSetting(two.db, 'translate.names', 7);
    expect([await translateProducts(two.db, { fetchImpl: two.fetchImpl }), two.sent]).toEqual([0, []]);
  });
});
