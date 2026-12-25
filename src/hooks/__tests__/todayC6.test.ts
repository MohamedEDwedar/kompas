import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { fixture } from '@/data/demo/fixture';
import { seedDemo } from '@/data/demo/seed';
import { demoNow, type DemoState } from '@/data/demo/states';
import { currentCycle, loadCycleInputs } from '@/data/repos/engineInputs';
import { fixedFound } from '@/data/repos/commitments';
import { upsertAccount } from '@/data/repos/import';
import { addPurchase } from '@/data/repos/liabilities';
import { setSetting } from '@/data/repos/settings';
import { accounts, categories, commitments, goals, incomeSources, provisions, shareHousehold, shareMembers, shareSplits, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { cycleQuantities } from '@/engine/budget';
import { DEMO_NOW } from '@/lib/clock';
import { useSession } from '@/state/session';
import { usePlan } from '../usePlan';
import { buildToday, loadToday, type TodayInput } from '../useToday';
import { fixtureViews } from './views';

// Clarity C6: Today's Left to spend is the engine's, to the cent, and shows the fixed costs behind its two fixed terms.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

const base = (): TodayInput => ({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'en', dailyCents: [], balanceSeries: [], liabilityParts: [] });
const sum = (parts: { cents: number }[] | undefined) => (parts ?? []).reduce((a, p) => a + p.cents, 0);
const named = (parts: { label: string; cents: number }[] | undefined) => (parts ?? []).map((p) => [p.label, p.cents]);

/** A database with a payday, an account and an income; `cost` adds a confirmed fixed cost in Housing. */
async function start() {
  const { db, raw } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const accountId = await upsertAccount(db, { iban: 'NL00TEST0000000001', provider: 'camt', currency: 'EUR' });
  await db.update(accounts).set({ balanceCents: 200000, balanceAsOf: '2026-10-09', inBudget: 1 });
  await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 });
  const cost = async (label: string, amountCents: number, cadence: 'monthly' | 'quarterly' | 'yearly', dueDay: number, dueMonth: number | null = null, o: Partial<typeof commitments.$inferInsert> = {}) =>
    (await db.insert(commitments).values({ label, amountCents, cadence, dueDay, dueMonth, categoryId: cat.wonen, confirmed: 1, active: 1, ...o }).returning({ id: commitments.id }))[0].id;
  let n = 0;
  const debit = async (bookingDate: string, cents: number, o: Partial<typeof transactions.$inferInsert> = {}) => {
    n++;
    await db.insert(transactions).values({ accountId, bookingDate, amountCents: -cents, descriptionRaw: `t${n}`, merchantKey: `name:t${n}`, categoryId: cat.wonen, source: 'camt', dedupeHash: `h${n}`, createdAt: 't', ...o });
  };
  return { db, raw, cat, cost, debit };
}

/** Monthly, quarterly, yearly, converted, shared and ended costs, one without an amount, one that sets nothing aside, an instalment and a goal. */
async function everyKind() {
  const s = await start();
  const { db, cat, cost, debit } = s;
  await debit('2026-10-01', 100000, { commitmentId: await cost('Huur', 100000, 'monthly', 1) });
  await cost('Internet', 4000, 'monthly', 5);
  await cost('Krant', 0, 'monthly', 7, null, { amountUnknown: 1 });
  await debit('2026-10-10', 9000, { commitmentId: await cost('Water', 9000, 'quarterly', 10, 1) });
  await cost('Verzekering', 24000, 'yearly', 12, 10);
  await cost('Contributie', 5000, 'yearly', 20, 10, { reserveCents: 0 }); // sets nothing aside: in full when due
  await cost('Vakantie', 120000, 'yearly', 1, 7, { merchantKey: 'calendar:vakantie', detectedJson: '{"origin":"provision"}' });
  await cost('Sport', 2000, 'monthly', 3, null, { endDate: '2026-08-31' });
  await cost('Domein', 3600, 'yearly', 2, 10, { endDate: '2026-08-31' });
  const energie = await cost('Energie', 20000, 'monthly', 2);
  const opstal = await cost('Opstal', 36000, 'yearly', 1, 3, { reserveCents: 2000 });
  await db.insert(shareHousehold).values({ id: 'h', name: 'Home', myMemberId: 'me', createdAt: 't' });
  for (const id of ['me', 'other']) await db.insert(shareMembers).values({ id, name: id, color: 'brand', publicKey: 'AAAA', joinedAt: '2026-01-01T09:00:00.000Z' });
  const split = { kind: 'commitment', payerId: 'me', mode: 'equal', since: '2026-02-01', categoryKey: 'wonen' } as const;
  await db.insert(shareSplits).values([
    { ...split, shareId: 's1', attachedId: energie, label: 'Energie', amountCents: 20000, cadence: 'monthly', dueDay: 2, dueMonth: null },
    { ...split, shareId: 's2', attachedId: opstal, label: 'Opstal', amountCents: 36000, cadence: 'yearly', dueDay: 1, dueMonth: 3 },
    { ...split, shareId: 's3', payerId: 'other', label: 'Alarm', amountCents: 9000, cadence: 'quarterly', dueDay: 8, dueMonth: 1 }, // the other's cost
  ]);
  await db.insert(goals).values({ label: 'Buffer', targetCents: 500000, monthlyContributionCents: 25000, active: 1 });
  await addPurchase(db, { provider: 'klarna', merchant: 'Coolblue', amountCents: 20000, plan: 'in_3', categoryId: cat.kleding, firstDue: '2026-09-11', date: '2026-09-11' });
  await debit('2026-10-04', 6000, { categoryId: cat.boodschappen });
  return s;
}
const OCT = new Date('2026-10-10T12:00:00Z'); // the period 24 Sep – 23 Oct 2026
const today = (db: Db, now = OCT) => loadToday(db, { now, lang: 'en', demo: false, state: null });

