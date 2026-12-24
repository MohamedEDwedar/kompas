import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { shareSplits } from '@/data/schema';
import { resolvePeriod, THIS_PERIOD } from '@/engine/period';
import { addMember, createHouseholdRow } from '@/sharing/repo';
import { arText } from '@/test-utils/arabic';
import { usePeriod } from '@/state/period';
import { useSession } from '@/state/session';
import { buildMoney, useMoney } from '../useMoney';

// The clock is pinned (the demo's own day too): nothing here depends on the real one.
const mockNow = new Date('2026-09-13T12:00:00+02:00');
let mockDb: unknown;
let mockReads = 0;
jest.mock('@/data/db', () => ({ getDb: () => { mockReads++; return mockDb; } }));
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), useClock: () => mockNow, getClock: () => () => mockNow }));

beforeEach(() => { usePeriod.getState().reset(); useSession.setState({ lang: 'en', demo: false, state: null }); mockReads = 0; });

const clients: QueryClient[] = [];
afterEach(() => { while (clients.length) clients.pop()!.clear(); });
function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
  clients.push(client);
  return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
}
async function money() {
  const r = await renderHook(() => useMoney(), { wrapper: wrapper() });
  await waitFor(() => expect(r.result.current.data).toBeDefined());
  return r;
}

const p = resolvePeriod(THIS_PERIOD, { payday: 24, today: '2026-09-13', firstBooking: '2026-07-24' });
const base = {
  lang: 'en' as const, p, household: false,
  totals: { now: { inCents: 300000, outFixedCents: 100000, outVariableCents: 7000, outCents: 107000, keptCents: 193000, savedCents: 20000 }, before: { inCents: 300000, outFixedCents: 100000, outVariableCents: 3000, outCents: 103000, keptCents: 197000, savedCents: 0 } },
  categories: [
    { key: 'wonen', label: 'Wonen', kind: 'fixed' as const, cents: 100000, beforeCents: 100000, deltaCents: 0 },
    { key: 'boodschappen', label: 'Boodschappen', kind: 'variable' as const, cents: 7000, beforeCents: 3000, deltaCents: 4000 },
  ],
  shops: [{ key: 'ah', name: 'Albert Heijn', categoryKey: 'boodschappen', cents: 7000, beforeCents: 3000, deltaCents: 4000 }],
  products: [
    { key: 'Melk', label: 'Melk', totalCents: 300, count: 2, deltaPrevCents: 100, categoryKey: 'boodschappen' },
    { key: 'T-shirt', label: 'T-shirt', totalCents: 5000, count: 1, deltaPrevCents: 5000, categoryKey: 'kleding' },
  ],
};

describe('buildMoney', () => {
  test('figures, real deltas against the compare window, category shares', () => {
    const m = buildMoney(base);
    expect(m.figures).toMatchObject({ inCents: 300000, outCents: 107000, keptCents: 193000, savedCents: 20000 });
    expect(m.deltas.in).toBeNull(); // unchanged: no chip
    expect(m.deltas.out).toBe('+€40 compared with last period'); // English writes it so
    expect(m.categories.map((c) => [c.key, c.shareBps])).toEqual([['wonen', 9346], ['boodschappen', 654]]);
    expect(m.period).toEqual({ label: '24 Aug – 23 Sep', compareNote: 'Compared with the same days last period', canPrev: true, canNext: false, open: true });
  });

  test('products come from every category, biggest first, each with its category', () => {
    expect(buildMoney({ ...base, names: { kleding: 'Kleding' } }).products.map((x) => [x.key, x.categoryKey, x.categoryLabel, x.buysLabel])).toEqual([['T-shirt', 'kleding', 'Clothing', '1× bought'], ['Melk', 'boodschappen', 'Groceries', '2× bought']]);
  });

  test('a new install is zeros with no chips, no note and no NaN', () => {
    const zero = { inCents: 0, outFixedCents: 0, outVariableCents: 0, outCents: 0, keptCents: 0, savedCents: 0 };
    const none = resolvePeriod(THIS_PERIOD, { payday: null, today: '2026-09-13', firstBooking: null });
    const m = buildMoney({ ...base, p: none, totals: { now: zero, before: zero }, categories: [], shops: [], products: [] });
    expect(m.deltas).toEqual({ in: null, out: null, kept: null });
    expect([m.categories, m.shops, m.products]).toEqual([[], [], []]);
    expect([m.period.canPrev, m.period.canNext, m.period.compareNote]).toEqual([false, false, null]);
  });

  test('a change under half a euro has no chip, a closed period no note, a row with nothing this period is left out', () => {
    const closed = resolvePeriod({ kind: 'cycle', offset: -1 }, { payday: 24, today: '2026-09-13', firstBooking: '2026-05-01' });
    const m = buildMoney({
      ...base, p: closed, totals: { now: base.totals.now, before: { ...base.totals.now, inCents: 299980 } },
      categories: [...base.categories, { key: 'vervoer', label: 'Vervoer', kind: 'variable', cents: 0, beforeCents: 900, deltaCents: -900 }],
      shops: [{ key: 'gone', name: 'Weg', categoryKey: null, cents: 0, beforeCents: 100, deltaCents: -100 }],
    });
    expect(m.deltas.in).toBeNull();
    expect(m.period.compareNote).toBeNull();
    expect(m.categories.map((c) => c.key)).toEqual(['wonen', 'boodschappen']);
    expect(m.shops).toEqual([]);
  });

  test('a refund row is below zero and has no share; the others share what was spent, never above 100 %', () => {
    const refund = { key: 'terugbetaling', label: 'Terugbetaling', kind: 'variable' as const, cents: -8000, beforeCents: 0, deltaCents: -8000 };
    const totals = { ...base.totals, now: { ...base.totals.now, outVariableCents: -1000, outCents: 99000 } };
    const m = buildMoney({ ...base, totals, categories: [...base.categories, refund] });
    expect(m.categories.map((c) => [c.label, c.cents, c.shareBps])).toEqual([['Housing', 100000, 9346], ['Groceries', 7000, 654], ['Refund', -8000, null]]);
  });

  test('a shop name is isolated in Arabic', () => {
    expect(buildMoney({ ...base, lang: 'ar', shops: [{ ...base.shops[0], name: 'AH to go' }] }).shops[0].name).toBe('\u2068AH to go\u2069');
  });
});

