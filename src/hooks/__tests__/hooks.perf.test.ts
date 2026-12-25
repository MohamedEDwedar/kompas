/*
 * Performance budgets on the five-year perf seed (AGENTS.md §7). Every screen hook's queryFn runs against ~20k
 * transactions, ~1.5k receipts, ~1.8k alerts: a warm-up, then the fastest of nine, with the SQL statements it
 * prepares counted. useQuery / useInfiniteQuery are mocked to capture the options, so the timing is the data path
 * alone (SQL, mapping, translating) — what a screen waits for.
 *
 * Budgets (node, better-sqlite3; KOMPAS_PERF_SCALE multiplies the times on a slow machine):
 *   screen query        ≤ 10 ms, ≤ 15 statements  (Insights: ≤ 25 ms, ≤ 26 statements: the real health, donut and trend reads)
 *   list page           ≤ 5 ms,  ≤ 200 rows
 *   sync steady state   ≤ 20 ms
 *   rollover catch-up   ≤ 200 ms (59 open cycles)
 *   health backfill     ≤ 200 ms and ≤ 3 statements per backfilled cycle; a marker-skipped run ≤ 4 statements
 * and a query-plan guard: no SELECT a hook or a sync step prepares may SCAN transactions, receipts, receipt_items
 * or alerts without an index, outside PLAN_ALLOWLIST.
 */
import { renderHook } from '@testing-library/react-native';
import type Database from 'better-sqlite3';

type Captured = { queryKey: unknown[]; queryFn?: (ctx: unknown) => Promise<unknown>; enabled?: boolean; initialPageParam?: unknown; getNextPageParam?: (last: unknown, all: unknown[]) => unknown; infinite?: boolean };
const mockCaptured: Captured[] = [];
const mockFetched = new Map<string, unknown>();
jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useQuery: (o: Captured) => { mockCaptured.push(o); return { data: undefined, isLoading: true }; },
  useInfiniteQuery: (o: Captured) => { mockCaptured.push({ ...o, infinite: true }); return { data: undefined, isLoading: true, hasNextPage: false, fetchNextPage: () => Promise.resolve() }; },
  // fetchQuery caches by key, as the app's client does (the analytics input: staleTime Infinity, shared by the five
  // Insights screens). The input's own cold read is timed on its own below.
  useQueryClient: () => ({ invalidateQueries: () => Promise.resolve(), setQueryData: () => undefined, resetQueries: () => undefined, getQueryData: () => undefined, setQueriesData: () => undefined,
    fetchQuery: (o: { queryKey: unknown[]; queryFn: () => unknown }) => { const k = JSON.stringify(o.queryKey); if (!mockFetched.has(k)) mockFetched.set(k, o.queryFn()); return mockFetched.get(k); } }),
  useMutation: () => ({ mutate: () => undefined, mutateAsync: () => Promise.resolve() }),
}));
let mockDB: unknown;
jest.mock('@/data/db', () => ({ ...jest.requireActual('@/data/db'), getDb: () => mockDB }));
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  const NOW = new Date('2026-09-28T09:00:00Z');
  return { ...actual, useClock: () => NOW, getClock: () => () => new Date(NOW), systemClock: () => new Date(NOW) };
});

import { buildPerfSeed, clonePerfDb, NOW, type PerfSeed } from '@/data/__tests__/perfSeed';
import { bestOf, cpuMs, hrMs, loadFactor } from '@/test-utils/perfClock';
import { rolloverCyclesIfNeeded } from '@/services/sync/rollover';
import { backfillHealth } from '@/services/sync/healthBackfill';
import { evaluateAlerts } from '@/services/alerts/evaluateAlerts';
import { buildAlertContext } from '@/services/alerts/context';
import { evaluate } from '@/services/alerts/evaluate';
import { postProcessNew } from '@/services/sync/postProcess';
import { HORIZON_DAYS, rematchReceipts } from '@/services/sync/steps/rematchReceipts';
import { addDays } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';
import { renewDueLists } from '@/services/shopping/lists';
import { runShareSync } from '@/sharing/sync';
import { memoryCarrier } from '@/sharing/carriers/memory';
import { classifyPending } from '@/integrations/receipts/classify';
import { itemNorm, nameNorm } from '@/normalise/item';
import { slugify } from '@/lib/slug';
import { loadAnalyticsInput } from '@/data/repos/analytics';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { categoryActualsMany, loadCycleInputsMany } from '@/data/repos/cycleBatch';
import { moneySharesJson } from '@/data/repos/moneyShare';
import { shareDeltasJson, SHARED_ORDERS } from '@/data/repos/myShare';
import { sql } from 'drizzle-orm';
import { cycleFor } from '@/engine/cycle';
import { useSession, type Lang } from '@/state/session';
import type { Db } from '@/data/db';
import { useToday } from '@/hooks/useToday';
import { useTransaction } from '@/hooks/useTransaction';
import { useTransactions } from '@/hooks/useTransactions';
import { useMerchantCount } from '@/hooks/useMerchantCount';
import { useGroceries } from '@/hooks/useGroceries';
import { useHealth } from '@/hooks/useHealth';
import { useCategory } from '@/hooks/useCategory';
import { useSubcategory } from '@/hooks/useSubcategory';
import { useProduct } from '@/hooks/useProduct';
import { usePlan } from '@/hooks/usePlan';
import { useBudgets } from '@/hooks/useBudgets';
import { useFixed } from '@/hooks/useFixed';
import { useFixedDetail } from '@/hooks/useFixedDetail';
import { useIncome } from '@/hooks/useIncome';
import { useGoals } from '@/hooks/useGoals';
import { useLiabilities } from '@/hooks/useLiabilities';
import { useProposedSenders } from '@/hooks/useProposedSenders';
import { useWishlist } from '@/hooks/useWishlist';
import { useProposal } from '@/hooks/useProposal';
import { useUnreadAlertCount } from '@/hooks/useUnreadAlertCount';
import { useAgenda, useComingUp } from '@/hooks/useAgenda';
import { useDue } from '@/hooks/useDue';
import { useExplain } from '@/hooks/useExplain';
import { loadAgenda } from '@/services/agenda/load';
import { useReceipt } from '@/hooks/useReceipt';
import { useUnlinkedReceipts } from '@/hooks/useUnlinkedReceipts';
import { useCategories } from '@/hooks/useCategories';
import { useAccountsSheet } from '@/hooks/useAccounts';
import { useDiagnostics } from '@/hooks/useDiagnostics';
import { useSettingsSnapshot } from '@/hooks/useSettingsData';
import { useNeedsReviewCount } from '@/hooks/settings/sources';
import { useInbox } from '@/hooks/useInbox';
import { useStores } from '@/hooks/useStores';
import { useLists } from '@/hooks/useLists';
import { useListDetail, useListSuggestions } from '@/hooks/useListDetail';
import { useListPrices } from '@/hooks/usePriceCheck';
import { useStoreDetail } from '@/hooks/useStoreDetail';
import { useSharing } from '@/hooks/useSharing';
import { useSharingSplit } from '@/hooks/useSharingSplit';
import { addMember, clearHousehold, createHouseholdRow, setSharedType } from '@/sharing/repo';
import { recordLocalChange } from '@/sharing/record';
import { setSplit } from '@/data/repos/split';
import { addManualTask } from '@/data/repos/tasks';
import { categoryTotals, explainFigures, moneyTotals } from '@/data/repos/money';
import { listReceiptsPage, listReceiptsToMatch, type ReceiptListFilter } from '@/data/repos/receipts';
import { shopTotals } from '@/services/stores/shopTotals';
import { resolvePeriod, THIS_PERIOD, type PeriodSel } from '@/engine/period';
import { usePeriod } from '@/state/period';
import { useMoney } from '@/hooks/useMoney';
import { qk } from '@/hooks/queryKeys';
import { useChanged } from '@/hooks/useChanged';
import { useReceiptsList } from '@/hooks/useReceiptsList';
import { useProductPrices } from '@/hooks/useProductPrices';
import { shareSplits } from '@/data/schema';