test('real data takes the engine\'s terms and the costs behind them; the Fixed costs tile keeps what falls due', () => {
  const leftTerms = { fixedCents: 100000, setAsideCents: 2000, fixedParts: [{ id: 1, label: 'Huur', cents: 100000 }], yearlyParts: [{ id: 2, label: 'Waterschap', cents: 2000 }] };
  const m = buildToday({ ...base(), demo: false, incomeCents: 300000, savingsCents: 0, variableSpentCents: 0, instalmentsDueCents: 5000, leftTerms });
  expect(m.explain).toMatchObject({ fixedCents: 100000, instalmentsCents: 5000, provisionsCents: 2000, freeCents: 193000, fixedParts: leftTerms.fixedParts, yearlyParts: leftTerms.yearlyParts });
  expect(m.hero?.safeCents).toBe(193000);
  expect(m.fixed.foundCents).toBe(183000);
});

test('one database with every kind of cost: the figure, its terms and their parts, worked out by hand', async () => {
  const { db } = await everyKind();
  const { hero, explain: e, fixed } = await today(db);
  expect([e!.incomeCents, e!.fixedCents, e!.instalmentsCents, e!.provisionsCents, e!.savingsCents, e!.variableCents]).toEqual([330000, 119000, 6667, 17500, 25000, 6000]);
  expect([hero!.safeCents, e!.freeCents]).toEqual([155833, 155833]);
  // The largest first; Krant has no amount, Sport and Domein ended, and of a shared cost it is your part.
  expect(named(e!.fixedParts)).toEqual([['Huur', 100000], ['Energie', 10000], ['Contributie', 5000], ['Internet', 4000]]);
  expect(named(e!.yearlyParts)).toEqual([['Vakantie', 10000], ['Water', 3000], ['Verzekering', 2000], ['Alarm', 1500], ['Opstal', 1000]]);
  expect(e!.yearlyParts!.filter((p) => p.id < 0).map((p) => p.label)).toEqual(['Alarm']); // the other's cost: no page of its own
  // The tile holds the bills of this period: Water, Verzekering and Alarm in full.
  expect(fixed.foundCents).toBe(100000 + 4000 + 9000 + 24000 + 5000 + 10000 + 4500);
});

