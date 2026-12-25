import { eq, inArray } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { priceQuotes, receiptItems, subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { insertReceipt } from '@/data/repos/receipts';
import { addItem, createList, saveQuotes } from '@/data/repos/shopping';
import { PriceNotLoggedIn, PriceSourceUnavailable, PriceTooOld } from '@/integrations/prices/types';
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

test('Review Focus 4 / S2: 30 items x 4 stores stops at 60 requests shared over the stores, most bought first, the rest skipped', async () => {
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
  const r0 = await insertReceipt(db, { source: 'photo', store: null, totalCents: 1, imagePath: null, rawJson: '{}', merchant: 'Lidl', purchasedAt: '2026-09-01T10:00:00Z' }, lines);
  for (const p of new Set(owner)) await db.update(receiptItems).set({ productId: p }).where(inArray(receiptItems.id, r0.itemIds.filter((_, k) => owner[k] === p)));

  const calls: string[] = [];
  const r = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: ['ah', 'lidl', 'jumbo', 'plus'].map((s) => src(s, calls)) });
  expect(r.requests).toBe(60);
  expect(r.skipped).toBe(60); // 30 x 4 = 120 pairs, 15 asked per store
  expect(calls.slice(0, 3).map((c) => c.split(':')[1]).sort()).toEqual(['item 0', 'item 1', 'item 2']); // most bought first
  for (const store of ['ah', 'lidl', 'jumbo', 'plus']) expect(calls.filter((c) => c.startsWith(`${store}:`))).toHaveLength(15); // S2: the budget is shared, no store gets zero
});

test('a failing source is named and the others still count; it is not asked again once failed', async () => {
  const { db } = makeTestDb();
  const { listId, ids } = await listWith(db, ['milk', 'bread', 'eggs', 'jam', 'rice', 'tea', 'salt', 'oil'], ['ah', 'lidl', 'jumbo']);
  const calls: string[] = [];
  const bad = fakeSource({ id: 'jumbo', stores: ['jumbo'], search: async (q) => { calls.push(q.text); throw new PriceSourceUnavailable('down'); } });
  const r = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [src('ah', []), src('lidl', []), bad] });
  expect(r.failed).toEqual([{ store: 'jumbo', sourceId: 'jumbo', reason: 'down' }]); // named once
  expect(calls.length).toBe(5); // the first four at once, and one more at the end of the check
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
  expect(r.failed).toEqual([{ store: 'lidl', sourceId: 'lidl', reason: 'down' }, { store: 'jumbo', sourceId: '', reason: 'no source' }]);
  expect(r.requests).toBe(3); // Lidl is asked once more at the end; the store with no source is not counted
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

test('prices that are too old are no prices: nothing is named as failed, and the log says once which source, which shop and how many days', async () => {
  const { db } = makeTestDb();
  const { listId } = await listWith(db, ['melk', 'brood', 'eieren', 'jam', 'rijst', 'thee'], ['jumbo']);
  const quiet = jest.spyOn(console, 'log').mockImplementation(() => {});
  const before = log.entries().length;
  const old = fakeSource({ id: 'checkjebon', kind: 'file', stores: ['jumbo'], search: async () => { throw new PriceTooOld(15); } });
  const seen: CheckProgress[] = [];
  const r = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [src('jumbo', []), old], onProgress: (p) => seen.push(p) });
  quiet.mockRestore();
  expect(r.failed).toEqual([]);
  expect(seen.at(-1)).toEqual([{ store: 'jumbo', state: 'ok' }]);
  expect(r.quotes.size).toBe(6); // the app's
  expect([...r.quotes.values()].flat().every((q) => q.sourceId === 's-jumbo')).toBe(true);
  expect(log.entries().slice(before).filter((e) => e.msg.startsWith('prices.')).map((e) => [e.level, e.data])).toEqual([['info', { source: 'checkjebon', store: 'jumbo', days: 15 }]]);
});

test('S2: the file source makes no request, so it never spends the budget: 15 items x 3 stores x (file + app) stays under 60 real requests', async () => {
  const { db } = makeTestDb();
  const stores = ['ah', 'lidl', 'jumbo'];
  const { listId } = await listWith(db, Array.from({ length: 15 }, (_, i) => `item ${i}`), stores);
  const calls: string[] = [];
  const file = fakeSource({ id: 'file', kind: 'file', stores, search: async (q, store) => { calls.push(`file:${store}:${q.text}`); return [fakeQuote(store, q.text, { kind: 'file', sourceId: 'file' })]; } });
  const r = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [file, ...stores.map((s) => src(s, calls))] });
  expect(calls.filter((c) => c.startsWith('file:'))).toHaveLength(45);
  expect(r.requests).toBe(45);
  expect(r.skipped).toBe(0);
});

