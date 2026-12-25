import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { seedDemo } from '@/data/demo/seed';
import { accounts, budgets, commitments } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { cashLog, merchantAliases, receiptItems, receipts, shareSplits, transactions } from '@/data/schema';
import { usePeriod } from '@/state/period';
import { useSession } from '@/state/session';
import { formatDay } from '@/lib/dates';
import { eq } from 'drizzle-orm';
import { invalidate, qk, rootsReading, WRITE_AREAS, type WriteKind } from '../queryKeys';
import { useCategory } from '../useCategory';
import { categoryTotals } from '@/data/repos/money';
import { paidLines } from '@/data/repos/products';
import { cancelWaitingOrder, uncancelOrder } from '@/data/repos/receipts';
import { resolvePeriod, THIS_PERIOD } from '@/engine/period';
import { useChanged } from '../useChanged';
import { useExplain } from '../useExplain';
import { useMoney, type MoneyList } from '../useMoney';
import { useProductPrices } from '../useProductPrices';
import { useReceiptsList, type ReceiptsFilters } from '../useReceiptsList';
import { useResolvedPeriod } from '../useResolvedPeriod';
import { useAnswerSuggestion } from '../useStoreDetail';
import { useMergeStores, useRenameStore, useSetStoreCategory, useSplitKeys } from '../useStoreWrites';

const DAY = new Date('2026-09-13T12:00:00+02:00');
let mockNow = DAY;
let mockDb: unknown;
let mockReads = 0;
jest.mock('@/data/db', () => ({ getDb: () => { mockReads++; return mockDb; } }));
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), useClock: () => mockNow, getClock: () => () => mockNow }));

beforeEach(() => { mockNow = DAY; usePeriod.getState().reset(); useSession.setState({ lang: 'en', demo: false, state: null }); mockReads = 0; });

const clients: QueryClient[] = [];
afterEach(() => { while (clients.length) clients.pop()!.clear(); });
function wrapper(client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } })) {
  clients.push(client);
  return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
}
async function loaded<T extends { data?: unknown }>(hook: () => T, client?: QueryClient) {
  const r = await renderHook(hook, { wrapper: wrapper(client) });
  await waitFor(() => expect(r.result.current.data).toBeDefined());
  return r;
}

/** Money on a list tab, once that list is read. */
async function tab(list: Exclude<MoneyList, 'category'>, client?: QueryClient) {
  const r = await loaded(() => useMoney(list), client);
  await waitFor(() => expect(r.result.current.data![`${list}s`]).toBeDefined());
  return r;
}

async function ledger() {
  const { db, raw } = makeTestDb();
  const seeded = await seedMoney(db);
  await setSetting(db, 'payday', 24);
  mockDb = db;
  let n = 0;
  /** A receipt with its lines: [product name or null, cents, quantity, unit]. */
  const receipt = async (merchant: string, day: string, lines: [string | null, number, number?, ('kg' | 'l' | 'pc')?][], o: { txId?: number; source?: string; subcategoryId?: number } = {}) => {
    n++;
    const [r] = await db.insert(receipts).values({ source: o.source ?? 'photo', externalId: `h${n}`, merchant, purchasedAt: `${day}T10:00:00.000Z`, totalCents: lines.reduce((a, l) => a + l[1], 0), transactionId: o.txId ?? null, rawJson: '{}', status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
    for (const [name, cents, qty, unit] of lines) {
      let productId: number | null = null;
      if (name) {
        raw.prepare('insert or ignore into products (subcategory_id, canonical_name, unit, created_at) values (?, ?, ?, ?)').run(o.subcategoryId ?? 1, name, unit ?? null, 't');
        productId = (raw.prepare('select id from products where canonical_name = ?').get(name) as { id: number }).id;
      }
      await db.insert(receiptItems).values({ receiptId: r.id, name: name ?? 'ding', lineTotalCents: cents, productId, subcategoryId: name ? o.subcategoryId ?? 1 : null, quantityNorm: qty ?? null, unitNorm: unit ?? null });
    }
    if (o.txId) await db.update(transactions).set({ receiptId: r.id }).where(eq(transactions.id, o.txId));
    return r.id;
  };
  return { db, raw, receipt, ...seeded };
}

describe('the period picker', () => {
  test('no period before the first booking, no next one on the current period', async () => {
    await ledger(); // the first booking is 24 Jul
    const r = await loaded(() => useResolvedPeriod());
    expect(r.result.current).toMatchObject({ label: '24 Aug – 23 Sep', household: false });
    expect(r.result.current.periods).toEqual([{ sel: { kind: 'cycle', offset: 0 }, label: '24 Aug – 23 Sep' }, { sel: { kind: 'cycle', offset: -1 }, label: '24 Jul – 23 Aug' }]);
    await act(async () => r.result.current.next());
    expect(usePeriod.getState().sel).toEqual({ kind: 'cycle', offset: 0 });
    await act(async () => r.result.current.prev());
    await waitFor(() => expect(r.result.current.label).toBe('24 Jul – 23 Aug'));
    await act(async () => r.result.current.prev());
    expect(usePeriod.getState().sel).toEqual({ kind: 'cycle', offset: -1 });
    await act(async () => r.result.current.next());
    await waitFor(() => expect(r.result.current.label).toBe('24 Aug – 23 Sep'));
  });

  test('a link opens the period it names; one that names none changes nothing', async () => {
    await ledger();
    const r = await loaded(() => useResolvedPeriod());
    await act(async () => r.result.current.openLink('2026-07-24'));
    expect(r.result.current.label).toBe('24 Jul – 23 Aug');
    for (const bad of ['nonsense', '2026-10-24', '2020-01-24']) await act(async () => r.result.current.openLink(bad));
    expect(usePeriod.getState().sel).toEqual({ kind: 'cycle', offset: -1 });
    await act(async () => r.result.current.openLink('current'));
    expect(r.result.current.label).toBe('24 Aug – 23 Sep');
  });

  test('an empty ledger: this period, both arrows off', async () => {
    mockDb = makeTestDb().db;
    const r = await loaded(() => useResolvedPeriod());
    expect(r.result.current.data).toMatchObject({ canPrev: false, canNext: false });
    expect(r.result.current.periods).toHaveLength(1);
  });

  test("the demo: the frames' twelve periods, no database, a household", async () => {
    useSession.setState({ demo: true });
    const r = await loaded(() => useResolvedPeriod());
    expect(mockReads).toBe(0);
    expect(r.result.current.periods).toHaveLength(12);
    expect(r.result.current.periods[11].label).toBe('24 Sep – 23 Oct');
    expect(r.result.current.household).toBe(true);
  });

  test('a language switch renames the period', async () => {
    useSession.setState({ demo: true });
    const r = await loaded(() => useResolvedPeriod());
    await act(async () => useSession.setState({ lang: 'nl' }));
    expect(r.result.current.label).toBe('24 aug – 23 sep');
  });
});

describe('receipts', () => {
  const all = async (filters: ReceiptsFilters = {}) => {
    const r = await loaded(() => useReceiptsList(filters));
    while (r.result.current.hasNextPage) {
      const pages = r.result.current.data!.pages.length;
      await act(async () => { await r.result.current.fetchNextPage(); });
      await waitFor(() => expect(r.result.current.data!.pages.length).toBe(pages + 1));
    }
    return r.result.current.data!.pages;
  };

  test('pages never repeat or skip a row, also when many share one moment', async () => {
    const { receipt } = await ledger();
    const ids: number[] = [];
    for (let i = 0; i < 45; i++) ids.push(await receipt('Lidl', i % 2 ? '2026-09-10' : '2026-09-11', [[null, 100 + i]]));
    await receipt('Lidl', '2026-08-23', [[null, 1]]); // the period before
    const pages = await all();
    expect(pages.map((p) => p.items.length)).toEqual([20, 20, 5]);
    const got = pages.flatMap((p) => p.items.map((i) => i.id));
    expect(got).toHaveLength(45);
    expect([...got].sort((a, b) => a - b)).toEqual(ids);
  });

  test('every receipt whatever the Money choice; the row is composed for the language', async () => {
    const { receipt } = await ledger();
    await receipt('AH to go', '2026-09-10', [[null, 250]]);
    usePeriod.getState().setScope('shared');
    useSession.setState({ lang: 'ar' });
    const [page] = await all();
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ title: '\u2068AH to go\u2069', linked: false, refunded: false });
    expect(JSON.stringify(clients.at(-1)!.getQueryCache().getAll().map((q) => q.queryKey))).not.toContain('shared');
  });

  test("the demo's rows, filtered as the reader filters; no database", async () => {
    useSession.setState({ demo: true });
    const titles = async (f: ReceiptsFilters) => (await all(f))[0].items.map((i) => i.title);
    expect(await titles({})).toEqual(['Lidl', 'bol.com', 'Thuisbezorgd', 'Albert Heijn', 'Jumbo', 'Bakkerij Van Dijk', 'Coolblue']);
    expect(await titles({ source: 'email' })).toEqual(['bol.com', 'Thuisbezorgd', 'Coolblue']);
    expect(await titles({ source: 'shop' })).toEqual(['Lidl', 'Albert Heijn']);
    expect(await titles({ source: 'scan' })).toEqual(['Jumbo']);
    expect(await titles({ source: 'hand' })).toEqual(['Bakkerij Van Dijk']);
    expect(await titles({ linked: false })).toEqual(['bol.com', 'Bakkerij Van Dijk']);
    expect(await titles({ search: 'cool' })).toEqual(['Coolblue']);
    expect(mockReads).toBe(0);
  });
});

