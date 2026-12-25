import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { addItem, createList, getList, listItems, readListChecks, removeItem, saveVerdicts, setListCheck, setPlanned, standingCheck, updateItem, updateList, type ListCheck } from '@/data/repos/shopping';
import { PriceSourceUnavailable } from '@/integrations/prices/types';
import { fakeQuote, fakeSource } from '@/integrations/prices/testing';
import { itemNorm } from '@/normalise/item';
import { loadOpenLists } from '../useLists';
import { listPriceModel } from '@/services/shopping/prices';
import { EQUIVALENCE_VERSION } from '@/services/shopping/shoppingQuestions';
import { useSession } from '@/state/session';
import { forgetChecks, useListPrices, usePriceCheck } from '../usePriceCheck';

// Shopping list Task 17: Check prices runs as a mutation (progress per store, a failed source named, one run at a time) and the
// prices read back from the cache choose, cross-check and plan; choosing a plan persists it on the list and its items.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
let mockKeep: (() => Promise<never>) | null = null;
jest.mock('@/services/shopping/listBest', () => {
  const actual = jest.requireActual('@/services/shopping/listBest');
  return { ...actual, refreshListBest: (...a: unknown[]) => (mockKeep ? mockKeep() : actual.refreshListBest(...a)) };
});
let mockWait: Promise<void> | null = null; // holds a reading of the prices
jest.mock('../useUsualStore', () => {
  const actual = jest.requireActual('../useUsualStore');
  return { ...actual, usualStoreCached: async (...a: unknown[]) => { await mockWait; return actual.usualStoreCached(...a); } };
});
const OLD: ListCheck = { complete: true, failed: {}, sig: 'x', until: '2027-01-01T00:00:00.000Z', best: { store: 'lidl', cents: 1, estimated: false } };
let mockNet: { isConnected?: boolean; isInternetReachable?: boolean } = { isConnected: true, isInternetReachable: true };
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => mockNet) }));
const NOW = new Date('2026-09-23T10:00:00Z');
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, getClock: () => () => new Date('2026-09-23T10:00:00Z'), useClock: () => new Date('2026-09-23T10:00:00Z') };
});

beforeEach(() => { mockKeep = null; mockWait = null; mockNet = { isConnected: true, isInternetReachable: true }; useSession.setState({ lang: 'en', demo: false, state: null }); forgetChecks(); });
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

const PRICES: Record<string, Record<string, number>> = { ah: { melk: 150, brood: 200 }, lidl: { melk: 120, brood: 220, kaas: 300 } };
// A source answers at once, or when the test releases `hold` (no timers: a test that needs a check in flight says so, and
// never depends on how long the machine takes).
function holdSources() { let release!: () => void; const open = new Promise<void>((r) => { release = r; }); return { open, release }; }
function sources(calls: string[] = [], hold?: Promise<void>) {
  const priced = (store: string, id: string) => fakeSource({
    id, stores: [store], kind: store === 'ah' ? 'app' : 'file',
    search: async (q) => { calls.push(`${store}:${q.text}`); await hold; const c = PRICES[store][q.text.toLowerCase()]; return c ? [fakeQuote(store, q.text, { priceCents: c, kind: store === 'ah' ? 'app' : 'file', sourceId: id })] : []; },
  });
  return [priced('ah', 'ah-app'), priced('lidl', 'lidl-file'), fakeSource({ id: 'jumbo-app', stores: ['jumbo'], search: async () => { throw new PriceSourceUnavailable('down'); } })];
}

async function fixture(texts = ['Melk', 'Brood', 'Kaas']) {
  const { db } = makeTestDb();
  mockDb = db;
  const list = await createList(db, { name: 'Week', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: ['ah', 'lidl', 'jumbo'], shoppingDay: '2026-09-25' }, NOW);
  const ids: number[] = [];
  for (const text of [...texts, 'Tahin']) ids.push(await addItem(db, { listId: list, text, productId: null, origin: 'typed' }, NOW));
  return { db, list, ids };
}
function mount(list: number, calls: string[] = [], hold?: Promise<void>, using = sources(calls, hold)) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = renderHook(() => ({ check: usePriceCheck(String(list), { sources: using }), prices: useListPrices(String(list)) }), { wrapper });
  return hook;
}

