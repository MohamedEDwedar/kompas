import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import type { Db } from '@/data/db';
import { categories, merchantAliases, merchantRules, receiptItems, subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { insertPurchase } from '@/data/repos/purchases';
import { insertReceipt } from '@/data/repos/receipts';
import { addItem, closeList, createList, getList, listItems, openLists, setWordLink, skipSuggestion as skipDue, updateItem, wordLink } from '@/data/repos/shopping';
import { storeDb } from '@/test-utils/storeFixture';
import { listStores } from '@/services/stores/queries';
import { loadListDetail } from '@/services/shopping/detail';
import { suggestionsFor } from '@/services/shopping/lists';
import { useSession } from '@/state/session';
import { useListDetail, useListSuggestions } from '../useListDetail';

// Shopping list Task 16: the list page's data (loadListDetail) and the writes behind the screen (useListDetail).
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, useClock: () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : new Date('2026-09-23T10:00:00Z')) };
});

const NOW = new Date('2026-09-23T10:00:00Z');
const TODAY = '2026-09-23';

async function fixture() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
  const melk = await upsertProduct(db, 'Halfvolle melk', sub.id, 'l');
  const kaas = await upsertProduct(db, 'Jonge kaas', sub.id, 'kg');
  const penne = await upsertProduct(db, 'Pasta penne', sub.id, 'pc');
  const spaghetti = await upsertProduct(db, 'Pasta spaghetti', sub.id, 'pc');
  // melk and kaas bought every nine days: due again by the 23rd
  for (const d of ['2026-08-01', '2026-08-10', '2026-08-19', '2026-08-28', '2026-09-06', '2026-09-15']) {
    const r = await insertReceipt(db, { source: 'ah', store: null, totalCents: 400, imagePath: null, rawJson: '{}', status: 'parsed', merchant: 'Albert Heijn', purchasedAt: `${d}T10:00:00Z` }, [
      { name: 'melk', qty: 1, unitPriceCents: 119, lineTotalCents: 119, discountCents: 0 },
      { name: 'kaas', qty: 1, unitPriceCents: 281, lineTotalCents: 281, discountCents: 0 },
    ]);
    await db.update(receiptItems).set({ productId: melk }).where(eq(receiptItems.id, r.itemIds[0]));
    await db.update(receiptItems).set({ productId: kaas }).where(eq(receiptItems.id, r.itemIds[1]));
  }
  const list = await createList(db, { name: 'Weekboodschappen', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: ['albert heijn'] }, NOW);
  return { db, list, melk, kaas, penne, spaghetti };
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}
async function mount(listId: number) {
  const { client, wrapper } = setup();
  const r = await renderHook(() => useListDetail(String(listId)), { wrapper });
  await waitFor(() => expect(r.result.current.model).toBeTruthy());
  return { r, client };
}

beforeEach(() => useSession.setState({ lang: 'en', demo: false, state: null }));
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