describe('a product', () => {
  test('one shop for every spelling: a linked receipt is its debit\'s shop, the others join by name and alias', async () => {
    const { db, receipt, tx } = await ledger();
    const debit = await tx('2026-09-09', -100, 'name:ALBERT HEIJN', { category: 'boodschappen', name: 'Albert Heijn' });
    await receipt('AH', '2026-09-09', [['melk', 100, 1, 'l']], { txId: debit });
    await receipt('Albert Heijn 1633', '2026-09-11', [['melk', 90, 1, 'l']]);
    await receipt('AH to go', '2026-09-12', [['melk', 120, 1, 'l']]);
    await db.insert(merchantAliases).values({ aliasKey: 'name:AH TO GO', merchantKey: 'name:ALBERT HEIJN', source: 'manual', createdAt: 't' });
    await receipt('Lidl', '2026-07-30', [['melk', 80, 1, 'l']]);
    const m = (await loaded(() => useProductPrices('melk'))).result.current.data!;
    expect(m.shops.map((s) => [s.key, s.name])).toEqual([['name:ALBERT HEIJN', 'Albert Heijn'], ['name:LIDL', 'Lidl']]);
    expect(m.shops[0]).toMatchObject({ cents: 120, unit: 'l', unitLabel: 'per litre', dateLabel: 'Price on 12 Sep', fromMonth: "Sep '26", cheapest: false });
    expect(m.shops[1]).toMatchObject({ cents: 80, fromMonth: "Jul '26", fromCents: 80, cheapest: true });
    expect([m.categoryKey, m.categoryLabel]).toEqual(['boodschappen', 'Groceries']);
  });

  test('a shop without a unit has none, and one shop alone is not called the cheapest', async () => {
    const { receipt } = await ledger();
    await receipt('Lidl', '2026-09-10', [['brood', 180]]);
    const m = (await loaded(() => useProductPrices('brood'))).result.current.data!;
    expect(m.shops).toEqual([expect.objectContaining({ unit: null, unitLabel: null, cheapest: false, cents: 180 })]);
  });

  test('a product never bought has no shops and no Bought row', async () => {
    await ledger();
    const m = (await loaded(() => useProductPrices('kaas'))).result.current.data!;
    expect(m).toMatchObject({ title: 'kaas', shops: [], boughtLabel: null, categoryKey: null });
  });

  test('reads this period and the twelve before it, whatever period the picker shows', async () => {
    const { receipt } = await ledger();
    await receipt('Lidl', '2026-09-10', [['melk', 90]]);
    await receipt('Jumbo', '2026-08-01', [['melk', 70]]);
    await receipt('Aldi', '2026-04-25', [['melk', 60]]);
    const now = (await loaded(() => useProductPrices('melk'))).result.current.data!;
    expect(now.shops.map((s) => [s.name, s.cents, s.cheapest])).toEqual([['Aldi', 60, false], ['Jumbo', 70, true], ['Lidl', 90, false]]); // Aldi's price is of April: shown, and no price of now
    for (const sel of [{ kind: 'range', from: '2026-09-01', to: '2026-09-13' }, { kind: 'cycle', offset: -1 }] as const) {
      usePeriod.getState().set(sel);
      expect((await loaded(() => useProductPrices('melk'))).result.current.data).toEqual(now);
    }
  });

  test('a bonus does not make a shop the cheapest now: coffee at € 4,79 less € 2,00 against € 3,99, and the history keeps what was paid', async () => {
    const { raw, receipt } = await ledger();
    const bonus = await receipt('Albert Heijn', '2026-09-10', [['koffie', 479]], { source: 'ah' });
    raw.prepare('update receipt_items set discount_cents = 200 where receipt_id = ?').run(bonus);
    await receipt('Lidl', '2026-09-11', [['koffie', 399]]);
    const m = (await loaded(() => useProductPrices('koffie'))).result.current.data!;
    expect(m.shops.map((s) => [s.name, s.cents, s.cheapest, s.points, s.fromCents])).toEqual([['Albert Heijn', 479, false, [279], 279], ['Lidl', 399, true, [399], 399]]);
  });

  // Ruling S-10. The list reads paidLines: both sides of one condition are checked here, for every reason to doubt a line.
  test.each([
    ['a guessed product', 'update receipt_items set needs_review = 1 where receipt_id = ?'],
    ['a receipt that does not add up', `update receipts set check_note = '{"reason":"sum_mismatch","diffCents":300}' where id = ?`],
    ['a day still to come', `update receipts set purchased_at = '2026-09-14T10:00:00.000Z' where id = ?`],
  ])('a misread € 0,99 beside a sure € 3,99: no badge on the doubted one, no price on a list, and both in the history (%s)', async (_why, doubt) => {
    const { db, raw, receipt } = await ledger();
    await receipt('Albert Heijn', '2026-09-09', [['koffie', 399]]);
    raw.prepare(doubt).run(await receipt('Lidl', '2026-09-10', [['koffie', 99]]));
    const shops = async () => (await loaded(() => useProductPrices('koffie'))).result.current.data!.shops.map((s) => [s.name, s.cents, s.cheapest, s.points]);
    expect(await shops()).toEqual([['Albert Heijn', 399, false, [399]], ['Lidl', 99, false, [99]]]); // one sure price is compared with nothing
    expect((await paidLines(db, { product: 'koffie' }, { from: '2026-06-15', to: '2026-09-13' })).map((l) => l.chain)).toEqual(['ah']);
    await receipt('Jumbo', '2026-09-08', [['koffie', 450]]);
    expect(await shops()).toEqual([['Albert Heijn', 399, true, [399]], ['Jumbo', 450, false, [450]], ['Lidl', 99, false, [99]]]);
  });

  // Main strikes such an order since C6, so its lines were never paid. It stays in the history, as every struck order does.
  test('an order that was cancelled before it was paid is no price; when it goes on after all, it is one again', async () => {
    const { db, receipt } = await ledger();
    await receipt('Albert Heijn', '2026-09-09', [['koffie', 399]]);
    await receipt('Jumbo', '2026-09-08', [['koffie', 450]]);
    const order = await receipt('Lidl', '2026-09-10', [['koffie', 99]], { source: 'mail' });
    const read = async () => [
      (await loaded(() => useProductPrices('koffie'))).result.current.data!.shops.filter((s) => s.cheapest).map((s) => s.name),
      (await paidLines(db, { product: 'koffie' }, { from: '2026-06-15', to: '2026-09-13' })).map((l) => l.chain),
    ];
    const paid = [['Lidl'], ['lidl', 'ah', 'jumbo']];
    expect(await read()).toEqual(paid);
    expect(await cancelWaitingOrder(db, order, '2026-09-11', '2026-09-11T08:00:00.000Z')).toBe(true);
    expect(await read()).toEqual([['Albert Heijn'], ['ah', 'jumbo']]);
    await uncancelOrder(db, order);
    expect(await read()).toEqual(paid);
  });

  test('"Cheapest now" is among the prices of the last 90 days: on the 90th day a price counts, the day after it does not', async () => {
    const { receipt } = await ledger();
    await receipt('Aldi', '2026-06-15', [['melk', 60]]); // 90 days before 13 Sep
    await receipt('Lidl', '2026-09-10', [['melk', 90]]);
    const cheapest = async () => (await loaded(() => useProductPrices('melk'))).result.current.data!.shops.filter((s) => s.cheapest).map((s) => s.name);
    expect(await cheapest()).toEqual(['Aldi']);
    mockNow = new Date('2026-09-14T12:00:00+02:00');
    expect(await cheapest()).toEqual([]); // one shop is left to compare: no badge
  });

  test("the demo: the frames' milk, and the empty frame", async () => {
    useSession.setState({ demo: true });
    const m = (await loaded(() => useProductPrices('Melk'))).result.current.data!;
    expect(m).toMatchObject({ title: 'Milk', categoryLabel: 'Groceries', boughtLabel: '4× per period' });
    expect(m.shops.map((s) => [s.name, s.cents, s.unitLabel, s.dateLabel, s.fromMonth, s.cheapest])).toEqual([
      ['Albert Heijn', 86, 'per litre', 'Price on 10 Sep', "Apr '26", true], ['Lidl', 115, 'per litre', 'Price on 12 Sep', "Apr '26", false], ['Jumbo', 159, 'per piece', 'Price on 8 Sep', "Jul '26", false],
    ]);
    await act(async () => useSession.setState({ state: 'empty' }));
    expect((await loaded(() => useProductPrices('Melk'))).result.current.data).toMatchObject({ shops: [], boughtLabel: null });
    expect(mockReads).toBe(0);
  });
});