const H = { useExplain, useDue, useToday, useTransaction, useTransactions, useMerchantCount, useGroceries, useHealth, useCategory, useSubcategory, useProduct, usePlan, useBudgets, useFixed, useFixedDetail, useIncome, useGoals, useLiabilities, useProposedSenders, useWishlist, useProposal, useUnreadAlertCount, useAgenda, useComingUp, useReceipt, useUnlinkedReceipts, useCategories, useAccountsSheet, useDiagnostics, useSettingsSnapshot, useNeedsReviewCount, useInbox, useStores, useStoreDetail, useLists, useListDetail, useListSuggestions, useListPrices, useSharing, useSharingSplit, useMoney, useChanged, useReceiptsList, useProductPrices };

jest.setTimeout(300_000);

const SCALE = Number(process.env.KOMPAS_PERF_SCALE ?? 1) || 1;
const BUDGET = { screenMs: 10, screenStmts: 15, insightsMs: 25, insightsStmts: 27, // 27: loadCycleInputsMany reads the liabilities' instalment facts once (one statement, Clarity C1 decision 7.3)
   moneyMs: 50, coldMs: 35, // coldMs: What changed opened cold, its analytics input not cached yet
   storesMs: 50, storesStmts: 30, pageMs: 5, pageRows: 200, syncMs: 20, rolloverMs: 200, postProcessMs: 50, backfillStmtsPerCycle: 3, backfillSkipStmts: 4 };
// Plain `SCAN <table>` (no index) on these tables fails the plan guard.
const BIG = new Set(['transactions', 'receipts', 'receipt_items', 'alerts']);
// Statement prefix → why a full scan is fine there. Keep this list short.
const PLAN_ALLOWLIST: { match: RegExp; why: string }[] = [
  // Winkels: a store's documents can be any age, so the list and a store read every receipt (1 505 on the seed, < 1 ms).
  { match: /stores: every document/, why: 'stores read every receipt by design (services/stores/purchases.ts loadDocs)' },
];

let seed: PerfSeed;
let raw: Database.Database;
const sqlLog: string[] = [];
const lastParams = new Map<string, unknown[]>();
const owners = new Map<string, string>();
let origPrepare: (q: string) => Database.Statement;

function instrument(r: Database.Database) {
  origPrepare = r.prepare.bind(r);
  (r as unknown as { prepare: (q: string) => unknown }).prepare = (q: string) => {
    sqlLog.push(q);
    const st = origPrepare(q) as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const m of ['all', 'get', 'run', 'iterate']) {
      const f = st[m].bind(st);
      st[m] = (...a: unknown[]) => { lastParams.set(q, a); return f(...a); };
    }
    return st;
  };
}

// `cost` is what the budgets are checked against, and `load` widens them when the machine is busy: see
// src/test-utils/perfClock.ts (the fastest run, the CPU clock for a long one, a reference read for the machine's speed).
// The statement counts beside them do not depend on the machine at all.
type Timing = { cost: number; load: number; stmts: number; rows?: number };
const ms = hrMs;
async function timeFn(owner: string, fn: () => Promise<unknown>, n = 9): Promise<Timing & { result: unknown }> {
  let result = await fn(); // warm-up
  const before = loadFactor();
  const wall: number[] = [];
  const cpu: number[] = [];
  let stmts = 0;
  for (let i = 0; i < n; i++) {
    sqlLog.length = 0;
    const w0 = ms();
    const c0 = cpuMs();
    result = await fn();
    cpu.push(cpuMs() - c0);
    wall.push(ms() - w0);
    stmts = sqlLog.length;
    for (const q of sqlLog) if (!owners.has(q)) owners.set(q, owner);
  }
  return { cost: bestOf(wall, cpu), load: Math.max(before, loadFactor()), stmts, result };
}

// A page is an array, `{ rows }` (Transactions) or `{ unread, read }` (the Inbox).
const rowsOf = (r: unknown): number => {
  if (Array.isArray(r)) return r.length;
  if (!r || typeof r !== 'object') return 0;
  const o = r as { rows?: unknown[]; items?: unknown[]; unread?: unknown[]; read?: unknown[] };
  return (o.items?.length ?? 0) + (o.rows?.length ?? 0) + (o.unread?.length ?? 0) + (o.read?.length ?? 0);
};

/** Measures, and up to twice more when over budget (a GC pause, or jest's other workers on every core): the lowest
 *  cost counts. A real regression is over budget all three times. */
async function within<T extends Timing>(budgetMs: number, measure: () => Promise<T>): Promise<T> {
  let best = await measure();
  for (let i = 0; i < 2 && best.cost > budgetMs * SCALE * best.load; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const u = await measure();
    if (u.cost < best.cost) best = u;
  }
  return best;
}

/** Renders the hook with the query hooks mocked and returns its enabled, distinct queries. */
async function queriesOf(hook: () => unknown): Promise<Captured[]> {
  mockCaptured.length = 0;
  const r = await renderHook(hook);
  await r.unmount();
  const qs = mockCaptured.filter((q) => q.queryFn && q.enabled !== false);
  return qs.filter((q, i) => qs.findIndex((x) => JSON.stringify(x.queryKey) === JSON.stringify(q.queryKey)) === i);
}
const ctx = (q: Captured, pageParam: unknown) => ({ queryKey: q.queryKey, pageParam, signal: new AbortController().signal, meta: undefined, direction: 'forward' });

const results: { name: string; lang: string; cost: number; load: number; stmts: number; rows?: number; budgetMs: number; budgetStmts?: number; budgetRows?: number }[] = [];
function record(name: string, lang: string, t: Timing, budgetMs: number, extra: { budgetStmts?: number; budgetRows?: number } = {}) {
  results.push({ name, lang, cost: t.cost, load: t.load, stmts: t.stmts, rows: t.rows, budgetMs, ...extra });
}

const printReport = console.log.bind(console); // before the console is silenced below

beforeAll(async () => {
  // The seed's fixture alerts have no real copy and the model is not configured: each read logs a warning, and jest's
  // console costs milliseconds per line. Not what is measured here.
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  seed = await buildPerfSeed();
  raw = seed.raw;
  mockDB = seed.db;
  instrument(raw);
  // The first sync after the import closes the seed's open cycles (health rows, medians); the screens are read after it.
  await rolloverCyclesIfNeeded(seed.db, NOW);
});

afterAll(() => {
  const line = (r: (typeof results)[number]) => {
    const over = r.cost > r.budgetMs * SCALE * r.load || (r.budgetStmts != null && r.stmts > r.budgetStmts) || (r.budgetRows != null && (r.rows ?? 0) > r.budgetRows);
    return `${over ? '✗' : ' '} ${r.name.padEnd(46)} ${r.lang.padEnd(3)} ${r.cost.toFixed(1).padStart(8)} ms  ${String(r.stmts).padStart(4)} stmts${r.rows != null ? `  ${r.rows} rows` : ''}${r.load > 1.05 ? `  (machine ${r.load.toFixed(1)}x idle)` : ''}`;
  };
  // eslint-disable-next-line no-console
  if (process.env.KOMPAS_PERF_REPORT) printReport(`perf seed: ${JSON.stringify(seed.counts)}\n${results.map(line).join('\n')}`);
});

// ---- screen queries ---------------------------------------------------------------------------------------------