describe('loadListDetail', () => {
  test('items with the product, its category, when and where it was last bought; what is due again with its rhythm', async () => {
    const { db, list, melk, kaas } = await fixture();
    await addItem(db, { listId: list, text: 'melk', productId: melk, origin: 'typed', qty: 2, always: true }, NOW);
    await addItem(db, { listId: list, text: 'brood', productId: null, origin: 'typed' }, NOW);
    const d = (await loadListDetail(db, list))!;
    expect(d.items.map((i) => [i.text, i.canonicalName, i.qty, i.always, i.lastBought, i.lastStore])).toEqual([
      ['melk', 'Halfvolle melk', 2, true, '2026-09-15', 'AH'],
      ['brood', null, 1, false, null, null],
    ]);
    expect(d.items[0].categoryKey).toBeTruthy();
    // melk is on the list; kaas is due (7 days since, every 9)
    expect((await suggestionsFor(db, list, TODAY)).map((s) => [s.productId, s.daysSince, s.intervalDays])).toEqual([[kaas, 8, 9]]);
    expect(d.receipts).toEqual([]);
  });

  test('a finished list has no suggestions; the receipts that paid for items are listed oldest first', async () => {
    const { db, list, melk } = await fixture();
    const id = await addItem(db, { listId: list, text: 'melk', productId: melk, origin: 'typed' }, NOW);
    const [line] = await db.select({ id: receiptItems.id }).from(receiptItems).where(eq(receiptItems.productId, melk)).limit(1);
    await updateItem(db, id, { checked: 1, paidCents: 119, receiptItemId: line.id }, NOW);
    await closeList(db, list, 'done', NOW);
    const d = (await loadListDetail(db, list))!;
    expect(d.receipts).toHaveLength(1);
    expect(d.receipts[0]).toMatchObject({ store: 'Albert Heijn' });
    expect(await loadListDetail(db, 999)).toBeNull();
  });

  test('storeNames: the Shops screen name of each non-chain store of the list (rule, else latest row, else the key)', async () => {
    const { db } = makeTestDb();
    await seedTaxonomy(db);
    const [cat] = await db.select({ id: categories.id }).from(categories).limit(1);
    await db.insert(merchantRules).values({ merchantKey: 'name:oost-west supermarkt b', displayName: 'Oost en West', categoryId: cat.id, confidence: 1, source: 'manual', createdAt: 't', updatedAt: 't' });
    const list = await createList(db, { name: 'L', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: ['ah', 'name:oost-west supermarkt b', 'name:onbekend'] }, NOW);
    const d = (await loadListDetail(db, list))!;
    expect(d.storeNames).toEqual({ 'name:oost-west supermarkt b': 'Oost en West', 'name:onbekend': 'Onbekend' }); // the Shops screen's own fallback for a key nothing is known about
  });

  test('storeNames agree with the Shops list: a key that resolves to another store gets the name of that store, one with no rule the name of its latest row', async () => {
    const f = await storeDb();
    const raw = 'name:OOST-WEST SUPERMARKT B', tidy = 'name:oost-west supermarkt b';
    await f.rule(raw, 'OOST-WEST SUPERMARKT B', 'boodschappen');
    await f.rule(tidy, 'Oost-West Supermarkt B', 'boodschappen');
    await f.db.insert(merchantAliases).values({ aliasKey: raw, merchantKey: tidy, source: 'manual', confidence: 1, createdAt: 't' });
    await f.bank(tidy, '2026-09-10', -1500);
    await f.bank('name:kruidvat 12', '2026-09-11', -500, { displayName: 'Kruidvat Veghel' });
    const list = await createList(f.db, { name: 'L', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: [raw, 'name:kruidvat 12'] }, NOW);
    const shops = await listStores(f.db, { cycle: { start: '2026-08-24', end: '2026-09-23' }, sort: 'spend', query: '', today: '2026-09-20' });
    const d = (await loadListDetail(f.db, list))!;
    expect(d.storeNames).toEqual({ [raw]: shops.find((s) => s.key === tidy)!.name, 'name:kruidvat 12': shops.find((s) => s.key === 'name:kruidvat 12')!.name });
    expect(d.storeNames![raw]).toBe('Oost-West Supermarkt B');
    expect(d.storeNames!['name:kruidvat 12']).toBe('Kruidvat Veghel');
  });

  test('storeNames: a store known only from a document is worded as the Shops screen words it; a row or a rule still wins', async () => {
    const f = await storeDb();
    const doc = 'name:oost-west supermarkt b', second = 'name:bakker de vries c', both = 'name:kruidvat 12', ruled = 'name:buurtwinkel 5';
    const purchase = (merchant: string, merchantKey: string, id: string, status: 'pending' | 'needs_review' = 'needs_review') => insertPurchase(f.db, { source: 'mail', status, merchant, merchantKey, orderId: id, purchasedAt: '2026-09-05', totalCents: 1000, paymentMethod: 'ideal', categoryId: null, messageRef: `gmail_api:1:${id}`, rawJson: null, dedupeHash: `mail:${id}`, items: [] }, NOW);
    await purchase('Oost-West Supermarkt', doc, 'a');
    await purchase('Bakker de Vries', second, 'd');
    await purchase('Kruidvat (mail)', both, 'b', 'needs_review');
    await f.bank(both, '2026-09-11', -500, { displayName: 'Kruidvat Veghel' });
    await purchase('Buurtwinkel (mail)', ruled, 'c');
    await f.rule(ruled, 'Buurt Eigen', 'boodschappen');
    const list = await createList(f.db, { name: 'L', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: [doc, second, both, ruled] }, NOW);
    const d = (await loadListDetail(f.db, list))!;
    const shops = await listStores(f.db, { cycle: { start: '2026-08-24', end: '2026-09-23' }, sort: 'spend', query: '', today: '2026-09-20' });
    expect(d.storeNames).toEqual({ [doc]: 'Oost-West Supermarkt', [second]: 'Bakker de Vries', [both]: 'Kruidvat Veghel', [ruled]: 'Buurt Eigen' });
    expect(shops.find((s) => s.key === doc)!.name).toBe('Oost-West Supermarkt');
  });

  test('a handful of statements however long the list is', async () => {
    const { db, list, melk } = await fixture();
    for (let i = 0; i < 60; i++) await addItem(db, { listId: list, text: `item ${i}`, productId: i % 2 ? melk : null, origin: 'typed' }, NOW);
    const sql: string[] = [];
    const raw = (db as unknown as { $client: { prepare: (q: string) => unknown } }).$client;
    const orig = raw.prepare.bind(raw);
    raw.prepare = (q: string) => { sql.push(q); return orig(q); };
    await loadListDetail(db, list);
    raw.prepare = orig;
    expect(sql.length).toBeLessThanOrEqual(10);
  });
});