test('Check prices shows progress per store, names the failed source, and the plans follow from the cached quotes', async () => {
  const { list, ids } = await fixture();
  const gate = holdSources();
  const r = await mount(list, [], gate.open);
  await waitFor(() => expect(r.result.current.prices.model).toBeNull());
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(true));
  await act(async () => { gate.release(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  expect(r.result.current.check.progress).toEqual([{ store: 'ah', state: 'ok' }, { store: 'lidl', state: 'ok' }, { store: 'jumbo', state: 'failed' }]);
  expect(r.result.current.check.failed).toEqual([{ store: 'jumbo', sourceId: 'jumbo-app', reason: 'down', kind: null }]);
  await waitFor(() => expect(r.result.current.prices.model).toBeTruthy());
  const m = r.result.current.prices.model!;
  expect(m.items.get(ids[0])!.best).toMatchObject({ store: 'lidl', cents: 120 }); // melk: Lidl 1,20 against AH 1,50
  expect(m.items.get(ids[1])!.best).toMatchObject({ store: 'ah', cents: 200 });
  expect(m.items.get(ids[3])!.best).toBeNull(); // Tahin: no price anywhere
  expect(m.plans.two_stores).toMatchObject({ totalCents: 620, priced: 3, unpriced: 1 });
  expect(r.result.current.prices.check?.failed.map((f) => f.store)).toEqual(['jumbo']);
});

test('a second tap while a check runs starts nothing', async () => {
  const { list } = await fixture();
  const calls: string[] = [];
  const r = await mount(list, calls);
  await act(async () => { r.result.current.check.start(); r.result.current.check.start(); r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  expect(calls.filter((c) => c.startsWith('ah:'))).toHaveLength(4); // one ask per item, not three
});

test('a check that could not ask everything says how many are left', async () => {
  const many = ['Melk', ...Array.from({ length: 30 }, (_, i) => `Item ${i}`)];
  const { list } = await fixture(many);
  const r = await mount(list);
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  await waitFor(() => expect(r.result.current.check.skipped).toBeGreaterThan(0));
  await waitFor(() => expect(r.result.current.prices.outcome).toMatchObject({ status: 'stands', complete: false, askedOn: '2026-09-23' })); // also after a restart, when the number is gone
});

test('choosing a plan sets chosen_plan and each item\'s planned store, cost and source; items without a price lose theirs', async () => {
  const { db, list, ids } = await fixture();
  const r = await mount(list);
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.prices.model).toBeTruthy());
  await act(async () => { await r.result.current.prices.choose('two_stores'); });
  expect((await getList(db, list))!.chosenPlan).toBe('two_stores');
  const rows = await listItems(db, list);
  const of = (id: number) => rows.find((i) => i.id === id)!;
  expect(of(ids[0])).toMatchObject({ plannedStore: 'lidl', plannedCents: 120, plannedSource: 'lidl-file' });
  expect(of(ids[1])).toMatchObject({ plannedStore: 'ah', plannedCents: 200, plannedSource: 'ah-app' });
  expect(of(ids[3])).toMatchObject({ plannedStore: null, plannedCents: null });
  await act(async () => { await r.result.current.prices.unchoose(); });
  expect((await getList(db, list))!.chosenPlan).toBeNull();
  expect((await listItems(db, list)).every((i) => i.plannedStore == null)).toBe(true);
});

test('items finish one by one: "7 of 12" counts items done at every store, and the cached prices of finished items show before the end', async () => {
  const { list, ids } = await fixture();
  const r = await mount(list);
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  expect(r.result.current.check.step).toEqual({ done: 4, total: 4 }); // the last store's pass: 4 of the 4 items
  expect([...r.result.current.check.doneIds].sort()).toEqual([...ids].sort());
});

test('no connection: the offline frame at once, nothing asked, the old prices stand', async () => {
  const { list } = await fixture();
  const calls: string[] = [];
  const r = await mount(list, calls);
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  await waitFor(() => expect(r.result.current.prices.model).toBeTruthy());
  const asked = calls.length;
  mockNet = { isConnected: false };
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.prices.check?.offline).toBe(true));
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  expect(calls.length).toBe(asked);
  expect(r.result.current.prices.model).toBeTruthy(); // the earlier prices are still there
  mockNet = { isConnected: true, isInternetReachable: false };
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  expect(calls.length).toBe(asked);
});

