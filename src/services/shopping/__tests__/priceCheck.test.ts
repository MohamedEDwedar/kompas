import { eq, inArray } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { priceQuotes, receiptItems, subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { insertReceipt } from '@/data/repos/receipts';
import { addItem, createList, saveQuotes } from '@/data/repos/shopping';
import { PriceNotLoggedIn, PriceSourceUnavailable } from '@/integrations/prices/types';
import { fakeQuote, fakeSource } from '@/integrations/prices/testing';
import { log } from '@/lib/log';
import { runPriceCheck, type CheckProgress } from '../priceCheck';

const NOW = new Date('2026-10-04T12:00:00Z');
type Db = ReturnType<typeof makeTestDb>['db'];
const fetchStub = (async () => { throw new Error('no network in tests'); }) as unknown as typeof fetch;

async function listWith(db: Db, texts: string[], stores: string[]) {
  const listId = await createList(db, { name: 'L', rhythm: 'week', startsOn: '2026-10-01', endsOn: '2026-10-07', stores }, NOW);
  const ids: number[] = [];
  for (const t of texts) ids.push(await addItem(db, { listId, text: t, productId: null, origin: 'typed' }, NOW));
  return { listId, ids };
}
const src = (store: string, calls: string[]) => fakeSource({ id: `s-${store}`, stores: [store], search: async (q) => { calls.push(`${store}:${q.text}`); return [fakeQuote(store, q.text)]; } });

test('Review Focus 4: 30 items x 4 stores stops at 60 requests, most bought first, the rest skipped', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
  const listId = await createList(db, { name: 'L', rhythm: 'week', startsOn: '2026-10-01', endsOn: '2026-10-07', stores: ['ah', 'lidl', 'jumbo', 'plus'] }, NOW);
  const lines: { name: string; qty: number; unitPriceCents: number; lineTotalCents: number; discountCents: number }[] = [];
  const owner: number[] = []; // product of each receipt line, in order
  for (let i = 0; i < 30; i++) {
    const p = await upsertProduct(db, `item ${i}`, sub.id, null);
    await addItem(db, { listId, text: `item ${i}`, productId: p, origin: 'typed' }, NOW);
    for (let n = 0; n < 30 - i; n++) { lines.push({ name: `x${i}`, qty: 1, unitPriceCents: 100, lineTotalCents: 100, discountCents: 0 }); owner.push(p); }
  }
  const r0 = await insertReceipt(db, { source: 'photo', store: null, totalCents: 1, imagePath: null, rawJson: '{}', status: 'parsed', merchant: 'Lidl', purchasedAt: '2026-09-01T10:00:00Z' }, lines);
  for (const p of new Set(owner)) await db.update(receiptItems).set({ productId: p }).where(inArray(receiptItems.id, r0.itemIds.filter((_, k) => owner[k] === p)));

  const calls: string[] = [];
  const r = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: ['ah', 'lidl', 'jumbo', 'plus'].map((s) => src(s, calls)) });
  expect(r.requests).toBe(60);
  expect(r.skipped).toBe(60); // 30 x 4 = 120 pairs, 60 asked
  expect(calls.slice(0, 3).map((c) => c.split(':')[1]).sort()).toEqual(['item 0', 'item 1', 'item 2']); // most bought first
  expect(calls.filter((c) => c.startsWith('ah:')).map((c) => c.split(':')[1])).toHaveLength(30);
  expect(calls.filter((c) => c.startsWith('plus:') || c.startsWith('jumbo:'))).toHaveLength(0); // budget spent after 2 stores: honest, not silent
});

test('a failing source is named and the others still count; it is not asked again once failed', async () => {
  const { db } = makeTestDb();
  const { listId, ids } = await listWith(db, ['milk', 'bread', 'eggs', 'jam', 'rice', 'tea', 'salt', 'oil'], ['ah', 'lidl', 'jumbo']);
  const calls: string[] = [];
  const bad = fakeSource({ id: 'jumbo', stores: ['jumbo'], search: async (q) => { calls.push(q.text); throw new PriceSourceUnavailable('down'); } });
  const r = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [src('ah', []), src('lidl', []), bad] });
  expect(r.failed).toEqual([{ store: 'jumbo', sourceId: 'jumbo' }]); // named once
  expect(calls.length).toBeLessThan(8); // only the first concurrent wave was asked
  expect(r.quotes.get(ids[0])!.map((q) => q.store).sort()).toEqual(['ah', 'lidl']);
});

test('a cached quote under 6 h makes no request, one over 6 h is re-fetched', async () => {
  const { db } = makeTestDb();
  const { listId, ids } = await listWith(db, ['milk', 'bread'], ['ah']);
  const row = (queryNorm: string, hoursAgo: number) => ({ queryNorm, storeKey: 'ah', sourceId: 's-ah', kind: 'app' as const, title: `cached ${queryNorm}`, sizeNorm: null, unit: null, priceCents: 111, unitPriceCents: null, offerJson: JSON.stringify({ kind: 'unknown', validFrom: null, validUntil: null, text: 'x' }), url: null, fetchedAt: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString() });
  await saveQuotes(db, [row('milk', 5), row('bread', 7)]);
  const calls: string[] = [];
  const r = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [src('ah', calls)] });
  expect(calls).toEqual(['ah:bread']);
  expect(r.requests).toBe(1);
  expect(r.quotes.get(ids[0])![0]).toMatchObject({ title: 'cached milk', priceCents: 111, offer: { kind: 'unknown' } });
  const again = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [src('ah', calls)] });
  expect(again.requests).toBe(0); // the fetched bread quote was saved
});