// stores: the Winkels screens, held to their own budget (src/data/__tests__/perf.test.ts: 50 ms for the list and a store).
type Case = { name: string; hook: () => unknown; langs?: Lang[]; insights?: boolean; stores?: boolean; sel?: PeriodSel };
const LAST: PeriodSel = { kind: 'cycle', offset: -1 };
const ALL: Lang[] = ['en', 'nl', 'ar'];
/** A week list with 40 items (the most-bought products, then free text): the list page's perf case, made once. */
let weekListId = 0;
function weekList(): number {
  if (weekListId) return weekListId;
  const at = NOW.toISOString();
  weekListId = Number(raw.prepare(`insert into shopping_lists (name, rhythm, starts_on, ends_on, stores, created_at, updated_at) values ('Weekboodschappen', 'week', '2026-09-14', '2026-09-20', '["albert heijn","lidl"]', ?, ?)`).run(at, at).lastInsertRowid);
  const ids = raw.prepare('select product_id p from receipt_items where product_id is not null group by product_id order by count(*) desc limit 30').all() as { p: number }[];
  const add = raw.prepare(`insert into shopping_items (list_id, text, product_id, origin, sort, updated_at) values (?, ?, ?, 'typed', ?, ?)`);
  ids.forEach(({ p }, i) => add.run(weekListId, `item ${i}`, p, i, at));
  for (let i = 0; i < 10; i++) add.run(weekListId, `eigen ${i}`, null, 30 + i, at);
  // A checked list: two quotes (one app, one file) per item at each store, so useListPrices runs its whole path (verdicts, usual store, model, plans), not the exit for "nothing cached".
  const quote = raw.prepare(`insert into price_quotes (query_norm, store_key, source_id, kind, title, size_norm, unit, price_cents, fetched_at, cached_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const asked = new Date(NOW.getTime() - 3_600_000).toISOString();
  const names = raw.prepare(`select canonical_name n from products where id in (${ids.map(() => '?').join(',')})`).all(...ids.map((x) => x.p)) as { n: string }[];
  for (const { n } of names) for (const [store, source, kind] of [['ah', 'ah', 'app'], ['ah', 'checkjebon', 'file'], ['lidl', 'lidl', 'app'], ['lidl', 'checkjebon', 'file']] as const) quote.run(itemNorm(n), store, source, kind, n, 1, 'pc', 199, asked, asked);
  return weekListId;
}

function cases(): Case[] {
  const tx1 = raw.prepare('select id, merchant_key m from transactions where receipt_id is not null order by id desc limit 1').get() as { id: number; m: string };
  const rc1 = (raw.prepare('select id from receipts order by id desc limit 1').get() as { id: number }).id;
  const cm1 = (raw.prepare('select id from commitments where confirmed = 1 limit 1').get() as { id: number }).id;
  const prod = raw.prepare('select p.canonical_name n, s.name s from products p join subcategories s on s.id = p.subcategory_id limit 1').get() as { n: string; s: string };
  return [
    { name: 'useToday', hook: () => H.useToday(), langs: ALL },
    { name: 'useTransaction', hook: () => H.useTransaction(tx1.id) },
    { name: 'useMerchantCount', hook: () => H.useMerchantCount(tx1.m, tx1.id) },
    { name: 'useGroceries', hook: () => H.useGroceries(), langs: ALL, insights: true },
    { name: 'useHealth', hook: () => H.useHealth(), insights: true },
    { name: 'useCategory(boodschappen)', hook: () => H.useCategory('boodschappen'), insights: true },
    // No budget (a row of Money's By category): its name and the period's spend are read besides.
    { name: 'useCategory(wonen)', hook: () => H.useCategory('wonen'), insights: true },
    { name: 'useSubcategory', hook: () => H.useSubcategory(slugify(prod.s)), langs: ALL, insights: true },
    { name: 'useProduct', hook: () => H.useProduct(slugify(prod.s), slugify(prod.n)), insights: true },
    // Clarity C5. The seed's own period is four days old, so a full one is timed too.
    { name: 'useMoney', hook: () => H.useMoney(), langs: ALL, insights: true },
    { name: 'useMoney(last period)', hook: () => H.useMoney(), langs: ALL, insights: true, sel: LAST },
    { name: 'useChanged', hook: () => H.useChanged(), langs: ALL, insights: true },
    { name: 'useChanged(last period)', hook: () => H.useChanged(), langs: ALL, insights: true, sel: LAST },
    { name: 'useProductPrices(last period)', hook: () => H.useProductPrices(prod.n), insights: true, sel: LAST },
    { name: 'usePlan', hook: () => H.usePlan(), langs: ALL },
    { name: 'useBudgets', hook: () => H.useBudgets() },
    { name: 'useFixed', hook: () => H.useFixed() },
    { name: 'useFixedDetail', hook: () => H.useFixedDetail(cm1) },
    { name: 'useIncome', hook: () => H.useIncome() },
    { name: 'useGoals', hook: () => H.useGoals() },
    { name: 'useLiabilities', hook: () => H.useLiabilities() },
    { name: 'useProposedSenders', hook: () => H.useProposedSenders() },
    { name: 'useWishlist', hook: () => H.useWishlist() },
    { name: 'useProposal', hook: () => H.useProposal() },
    { name: 'useUnreadAlertCount', hook: () => H.useUnreadAlertCount() },
    { name: 'useAgenda', hook: () => H.useAgenda('all'), langs: ALL },
    { name: 'useComingUp', hook: () => H.useComingUp() }, // Today's: the Agenda's own read
    { name: 'useDue', hook: () => H.useDue(), langs: ALL },
    { name: 'useExplain(due)', hook: () => H.useExplain('due') },
    { name: 'useExplain(outstanding)', hook: () => H.useExplain('outstanding') },
    { name: 'useExplain(health)', hook: () => H.useExplain('health'), insights: true },
    { name: 'useReceipt', hook: () => H.useReceipt(rc1) },
    { name: 'useUnlinkedReceipts', hook: () => H.useUnlinkedReceipts('2026-09-20') },
    { name: 'useCategories', hook: () => H.useCategories() },
    { name: 'useAccountsSheet', hook: () => H.useAccountsSheet() },
    { name: 'useDiagnostics', hook: () => H.useDiagnostics() },
    { name: 'useSettingsSnapshot', hook: () => H.useSettingsSnapshot() },
    { name: 'useNeedsReviewCount', hook: () => H.useNeedsReviewCount() },
    { name: 'useStores', hook: () => H.useStores('spend', ''), langs: ALL, stores: true },
    { name: 'useStoreDetail', hook: () => H.useStoreDetail('name:ALBERT HEIJN'), stores: true },
    { name: 'useLists', hook: () => H.useLists() },
    { name: 'useListDetail', hook: () => H.useListDetail(String(weekList())) },
    { name: 'useListSuggestions', hook: () => H.useListSuggestions(String(weekList())) },
    // Check prices: the cached quotes over the list's items (seeded with the list: the whole read path, verdicts and plans included). usePriceCheck itself is a mutation, no query.
    { name: 'useListPrices', hook: () => H.useListPrices(String(weekList())) },
  ];
}

describe('screen queries', () => {
  // test.each needs the cases before the seed exists: resolve them lazily, one test per case and language.
  const NAMES: [string, Lang][] = [];
  const langsOf: Record<string, Lang[] | undefined> = { useToday: ALL, useGroceries: ALL, useSubcategory: ALL, usePlan: ALL, useAgenda: ALL, useDue: ALL, useStores: ALL, useMoney: ALL, 'useMoney(last period)': ALL, useChanged: ALL, 'useChanged(last period)': ALL };
  for (const n of ['useToday', 'useTransaction', 'useMerchantCount', 'useGroceries', 'useHealth', 'useCategory(boodschappen)', 'useCategory(wonen)', 'useSubcategory', 'useProduct', 'useMoney', 'useMoney(last period)', 'useChanged', 'useChanged(last period)', 'useProductPrices(last period)', 'usePlan', 'useBudgets', 'useFixed', 'useFixedDetail', 'useIncome', 'useGoals', 'useLiabilities', 'useProposedSenders', 'useWishlist', 'useProposal', 'useUnreadAlertCount', 'useAgenda', 'useComingUp', 'useDue', 'useExplain(due)', 'useExplain(outstanding)', 'useExplain(health)', 'useReceipt', 'useUnlinkedReceipts', 'useCategories', 'useAccountsSheet', 'useDiagnostics', 'useSettingsSnapshot', 'useNeedsReviewCount', 'useStores', 'useStoreDetail', 'useLists', 'useListDetail', 'useListSuggestions', 'useListPrices']) {
    for (const lang of langsOf[n] ?? ['en']) NAMES.push([n, lang as Lang]);
  }
  test.each(NAMES)('%s (%s)', async (name, lang) => {
    const c = cases().find((x) => x.name === name)!;
    useSession.setState({ lang, demo: false, state: null, demoKnown: true });
    usePeriod.setState({ sel: c.sel ?? THIS_PERIOD });
    const qs = (await queriesOf(c.hook)).filter((q) => !q.infinite);
    expect(qs.length).toBeGreaterThan(0);
    const budgetMs = c.stores ? BUDGET.storesMs : c.insights ? BUDGET.insightsMs : BUDGET.screenMs;
    const total = await within(budgetMs, async () => {
      let sum: Timing = { cost: 0, load: 1, stmts: 0 };
      for (const q of qs) {
        const t = await timeFn(name, () => q.queryFn!(ctx(q, undefined)));
        sum = { cost: sum.cost + t.cost, load: Math.max(sum.load, t.load), stmts: sum.stmts + t.stmts };
      }
      return sum;
    });
    const budgetStmts = c.stores ? BUDGET.storesStmts : c.insights ? BUDGET.insightsStmts : BUDGET.screenStmts;
    record(name, lang, total, budgetMs, { budgetStmts });
    // Performance B: the Winkels screens are held to their own budget (they read every store's documents).
    expect(total.stmts).toBeLessThanOrEqual(budgetStmts);
    expect(total.cost).toBeLessThanOrEqual(budgetMs * SCALE * total.load);
  });
});

// Clarity C6: contracts, reserves and a shared yearly cost ride on the statements loadCycleInputs already runs.
test('loadCycleInputs (a shared yearly cost with a reserve): four statements', async () => {
  await clearHousehold(seed.db); // the seed's demo data has a household of its own
  await createHouseholdRow(seed.db, { name: 'Thuis', myMemberId: 'me', now: NOW });
  await addMember(seed.db, { id: 'me', name: 'Mo', color: 'brand', publicKey: 'AAAA', joinedAt: '2021-01-01T00:00:00.000Z' });
  await addMember(seed.db, { id: 'sa', name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: '2021-01-01T00:00:00.000Z' });
  const id = Number(raw.prepare("insert into commitments (label, amount_cents, cadence, due_day, due_month, category_id, confirmed, active, reserve_cents) select 'Opstal', 36000, 'yearly', 1, 3, id, 1, 1, 2000 from categories where key = 'wonen'").run().lastInsertRowid);
  try {
    await setSplit(seed.db, { kind: 'commitment', attachedId: id, label: 'Opstal', amountCents: 36000, payerId: 'me', mode: 'equal', since: '2021-10-01', cadence: 'yearly', dueDay: 1, dueMonth: 3, categoryKey: 'wonen' }, NOW);
    const t = await within(BUDGET.screenMs, () => timeFn('loadCycleInputs', () => loadCycleInputs(seed.db, cycleFor(24, NOW))));
    record('loadCycleInputs', '-', t, BUDGET.screenMs, { budgetStmts: 4 });
    expect((t.result as Awaited<ReturnType<typeof loadCycleInputs>>).commitments.find((c) => c.id === id)).toMatchObject({ amountCents: 18000, reserveCents: 1000 });
    expect(t.stmts).toBeLessThanOrEqual(4);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.screenMs * SCALE * t.load);
  } finally {
    await clearHousehold(seed.db);
    raw.prepare('delete from share_splits').run();
    raw.prepare('delete from commitments where id = ?').run(id);
  }
});

// Clarity C6: Plan, Due on the Agenda's own reads (2 cycle + 4 inputs + 1 instalment facts + 1 reminders + 1 debit days); the Agenda one more than before C6.
test('useDue: nine statements; loadAgenda: eleven', async () => {
  useSession.setState({ lang: 'en', demo: false, state: null, demoKnown: true });
  const [q] = await queriesOf(() => H.useDue());
  const due = await within(BUDGET.screenMs, () => timeFn('useDue', () => q.queryFn!(ctx(q, undefined))));
  expect(due.stmts).toBeLessThanOrEqual(9);
  expect(due.cost).toBeLessThanOrEqual(BUDGET.screenMs * SCALE * due.load);
  const agenda = await timeFn('loadAgenda', () => loadAgenda(seed.db, NOW), 1);
  expect(agenda.stmts).toBeLessThanOrEqual(11);
});

// Settings → Sharing reads a household, its members, the switches, the outbox, two counts and the problems: eight statements however large the data.
test('useSharing (a household of two, changes waiting)', async () => {
  await createHouseholdRow(seed.db, { name: 'Thuis', myMemberId: 'me', now: NOW });
  await addMember(seed.db, { id: 'me', name: 'Mo', color: 'brand', publicKey: 'AAAA', joinedAt: NOW.toISOString() });
  await addMember(seed.db, { id: 'sa', name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: NOW.toISOString() });
  try {
    useSession.setState({ lang: 'en', demo: false, state: null, demoKnown: true });
    const qs = (await queriesOf(() => H.useSharing())).filter((q) => !q.infinite);
    expect(qs.length).toBeGreaterThan(0);
    const t = await within(BUDGET.screenMs, () => timeFn('useSharing', () => qs[0].queryFn!(ctx(qs[0], undefined))));
    record('useSharing', 'en', t, BUDGET.screenMs, { budgetStmts: BUDGET.screenStmts });
    expect(t.stmts).toBeLessThanOrEqual(BUDGET.screenStmts);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.screenMs * SCALE * t.load);
  } finally {
    await clearHousehold(seed.db);
  }
});

// Sharing S2 Task 4: who owes whom is computed on read from every split and settle-up: one statement per table (six at most), whatever the history.
test('useSharingSplit (a household of two, five years of a shared rent, purchases, a settle-up and a bank credit to propose)', async () => {
  await createHouseholdRow(seed.db, { name: 'Thuis', myMemberId: 'me', now: NOW });
  await addMember(seed.db, { id: 'me', name: 'Mo', color: 'brand', publicKey: 'AAAA', joinedAt: NOW.toISOString() });
  await addMember(seed.db, { id: 'sa', name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: NOW.toISOString() });
  try {
    await setSplit(seed.db, { kind: 'commitment', attachedId: 1, label: 'Rent', amountCents: 120000, payerId: 'me', mode: 'equal', since: '2021-10-01', cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen' }, NOW);
    for (let i = 0; i < 40; i++) await setSplit(seed.db, { kind: 'purchase', attachedId: 1000 + i, label: `Shop ${i}`, amountCents: 1000 + i, payerId: i % 2 ? 'me' : 'sa', mode: 'equal', shares: { me: 500, sa: 500 + i }, purchaseShareId: `${i}`.padStart(32, '0'), since: '2026-09-01' }, NOW);
    useSession.setState({ lang: 'en', demo: false, state: null, demoKnown: true });
    const qs = (await queriesOf(() => H.useSharingSplit())).filter((q) => !q.infinite);
    expect(qs.length).toBeGreaterThan(0);
    const t = await within(BUDGET.screenMs, () => timeFn('useSharingSplit', () => qs[0].queryFn!(ctx(qs[0], undefined))));
    record('useSharingSplit', 'en', t, BUDGET.screenMs, { budgetStmts: BUDGET.screenStmts });
    expect(t.stmts).toBeLessThanOrEqual(10);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.screenMs * SCALE * t.load);
  } finally {
    await clearHousehold(seed.db);
    raw.prepare('delete from share_splits').run();
  }
});

// Task 13: the markers cost ONE extra statement per screen, with a household and shared rows on it, and none without a household.
test.each([
  ['useListDetail', () => H.useListDetail(String(weekList()))],
  ['useWishlist', () => H.useWishlist()],
  ['useGoals', () => H.useGoals()],
  ['useAgenda', () => H.useAgenda('all')],
] as const)('%s: shared markers add one statement and stay inside the budget', async (name, hook) => {
  useSession.setState({ lang: 'en', demo: false, state: null, demoKnown: true });
  const stmts = async () => {
    const qs = (await queriesOf(hook)).filter((q) => !q.infinite);
    let n = 0;
    for (const q of qs) n += (await timeFn(name, () => q.queryFn!(ctx(q, undefined)), 1)).stmts;
    return n;
  };
  const alone = await stmts();
  await createHouseholdRow(seed.db, { name: 'Thuis', myMemberId: 'me', now: NOW });
  await addMember(seed.db, { id: 'me', name: 'Mo', color: 'brand', publicKey: 'AAAA', joinedAt: NOW.toISOString() });
  await addMember(seed.db, { id: 'sa', name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: NOW.toISOString() });
  try {
    for (const t of ['list', 'wish', 'goal', 'task'] as const) await setSharedType(seed.db, t, true);
    for (let i = 0; i < 5; i++) await addManualTask(seed.db, { kind: 'action', title: `to-do ${i}` }, NOW);
    for (const t of ['wish', 'goal'] as const) {
      const table = t === 'wish' ? 'wishlist' : 'goals';
      for (const { id } of raw.prepare(`select id from ${table} limit 20`).all() as { id: number }[]) await recordLocalChange(seed.db, t, id, 'created', NOW);
    }
    for (const { id } of raw.prepare('select id from shopping_items where list_id = ?').all(weekList()) as { id: number }[]) await recordLocalChange(seed.db, 'listItem', id, 'created', NOW);
    const shared = await stmts();
    expect(shared).toBeLessThanOrEqual(BUDGET.screenStmts);
    expect(shared - alone).toBeLessThanOrEqual(1);
  } finally {
    await clearHousehold(seed.db);
  }
});

// ---- list pages -------------------------------------------------------------------------------------------------

/** Pages through an infinite query (or reads a plain one) and times page `n` (0-based). */
async function pageTiming(name: string, hook: () => unknown, n: number): Promise<Timing> {
  const qs = await queriesOf(hook);
  const list = qs.find((q) => q.infinite) ?? qs[0];
  let param = list.initialPageParam;
  const pages: unknown[] = [];
  for (let i = 0; i < n; i++) {
    const page = await list.queryFn!(ctx(list, param));
    pages.push(page);
    param = list.getNextPageParam?.(page, pages);
    if (param === undefined || param === null) break;
  }
  const at = param;
  const t = await within(BUDGET.pageMs, () => timeFn(name, () => list.queryFn!(ctx(list, at))));
  return { ...t, rows: rowsOf(t.result) };
}

// Sharing S2 (rulings 9 and 12): your share costs a phone with no split nothing. Today stays inside the screen budget and a household adds nothing; with a shared fixed cost the screens
// stay inside their budgets (AGENTS §7) however many splits there are (one statement reads them all).
test('your share: Today inside the budget with and without a household, and the fixed screens stay inside the budget with a split', async () => {
  useSession.setState({ lang: 'en', demo: false, state: null, demoKnown: true });
  const read = async (name: string, hook: () => unknown) => {
    const qs = (await queriesOf(hook)).filter((q) => !q.infinite);
    const t = await within(BUDGET.screenMs, async () => {
      let sum: Timing = { cost: 0, load: 1, stmts: 0 };
      for (const q of qs) {
        const x = await timeFn(name, () => q.queryFn!(ctx(q, undefined)));
        sum = { cost: sum.cost + x.cost, load: Math.max(sum.load, x.load), stmts: sum.stmts + x.stmts };
      }
      return sum;
    });
    return t;
  };
  const cm1 = (raw.prepare('select id from commitments where confirmed = 1 limit 1').get() as { id: number }).id;
  const screens: [string, () => unknown][] = [['useToday', () => H.useToday()], ['useFixed', () => H.useFixed()], ['useFixedDetail', () => H.useFixedDetail(cm1)], ['usePlan', () => H.usePlan()]];
  const alone = new Map<string, number>();
  for (const [name, hook] of screens) alone.set(name, (await read(name, hook)).stmts);
  expect(alone.get('useToday')!).toBeLessThanOrEqual(BUDGET.screenStmts);
  await createHouseholdRow(seed.db, { name: 'Thuis', myMemberId: 'me', now: NOW });
  await addMember(seed.db, { id: 'me', name: 'Mo', color: 'brand', publicKey: 'AAAA', joinedAt: NOW.toISOString() });
  await addMember(seed.db, { id: 'sa', name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: NOW.toISOString() });
  try {
    for (const [name, hook] of screens) expect((await read(name, hook)).stmts).toBe(alone.get(name)); // a household without a split runs nothing more
    const c = raw.prepare('select c.id, c.label, c.amount_cents a, c.cadence, c.due_day, c.due_month, k.key from commitments c join categories k on k.id = c.category_id where c.id = ?').get(cm1) as { id: number; label: string; a: number; cadence: 'monthly' | 'quarterly' | 'yearly'; due_day: number | null; due_month: number | null; key: string };
    await setSplit(seed.db, { kind: 'commitment', attachedId: c.id, label: c.label, amountCents: c.a, payerId: 'me', mode: 'equal', since: '2020-01-01', cadence: c.cadence, dueDay: c.due_day, dueMonth: c.due_month, categoryKey: c.key }, NOW);
    for (const [name, hook] of screens) {
      const t = await read(name, hook);
      record(`${name} (shared cost)`, 'en', t, BUDGET.screenMs, { budgetStmts: BUDGET.screenStmts });
      expect(t.stmts).toBeLessThanOrEqual(BUDGET.screenStmts);
      expect(t.cost).toBeLessThanOrEqual(BUDGET.screenMs * SCALE * t.load);
    }
  } finally {
    await clearHousehold(seed.db);
    raw.prepare('delete from share_splits').run();
  }
});

// Clarity C8: five years of shared shopping. About 2 000 purchases (one in five paid by the other member, one in ten shared as a receipt), a refund on one in twenty and a settle-up a month
// are read by every page that shows your share; the pages stay inside their budgets and run no statement more than on a phone that shares nothing.
test('your share with 2 000 shared purchases: Today, Plan, Due, a budget and Money inside their budgets, without a statement more', async () => {
  useSession.setState({ lang: 'en', demo: false, state: null, demoKnown: true });
  usePeriod.setState({ sel: LAST });
  const screens: [string, () => unknown, number][] = [
    ['useToday', () => H.useToday(), BUDGET.screenMs], ['usePlan', () => H.usePlan(), BUDGET.screenMs], ['useDue', () => H.useDue(), BUDGET.screenMs], ['useBudgets', () => H.useBudgets(), BUDGET.screenMs],
    ['useCategory(boodschappen)', () => H.useCategory('boodschappen'), BUDGET.insightsMs], ['useCategory(wonen)', () => H.useCategory('wonen'), BUDGET.insightsMs], ['useMoney', () => H.useMoney(), BUDGET.insightsMs], ['useChanged', () => H.useChanged(), BUDGET.insightsMs],
  ];
  const read = async (name: string, hook: () => unknown, budgetMs: number) => {
    const qs = (await queriesOf(hook)).filter((q) => !q.infinite);
    return within(budgetMs, async () => {
      let sum: Timing = { cost: 0, load: 1, stmts: 0 };
      for (const q of qs) { const x = await timeFn(name, () => q.queryFn!(ctx(q, undefined))); sum = { cost: sum.cost + x.cost, load: Math.max(sum.load, x.load), stmts: sum.stmts + x.stmts }; }
      return sum;
    });
  };
  const alone = new Map<string, Timing>();
  for (const [name, hook, budgetMs] of screens) alone.set(name, await read(name, hook, budgetMs));
  await clearHousehold(seed.db);
  await createHouseholdRow(seed.db, { name: 'Thuis', myMemberId: 'me', now: NOW });
  await addMember(seed.db, { id: 'me', name: 'Mo', color: 'brand', publicKey: 'AAAA', joinedAt: '2021-01-01T00:00:00.000Z' });
  await addMember(seed.db, { id: 'sa', name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: '2021-01-01T00:00:00.000Z' });
  const debits = raw.prepare(`select t.id, t.booking_date d, -t.amount_cents c, k.key k, (select r.id from receipts r where r.transaction_id = t.id limit 1) r from transactions t join categories k on k.id = t.category_id
    where t.amount_cents < -100 and k.kind = 'variable' and t.commitment_id is null and t.id % 7 = 0 order by t.booking_date desc limit 2000`).all() as { id: number; d: string; c: number; k: string; r: number | null }[];
  expect(debits.length).toBeGreaterThan(1500);
  const buy = raw.prepare(`insert into purchases (origin, source, merchant, merchant_key, total_cents, purchased_at, status, transaction_id, receipt_id, created_at, dedupe_hash) values ('own', 'manual', 'Perf', 'name:perf', ?, ?, 'matched', ?, ?, 't', ?)`);
  const split = raw.prepare(`insert into share_splits (share_id, kind, attached_id, label, amount_cents, payer_id, mode, shares_json, purchase_share_id, since, category_key, updated_at) values (?, ?, ?, 'Perf', ?, ?, 'equal', ?, ?, ?, ?, 't')`);
  const settle = raw.prepare(`insert into share_settlements (share_id, from_id, to_id, amount_cents, day, transaction_id, created_at) values (?, 'sa', 'me', ?, ?, ?, 't')`);
  const parts = (cents: number, sign = 1) => JSON.stringify({ me: sign * (cents - Math.floor(cents / 2)), sa: sign * Math.floor(cents / 2) });
  raw.transaction(() => debits.forEach(({ id, d, c, k, r }, i) => {
    const mine = i % 5 !== 0, atTill = r != null && i % 2 === 1;
    const pid = mine ? Number(buy.run(c, d, atTill ? null : id, atTill ? r : null, atTill ? `split-rc:${r}` : `split-tx:${id}`).lastInsertRowid) : null; // as ensurePurchaseForTransaction and its like for a receipt make them
    split.run(`p${i}`, 'purchase', pid, c, mine ? 'me' : 'sa', parts(c), `q${i}`, d, k);
    if (i % 20 === 1) split.run(`c${i}`, 'correction', pid, -50, 'me', parts(50, -1), `q${i}`, addDays(d, 9), k);
    if (i % 33 === 2) settle.run(`s${i}`, c, d, id);
  }))();
  try {
    // Measured all before anything is judged: a failure names every read, and what the corrections alone cost.
    const slow: string[] = [], told: string[] = [];
    const judge = (name: string, t: Timing, budgetMs: number) => { const line = `${name}: ${t.cost.toFixed(1)} of ${(budgetMs * SCALE * t.load).toFixed(1)} ms`; told.push(line); if (t.cost > budgetMs * SCALE * t.load) slow.push(line); };
    const { window: w } = resolvePeriod(LAST, { payday: 24, today: '2026-09-28', firstBooking: '2021-10-01' });
    for (const [name, value] of [['purchases', shareDeltasJson(w.start, w.end)], ['orders', SHARED_ORDERS], ['Money', moneySharesJson(w.start, w.end)], ['Money, a year', moneySharesJson(addDays(w.end, -365), w.end)]] as const) judge(`corrections (${name})`, await timeFn(name, () => seed.db.values(sql`select ${value}`)), BUDGET.pageMs);
    for (const [name, hook, budgetMs] of screens) {
      const t = await read(name, hook, budgetMs);
      record(`${name} (2 000 shared purchases)`, 'en', t, budgetMs, { budgetStmts: alone.get(name)!.stmts });
      expect([name, t.stmts]).toEqual([name, alone.get(name)!.stmts]);
      judge(`${name}, ${alone.get(name)!.cost.toFixed(1)} alone`, t, budgetMs);
    }
    if (slow.length) printReport(told.join('\n'));
    expect(slow).toEqual([]);
    // The rollover reads all periods at once.
    const all = Array.from({ length: 60 }, (_, n) => { const d = new Date(NOW); d.setUTCDate(10); d.setUTCMonth(d.getUTCMonth() - n); return cycleFor(24, d); });
    const t = await within(BUDGET.rolloverMs, () => timeFn('loadCycleInputsMany', async () => { await loadCycleInputsMany(seed.db, all); await categoryActualsMany(seed.db, all); }, 3));
    record('60 periods at once (2 000 shared purchases)', '-', t, BUDGET.rolloverMs, { budgetStmts: 10 });
    expect(t.stmts).toBeLessThanOrEqual(10);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.rolloverMs * SCALE * t.load);
  } finally {
    usePeriod.setState({ sel: THIS_PERIOD });
    await clearHousehold(seed.db);
    raw.prepare('delete from share_splits').run();
    raw.prepare('delete from share_settlements').run();
    raw.prepare(`delete from purchases where merchant_key = 'name:perf'`).run();
    mockFetched.clear();
  }
});

// Clarity C5: Money and What changed opened first, with the analytics input not yet cached.
test.each(['useMoney', 'useChanged'] as const)('%s opened cold, this period and the last', async (name) => {
  for (const [label, sel] of [['cold', THIS_PERIOD], ['cold, last period', LAST]] as const) {
    useSession.setState({ lang: 'en', demo: false, state: null, demoKnown: true });
    usePeriod.setState({ sel });
    const [q] = await queriesOf(() => H[name]());
    const ms = name === 'useMoney' ? BUDGET.insightsMs : BUDGET.coldMs; // Money is what opens first
    const t = await within(ms, () => timeFn(name, () => { mockFetched.clear(); return q.queryFn!(ctx(q, undefined)); }));
    record(`${name} (${label})`, 'en', t, ms, { budgetStmts: 26 });
    expect(t.stmts).toBeLessThanOrEqual(26);
    expect(t.cost).toBeLessThanOrEqual(ms * SCALE * t.load);
  }
  mockFetched.clear();
});

// Money's other two lists are read when their tab is first shown: each on its own, cold, at the Insights budget.
test.each(([['shop', qk.moneyShops], ['product', qk.moneyProducts]] as const).flatMap(([list, root]) => ALL.map((lang) => [list, lang, root] as const)))('Money by %s opened cold (%s), this period and the last', async (list, lang, root) => {
  for (const [label, sel] of [['cold', THIS_PERIOD], ['cold, last period', LAST]] as const) {
    useSession.setState({ lang, demo: false, state: null, demoKnown: true });
    usePeriod.setState({ sel });
    const q = (await queriesOf(() => H.useMoney(list))).find((x) => x.queryKey[0] === root)!;
    const t = await within(BUDGET.insightsMs, () => timeFn(`useMoney by ${list}`, () => { mockFetched.clear(); return q.queryFn!(ctx(q, undefined)); }));
    record(`useMoney by ${list} (${label})`, lang, t, BUDGET.insightsMs, { budgetStmts: 26 });
    expect(t.stmts).toBeLessThanOrEqual(26);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.insightsMs * SCALE * t.load);
  }
  mockFetched.clear();
});

// Every line unsorted and unflagged, as on a phone without a model: what every sync's post-processing then costs.
test('post-processing with 1 800 unsorted receipt lines and no model', async () => {
  const copy = clonePerfDb(raw);
  const n = copy.raw.prepare('update receipt_items set needs_review = 0 where subcategory_id is null and product_id is null').run().changes;
  expect(n).toBeGreaterThan(1700);
  const ids = (copy.raw.prepare('select id from transactions order by id desc limit 20').all() as { id: number }[]).map((r) => r.id);
  const t = await within(BUDGET.postProcessMs, () => timeFn('sync.postProcessUnsorted', () => postProcessNew(copy.db, ids), 3));
  record('sync: post-processing 20 new rows, 1 800 unsorted lines', '-', t, BUDGET.postProcessMs);
  expect(t.cost).toBeLessThanOrEqual(BUDGET.postProcessMs * SCALE * t.load);
});

test('Insights: the shared analytics input, read cold (13 cycles of spend and receipt lines)', async () => {
  const cycle = cycleFor(24, NOW);
  const t = await within(BUDGET.insightsMs, () => timeFn('analyticsInput', () => loadAnalyticsInput(seed.db, cycle, 24)));
  record('Insights: analytics input (cold)', '-', t, BUDGET.insightsMs);
  expect(t.cost).toBeLessThanOrEqual(BUDGET.insightsMs * SCALE * t.load);
});

// Clarity C5: Money's figures and its by-category list, one statement each, in every scope. 'shared' and 'mine' test every row against
// share_splits (no index on kind, attached_id), so they are timed with splits: 10 fixed costs and 10 purchases.
test('moneyTotals, categoryTotals and explainFigures, in every scope with 20 splits', async () => {
  const p = resolvePeriod(THIS_PERIOD, { payday: 24, today: '2026-09-28', firstBooking: '2021-10-01' });
  const fixed = raw.prepare('select id from commitments limit 10').all() as { id: number }[];
  const debits = raw.prepare('select id from transactions where amount_cents < 0 order by booking_date desc limit 10').all() as { id: number }[];
  const buy = raw.prepare(`insert into purchases (origin, source, merchant, merchant_key, total_cents, purchased_at, status, transaction_id, created_at) values ('own', 'manual', 'Perf', 'name:perf', 1000, '2026-09-25', 'matched', ?, 't')`);
  const bought = debits.map((d) => Number(buy.run(d.id).lastInsertRowid));
  try {
    for (const { id } of fixed) await seed.db.insert(shareSplits).values({ kind: 'commitment', attachedId: id, label: 'Perf', amountCents: 1000, payerId: 'me', mode: 'equal', since: '2021-10-01' });
    for (const id of bought) await seed.db.insert(shareSplits).values({ kind: 'purchase', attachedId: id, label: 'Perf', amountCents: 1000, payerId: 'me', mode: 'equal' });
    for (const scope of ['all', 'shared', 'mine'] as const) {
      for (const [name, read] of [['moneyTotals', moneyTotals], ['categoryTotals', categoryTotals], ['explainFigures', explainFigures]] as const) {
        const t = await within(BUDGET.moneyMs, () => timeFn(name, () => read(seed.db, p, scope)));
        record(`${name} (${scope})`, '-', t, BUDGET.moneyMs, { budgetStmts: 1 });
        expect(t.stmts).toBe(1);
        expect(t.cost).toBeLessThanOrEqual(BUDGET.moneyMs * SCALE * t.load);
      }
    }
  } finally {
    raw.prepare('delete from share_splits').run();
    raw.prepare(`delete from purchases where merchant_key = 'name:perf'`).run();
  }
});

// Clarity C5: Money's by-shop rows are the Shops catalog with a compare window, held to the store screens' budget.
test('shopTotals, this period and one 14 months back', async () => {
  const env = { payday: 24, today: '2026-09-28', firstBooking: '2021-10-01' };
  for (const [name, offset] of [['shopTotals', 0], ['shopTotals (14 back)', -14]] as const) {
    const p = resolvePeriod({ kind: 'cycle', offset }, env);
    const t = await within(BUDGET.storesMs, () => timeFn(name, () => shopTotals(seed.db, p, env.today)));
    record(name, '-', t, BUDGET.storesMs, { budgetStmts: BUDGET.storesStmts });
    expect((t.result as unknown[]).length).toBeGreaterThan(0);
    expect(t.stmts).toBeLessThanOrEqual(BUDGET.storesStmts);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.storesMs * SCALE * t.load);
  }
});

// Clarity C5: the Receipts list, one statement a page. Few receipts here are unlinked and none is shared, so 'linked: false' and
// 'shared' walk the whole date index for a short or empty page: their worst case. 'shared' and 'mine' are timed with 20 splits, as above.
test('listReceiptsPage: first page, unlinked, each source, mine and shared, and a typed search', async () => {
  const fixed = raw.prepare('select id from commitments limit 10').all() as { id: number }[];
  const debits = raw.prepare('select id from transactions where amount_cents < 0 order by booking_date desc limit 10').all() as { id: number }[];
  const buy = raw.prepare(`insert into purchases (origin, source, merchant, merchant_key, total_cents, purchased_at, status, transaction_id, created_at) values ('own', 'manual', 'Perf', 'name:perf', 1000, '2026-09-25', 'matched', ?, 't')`);
  const bought = debits.map((d) => Number(buy.run(d.id).lastInsertRowid));
  try {
    for (const { id } of fixed) await seed.db.insert(shareSplits).values({ kind: 'commitment', attachedId: id, label: 'Perf', amountCents: 1000, payerId: 'me', mode: 'equal', since: '2021-10-01' });
    for (const id of bought) await seed.db.insert(shareSplits).values({ kind: 'purchase', attachedId: id, label: 'Perf', amountCents: 1000, payerId: 'me', mode: 'equal' });
    const last = (await listReceiptsPage(seed.db, { limit: 200 })).at(-1)!;
    const reads: [string, Omit<ReceiptListFilter, 'limit'>][] = [
      ['first page', {}], ['unlinked', { linked: false }], ['linked', { linked: true }],
      ['source email', { source: 'email' }], ['source shop', { source: 'shop' }], ['source scan', { source: 'scan' }], ['source hand', { source: 'hand' }],
      ['one period', { period: { from: '2026-08-24', to: '2026-09-23' } }], ['page 11', { after: { purchasedAt: last.purchasedAt, id: last.id } }],
      ['mine', { scope: 'mine' }], ['shared', { scope: 'shared' }], ['search "albert"', { search: 'albert' }], ['search, no match', { search: 'zzzz' }],
    ];
    for (const [label, f] of reads) {
      const name = `listReceiptsPage ${label}`;
      // A typed search that matches nothing reads every receipt and its lines: held to the screen query budget, not the page's.
      const budget = label === 'search, no match' ? BUDGET.moneyMs : BUDGET.pageMs;
      const t = await within(budget, () => timeFn(name, () => listReceiptsPage(seed.db, { ...f, limit: 20 })));
      record(name, '-', { ...t, rows: rowsOf(t.result) }, budget, { budgetStmts: 1 });
      expect(t.stmts).toBe(1);
      expect([name, t.cost <= budget * SCALE * t.load]).toEqual([name, true]);
    }
  } finally {
    raw.prepare('delete from share_splits').run();
    raw.prepare(`delete from purchases where merchant_key = 'name:perf'`).run();
  }
});

describe('list pages', () => {
  // name, language, hook, the page to time (0-based), whether the page must have rows (no amount matches "12,34" in the
  // last year of the seed: the empty window is timed too).
  const LISTS: [string, Lang, () => unknown, number, boolean?][] = [
    ['Transactions: first page', 'en', () => H.useTransactions({}), 0],
    ['Receipts: first page', 'en', () => H.useReceiptsList({}), 0],
    ['Receipts: first page', 'nl', () => H.useReceiptsList({}), 0],
    ['Receipts: first page', 'ar', () => H.useReceiptsList({}), 0],
    // The seed's own period is four days old: a full page is the period before.
    ['Receipts: last period, first page', 'nl', () => { usePeriod.setState({ sel: LAST }); return H.useReceiptsList({}); }, 0],
    ['Shopping lists: history first page', 'en', () => H.useLists(), 0, false],
    ['Transactions: first page', 'nl', () => H.useTransactions({}), 0],
    ['Transactions: first page', 'ar', () => H.useTransactions({}), 0],
    ['Transactions: page 20', 'nl', () => H.useTransactions({}), 20],
    ['Transactions: account 1, first page', 'en', () => H.useTransactions({ accountId: 1 }), 0],
    ['Transactions: to check, first page', 'en', () => H.useTransactions({ needsReview: true }), 0],
    ['Transactions: search "albert"', 'en', () => H.useTransactions({ search: 'albert' }), 0],
    ['Transactions: search "12,34"', 'en', () => H.useTransactions({ search: '12,34' }), 0, false],
    ['Inbox: first page', 'en', () => H.useInbox(), 0],
    ['Inbox: first page', 'nl', () => H.useInbox(), 0],
    ['Inbox: first page', 'ar', () => H.useInbox(), 0],
    ['Inbox: page 2', 'nl', () => H.useInbox(), 1],
  ];
  test.each(LISTS)('%s (%s)', async (name, lang, hook, n, some = true) => {
    useSession.setState({ lang, demo: false, state: null, demoKnown: true });
    usePeriod.setState({ sel: THIS_PERIOD });
    const t = await pageTiming(name, hook, n);
    record(name, lang, t, BUDGET.pageMs, { budgetRows: BUDGET.pageRows });
    if (some) expect(t.rows).toBeGreaterThan(0);
    expect(t.rows).toBeLessThanOrEqual(BUDGET.pageRows);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.pageMs * SCALE * t.load);
  });
});

// ---- sync -------------------------------------------------------------------------------------------------------

describe('sync', () => {
  test('steady state: rollover, post-processing and alerts with nothing new', async () => {
    const t = await within(BUDGET.syncMs, () => timeFn('sync.steady', async () => {
      await rolloverCyclesIfNeeded(seed.db, NOW);
      await postProcessNew(seed.db, []);
      await evaluateAlerts(seed.db, NOW, { newTransactionIds: [] });
      await renewDueLists(seed.db, NOW);
      await runShareSync(seed.db, null, NOW);
      await backfillHealth(seed.db, NOW); // marker set by the warm-up run: a few reads
    }));
    record('sync steady state', '-', t, BUDGET.syncMs);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.syncMs * SCALE * t.load);
  });

  test('the lists step prepares one SELECT when nothing is due', async () => {
    sqlLog.length = 0;
    await renewDueLists(seed.db, NOW);
    expect(sqlLog).toHaveLength(1);
    expect(sqlLog[0]).toMatch(/^\s*select/i);
  });

  test('the share step prepares one SELECT when there is no household', async () => {
    sqlLog.length = 0;
    expect(await runShareSync(seed.db, memoryCarrier(), NOW)).toMatchObject({ sent: 0, received: 0, rejected: 0 });
    expect(sqlLog).toHaveLength(1);
    expect(sqlLog[0]).toMatch(/^\s*select/i);
  });

  // The alert step when something did change (the steady state above skips it: nothing written since the last run).
  test('alert rules, evaluated in full', async () => {
    const t = await within(BUDGET.syncMs, () => timeFn('sync.alerts', async () => evaluate(seed.db, await buildAlertContext(seed.db, NOW, { newTransactionIds: [] }))));
    record('sync: alert rules (full)', '-', t, BUDGET.syncMs);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.syncMs * SCALE * t.load);
  });

  test('post-processing after a sync that brought 20 rows', async () => {
    const ids = (raw.prepare('select id from transactions order by id desc limit 20').all() as { id: number }[]).map((r) => r.id);
    const t = await within(BUDGET.postProcessMs, () => timeFn('sync.postProcess', () => postProcessNew(seed.db, ids), 3));
    record('sync: post-processing 20 new rows (no LLM)', '-', t, BUDGET.postProcessMs);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.postProcessMs * SCALE * t.load);
  });

  test('post-processing 200 new rows writes per merchant, not per row', async () => {
    const ids = (raw.prepare('select id from transactions order by id desc limit 200').all() as { id: number }[]).map((r) => r.id);
    raw.prepare(`update transactions set merchant_key = '', category_id = null, category_source = null where id in (${ids.join(',')})`).run();
    const t = await timeFn('sync.postProcess200', () => postProcessNew(seed.db, ids), 1);
    record('sync: post-processing 200 new rows (no LLM)', '-', t, BUDGET.postProcessMs);
    expect(t.stmts).toBeLessThanOrEqual(120);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.postProcessMs * SCALE * t.load);
  });

  // Every sync tries the open receipts of three months again: paid in cash, they never link.
  test('matching 60 open receipts: one statement, and one per receipt', async () => {
    const add = raw.prepare("insert into receipts (source, merchant, purchased_at, total_cents, status, created_at) values ('photo', 'Cash only', ?, ?, 'confirmed', 'perf-open')");
    for (let i = 0; i < 60; i++) add.run(addDays(amsterdamDay(NOW), -Math.floor(i * 1.5)), 900_000_00 + i);
    const open = (await listReceiptsToMatch(seed.db, addDays(amsterdamDay(NOW), -HORIZON_DAYS))).length; // the seed has a few of its own
    expect(open).toBeGreaterThanOrEqual(60);
    const t = await within(BUDGET.syncMs, () => timeFn('sync.rematch', () => rematchReceipts(seed.db, NOW)));
    raw.prepare("delete from receipts where created_at = 'perf-open'").run();
    record('sync: matching 60 open receipts', '-', t, BUDGET.syncMs, { budgetStmts: open + 1 });
    expect(t.stmts).toBeLessThanOrEqual(open + 1);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.syncMs * SCALE * t.load);
  });

  test('classifying 200 receipt items reads products in a batch', async () => {
    const rows = raw.prepare('select id, name, product_id from receipt_items order by id desc limit 200').all() as { id: number; name: string; product_id: number }[];
    const alias = raw.prepare("insert or ignore into product_aliases (name_norm, product_id, store, source) values (?, ?, null, 'llm')");
    for (const r of rows) alias.run(nameNorm(r.name), r.product_id);
    const reset = raw.prepare('update receipt_items set product_id = null, subcategory_id = null, item_kind = null where id in (select id from receipt_items order by id desc limit 200)');
    const t = await timeFn('receipts.classify200', async () => { reset.run(); await classifyPending(seed.db); }, 1); // the warm-up run classifies them, so each run starts from a reset
    record('sync: classify pending receipt items', '-', t, BUDGET.postProcessMs);
    expect(t.stmts).toBeLessThanOrEqual(40);
  });

  test('rollover catch-up closes 59 cycles', async () => {
    // A fresh copy of the seed per run (the catch-up writes): the fastest of three.
    const ts: number[] = [];
    const cpus: number[] = [];
    let stmts = 0;
    for (let i = 0; i < 3; i++) {
      const fresh = await buildFreshSeed();
      sqlLog.length = 0;
      const t0 = ms();
      const c0 = cpuMs();
      await rolloverCyclesIfNeeded(fresh.db, NOW);
      cpus.push(cpuMs() - c0);
      ts.push(ms() - t0);
      stmts = sqlLog.length;
    }
    ts.sort((a, b) => a - b);
    const t = { cost: bestOf(ts, cpus), load: loadFactor(), stmts };
    record('rollover catch-up (59 cycles)', '-', t, BUDGET.rolloverMs);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.rolloverMs * SCALE * t.load);
  });

  // Health from day one: the import's cycles get their health rows. The statements per backfilled cycle are the budget
  // (one insert for the cycle, one shared health insert and the batched reads per 12-cycle chunk); time is the rollover's.
  test('health backfill: statements per backfilled cycle, and a marker-skipped run is a few reads', async () => {
    const fresh = await buildFreshSeed();
    sqlLog.length = 0;
    const t0 = ms();
    const c0 = cpuMs();
    const { filled } = await backfillHealth(fresh.db, NOW);
    const t = { cost: bestOf([ms() - t0], [cpuMs() - c0]), load: loadFactor(), stmts: sqlLog.length };
    record(`health backfill (${filled} cycles)`, '-', t, BUDGET.rolloverMs);
    expect(filled).toBeGreaterThanOrEqual(50);
    expect(t.stmts / filled).toBeLessThanOrEqual(BUDGET.backfillStmtsPerCycle);
    expect(t.cost).toBeLessThanOrEqual(BUDGET.rolloverMs * SCALE * t.load);
    sqlLog.length = 0;
    expect(await backfillHealth(fresh.db, NOW)).toEqual({ filled: 0 });
    expect(sqlLog.length).toBeLessThanOrEqual(BUDGET.backfillSkipStmts);
  });
});

// The seed before its first rollover: kept as bytes once, then cloned per run (and instrumented, to count).
let preRollover: Database.Database | undefined;
async function buildFreshSeed(): Promise<{ db: Db }> {
  if (!preRollover) preRollover = (await buildPerfSeed()).raw;
  const c = clonePerfDb(preRollover);
  const p = c.raw.prepare.bind(c.raw);
  (c.raw as unknown as { prepare: (q: string) => unknown }).prepare = (q: string) => { sqlLog.push(q); return p(q); };
  return { db: c.db };
}

// ---- query plans ------------------------------------------------------------------------------------------------

// SQLite names a scanned table by its alias ("SCAN r"), so the statement's own aliases are read first.
function scansOf(q: string, params: unknown[]): string[] {
  const tableOf = new Map([...q.matchAll(/\b(?:from|join)\s+["`]?(\w+)["`]?(?:\s+(?:as\s+)?["`]?(\w+)["`]?)?/gi)].flatMap(([, table, alias]) => (alias ? [[alias, table], [table, table]] : [[table, table]]) as [string, string][]));
  const plan = (origPrepare(`EXPLAIN QUERY PLAN ${q}`).all(...params) as { detail: string }[]).map((d) => d.detail);
  return plan.filter((d) => { const name = /^SCAN (\w+)/.exec(d)?.[1]; return !!name && BIG.has(tableOf.get(name) ?? name) && !/USING (COVERING )?INDEX/.test(d); });
}

test('the plan guard sees a big table under an alias, and an index on it', () => {
  expect(scansOf("select count(*) from receipts r where r.merchant like '%x'", [])).toEqual(['SCAN r']);
  expect(scansOf('select "t"."id" from "transactions" as "t" where "t"."description_raw" = \'x\'', [])).toEqual(['SCAN t']);
  expect(scansOf('select r.id from receipts r where r.purchased_at > ?', ['2026-09-01'])).toEqual([]);
});

test('query plans: no statement above scans a big table without an index', () => {
  const flagged: string[] = [];
  for (const [q, owner] of owners) {
    if (!/^\s*select/i.test(q) || PLAN_ALLOWLIST.some((a) => a.match.test(q))) continue;
    const params = lastParams.get(q) ?? Array((q.match(/\?/g) ?? []).length).fill(null);
    const scans = scansOf(q, params);
    if (scans.length) flagged.push(`${owner}: ${scans.join(', ')}\n    ${q.slice(0, 240)}`);
  }
  expect(flagged).toEqual([]);
});