describe('what changed', () => {
  test("the demo frame: leaks with their reasons, five risers of each kind, only the categories that moved", async () => {
    useSession.setState({ demo: true });
    const m = (await loaded(() => useChanged())).result.current.data!;
    expect(mockReads).toBe(0);
    expect(m.leaks.map((l) => [l.name, l.meta, l.why])).toEqual([
      ['Snacks & drink on receipts', 'Snacks and drinks from 3 receipts', null],
      ['Lunchroom De Markt', '4 visits · usually €12.50', 'A habit that comes back often'],
      ['Coffee Company', '6 visits · usually €4.20', 'Small and frequent visits'],
    ]);
    expect(m.rising.filter((r) => r.kind === 'shop').map((r) => r.name)).toEqual(['bol.com', 'Albert Heijn', 'Lunchroom De Markt', 'Kruidvat', 'Coffee Company']);
    expect(m.rising.filter((r) => r.kind === 'product').map((r) => [r.name, r.categoryLabel, r.meta, r.opensCategory])).toEqual([
      ['T-shirt', 'Clothing', '1× bought', false], ['Phone case', 'Other', '1× bought', false], ['Socks 3-pack', 'Clothing', '1× bought', false], ['Other', 'Groceries', null, true], ['Other', 'Clothing', null, true],
    ]);
    expect(m.compare.map((r) => [r.key, r.deltaCents])).toEqual([['kleding', 6000], ['uiteten', 4100], ['vervoer', -3800], ['abonnementen', -2000], ['bezorgd', -900], ['boodschappen', 400], ['koffie', 200]]);
    expect(m.compare[0].beforeCents).toBe(3600);
    expect(m.compareNote).not.toBeNull();
    await act(async () => useSession.setState({ state: 'empty' }));
    expect((await loaded(() => useChanged())).result.current.data).toMatchObject({ leaks: [], rising: [], compare: [] });
  });

  test('real rows: every row whatever the Money choice; a leak is named and opened as its shop; a product rose like for like', async () => {
    const { db, receipt, tx, rent } = await ledger();
    for (const d of ['24', '26', '28']) await tx(`2026-08-${d}`, -900, 'name:BAKKER 2', { category: 'koffie', name: 'Bakker filiaal' });
    await db.insert(merchantAliases).values({ aliasKey: 'name:BAKKER 2', merchantKey: 'name:BAKKER', source: 'manual', createdAt: 't' });
    await receipt('Lidl', '2026-09-10', [['melk', 200]]);
    await receipt('Lidl', '2026-07-30', [['melk', 50]]); // inside the compare window
    await receipt('Lidl', '2026-08-20', [['melk', 500]]); // after it
    await db.insert(shareSplits).values({ kind: 'commitment', attachedId: rent, label: 'Huur', amountCents: 100000, payerId: 'me', mode: 'equal', since: '2026-01-01' });
    usePeriod.getState().setScope('shared');
    const m = (await loaded(() => useChanged())).result.current.data!;
    expect(m.leaks.map((l) => [l.storeKey, l.meta])).toEqual([['name:BAKKER', '3 visits · usually €9.00']]);
    expect(m.rising.find((r) => r.kind === 'product')).toMatchObject({ name: 'melk', deltaCents: 150, meta: '1× bought' });
    expect(m.compare.map((r) => r.key)).toContain('uiteten');
  });

  // Its rows are filed under two categories, and it is a habit in both.
  test('a shop that is a leak in two categories: two rows, each with its own id, colour and line', async () => {
    const { tx } = await ledger();
    const visits = async (days: string[], cents: number, category: string) => { for (const d of days) await tx(d, -cents, 'name:KIOSK', { category, name: 'Kiosk' }); };
    await visits(['2026-08-25', '2026-08-26', '2026-08-27'], 900, 'koffie');
    await visits(['2026-08-28', '2026-08-29', '2026-08-30'], 500, 'bezorgd');
    await visits(['2026-07-25'], 100, 'koffie');
    await visits(['2026-07-26'], 700, 'bezorgd');
    const { leaks } = (await loaded(() => useChanged())).result.current.data!;
    expect(leaks.map((l) => [l.cents, l.series!.slice(-2), l.storeKey])).toEqual([[2700, [100, 2700], 'name:KIOSK'], [1500, [700, 1500], 'name:KIOSK']]);
    expect(new Set(leaks.map((l) => l.id)).size).toBe(2);
    expect(new Set(leaks.map((l) => l.colorKey)).size).toBe(2);
  });
});