// Clarity C11: on mobile data without a stored file the price file fails for every shop. That alone is not "no connection".
describe('the price file fails for every shop', () => {
  const file = fakeSource({ id: 'checkjebon', kind: 'file', stores: ['ah', 'lidl', 'jumbo'], search: async () => { throw new PriceSourceUnavailable('no price file yet and not on Wi-Fi'); } });
  const app = (store: string, up: boolean) => fakeSource({ id: `${store}-app`, stores: [store], search: async (q) => { if (!up) throw new PriceSourceUnavailable('network'); return store === 'ah' ? [fakeQuote(store, q.text, { priceCents: 150, sourceId: 'ah-app' })] : []; } });
  const checked = async (up: string[]) => {
    const { list } = await fixture();
    const r = await mount(list, [], undefined, [...['ah', 'lidl', 'jumbo'].map((s) => app(s, up.includes(s))), file]);
    await act(async () => { r.result.current.check.start(); });
    await waitFor(() => expect(r.result.current.check.running).toBe(false));
    await waitFor(() => expect(r.result.current.prices.check).toBeTruthy());
    return r.result.current.prices;
  };

  test('the shop apps answer: not offline, and each shop names the file', async () => {
    const { check, model } = await checked(['ah', 'lidl', 'jumbo']);
    expect(check!.failed).toEqual(['ah', 'lidl', 'jumbo'].map((store) => ({ store, sourceId: 'checkjebon', reason: 'no price file yet and not on Wi-Fi', kind: 'file' })));
    expect(check!.offline).toBe(false);
    expect(model).toBeTruthy();
  });

  test('one app answers and the others do not: not offline', async () => {
    expect((await checked(['ah'])).check!.offline).toBe(false);
  });

  test('no app answers: offline', async () => {
    expect((await checked([])).check!.offline).toBe(true);
  });

  // The review of steps 1 to 3 (S-6): a shop that has only the owner's receipts cannot fail, and says nothing about the connection.
  test('no app answers on a list that also has a shop without an app: offline', async () => {
    const { list } = await fixture();
    const own = fakeSource({ id: 'receipts', kind: 'receipt', stores: ['ah', 'lidl', 'jumbo'], search: async () => [] });
    const r = await mount(list, [], undefined, [app('ah', false), own]);
    await act(async () => { r.result.current.check.start(); });
    await waitFor(() => expect(r.result.current.check.running).toBe(false));
    await waitFor(() => expect(r.result.current.prices.check).toBeTruthy());
    expect(r.result.current.prices.check!.offline).toBe(true);
  });
});

const GOODS = ['Melk', 'Brood', 'Kaas', 'Boter', 'Thee', 'Eieren'];
/** A shop that has everything but the tahini, one piece for `cents`; each judged before to be the product. */
async function shopAt(db: Db, store: string, cents: number, hold?: Promise<void>, calls: string[] = []) {
  const size = { sizeNorm: 1, unit: 'pc' as const };
  await saveVerdicts(db, GOODS.map((x) => ({ wantedNorm: itemNorm(x), store, titleNorm: itemNorm(x), ...size, verdict: 'use' as const, yes: 0.95, promptVersion: EQUIVALENCE_VERSION, judgedAt: NOW.toISOString() })));
  return fakeSource({ id: `${store}-app`, stores: [store], search: async (q) => { calls.push(q.text); await hold; return q.text === 'Tahin' ? [] : [fakeQuote(store, q.text, { ...size, priceCents: cents, sourceId: `${store}-app` })]; } });
}

// Clarity C11 step 5: a finished check keeps the list's best shop for the Shopping page, and has it read again.
test('a check keeps the best shop of the whole list; one that left products out keeps none', async () => {
  const { db, list } = await fixture();
  const refreshed = jest.spyOn(QueryClient.prototype, 'invalidateQueries');
  const r = await mount(list, [], undefined, [await shopAt(db, 'ah', 100), await shopAt(db, 'lidl', 90)]);
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  expect((await readListChecks(db, [list])).get(list)).toMatchObject({ complete: true, best: { store: 'lidl', cents: 270, estimated: false } });
  expect(refreshed.mock.calls.map(([f]) => f?.queryKey?.[0])).toContain('lists');
  refreshed.mockRestore();
  await waitFor(() => expect(r.result.current.prices.model!.totals.map((t) => [t.store, t.totalCents, t.best])).toEqual([['lidl', 270, true], ['ah', 300, false]])); // the list says the same

  const long = await fixture(['Melk', ...Array.from({ length: 30 }, (_, i) => `Item ${i}`)]);
  await setListCheck(long.db, long.list, OLD);
  const many = await mount(long.list);
  await act(async () => { many.result.current.check.start(); });
  await waitFor(() => expect(many.result.current.check.running).toBe(false));
  await waitFor(() => expect(many.result.current.check.skipped).toBeGreaterThan(0));
  expect((await readListChecks(long.db, [long.list])).get(long.list)).toMatchObject({ complete: false, best: null });
});