test('progress arrives in store order, busy then ok/failed; no source for a store is failed with an empty sourceId', async () => {
  const { db } = makeTestDb();
  const { listId } = await listWith(db, ['milk'], ['ah', 'lidl', 'jumbo']);
  const seen: CheckProgress[] = [];
  const bad = fakeSource({ id: 'lidl', stores: ['lidl'], search: async () => { throw new PriceSourceUnavailable('down'); } });
  const r = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [src('ah', []), bad], onProgress: (p) => seen.push(p) });
  expect(r.failed).toEqual([{ store: 'lidl', sourceId: 'lidl' }, { store: 'jumbo', sourceId: '' }]);
  expect(r.requests).toBe(2); // the store with no source is not counted
  expect(seen.map((p) => p.map((s) => `${s.store}:${s.state}`).join(','))).toEqual([
    'ah:busy', 'ah:ok', 'ah:ok,lidl:busy', 'ah:ok,lidl:failed', 'ah:ok,lidl:failed,jumbo:busy', 'ah:ok,lidl:failed,jumbo:failed',
  ]);
});

test('PriceNotLoggedIn gives no quotes and is not failed; the query carries only the item words', async () => {
  const { db } = makeTestDb();
  const { listId, ids } = await listWith(db, ['halfvolle melk'], ['ah']);
  const out = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [fakeSource({ id: 'ah', stores: ['ah'], search: async () => { throw new PriceNotLoggedIn(); } })] });
  expect(out.failed).toEqual([]);
  expect(out.quotes.has(ids[0])).toBe(false);
  const queries: unknown[] = [];
  await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [fakeSource({ id: 'ah', stores: ['ah'], search: async (q) => { queries.push(q); return []; } })] });
  expect(queries).toEqual([{ text: 'halfvolle melk' }]);
});

test('a check prunes quotes older than 30 days and keeps newer ones', async () => {
  const { db } = makeTestDb();
  const { listId } = await listWith(db, ['milk'], ['ah']);
  const row = (queryNorm: string, daysAgo: number) => ({ queryNorm, storeKey: 'ah', sourceId: 'old', kind: 'app' as const, title: queryNorm, sizeNorm: null, unit: null, priceCents: 1, unitPriceCents: null, offerJson: null, url: null, fetchedAt: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString() });
  await saveQuotes(db, [row('stale', 31), row('fresh', 29)]);
  await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [src('ah', [])] });
  expect((await db.select({ q: priceQuotes.queryNorm }).from(priceQuotes).where(eq(priceQuotes.sourceId, 'old'))).map((r) => r.q)).toEqual(['fresh']);
});

test('onPass counts the items finished at the store being asked and starts again at 0 for the next; onItem fires when an item is done at every store', async () => {
  const { db } = makeTestDb();
  const { listId } = await listWith(db, ['a', 'b', 'c'], ['ah', 'lidl']);
  const pass: string[] = [];
  const items: number[] = [];
  await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [src('ah', []), src('lidl', [])], onPass: (s, d, t) => pass.push(`${s}:${d}/${t}`), onItem: (d, t) => items.push(d) });
  expect(pass).toEqual(['ah:0/3', 'ah:1/3', 'ah:2/3', 'ah:3/3', 'lidl:0/3', 'lidl:1/3', 'lidl:2/3', 'lidl:3/3']);
  expect(items).toEqual([1, 2, 3]); // only the last store's pass completes items
});

test('a failed source is logged once per check with its source, store and a short reason, nothing from the request', async () => {
  const { db } = makeTestDb();
  const { listId } = await listWith(db, ['melkpakje', 'brood', 'eieren', 'jam', 'rijst'], ['lidl', 'jumbo', 'plus']);
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const before = log.entries().length;
  const fail = (id: string, store: string, e: Error) => fakeSource({ id, stores: [store], search: async () => { throw e; } });
  await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [fail('lidl', 'lidl', new PriceSourceUnavailable('HTTP 406')), fail('jumbo', 'jumbo', new TypeError('Failed https://x.example/q?q=melkpakje token=abc')), src('plus', [])] });
  warn.mockRestore();
  const entries = log.entries().slice(before).filter((e) => e.msg === 'prices.source failed');
  expect(entries.map((e) => e.level)).toEqual(['warn', 'warn']);
  expect(entries.map((e) => e.data)).toEqual([{ source: 'lidl', store: 'lidl', reason: 'HTTP 406' }, { source: 'jumbo', store: 'jumbo', reason: 'unexpected TypeError' }]);
  expect(JSON.stringify(entries)).not.toMatch(/melkpakje|token|https/);
});