// Changing a category, linking a receipt, editing a split or a sync refreshes what it changed and nothing else.
describe('what a write refreshes', () => {
  const MONEY = [qk.period, qk.money, qk.moneyShops, qk.moneyProducts, qk.explain, qk.changed, qk.receiptsList, qk.productPrices] as const;
  const money = (kind: WriteKind) => rootsReading(WRITE_AREAS[kind]).filter((r) => (MONEY as readonly string[]).includes(r));

  test.each<[WriteKind, string[]]>([
    ['setCategory', ['period', 'money', 'moneyShops', 'moneyProducts', 'explain', 'changed', 'receiptsList', 'productPrices']],
    ['scan', ['period', 'money', 'moneyShops', 'moneyProducts', 'explain', 'changed', 'receiptsList', 'productPrices']], // linking a receipt
    ['receiptEdit', ['period', 'money', 'moneyShops', 'moneyProducts', 'explain', 'changed', 'receiptsList', 'productPrices']],
    ['splitEdit', ['period', 'money', 'moneyShops', 'moneyProducts', 'explain']], // a split: the figures and the scope, never What changed or the receipts
    ['storeEdit', ['money', 'moneyShops', 'moneyProducts', 'changed', 'productPrices']],
    ['chatMessage', []],
    ['muteNotifications', ['period', 'money', 'moneyShops', 'moneyProducts', 'explain', 'changed', 'receiptsList', 'productPrices']], // a setting (the payday is one)
  ])('%s', (kind, roots) => {
    expect(money(kind)).toEqual(roots);
  });

  test('an invalidated analytics input is read again, not served from its cache', async () => {
    const { receipt } = await ledger();
    const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
    await receipt('Lidl', '2026-09-10', [['melk', 90]]);
    const r = await tab('product', client);
    expect(r.result.current.data!.products!.map((x) => x.cents)).toEqual([90]);
    await receipt('Lidl', '2026-09-11', [['melk', 10]]);
    await act(async () => { await invalidate(client, 'scan'); });
    await waitFor(() => expect(r.result.current.data!.products!.map((x) => x.cents)).toEqual([100]));
  });
});