test('the owner\'s receipts make no request either: 70 items spend nothing and none is skipped', async () => {
  const { db } = makeTestDb();
  const { listId } = await listWith(db, Array.from({ length: 70 }, (_, i) => `item ${i}`), ['lidl']);
  let asked = 0;
  const own = fakeSource({ id: 'receipts', kind: 'receipt', stores: ['lidl'], search: async () => { asked++; return []; } });
  const r = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [own] });
  expect([asked, r.requests, r.skipped]).toEqual([70, 0, 0]);
});

test('S7/C8: two items with the same words ask once and save one set of rows', async () => {
  const { db } = makeTestDb();
  const { listId, ids } = await listWith(db, ['melk', 'melk', 'Melk'], ['ah']);
  const calls: string[] = [];
  const r = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [src('ah', calls)] });
  expect(calls).toEqual(['ah:melk']);
  expect(r.requests).toBe(1);
  expect(await db.select().from(priceQuotes)).toHaveLength(1);
  for (const id of ids) expect(r.quotes.get(id)).toHaveLength(1); // every item still gets its quote
});

test('C9: an answer with no product is remembered for the TTL: not asked again', async () => {
  const { db } = makeTestDb();
  const { listId } = await listWith(db, ['unobtainium'], ['ah']);
  let n = 0;
  const none = fakeSource({ id: 's-ah', stores: ['ah'], search: async () => { n++; return []; } });
  await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [none] });
  await runPriceCheck(db, listId, { fetch: fetchStub, now: new Date(NOW.getTime() + 3_600_000), sources: [none] });
  expect(n).toBe(1);
  await runPriceCheck(db, listId, { fetch: fetchStub, now: new Date(NOW.getTime() + 7 * 3_600_000), sources: [none] }); // over 6 h: asked again
  expect(n).toBe(2);
});

test('C7: a quote keeps the date of its source; the cache ages from when we asked', async () => {
  const { db } = makeTestDb();
  const { listId, ids } = await listWith(db, ['milk'], ['ah']);
  const old = '2026-10-03T06:00:00.000Z'; // a price file from yesterday
  const file = fakeSource({ id: 's-ah', stores: ['ah'], search: async (q) => [fakeQuote('ah', q.text, { fetchedAt: old })] });
  const r1 = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [file] });
  expect(r1.quotes.get(ids[0])![0].fetchedAt).toBe(old);
  const [row] = await db.select().from(priceQuotes);
  expect(row).toMatchObject({ fetchedAt: old, cachedAt: NOW.toISOString() });
  let n = 0;
  const r2 = await runPriceCheck(db, listId, { fetch: fetchStub, now: new Date(NOW.getTime() + 3_600_000), sources: [fakeSource({ id: 's-ah', stores: ['ah'], search: async () => { n++; return []; } })] });
  expect(n).toBe(0); // 1 h since we asked: a hit, although the file is 30 h old
  expect(r2.quotes.get(ids[0])![0].fetchedAt).toBe(old);
});