test('in every period of a year Today is the engine to the cent, and its parts add up to its terms', async () => {
  const { db } = await everyKind();
  for (let k = 0; k < 13; k++) {
    const now = new Date(Date.UTC(2026, 6 + k, 10, 12)); // Jul 2026 – Jul 2027
    const { cycle } = await currentCycle(db, now);
    const q = cycleQuantities(await loadCycleInputs(db, cycle));
    const { hero, explain: e } = await today(db, now);
    expect([cycle.start, hero!.safeCents, e!.freeCents, e!.perDayCents]).toEqual([cycle.start, q.safeCents, q.safeCents, q.perDayCents]);
    expect([e!.fixedCents, e!.provisionsCents]).toEqual([q.fixedForLeftCents, q.setAsideCents]);
    expect([sum(e!.fixedParts), sum(e!.yearlyParts)]).toEqual([e!.fixedCents, e!.provisionsCents]);
    expect([...e!.fixedParts!, ...e!.yearlyParts!].filter((p) => p.cents <= 0)).toEqual([]);
    expect(e!.incomeCents - e!.fixedCents - e!.instalmentsCents - e!.provisionsCents - e!.savingsCents - e!.variableCents).toBe(e!.freeCents);
  }
});

test('a provision that is still active counts once', async () => {
  const { db, cat } = await everyKind();
  await db.insert(provisions).values({ label: 'Oud', annualAmountCents: 8400, monthlySetAsideCents: 700, categoryId: cat.overig, active: 1 });
  const { cycle } = await currentCycle(db, OCT);
  const { hero, explain: e } = await today(db);
  expect(e!.provisionsCents).toBe(18200);
  expect(hero!.safeCents).toBe(cycleQuantities(await loadCycleInputs(db, cycle)).safeCents);
});

// The budget is 15 (AGENTS.md §7; hooks.perf.test.ts): the parts come from rows Today already reads.
test('Today reads its model in 14 statements, whatever the fixed costs', async () => {
  const { db, raw } = await everyKind();
  await today(db); // the first read stores the day of the first import
  const seen: string[] = [];
  const prepare = raw.prepare.bind(raw);
  raw.prepare = ((q: string) => { seen.push(q); return prepare(q); }) as typeof raw.prepare;
  await today(db);
  expect(seen).toHaveLength(14);
});

test('without a payday the found total is the fixed costs a bill stands behind, not what is only set aside for', async () => {
  const { db, cost } = await start();
  await cost('Huur', 100000, 'monthly', 1);
  await cost('Vakantie', 120000, 'yearly', 1, 7, { merchantKey: 'calendar:vakantie', detectedJson: '{"origin":"provision"}' });
  await cost('APK', 6000, 'yearly', 5, 4, { merchantKey: 'provision:2', detectedJson: '{"origin":"provision","edited":true}' }); // the owner made it their own
  expect(await fixedFound(db)).toEqual({ dueCents: 106000, paidCents: 0, next: null });
});

describe('the demo', () => {
  const demo = async (state: DemoState | null) => {
    const { db } = makeTestDb();
    await seedDemo(db, state);
    return loadToday(db, { now: demoNow(state), lang: 'en', demo: true, state });
  };

  test.each<[DemoState | null, number]>([[null, 30930], ['consent-soon', 30930], ['consent-expired', 30930], ['payday', 100500], ['negative', -8410]])('Left to spend of the frame %s is unchanged, with 165 set aside', async (state, cents) => {
    const m = await demo(state);
    expect([m.hero!.safeCents, m.explain!.fixedCents, m.explain!.provisionsCents]).toEqual([cents, 183000, 16500]);
    expect([sum(m.explain!.fixedParts), sum(m.explain!.yearlyParts)]).toEqual([183000, 16500]);
  });

  test('its instalment is one of this period (Zalando, 5 Sep), as Due and the calculation show it', async () => {
    const m = await demo(null);
    expect(m.hero).toMatchObject({ safeCents: 30930, perDayEuros: 28 });
    expect(m.explain!.instalments).toEqual([{ label: 'Klarna · Zalando', date: '2026-09-05', amountCents: 10300 }]);
    expect(m.explain!.instalments.every((i) => i.date >= m.cycle!.start && i.date <= m.cycle!.end)).toBe(true);
  });

  test('Plan still says 1.830 in 14 items and 165 set aside', async () => {
    mockDb = makeTestDb().db;
    await seedDemo(mockDb, null);
    useSession.setState({ demo: true, state: null, lang: 'en' });
    try {
      const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
      const { result } = await renderHook(() => usePlan(), { wrapper: ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children) });
      await waitFor(() => expect(result.current.data).toBeDefined());
      const value = (key: string) => result.current.data!.rows.find((r) => r.key === key)?.value;
      expect([value('fixed'), value('provisions')]).toEqual(['€1,830 per month, 14 items', '€165 per month']);
    } finally {
      useSession.setState({ demo: false, state: null, lang: 'en' });
    }
  });
});