describe('useListDetail', () => {
  test('the sums and mode follow the items; a tick is optimistic and persists', async () => {
    const { db, list } = await fixture();
    mockDb = db;
    const a = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, NOW);
    await addItem(db, { listId: list, text: 'brood', productId: null, origin: 'typed' }, NOW);
    await updateItem(db, a, { plannedCents: 119 }, NOW);
    const { r } = await mount(list);
    expect(r.result.current.model).toMatchObject({ done: 0, total: 2, plannedCents: 119, paidCents: null, mode: 'open' });
    await act(async () => { await r.result.current.toggle(a); });
    await waitFor(() => expect(r.result.current.model!.done).toBe(1)); // the cached page was patched, not refetched
    expect((await listItems(db, list)).find((i) => i.id === a)).toMatchObject({ checked: 1 });
    expect((await listItems(db, list)).find((i) => i.id === a)!.checkedAt).toBeTruthy();
    await act(async () => { await r.result.current.toggle(a); });
    expect((await listItems(db, list)).find((i) => i.id === a)).toMatchObject({ checked: 0, checkedAt: null });
  });

  test('adding "melk" with a remembered link links the item', async () => {
    const { db, list, melk } = await fixture();
    mockDb = db;
    await setWordLink(db, 'melk', melk, 'manual', null);
    const { r } = await mount(list);
    let added: Awaited<ReturnType<typeof r.result.current.add>>;
    await act(async () => { added = await r.result.current.add('melk', { qty: 2 }); });
    expect(added!.kind).toBe('linked');
    expect((await listItems(db, list))[0]).toMatchObject({ text: 'melk', productId: melk, qty: 2, origin: 'typed' });
  });

  test('an unsure word is added as the words and asks which product; choosing remembers a manual link and links the item', async () => {
    const { db, list, penne, spaghetti } = await fixture();
    mockDb = db;
    const { r } = await mount(list);
    let added: Awaited<ReturnType<typeof r.result.current.add>>;
    await act(async () => { added = await r.result.current.add('pasta'); });
    expect(added!.kind).toBe('pick');
    if (added!.kind !== 'pick') throw new Error('unreachable');
    expect(added!.options.map((o) => o.productId).sort()).toEqual([penne, spaghetti].sort());
    expect((await listItems(db, list))[0]).toMatchObject({ text: 'pasta', productId: null });
    await act(async () => { await r.result.current.choose(added.itemId, spaghetti); });
    expect((await listItems(db, list))[0]).toMatchObject({ text: 'pasta', productId: spaghetti });
    expect(await wordLink(db, 'pasta')).toMatchObject({ productId: spaghetti, source: 'manual' });
  });

  test('a word that matches nothing is a free-text item; "keep my words" too', async () => {
    const { db, list } = await fixture();
    mockDb = db;
    const { r } = await mount(list);
    await act(async () => { expect((await r.result.current.add('zeepdispenser')).kind).toBe('free'); });
    await act(async () => { await r.result.current.addFree('  eigen woorden '); });
    expect((await listItems(db, list)).map((i) => [i.text, i.productId])).toEqual([['zeepdispenser', null], ['eigen woorden', null]]);
  });

  test('a product picked among the candidates is added and the typed word remembered as the owner\'s', async () => {
    const { db, list, melk } = await fixture();
    mockDb = db;
    const { r } = await mount(list);
    await act(async () => { await r.result.current.addProduct({ productId: melk, canonicalName: 'Halfvolle melk', unit: 'l' }, 'melk', { qty: 3 }); });
    expect((await listItems(db, list))[0]).toMatchObject({ text: 'Halfvolle melk', productId: melk, qty: 3, unit: 'l' });
    expect(await wordLink(db, 'melk')).toMatchObject({ productId: melk, source: 'manual' });
  });

  test('accepting a suggestion adds it as suggested; skipping hides it and it stays hidden after a refetch', async () => {
    const { db, list, melk, kaas } = await fixture();
    mockDb = db;
    const { wrapper, client } = setup();
    const r = await renderHook(() => ({ d: useListDetail(String(list)), due: useListSuggestions(String(list)) }), { wrapper });
    await waitFor(() => expect(r.result.current.due.length).toBe(2));
    expect(r.result.current.due.map((s) => s.productId).sort()).toEqual([melk, kaas].sort());
    await act(async () => { await r.result.current.d.acceptSuggestion(r.result.current.due.find((s) => s.productId === melk)!); });
    expect((await listItems(db, list))[0]).toMatchObject({ productId: melk, origin: 'suggested' });
    await act(async () => { await r.result.current.d.skipSuggestion(kaas); });
    await act(async () => { await client.invalidateQueries({ queryKey: ['listSuggestions'] }); await client.invalidateQueries({ queryKey: ['listDetail'] }); });
    await waitFor(() => expect(r.result.current.d.items).toHaveLength(1));
    await waitFor(() => expect(r.result.current.due).toEqual([]));
  });

  test('Done closes the list and creates the next, carrying the unticked; Use again copies every item', async () => {
    const { db, list } = await fixture();
    mockDb = db;
    const a = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, NOW);
    await addItem(db, { listId: list, text: 'brood', productId: null, origin: 'typed' }, NOW);
    await updateItem(db, a, { checked: 1 }, NOW);
    const { r } = await mount(list);
    let next: number | null = null;
    await act(async () => { next = await r.result.current.finish(); });
    expect((await getList(db, list))!.status).toBe('done');
    expect(next).not.toBeNull();
    expect((await listItems(db, next!)).map((i) => i.text)).toEqual(['brood']);
    // the finished list now reads as closed, and Use again copies all of it
    await waitFor(() => expect(r.result.current.model!.mode).toBe('closed'));
    let again = 0;
    await act(async () => { again = await r.result.current.reuse(); });
    expect((await listItems(db, again)).map((i) => [i.text, i.checked])).toEqual([['melk', 0], ['brood', 0]]);
  });

  test('settings: rename, rhythm, shopping day, stores, always, remove, delete', async () => {
    const { db, list } = await fixture();
    mockDb = db;
    const a = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, NOW);
    const b = await addItem(db, { listId: list, text: 'brood', productId: null, origin: 'typed' }, NOW);
    const { r } = await mount(list);
    await act(async () => {
      await r.result.current.rename('Voorraad');
      await r.result.current.setRhythm('month');
      await r.result.current.setShoppingDay('2026-09-25');
      await r.result.current.setStores(['lidl', 'jumbo']);
      await r.result.current.setAlways(a, true);
      await r.result.current.update(b, { qty: 2.5, unit: 'kg', always: false });
    });
    expect(await getList(db, list)).toMatchObject({ name: 'Voorraad', rhythm: 'month', shoppingDay: '2026-09-25', storeKeys: ['lidl', 'jumbo'] });
    expect((await listItems(db, list)).map((i) => [i.always, i.qty, i.unit])).toEqual([[1, 1, null], [0, 2.5, 'kg']]);
    await act(async () => { await r.result.current.remove(b); });
    expect((await listItems(db, list)).map((i) => i.id)).toEqual([a]);
    await act(async () => { await r.result.current.destroy(); });
    expect(await getList(db, list)).toBeNull();
    expect(await openLists(db)).toEqual([]);
  });

  test('a skipped suggestion of another list is untouched', async () => {
    const { db, list, kaas } = await fixture();
    const other = await createList(db, { name: 'B', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: [] }, NOW);
    await skipDue(db, other, kaas);
    expect((await suggestionsFor(db, list, TODAY)).map((s) => s.productId)).toContain(kaas);
  });

  test('the demo reads its frame by state and ticking only patches the cache', async () => {
    useSession.setState({ demo: true, state: null });
    const { wrapper } = setup();
    const r = await renderHook(() => useListDetail('weekboodschappen'), { wrapper });
    await waitFor(() => expect(r.result.current.model).toBeTruthy());
    expect(r.result.current.model).toMatchObject({ total: 12, done: 0, mode: 'open' });
    await act(async () => { await r.result.current.toggle(1); });
    await waitFor(() => expect(r.result.current.model!.done).toBe(1));
  });
});