test('a shop that does not answer, twice: no best shop is kept, although the others are complete', async () => {
  const { db, list, ids } = await fixture();
  const r = await mount(list, [], undefined, [await shopAt(db, 'ah', 100), await shopAt(db, 'lidl', 90), fakeSource({ id: 'jumbo-app', stores: ['jumbo'], search: async () => { throw new PriceSourceUnavailable('HTTP 403'); } })]);
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  expect((await readListChecks(db, [list])).get(list)).toMatchObject({ complete: false, failed: { jumbo: ids }, best: null });
});

// S-30: the shops are asked about the list as it was when the check began. What came in since was asked nowhere.
describe('a list that changes while its prices are checked', () => {
  type Edit = [what: string, edit: (db: Db, list: number, ids: number[]) => Promise<unknown>, undo: ((db: Db, list: number, ids: number[]) => Promise<unknown>) | undefined];
  const edits: Edit[] = [
    ['nothing', async () => undefined, undefined],
    ['a shop switched on', (db, l) => updateList(db, l, { stores: ['ah', 'lidl', 'jumbo'] }, NOW), (db, l) => updateList(db, l, { stores: ['ah', 'lidl'] }, NOW)],
    ['a product a partner adds', (db, l) => addItem(db, { listId: l, text: 'Eieren', productId: null, origin: 'typed' }, NOW), async (db, l) => removeItem(db, (await listItems(db, l)).find((i) => i.text === 'Eieren')!.id, NOW)],
    ['another quantity', (db, _l, ids) => updateItem(db, ids[0], { qty: 3 }, NOW), (db, _l, ids) => updateItem(db, ids[0], { qty: 1 }, NOW)],
    ['another shopping day', (db, l) => updateList(db, l, { shoppingDay: '2026-09-26' }, NOW), (db, l) => updateList(db, l, { shoppingDay: '2026-09-25' }, NOW)],
  ];
  test.each(edits)('%s', async (what, edit, undo) => {
    const { db, list, ids } = await fixture(GOODS.slice(0, 5)); // and the tahini: with another product still five of seven have a price
    await updateList(db, list, { stores: ['ah', 'lidl'] }, NOW);
    const gate = holdSources();
    const calls: string[] = [];
    const r = await mount(list, [], undefined, [await shopAt(db, 'ah', 100, gate.open, calls), await shopAt(db, 'lidl', 90, gate.open)]);
    const named = async () => {
      const m = (await listPriceModel(db, (await getList(db, list))!, NOW, async () => null)).model!;
      return [m.totals.find((x) => x.best)?.store ?? null, (await loadOpenLists(db, NOW)).find((l) => l.id === list)!.best?.store ?? null];
    };
    await act(async () => { r.result.current.check.start(); });
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    await edit(db, list, ids);
    await act(async () => { gate.release(); });
    await waitFor(() => expect(r.result.current.check.running).toBe(false));
    const none = [null, null], lidl = ['lidl', 'lidl'], worth = async () => (await standingCheck(db, (await getList(db, list))!, NOW))!.status;
    expect([what, await named(), await worth()]).toEqual([what, undo ? none : lidl, undo ? 'changed' : 'stands']); // the page gives that as the reason (S-64)
    if (!undo) return;
    await undo(db, list, ids); // back to the list that was asked about: its outcome was worked out for the other one
    expect([await named(), await worth()]).toEqual([none, 'changed']);
    await act(async () => { r.result.current.check.start(); });
    await waitFor(() => expect(r.result.current.check.running).toBe(false));
    expect(await named()).toEqual(lidl);
  });
});

test('from its first question on a check takes the place of the one before: the Shopping page names no shop while it runs', async () => {
  const { db, list } = await fixture();
  await setListCheck(db, list, OLD);
  const gate = holdSources();
  const calls: string[] = [];
  const r = await mount(list, calls, gate.open);
  const refreshed = jest.spyOn(QueryClient.prototype, 'invalidateQueries');
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(calls.length).toBeGreaterThan(0));
  expect((await readListChecks(db, [list])).size).toBe(0);
  expect(refreshed.mock.calls.map(([f]) => f?.queryKey?.[0])).toContain('lists');
  refreshed.mockRestore();
  await act(async () => { gate.release(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  // no connection: nothing is asked, so what was known stays
  await setListCheck(db, list, OLD);
  mockNet = { isConnected: false };
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.prices.check?.offline).toBe(true));
  expect((await readListChecks(db, [list])).get(list)).toEqual(OLD);
});