// The owner changes a shop (Shopping > Shops) while Money is behind it: Money's rows follow, without a sync.
describe('a change to a shop reaches Money', () => {
  const shopped = async () => {
    const l = await ledger();
    await l.tx('2026-08-25', -1500, 'name:ah to go', { category: 'boodschappen', name: 'AH to go' });
    const r = await loaded(() => ({ data: useMoney('shop').data, category: useSetStoreCategory(), rename: useRenameStore(), merge: useMergeStores(), split: useSplitKeys(), answer: useAnswerSuggestion('name:ah') }));
    await waitFor(() => expect(r.result.current.data!.shops).toBeDefined());
    const shops = () => r.result.current.data!.shops!.map((s) => [s.name, s.cents]);
    expect(shops()).toEqual([['Albert Heijn', 4000], ['Cafe Zon', 3000], ['AH to go', 1500]]);
    return { ...l, r, shops };
  };

  test('another category: its row, By category and the shop\'s chip', async () => {
    const { r, cat } = await shopped();
    await act(async () => { await r.result.current.category.mutateAsync({ storeKey: 'name:cafe', categoryId: cat.bezorgd }); });
    await waitFor(() => expect(r.result.current.data!.categories.map((c) => c.key)).toEqual(['wonen', 'boodschappen', 'bezorgd']));
    await waitFor(() => expect(r.result.current.data!.shops!.find((s) => s.name === 'Cafe Zon')!.categoryKey).toBe('bezorgd'));
  });

  test('another name', async () => {
    const { r, shops } = await shopped();
    await act(async () => { await r.result.current.rename.mutateAsync({ storeKey: 'name:cafe', name: 'Zonnetje' }); });
    await waitFor(() => expect(shops()[1]).toEqual(['Zonnetje', 3000]));
  });

  test('merged into another shop, and split off again', async () => {
    const { r, shops } = await shopped();
    await act(async () => { await r.result.current.merge.mutateAsync({ storeKey: 'name:ah', from: 'name:ah to go' }); });
    await waitFor(() => expect(shops()).toEqual([['Albert Heijn', 5500], ['Cafe Zon', 3000]]));
    await act(async () => { await r.result.current.split.mutateAsync({ storeKey: 'name:ah', keys: ['name:ah to go'] }); });
    await waitFor(() => expect(shops()).toHaveLength(3));
  });

  test('"the same shop?" answered with Yes', async () => {
    const { r, shops } = await shopped();
    await act(async () => { await r.result.current.answer.mutateAsync({ otherKey: 'name:ah to go', same: true }); });
    await waitFor(() => expect(shops()).toEqual([['Albert Heijn', 5500], ['Cafe Zon', 3000]]));
  });
});

// The app stays open over midnight on payday, and no sync has run: the arrows read the new day, so must the figures.
test('the day after payday the pages show the new period, without a write', async () => {
  await ledger();
  mockNow = new Date('2026-09-23T23:50:00+02:00');
  const r = await loaded(() => ({ data: useMoney().data, changed: useChanged().data, receipts: useReceiptsList({}).data, explain: useExplain('out').data, prices: useProductPrices('melk').data, picker: useResolvedPeriod().label }));
  const labels = () => { const x = r.result.current; return [x.picker, x.data?.period.label, x.changed?.period.label, x.receipts?.pages[0].period, x.explain?.period]; };
  await waitFor(() => expect(labels()).toEqual(Array(5).fill('24 Aug – 23 Sep')));
  mockNow = new Date('2026-09-24T00:10:00+02:00');
  await act(async () => { r.rerender(undefined); });
  await waitFor(() => expect(labels()).toEqual(Array(5).fill('24 Sep – 23 Oct')));
  const keys = clients.at(-1)!.getQueryCache().getAll().map((q) => q.queryKey as unknown[]).filter((k) => k[0] === qk.productPrices);
  expect(keys).toHaveLength(2); // its thirteen periods end with the new one
});

// ---- fix round 1 ------------------------------------------------------------------------------------------------

describe('a product\'s change', () => {
  test('counts the previous period only to the same day, and agrees with What changed', async () => {
    const { receipt } = await ledger();
    await receipt('Lidl', '2026-09-10', [['melk', 200]]);
    await receipt('Lidl', '2026-07-30', [['melk', 50]]); // inside the compare window
    await receipt('Lidl', '2026-08-20', [['melk', 500]]); // after it
    const money = (await tab('product')).result.current.data!;
    const changed = (await loaded(() => useChanged())).result.current.data!;
    expect(money.products!.find((p) => p.key === 'melk')!.deltaCents).toBe(150);
    expect(changed.rising.find((r) => r.kind === 'product' && r.key === 'melk')!.deltaCents).toBe(150);
  });

  test('a closed period counts the whole previous one', async () => {
    const { receipt, tx } = await ledger();
    await tx('2026-06-24', -100, 'name:ah', { category: 'boodschappen' }); // the history covers the period before it
    await receipt('Lidl', '2026-08-10', [['melk', 900]]); // the closed period, 24 Jul - 23 Aug
    await receipt('Lidl', '2026-07-22', [['melk', 100]]); // the one before it, its last days
    usePeriod.getState().set({ kind: 'cycle', offset: -1 });
    const money = (await tab('product')).result.current.data!;
    expect(money.products!.find((p) => p.key === 'melk')!.deltaCents).toBe(800);
  });
});