describe('the demo', () => {
  beforeEach(() => useSession.setState({ demo: true }));

  test("the frames' figures, never the database; categories sum to Out", async () => {
    const m = (await money()).result.current.data!;
    expect(mockReads).toBe(0);
    expect(m.figures).toEqual({ inCents: 330000, outFixedCents: 183000, outVariableCents: 64270, outCents: 247270, keptCents: 82730, savedCents: 25000 });
    expect(m.categories.reduce((a, c) => a + c.cents, 0)).toBe(m.figures.outCents);
    expect(m.categories.reduce((a, c) => a + c.deltaCents, 0)).toBe(4000);
    expect(m.deltas).toEqual({ in: '+€120 compared with last period', out: '+€40 compared with last period', kept: '+€80 compared with last period' });
    expect(m.period).toMatchObject({ label: '24 Aug – 23 Sep', canPrev: true, canNext: false, open: true });
    expect(m.household).toBe(true);
    expect(m.shops.slice(0, 3).map((s) => s.name)).toEqual(['Albert Heijn', 'Lidl', 'bol.com']);
    const keys = m.products.map((x) => `${x.categoryKey}:${x.key}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(m.products.slice(0, 2).map((x) => [x.name, x.categoryKey])).toEqual([['T-shirt', 'kleding'], ['Phone case', 'overig']]);
  });

  test('an earlier period: the same figures, closed, no compare note', async () => {
    usePeriod.getState().set({ kind: 'cycle', offset: -1 });
    const m = (await money()).result.current.data!;
    expect(m.period).toMatchObject({ label: '24 Jul – 23 Aug', open: false, compareNote: null, canNext: true });
  });

  test('a language switch shows the new language', async () => {
    const r = await money();
    await act(async () => useSession.setState({ lang: 'nl' }));
    await waitFor(() => expect(r.result.current.data?.products[1].name).toBe('Telefoonhoesje'));
    await act(async () => useSession.setState({ lang: 'ar' }));
    await waitFor(() => expect(arText(r.result.current.data?.categories[0].label ?? '')).toBe('السكن'));
  });
});

describe('real rows', () => {
  async function ledger() {
    const { db } = makeTestDb();
    const seeded = await seedMoney(db);
    await setSetting(db, 'payday', 24);
    mockDb = db;
    return { db, ...seeded };
  }

  test('figures from moneyTotals, Fixed not added up from category rows; shops and categories of this period', async () => {
    const { tx, rent } = await ledger();
    await tx('2026-09-08', -2500, 'name:ah', { category: 'boodschappen', commitmentId: rent, name: 'Albert Heijn' }); // fixed, in a variable category
    const m = (await money()).result.current.data!;
    expect(m.figures).toMatchObject({ inCents: 300000, outFixedCents: 102500, outVariableCents: 7000, outCents: 109500 });
    expect(m.categories.reduce((a, c) => a + c.cents, 0)).toBe(m.figures.outCents);
    expect(m.shops.map((s) => s.name)).toContain('Albert Heijn');
    expect([m.household, m.scope]).toEqual([false, 'all']);
  });

  test('without a household a kept Shared choice filters nothing; with one it filters figures and categories, not shops', async () => {
    const { db, rent } = await ledger();
    await db.insert(shareSplits).values({ kind: 'commitment', attachedId: rent, label: 'Huur', amountCents: 100000, payerId: 'me', mode: 'equal', since: '2026-01-01' });
    usePeriod.getState().setScope('shared');
    const alone = (await money()).result.current.data!;
    expect([alone.scope, alone.figures.outCents]).toEqual(['all', 107000]);
    await createHouseholdRow(db, { name: 'Thuis', myMemberId: 'me', now: mockNow });
    await addMember(db, { id: 'me', name: 'Mo', color: 'brand', publicKey: 'AAAA', joinedAt: mockNow.toISOString() });
    const shared = (await money()).result.current.data!;
    expect([shared.household, shared.scope, shared.figures.outCents]).toEqual([true, 'shared', 100000]);
    expect(shared.categories.map((c) => c.key)).toEqual(['wonen']);
    expect(shared.shops).toEqual(alone.shops);
  });
});