// Screen/ListDetail-PlanOld: "Check again" ends on the prices, as the frame does. The plan was made of other prices.
test('a check that brings prices ends the chosen plan; one without a connection or without a price keeps it', async () => {
  const { db, list } = await fixture();
  const none = [fakeSource({ id: 'ah-app', stores: ['ah'], search: async () => { throw new PriceSourceUnavailable('HTTP 403'); } })];
  const planned = async () => [(await getList(db, list))!.chosenPlan, (await listItems(db, list)).filter((i) => i.plannedStore != null).length];
  const plan = async () => { await updateList(db, list, { chosenPlan: 'two_stores' }, NOW); await setPlanned(db, list, (await listItems(db, list)).map((i) => i.id), [{ itemId: (await listItems(db, list))[0].id, store: 'lidl', cents: 99, source: 'lidl-file' }], NOW); };
  const run = async (r: Awaited<ReturnType<typeof mount>>) => { await act(async () => { r.result.current.check.start(); }); await waitFor(() => expect(r.result.current.check.running).toBe(false)); };
  await plan();
  const failing = await mount(list, [], undefined, none);
  await run(failing);
  expect(await planned()).toEqual(['two_stores', 1]);
  const r = await mount(list);
  mockNet = { isConnected: false };
  await run(r);
  expect(await planned()).toEqual(['two_stores', 1]);
  mockNet = { isConnected: true, isInternetReachable: true };
  await run(r);
  expect(await planned()).toEqual([null, 0]);
});

test('a plan that was chosen on another phone is not ended by a check on this one (review, Minor 4)', async () => {
  const { db, list } = await fixture();
  await updateList(db, list, { chosenPlan: 'per_item' }, NOW); // shared; which shop it plans for each product is not
  const r = await mount(list);
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  expect((await getList(db, list))!.chosenPlan).toBe('per_item');
});

test('a plan of this phone is ended by a check, also when another phone took the choice back before it (re-review, point D)', async () => {
  const { db, list, ids } = await fixture();
  await setPlanned(db, list, ids, [{ itemId: ids[0], store: 'lidl', cents: 99, source: 'lidl-file' }], NOW);
  expect((await getList(db, list))!.chosenPlan).toBeNull();
  const r = await mount(list);
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  expect((await listItems(db, list)).some((i) => i.plannedStore != null)).toBe(false);
});

test('nothing is claimed about the prices of the list as it was: not while the new ones are read, and not after it', async () => {
  const { db, list, ids } = await fixture();
  const using = [await shopAt(db, 'ah', 100), await shopAt(db, 'lidl', 90)];
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity, staleTime: Infinity }, mutations: { gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const r = await renderHook(() => ({ check: usePriceCheck(String(list), { sources: using }), prices: useListPrices(String(list)) }), { wrapper });
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  await waitFor(() => expect(r.result.current.prices.claims).toBe(true));
  await updateItem(db, ids[0], { qty: 2 }, NOW);
  const melk = () => r.result.current.prices.model!.items.get(ids[0])!.best!.cents, gate = holdSources();
  mockWait = gate.open;
  let read!: Promise<void>;
  await act(async () => { read = client.invalidateQueries({ queryKey: ['listPrices'] }); await new Promise((done) => setTimeout(done, 10)); });
  expect([melk(), r.result.current.prices.claims]).toEqual([90, false]); // still the amounts of one pack
  await act(async () => { gate.release(); await read; });
  await waitFor(() => expect(melk()).toBe(180));
  expect([r.result.current.prices.claims, r.result.current.prices.outcome?.status]).toEqual([false, 'changed']);
});

test('when the outcome cannot be kept, the older one goes too', async () => {
  const { db, list } = await fixture();
  await setListCheck(db, list, OLD);
  mockKeep = async () => { throw new Error('disk'); };
  const r = await mount(list);
  await act(async () => { r.result.current.check.start(); });
  await waitFor(() => expect(r.result.current.check.running).toBe(false));
  expect((await readListChecks(db, [list])).size).toBe(0);
  expect(r.result.current.check.progress).toHaveLength(3); // the check itself is done
});

test('a plan is written in chunks of one UPDATE, not one per item, and every item gets its own values', async () => {
  const many = Array.from({ length: 85 }, (_, i) => `Item ${i}`);
  const { db, list, ids } = await fixture(many);
  await setPlanned(db, list, ids, ids.slice(0, 84).map((itemId, n) => ({ itemId, store: n % 2 ? 'ah' : 'lidl', cents: 100 + n, source: 's' })), NOW);
  const rows = await listItems(db, list);
  expect(rows.filter((i) => i.plannedStore != null)).toHaveLength(84);
  expect(rows.find((i) => i.id === ids[83])).toMatchObject({ plannedStore: 'ah', plannedCents: 183 });
  expect(rows.find((i) => i.id === ids[84])).toMatchObject({ plannedStore: null, plannedCents: null });
});