describe('nothing to compare with', () => {
  /** A new user: every booking is in this period. */
  async function newUser() {
    const { db, raw } = makeTestDb();
    await seedTaxonomy(db);
    await setSetting(db, 'payday', 24);
    mockDb = db;
    const [{ id: acc }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'Betaal', createdAt: 't' }).returning({ id: accounts.id });
    const coffee = (raw.prepare("select id from categories where key = 'koffie'").get() as { id: number }).id;
    for (const [n, d] of ['08-25', '08-28', '09-02'].entries()) {
      await db.insert(transactions).values({ accountId: acc, bookingDate: `2026-${d}`, amountCents: -450, descriptionRaw: 'k', merchantKey: 'name:BAKKER', displayName: 'Bakker', categoryId: coffee, source: 'camt', dedupeHash: `n${n}`, createdAt: 't' });
    }
    const [r] = await db.insert(receipts).values({ source: 'photo', merchant: 'Lidl', purchasedAt: '2026-09-10', totalCents: 90, rawJson: '{}', status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
    raw.prepare('insert into products (subcategory_id, canonical_name, created_at) values (1, ?, ?)').run('melk', 't');
    await db.insert(receiptItems).values({ receiptId: r.id, name: 'melk', lineTotalCents: 90, productId: 1, subcategoryId: 1 });
    return { db };
  }
  async function nothingCompared() {
    const money = { ...(await tab('shop')).result.current.data!, products: (await tab('product')).result.current.data!.products! };
    const changed = (await loaded(() => useChanged())).result.current.data!;
    expect(money.deltas).toEqual({ in: null, out: null, kept: null });
    expect(money.period.compareNote).toBeNull();
    expect([...money.categories, ...money.shops!, ...money.products].map((x) => x.deltaCents).filter(Boolean)).toEqual([]);
    expect([changed.rising, changed.compare, changed.compareNote]).toEqual([[], [], null]);
    return { money, changed };
  }

  test('a period whose previous one began before the history compares nothing', async () => {
    const { tx } = await ledger();
    await tx('2026-07-10', -4000, 'name:ah', { category: 'boodschappen', name: 'Albert Heijn' }); // the bank's first row: 24 Jun - 23 Jul is there for a half
    usePeriod.getState().set({ kind: 'cycle', offset: -1 });
    const { changed } = await nothingCompared();
    expect([changed.rising, changed.compare]).toEqual([[], []]);
  });

  test('a new user: figures and rows, no comparison anywhere, leaks stay', async () => {
    await newUser();
    const { money, changed } = await nothingCompared();
    expect(money.figures.outCents).toBe(1350);
    expect(money.categories.length).toBeGreaterThan(0);
    expect(money.products.map((p) => p.key)).toEqual(['melk']);
    expect(changed.leaks).toHaveLength(1);
  });

  // The first booking is 24 Jul.
  test.each<[string, string, string]>([
    ['partly before the first booking', '2026-07-01', '2026-08-10'],
    ['wholly before it', '2026-06-01', '2026-06-10'],
    ['open, its compare window ending before it', '2026-08-01', '2026-09-30'],
  ])('a custom range %s', async (_n, from, to) => {
    await ledger();
    usePeriod.getState().set({ kind: 'range', from, to });
    await nothingCompared();
  });

  test('a custom range whose whole previous window has history does compare, in Money and in What changed', async () => {
    const { receipt, tx } = await ledger();
    await tx('2026-07-01', -700, 'name:ah', { category: 'boodschappen', name: 'Albert Heijn' });
    await receipt('Lidl', '2026-08-10', [['melk', 300]]);
    await receipt('Lidl', '2026-07-28', [['melk', 100]]);
    usePeriod.getState().set({ kind: 'range', from: '2026-08-01', to: '2026-08-31' });
    const money = (await tab('product')).result.current.data!;
    const changed = (await loaded(() => useChanged())).result.current.data!;
    expect(money.period).toMatchObject({ label: '1 Aug – 31 Aug', open: false });
    // 1 - 31 Aug: rent and 140 euro of groceries. 1 - 31 Jul: rent and 37 euro.
    expect(money.figures).toMatchObject({ outCents: 114000, outFixedCents: 100000 });
    expect(money.deltas.out).toBe('+€103 compared with last period');
    expect(money.products!.find((p) => p.key === 'melk')).toMatchObject({ cents: 300, deltaCents: 200 });
    expect(changed.rising.find((r) => r.kind === 'product')).toMatchObject({ key: 'melk', deltaCents: 200 });
    expect(changed.compare.map((r) => [r.key, r.deltaCents])).toEqual([['boodschappen', 10300]]);
  });
});

describe('a custom range on What changed', () => {
  test('a leak has no sparkline', async () => {
    const { tx } = await ledger();
    for (const d of ['02', '04', '06']) await tx(`2026-09-${d}`, -900, 'name:BAKKER', { category: 'koffie', name: 'Bakker' });
    usePeriod.getState().set({ kind: 'range', from: '2026-09-01', to: '2026-09-13' });
    const m = (await loaded(() => useChanged())).result.current.data!;
    expect(m.leaks.map((l) => [l.name, l.cents, l.series])).toEqual([['Bakker', 2700, []]]);
  });

  test('the demo leaks have none either', async () => {
    useSession.setState({ demo: true });
    usePeriod.getState().set({ kind: 'range', from: '2026-09-01', to: '2026-09-13' });
    const m = (await loaded(() => useChanged())).result.current.data!;
    expect(m.leaks.map((l) => l.series)).toEqual([[], [], []]);
  });
});

describe('a receipt at a payment service or a marketplace', () => {
  test('a payment service\'s debit is priced under the receipt\'s shop, a marketplace keeps the debit\'s', async () => {
    const { receipt, tx } = await ledger();
    const mollie = await tx('2026-09-09', -100, 'name:MOLLIE', { category: 'boodschappen', name: 'Mollie Payments' });
    await receipt('Bakkerij Jansen', '2026-09-09', [['brood', 100]], { txId: mollie });
    const market = await tx('2026-09-10', -200, 'name:BOL.COM', { category: 'boodschappen', name: 'bol.com' });
    await receipt('Toyshop', '2026-09-10', [['brood', 200]], { txId: market });
    const m = (await loaded(() => useProductPrices('brood'))).result.current.data!;
    expect(m.shops.map((s) => s.key).sort()).toEqual(['name:BAKKERIJ JANSEN', 'name:BOL.COM']);
  });
});

describe('the shared analytics input', () => {
  const entries = (client: QueryClient) => client.getQueryCache().findAll({ queryKey: [qk.analytics] }).map((q) => q.queryKey.slice(3));

  test('one entry for the hooks of a period; a range with the same days is its own', async () => {
    const { receipt } = await ledger();
    await receipt('Lidl', '2026-09-10', [['melk', 90]]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
    await tab('product', client);
    await loaded(() => useChanged(), client);
    await loaded(() => useProductPrices('melk'), client);
    expect(entries(client)).toEqual([['2026-08-24', '2026-09-23', 'cycle']]);
    usePeriod.getState().set({ kind: 'range', from: '2026-08-24', to: '2026-09-23' });
    await tab('product', client);
    expect(entries(client)).toEqual([['2026-08-24', '2026-09-23', 'cycle'], ['2026-08-24', '2026-09-23', 'range']]);
  });
});

describe('a receipt that arrives between two pages', () => {
  test('repeats no row and hides none', async () => {
    const { receipt } = await ledger();
    const ids: number[] = [];
    for (let i = 0; i < 30; i++) ids.push(await receipt('Lidl', i % 2 ? '2026-09-05' : '2026-09-06', [[null, 100 + i]]));
    const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
    const r = await loaded(() => useReceiptsList({}), client);
    const got = () => r.result.current.data!.pages.flatMap((p) => p.items.map((i) => i.id));
    const newer = await receipt('Lidl', '2026-09-12', [[null, 1]]); // above the cursor: page 2 must not shift
    await act(async () => { await r.result.current.fetchNextPage(); });
    await waitFor(() => expect(got()).toHaveLength(30));
    expect([...got()].sort((a, b) => a - b)).toEqual(ids);
    await act(async () => { await invalidate(client, 'scan'); });
    await waitFor(() => expect(got()).toHaveLength(31));
    expect([...got()].sort((a, b) => a - b)).toEqual([...ids, newer]);
  });
});

describe('names and labels', () => {
  test('a "name:category" key with nothing in the window shows the name, and its category', async () => {
    await ledger();
    const m = (await loaded(() => useProductPrices('melk:boodschappen'))).result.current.data!;
    expect(m).toMatchObject({ title: 'melk', categoryKey: 'boodschappen', categoryLabel: 'Groceries', shops: [] });
  });

  test('a range that crosses a year shows the years', async () => {
    await ledger();
    usePeriod.getState().set({ kind: 'range', from: '2025-12-20', to: '2026-01-05' });
    expect((await loaded(() => useResolvedPeriod())).result.current.label).toBe('20 Dec 2025 – 5 Jan 2026');
    expect((await loaded(() => useMoney())).result.current.data!.period.label).toBe('20 Dec 2025 – 5 Jan 2026');
    await act(async () => useSession.setState({ lang: 'nl' }));
    expect((await loaded(() => useResolvedPeriod())).result.current.label).toBe('20 dec 2025 – 5 jan 2026');
    await act(async () => useSession.setState({ lang: 'ar' }));
    expect((await loaded(() => useResolvedPeriod())).result.current.label).toBe(`${formatDay('2025-12-20', 'ar', { year: true })} – ${formatDay('2026-01-05', 'ar', { year: true })}`);
  });

  test('the demo search finds item names', async () => {
    useSession.setState({ demo: true });
    const r = await loaded(() => useReceiptsList({ search: 'zalmfilet' }));
    expect(r.result.current.data!.pages[0].items.map((i) => i.title)).toEqual(['Albert Heijn']);
  });

  test.each<[string, string, string, boolean]>([
    ['Melk', 'Milk', 'boodschappen', true],
    ['Koffiebonen', 'Coffee beans', 'boodschappen', false],
    ['T-shirt', 'T-shirt', 'kleding', false],
    ['Wasmiddel:overig', 'Detergent', 'overig', false],
  ])('the demo product %s', async (key, title, categoryKey, priced) => {
    useSession.setState({ demo: true });
    const m = (await loaded(() => useProductPrices(key))).result.current.data!;
    expect(m).toMatchObject({ title, categoryKey });
    expect([m.shops.length > 0, m.boughtLabel != null]).toEqual([priced, priced]);
  });
});

describe('quick taps on the arrows', () => {
  test('two taps go back two periods while the figures are still being read, and none goes past the first booking', async () => {
    const { tx } = await ledger();
    await tx('2026-06-10', -1000, 'name:ah', { category: 'boodschappen' }); // the first booking: three periods back
    const r = await loaded(() => useResolvedPeriod());
    await act(async () => r.result.current.prev());
    await act(async () => r.result.current.prev());
    expect(usePeriod.getState().sel).toEqual({ kind: 'cycle', offset: -2 });
    expect(r.result.current).toMatchObject({ label: '24 Jun – 23 Jul', data: { canPrev: true, canNext: true } });
    // Both in one go, too: the second starts from where the first arrived.
    await act(async () => { r.result.current.prev(); r.result.current.prev(); });
    expect(usePeriod.getState().sel).toEqual({ kind: 'cycle', offset: -3 });
    expect(r.result.current.data).toMatchObject({ canPrev: false });
    await act(async () => { r.result.current.next(); r.result.current.next(); });
    expect(usePeriod.getState().sel).toEqual({ kind: 'cycle', offset: -1 });
  });
});

describe('a category page', () => {
  // The page of a category without a budget shows what its By category row shows, whatever is in it.
  async function mixed() {
    const l = await ledger();
    const [{ id: gym }] = await l.db.insert(commitments).values({ label: 'Box', amountCents: 2500, cadence: 'monthly', dueDay: 1, categoryId: l.cat.boodschappen, confirmed: 1, active: 1 }).returning({ id: commitments.id });
    await l.tx('2026-09-01', -2500, 'name:box', { category: 'boodschappen', commitmentId: gym }); // a fixed cost in a variable category
    await l.tx('2026-09-05', -700, 'name:wie'); // nobody has sorted it: "Other"
    await l.tx('2026-09-06', 900, 'name:gift'); // unsorted money in: not a refund
    await l.tx('2026-08-01', -400, 'name:wie');
    await l.tx('2026-07-28', -2500, 'name:box', { category: 'boodschappen', commitmentId: gym }); // last period's too
    await l.db.insert(cashLog).values({ spentAt: '2026-09-07T12:00:00.000Z', amountCents: 800, categoryId: l.cat.uiteten, source: 'manual' });
    return l;
  }
  const rows = async (db: Awaited<ReturnType<typeof ledger>>['db'], offset = 0) =>
    categoryTotals(db, resolvePeriod({ ...THIS_PERIOD, offset } as typeof THIS_PERIOD, { payday: 24, today: '2026-09-13', firstBooking: null }), 'all');

  test.each(['overig', 'boodschappen', 'uiteten', 'wonen', 'sparen', 'overboeking'])('%s: the amount and the current bar are the By category row', async (key) => {
    const { db } = await mixed();
    const money = (await rows(db)).find((c) => c.key === key)?.cents ?? 0;
    const data = (await loaded(() => useCategory(key))).result.current.data!;
    expect(data.spentCents).toBe(money);
    if (data.series.length) expect(data.series.at(-1)).toBe(Math.round(money / 100));
  });

  test('an earlier bar is that period\'s row too', async () => {
    const { db } = await mixed();
    const before = (await rows(db, -1)).find((c) => c.key === 'boodschappen')!.cents;
    const data = (await loaded(() => useCategory('boodschappen'))).result.current.data!;
    expect(data.series).toHaveLength(12);
    expect(data.series.at(-2)).toBe(Math.round(before / 100));
  });
  test('a category without a budget shows what was spent in it this period, as By category does', async () => {
    await ledger();
    const r = await loaded(() => useCategory('wonen'));
    expect(r.result.current.data).toMatchObject({ label: 'Housing', spentCents: 100000, limitCents: null });
  });

  test('the Refund category shows its row\'s figure, below zero, and no bar for it', async () => {
    const { tx } = await ledger();
    await tx('2026-09-09', 8000, 'name:zalando', { category: 'terugbetaling' });
    const r = await loaded(() => useCategory('terugbetaling'));
    expect(r.result.current.data).toMatchObject({ label: 'Refund', spentCents: -8000, limitCents: null, series: [] });
  });

  // Clarity C6, Task 12b point 1 and T12-j: with a budget the page shows the budget's own spend. Its sentence is about cash and orders paid later, so it
  // stands there only when one of them is in the budget and not in the Money row; another reason for a difference has no sentence.
  test('a budget that is not its Money row says why when it is cash or an order paid later, and only then', async () => {
    const { db, cat, acc, tx } = await mixed();
    for (const key of ['uiteten', 'boodschappen', 'kleding']) await db.insert(budgets).values({ categoryId: cat[key], limitCents: 20000, createdAt: 't' });
    const page = async (key: string) => { const d = (await loaded(() => useCategory(key))).result.current.data!; return [d.spentCents - ((await rows(db)).find((c) => c.key === key)?.cents ?? 0), !!d.differs]; };
    expect(await page('uiteten')).toEqual([800, true]); // cash
    expect(await page('boodschappen')).toEqual([-2500, false]); // a fixed cost paid in this category
    expect(await page('kleding')).toEqual([0, false]);
    await tx('2026-09-08', 5000, 'name:shop', { category: 'kleding' }); // more came back than went out: a budget stops at nothing spent
    expect(await page('kleding')).toEqual([5000, false]);
    await db.insert(transactions).values({ accountId: acc, bookingDate: '2026-09-09', amountCents: -6000, descriptionRaw: 'Klarna · Shop', merchantKey: 'name:shop', categoryId: cat.kleding, source: 'manual', dedupeHash: 'receipt:1', createdAt: 't' }); // an order paid later
    expect(await page('kleding')).toEqual([6000, true]);
    expect((await loaded(() => useCategory('wonen'))).result.current.data!.differs).toBeFalsy();
  });

  // Point 6: a page left open over midnight counts the new day.
  test('the next day the page is read again', async () => {
    const { db, cat } = await ledger();
    await db.insert(budgets).values({ categoryId: cat.boodschappen, limitCents: 20000, createdAt: 't' });
    const r = await loaded(() => useCategory('boodschappen'));
    expect(r.result.current.data!.cycle.elapsed).toBe(21);
    mockNow = new Date('2026-09-14T12:00:00+02:00');
    await act(async () => { r.rerender({}); });
    await waitFor(() => expect(r.result.current.data?.cycle.elapsed).toBe(22));
  });

  test('in demo only the frame of it says so', async () => {
    mockDb = makeTestDb().db;
    await seedDemo(mockDb as Parameters<typeof seedDemo>[0], null);
    useSession.setState({ demo: true });
    expect((await loaded(() => useCategory('boodschappen'))).result.current.data!.differs).toBeFalsy();
    useSession.setState({ demo: true, state: 'differs' });
    expect((await loaded(() => useCategory('boodschappen'))).result.current.data).toMatchObject({ spentCents: 31200, differs: true });
  });

  test('in demo it shows the figure of the Money frame', async () => {
    mockDb = makeTestDb().db;
    await seedTaxonomy(mockDb as Parameters<typeof seedTaxonomy>[0]);
    useSession.setState({ demo: true });
    const r = await loaded(() => useCategory('wonen'));
    expect(r.result.current.data).toMatchObject({ label: 'Housing', spentCents: 143667, limitCents: null });
  });
});

test('stepping the period keeps the page on screen until the new figures are read', async () => {
  await ledger();
  const r = await loaded(() => useMoney());
  const before = r.result.current.data!.period.label;
  const seen: (string | undefined)[] = [];
  await act(async () => usePeriod.getState().set({ kind: 'cycle', offset: -1 }));
  seen.push(r.result.current.data?.period.label);
  expect(seen[0]).toBeDefined();
  expect(before).toBe('24 Aug – 23 Sep');
  await waitFor(() => expect(r.result.current.data?.period.label).toBe('24 Jul – 23 Aug'));
});

test('stepping the period keeps What changed and the receipts on screen until the new rows are read', async () => {
  await ledger();
  const seen: boolean[] = [];
  const r = await renderHook(() => {
    const both = { changed: useChanged(), receipts: useReceiptsList({}) };
    seen.push(!!both.changed.data && !!both.receipts.data);
    return both;
  }, { wrapper: wrapper() });
  await waitFor(() => expect(seen.at(-1)).toBe(true));
  const from = seen.length;
  await act(async () => usePeriod.getState().set({ kind: 'cycle', offset: -1 }));
  await waitFor(() => expect(r.result.current.receipts.isPlaceholderData || r.result.current.changed.isPlaceholderData).toBe(false));
  expect(seen.length).toBeGreaterThan(from);
  // Not one render without its rows.
  expect(seen.slice(from)).not.toContain(false);
});

test('the rows name their own period, and a page says whether it was filtered', async () => {
  await ledger();
  const changed = (await loaded(() => useChanged())).result.current.data!;
  expect(changed.period).toEqual({ label: '24 Aug – 23 Sep', current: true });
  const all = (await loaded(() => useReceiptsList({ source: null, linked: null, search: '' }))).result.current.data!;
  expect(all.pages[0]).toMatchObject({ period: '24 Aug – 23 Sep', filtered: false });
  expect((await loaded(() => useReceiptsList({ linked: false }))).result.current.data!.pages[0].filtered).toBe(true);
  usePeriod.getState().set({ kind: 'cycle', offset: -1 });
  expect((await loaded(() => useChanged())).result.current.data!.period).toEqual({ label: '24 Jul – 23 Aug', current: false });
});