// Clarity C11, ruling S-21: a question that failed is asked once more at the end of the same check.
describe('a question that failed', () => {
  const texts = Array.from({ length: 9 }, (_, i) => `item ${i}`);
  /** Jumbo answers from its `from`-th question on, or stops after `until` of them. */
  const jumbo = (calls: string[], answers: (nth: number) => boolean, kind: 'app' | 'file' = 'app') => fakeSource({ id: `jumbo-${kind}`, kind, stores: ['jumbo'], search: async (q) => {
    calls.push(q.text);
    if (!answers(calls.length)) throw new PriceSourceUnavailable('network');
    return [fakeQuote('jumbo', q.text)];
  } });
  const run = async (sources: ReturnType<typeof fakeSource>[], retryMs?: number) => {
    const { db } = makeTestDb();
    const { listId, ids } = await listWith(db, texts, ['ah', 'jumbo']);
    const seen: CheckProgress[] = [];
    return { ids, seen, r: await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources, onProgress: (p) => seen.push(p), retryMs }) };
  };

  test('a shop that answers the second time is complete after one check, and is not named as failed', async () => {
    const calls: string[] = [];
    const { r, ids, seen } = await run([src('ah', []), jumbo(calls, (n) => n > 4)]); // its page was not loaded yet for the first four
    expect([r.failed, r.unanswered, r.skipped]).toEqual([[], {}, 0]);
    expect(ids.every((id) => r.quotes.get(id)!.some((q) => q.store === 'jumbo'))).toBe(true);
    expect([calls.length, r.requests]).toEqual([13, 22]); // 4 and then all 9; Albert Heijn's 9
    expect(seen.at(-1)).toEqual([{ store: 'ah', state: 'ok' }, { store: 'jumbo', state: 'ok' }]);
  });
  test('one that fails again is asked no further, and every product it did not answer about is named', async () => {
    const calls: string[] = [];
    const { r, ids } = await run([src('ah', []), jumbo(calls, () => false)]);
    expect(calls).toHaveLength(5);
    expect(r.failed).toEqual([{ store: 'jumbo', sourceId: 'jumbo-app', reason: 'network' }]);
    expect(r.unanswered).toEqual({ jumbo: ids });
  });
  test('one that stops halfway: only the rest is asked again', async () => {
    const calls: string[] = [];
    const { r, ids } = await run([src('ah', []), jumbo(calls, (n) => n <= 6)]);
    const answered = ids.filter((id) => r.quotes.get(id)!.some((q) => q.store === 'jumbo'));
    expect(answered).toHaveLength(6);
    expect(r.unanswered.jumbo.sort()).toEqual(ids.filter((id) => !answered.includes(id)).sort());
  });
  test('the price file that fails says nothing where the shop\'s app answered; where it is the only source it does', async () => {
    const beside = await run([src('ah', []), src('jumbo', []), jumbo([], () => false, 'file')]);
    expect([beside.r.failed.map((f) => f.sourceId), beside.r.unanswered]).toEqual([['jumbo-file'], {}]);
    const alone = await run([src('ah', []), jumbo([], () => false, 'file')]);
    expect(alone.r.unanswered).toEqual({ jumbo: alone.ids });
  });
  test('no session and prices that are too old are no failures: not asked again', async () => {
    for (const e of [new PriceNotLoggedIn(), new PriceTooOld(20)]) {
      let asked = 0;
      const { r } = await run([src('ah', []), fakeSource({ id: 'jumbo', stores: ['jumbo'], search: async () => { asked++; throw e; } })]);
      expect([asked <= 4, r.failed, r.unanswered]).toEqual([true, [], {}]);
    }
  });
  test('the second round has a time limit: a shop that then never answers does not hold the check', async () => {
    let asked = 0;
    const slow = fakeSource({ id: 'jumbo', stores: ['jumbo'], search: () => { asked++; return asked <= 4 ? Promise.reject(new PriceSourceUnavailable('network')) : new Promise(() => {}); } });
    const { r, ids } = await run([src('ah', []), slow], 20);
    expect([r.unanswered, r.failed.map((f) => f.store)]).toEqual([{ jumbo: ids }, ['jumbo']]);
  });
  // S-31: the question whose time was up stayed among the open ones, and every later check of that product waited for it.
  test('the next check asks again what never got an answer', async () => {
    const { db } = makeTestDb();
    const { listId, ids } = await listWith(db, texts, ['ah', 'jumbo']);
    const calls: string[] = [];
    const slow = fakeSource({ id: 'jumbo-app', stores: ['jumbo'], search: (q) => { calls.push(q.text); return calls.length <= 4 ? Promise.reject(new PriceSourceUnavailable('network')) : calls.length === 5 ? new Promise(() => {}) : Promise.resolve([fakeQuote('jumbo', q.text)]); } });
    const check = () => runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [src('ah', []), slow], retryMs: 20 });
    expect((await check()).unanswered).toEqual({ jumbo: ids });
    const next = await check();
    expect([next.unanswered, next.failed, ids.every((id) => next.quotes.get(id)!.some((q) => q.store === 'jumbo'))]).toEqual([{}, [], true]);
  });
  test('an answer that comes after its time leaves the question alone that a later check has open', async () => {
    const { db } = makeTestDb();
    const { listId, ids } = await listWith(db, ['milk'], ['jumbo']);
    const calls: { yes: (q: ReturnType<typeof fakeQuote>[]) => void; no: (e: Error) => void }[] = [];
    const gate = fakeSource({ id: 'jumbo-app', stores: ['jumbo'], search: () => new Promise((yes, no) => { calls.push({ yes, no }); if (calls.length === 1) no(new PriceSourceUnavailable('network')); }) });
    const check = () => runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [gate], retryMs: 20 });
    const pause = () => new Promise((r) => setTimeout(r, 10));
    await check(); // the second call is left without an answer
    const second = check();
    for (let n = 0; n < 50 && calls.length < 3; n++) await pause();
    expect(calls).toHaveLength(3);
    calls[1].no(new PriceSourceUnavailable('network')); // now it fails after all
    await pause();
    const third = check(); // at the same time: the same question is asked once
    await pause();
    calls.slice(2).forEach((c) => c.yes([fakeQuote('jumbo', 'milk')]));
    for (const r of [await second, await third]) expect(r.quotes.get(ids[0])).toHaveLength(1);
    expect(calls).toHaveLength(3);
  });
  test('what a shop that fails was asked earlier today is still handed on, to be judged', async () => {
    const { db } = makeTestDb();
    const { listId, ids } = await listWith(db, texts, ['jumbo']);
    await saveQuotes(db, texts.slice(6).map((text) => ({ queryNorm: text, storeKey: 'jumbo', sourceId: 'jumbo-app', kind: 'app' as const, title: text, sizeNorm: null, unit: null, priceCents: 100, unitPriceCents: null, offerJson: null, url: null, fetchedAt: NOW.toISOString(), cachedAt: NOW.toISOString() })));
    const r = await runPriceCheck(db, listId, { fetch: fetchStub, now: NOW, sources: [jumbo([], () => false)] });
    expect([[...r.quotes.keys()].sort((a, b) => a - b), r.unanswered]).toEqual([ids.slice(6), { jumbo: ids.slice(0, 6) }]);
  });
});
