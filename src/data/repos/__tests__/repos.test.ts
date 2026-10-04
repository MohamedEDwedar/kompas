import { transactions } from '../../schema';
import { makeTestDb } from '../../__tests__/testDb';
import { seedDemo } from '../../demo/seed';
import { listAccounts } from '../accounts';
import { getTransaction, getTransactionByHash, listCategories, listMerchantSuggestedCategories, listTransactions } from '../transactions';
import { listUnlinkedReceipts } from '../receipts';
import { getHubCounts, getPrimaryLiabilityDueDay } from '../plan';
import { listBudgetsWithSpend } from '../budgets';
import { countCommitmentsToConfirm, fixedDueAndPaid, fixedFound, getCommitmentPaidThisCycle, listCommitmentDetails, listCommitments } from '../commitments';
import { listCandidates } from '../candidates';
import { listLiabilityPurchases } from '../liabilities';
import { countIncomeSourcesToConfirm } from '../income';
import { listCalendarEvents, listProvisions } from '../provisions';
import { buildFixed } from '@/hooks/useFixed';
import { buildFixedDetail } from '@/hooks/useFixedDetail';
import { buildBudgets } from '@/hooks/useBudgets';
import { buildPlanHub } from '@/hooks/usePlan';
import { buildProvisions } from '@/hooks/useProvisions';
import { fixedSummary, perPeriod, perPeriodRange, provisionAnnual } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { fixtureViews } from '@/hooks/__tests__/views';
import { fixture } from '../../demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import { countReceiptsToConfirm, firstReceiptToConfirm, getReceipt } from '../receipts';
import { countUnreadAlerts, listAlerts } from '../alerts';
import { getSetting, setSetting } from '../settings';
import { planTotals } from '../plan';
import { sql } from 'drizzle-orm';
import { addDays } from '@/lib/dateMath';
import { cycleQuantities } from '@/engine/budget';
import { loadCycleInputs } from '../engineInputs';
import { analyticsFor, getCategorySeries, getComparison, getDonut, getGroceriesTree, getHealthSeries, getLeaks, getMovers, getProduct, getProducts } from '../analytics';
import { demoAnalytics } from '../../demo/analytics';
import { buildInsights } from '@/hooks/useInsights';
import { buildCompare } from '@/hooks/useCompare';
import { buildCategory } from '@/hooks/useCategory';
import { buildGroceries } from '@/hooks/useGroceries';
import { buildLeaks } from '@/hooks/useLeaks';
import { buildHealth } from '@/hooks/useHealth';
import { buildMovers } from '@/hooks/useMovers';
import { buildSubcategory } from '@/hooks/useSubcategory';
import { buildProduct } from '@/hooks/useProduct';
import { resolveBySlug } from '@/lib/slug';
import { cycleFor } from '@/engine/cycle';

// The demo cycle is 24 Aug - 23 Sep 2026 (payday 24th); see src/data/demo/fixture.ts for the arithmetic.
const CYCLE_START = '2026-08-24';
const CYCLE_END = '2026-09-23';
const CYCLE = cycleFor(24, DEMO_NOW);

// task-5-fix3.md item 3: no ORDER BY meant this relied on SQLite's incidental rowid order — pin it now
// that listBudgetsWithSpend has an explicit one.
test('listBudgetsWithSpend orders rows to match the fixture/prototype BUDGETS order', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const rows = await listBudgetsWithSpend(db, CYCLE_START, CYCLE_END);
  expect(rows.map((r) => r.key)).toEqual(['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig']);
});

test('listBudgetsWithSpend sums variable spend to the fixture total (€ 642,70)', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const rows = await listBudgetsWithSpend(db, CYCLE_START, CYCLE_END);
  const total = rows.reduce((a, r) => a + r.spentCents, 0);
  expect(total).toBe(64270);
});

test('listBudgetsWithSpend excludes a commitment-linked debit from variable spend', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  // A debit in a budgeted (variable) category that also carries a commitmentId — e.g. a fixed cost the
  // categoriser filed under Boodschappen by mistake — must not count as variable spend.
  await db.insert(transactions).values({
    accountId: 1,
    bookingDate: '2026-09-10',
    amountCents: -9999,
    descriptionRaw: 'Test — commitment-linked debit in a budgeted category',
    merchantKey: 'test-commitment-debit',
    categoryId: 1,
    commitmentId: 1,
    source: 'camt',
    dedupeHash: 'test-commitment-debit-1',
    needsReview: 0,
    createdAt: '2026-09-10T00:00:00.000Z',
  });
  const rows = await listBudgetsWithSpend(db, CYCLE_START, CYCLE_END);
  expect(rows.find((r) => r.key === 'boodschappen')?.spentCents).toBe(31200);
});

test('fixedDueAndPaid is the engine split of the confirmed costs due in the cycle: paid needs a debit, the rest is due, next is the earliest unpaid', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const result = await fixedDueAndPaid(db, CYCLE);
  const q = cycleQuantities(await loadCycleInputs(db, CYCLE));
  expect(result).toEqual({ dueCents: q.fixedRemainingCents, paidCents: q.fixedPaidCents, next: result.next });
  expect(result.dueCents + result.paidCents).toBe(q.fixedDueCents);
  expect(result.next?.date).toBe(q.remaining[0]?.dueDate);
});

// No payday: Today-NoPayday shows the found total (EUR 1.830) with nothing paid.
test('fixedFound (no payday, so no cycle) is every active fixed cost once', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const result = await fixedFound(db);
  expect(result.paidCents).toBe(0);
  expect(result.dueCents + result.paidCents).toBe(183000);
});

// Smoke tests for the remaining repo functions — one runnable check per non-trivial query, against the
// real migration, so a join/groupBy mistake fails here rather than only surfacing inside a screen later.
test('listAccounts masks the IBAN and keeps the three demo accounts', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const rows = await listAccounts(db);
  expect(rows).toHaveLength(3);
  expect(rows[0].ibanMasked).toBe('NL•• •••• 1234');
  expect(rows.filter((r) => r.inBudget)).toHaveLength(2);
});

test('listCommitments returns all 14 fixture rows with their category key', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const rows = await listCommitments(db);
  expect(rows).toHaveLength(14);
  expect(rows.find((r) => r.label === 'Huur')?.categoryKey).toBe('wonen');
});

test('countCommitmentsToConfirm counts every unconfirmed candidate, sure or not (5 in the demo seed)', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  expect(await countCommitmentsToConfirm(db)).toBe(5);
});

test('countReceiptsToConfirm counts the 2 receipts not yet confirmed', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  expect(await countReceiptsToConfirm(db)).toBe(2);
});

test('firstReceiptToConfirm is a real unconfirmed receipt id, or null on an empty db', async () => {
  const { db } = makeTestDb();
  expect(await firstReceiptToConfirm(db)).toBeNull();
  await seedDemo(db, null);
  // Newest first: the demo's Lidl € 34,18 (id 1, 12 Sep), the prototype's own review — not Jumbo (id 3, 8 Sep).
  expect(await firstReceiptToConfirm(db)).toBe(1);
});

test('getReceipt returns the Lidl receipt with its 11 items', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const receipt = await getReceipt(db, 1);
  expect(receipt?.merchant).toBe('Lidl');
  expect(receipt?.items).toHaveLength(11);
  expect(receipt?.items[8]).toMatchObject({ name: 'Bonus korting', qty: 1, kind: 'other', priceCents: -50, discount: true });
});

test('getReceipt returns null for a missing id', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  expect(await getReceipt(db, 999)).toBeNull();
});

test('listAlerts returns raw rows (no i18n, no demo copy)', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const rows = await listAlerts(db);
  expect(rows).toHaveLength(12);
  const detected = rows.find((a) => a.kind === 'commitment_detected')!;
  expect(detected.dedupeKey).toBe('commitment_detected:11');
  expect(detected.payloadJson).toContain('Disney+');
  expect(detected).not.toHaveProperty('link');
  expect(await countUnreadAlerts(db)).toBe(3);
});

// Ordered content (task-11-brief.md controller ruling 5): listAlerts sorts desc(createdAt), and the
// fixture's own createdAt values (src/data/demo/fixture.ts) were chosen specifically to reproduce the
// prototype's hand-authored row order (prototype/parts/4-insights-settings.html #s-inbox) — 3 unread
// "Vandaag" rows newest-first, then the 9 "Eerder" rows, where Ziggo/Bankkoppeling's "10 sep"/"8 sep"
// labels are a year+ older than they look (formatDay drops the year) and so sort last despite the later
// day-of-month. A wrong order here is invisible to the pixel gate (same-shaped rows), so it's pinned here.
test('listAlerts orders alerts to match the prototype\'s exact row sequence', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const rows = await listAlerts(db);
  expect(rows.map((a) => a.dedupeKey)).toEqual([
    'commitment_detected:11',
    'receipt_needs_review:1',
    'contract_ending:1',
    'purchase_unmatched:demo-bol-103',
    'commitment_changed:9',
    'refund_matched:demo-zalando',
    'daily_balance:2026-09-12',
    'savings_missing:2026-08-24',
    'spending_pattern:koffie',
    'provision_shortfall:apk',
    'commitment_paid:ziggo-2026-09-10',
    'bank_session_renewed:1',
  ]);
});

test('getSetting parses the JSON-encoded payday and lastSyncAt settings', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  expect(await getSetting<number>(db, 'payday')).toBe(24);
  expect(await getSetting<string>(db, 'lastSyncAt')).toBe('2026-09-13T12:02:00.000Z');
  expect(await getSetting(db, 'no-such-key')).toBeNull();
});

test('getSetting returns null (and logs) for a malformed JSON value instead of throwing', async () => {
  const { db, raw } = makeTestDb();
  await seedDemo(db, null);
  raw.prepare("UPDATE settings SET value = ? WHERE key = 'payday'").run('{not json');
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(await getSetting<number>(db, 'payday')).toBeNull();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('getSetting: malformed JSON'));
  } finally {
    error.mockRestore();
  }
});

test('setSetting inserts a new key and updates an existing one', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  await setSetting(db, 'notifications.quiet', { from: '22:00', to: '07:00' });
  expect(await getSetting(db, 'notifications.quiet')).toEqual({ from: '22:00', to: '07:00' });
  await setSetting(db, 'notifications.quiet', { from: '23:00', to: '06:00' });
  expect(await getSetting(db, 'notifications.quiet')).toEqual({ from: '23:00', to: '06:00' });
});

test('planTotals sums provisions, savings and liabilities and finds the Buffer goal', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const totals = await planTotals(db);
  expect(totals.provisionsMonthlyCents).toBe(16500);
  expect(totals.savingsMonthlyCents).toBe(25000);
  expect(totals.liabilitiesOutstandingCents).toBe(41200);
  expect(totals.buffer).toEqual({ targetCents: 300000, savedCents: 96000, monthlyCents: 25000 });
});

test('listTransactions filters by cycle and orders booking_date desc, id desc', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const latest = await listTransactions(db, { limit: 2 });
  expect(latest).toHaveLength(2);
  expect(latest[0].bookingDate >= latest[1].bookingDate).toBe(true);
  const inCycle = await listTransactions(db, { cycleStart: CYCLE_START, cycleEnd: CYCLE_END });
  expect(inCycle.every((t) => t.bookingDate >= CYCLE_START && t.bookingDate <= CYCLE_END)).toBe(true);
});

// task-9-fix-round-3: bookingDate carries no time, so within one day listTransactions' order
// collapses to `desc(id)` alone — a plain row count or "is it in the cycle" assertion can't see two
// rows swapped (same shape, same day), which is exactly the bug that shipped (and, earlier this
// stage, the same class of bug that slipped through on the Accounts sheet). Assert the actual name
// order per day against the prototype's authored TX array (prototype/parts/7-js.html) for every day
// that has more than one row there, not just the one that happened to fail visually.
test('listTransactions orders same-day rows to match the prototype (desc(id) tie-break)', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const namesOn = async (day: string) => (await listTransactions(db, { cycleStart: day, cycleEnd: day })).map((t) => t.displayName);
  expect(await namesOn('2026-09-12')).toEqual(['Albert Heijn', 'Lidl', 'Coffee Company']);
  expect(await namesOn('2026-09-11')).toEqual(['bol.com', 'Thuisbezorgd', 'Disney+']);
  // 2026-09-10 and 2026-09-03 each carry one extra fixture-only row beyond the prototype's own two
  // (Coffee Company/Bakkerij Van Dijk repeat on other dates for insights/budget data) — assert the
  // two prototype rows' relative order with a filter rather than the exact array.
  const tenSep = await namesOn('2026-09-10');
  expect(tenSep.indexOf('Ziggo')).toBeLessThan(tenSep.indexOf('Coffee Company'));
  const nineSep = await namesOn('2026-09-09');
  expect(nineSep.indexOf('Spotify')).toBeLessThan(nineSep.indexOf('NS'));
  const threeSep = await namesOn('2026-09-03');
  expect(threeSep.indexOf('Autoverzekering · ANWB')).toBeLessThan(threeSep.indexOf('Bakkerij Van Dijk'));
});

// A transaction only carries its commitment's label once that commitment is confirmed: Disney+ (commitment
// 11, detected but unconfirmed) shows no "vaste last Disney+" line in the prototype's list, Ziggo does.
test('listTransactions labels a transaction with its commitment only once the commitment is confirmed', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const rows = await listTransactions(db, { cycleStart: CYCLE_START, cycleEnd: CYCLE_END });
  const disney = rows.find((r) => r.displayName === 'Disney+')!;
  expect([disney.commitmentId, disney.commitmentLabel]).toEqual([11, null]);
  expect(rows.find((r) => r.displayName === 'Ziggo')!.commitmentLabel).toBe('Ziggo');
});

test('getTransaction joins category, commitment and account detail', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const tx = await getTransaction(db, 102); // Albert Heijn, TX.albertHeijn
  expect(tx?.categoryKey).toBe('boodschappen');
  expect(tx?.accountIbanMasked).toBe('NL•• •••• 1234');
  expect(tx?.receiptId).toBe(2);
  expect(await getTransaction(db, 999999)).toBeNull();
});

// Task 9: routes.json's tx-detail/tx-detail-commit/tx-detail-pending links a transaction by its
// dedupeHash (stable across a reseed), not its raw autoincrement id.
test('getTransactionByHash resolves the same row a numeric id would', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const byHash = await getTransactionByHash(db, 'demo-tx-15'); // Albert Heijn, 12 Sep, € 67,42
  expect(byHash?.id).toBe(102);
  expect(byHash?.displayName).toBe('Albert Heijn');
  expect(await getTransactionByHash(db, 'no-such-hash')).toBeNull();
});

test('listCategories returns every category with its kind', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const rows = await listCategories(db);
  expect(rows).toHaveLength(13);
  expect(rows.find((r) => r.key === 'wonen')?.kind).toBe('fixed');
  expect(rows.filter((r) => r.kind === 'variable')).toHaveLength(7);
});

test('listMerchantSuggestedCategories maps bol.com to Kleding (the pending purchase\'s implied category)', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const rows = await listMerchantSuggestedCategories(db);
  expect(rows.find((r) => r.merchantKey === 'bol.com')).toEqual({ merchantKey: 'bol.com', key: 'kleding', label: 'Kleding' });
});

test('getPrimaryLiabilityDueDay returns the Klarna liability\'s due day', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  expect(await getPrimaryLiabilityDueDay(db)).toBe(5);
});

test('listUnlinkedReceipts returns the Jumbo/Lidl rows with their real item counts', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const rows = await listUnlinkedReceipts(db);
  expect(rows).toHaveLength(2);
  expect(rows.find((r) => r.merchant === 'Jumbo' && r.purchasedAt.startsWith('2026-08-23'))).toMatchObject({ itemCount: 8, totalCents: 2390, source: 'photo' });
  expect(rows.find((r) => r.merchant === 'Lidl' && r.purchasedAt.startsWith('2026-08-26'))).toMatchObject({ itemCount: 11, totalCents: 4112, source: 'lidl' });
});

// Order pinned to the prototype (final review #7): BUDGETS in prototype/parts/7-js.html (= budget id order in
// the fixture) and CATKEY / the category dictionaries there (= category id order).
test('listBudgetsWithSpend returns budgets in the prototype BUDGETS order', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const rows = await listBudgetsWithSpend(db, CYCLE_START, CYCLE_END);
  expect(rows.map((r) => r.key)).toEqual(['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig']);
});

test('listCategories returns categories in the prototype CATKEY order', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const rows = await listCategories(db);
  expect(rows.map((r) => r.key)).toEqual([
    'boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig',
    'inkomen', 'openstaand', 'abonnementen', 'wonen', 'verzekeringen', 'sparen',
  ]);
});

/**
 * task-5-fix1.md ruling R1: useFixed's real query path (listCommitmentDetails, against a real seeded
 * db) and its test fixture view (fixtureViews, over the raw fixture arrays) must build IDENTICAL rows —
 * otherwise the hook and the pure builder's tests can silently diverge, which is exactly what happened
 * before this fix (the hook stubbed cadence/categoryLabel/detectedSeen instead of reading them for real).
 */
test('listCommitmentDetails (real db) and fixtureViews (test fixture) produce the same PlanFixed model', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const fromDb = await listCommitmentDetails(db);
  const fromFixture = fixtureViews(fixture).commitments;
  expect(fromDb).toEqual(fromFixture);

  const payday = 24;
  const due = { dueCents: 0, paidCents: 0, next: null }; // not asserted here — only groups/rows are
  const viaDb = buildFixed({ now: DEMO_NOW, lang: 'nl', demo: true, payday, commitments: fromDb, due });
  const viaFixture = buildFixed({ now: DEMO_NOW, lang: 'nl', demo: true, payday, commitments: fromFixture, due });
  expect(viaDb).toEqual(viaFixture);
  expect(viaDb.groups.map((g) => g.title)).toEqual(['Wonen', 'Verzekeringen', 'Abonnementen']);
});

/**
 * task-5-fix3.md item 2: every non-demo branch (W4), exercised together against one real seeded db —
 * `demo` is a runtime flag repos/builders take as a parameter, not something derived from the db's own
 * content, so the same seeded fixture db doubles as "a real, non-demo database" here.
 */
test('demo: false exercises every non-demo branch end to end (repos through builders)', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);

  // Repos (task-5-fix2.md ruling W4).
  expect(await getHubCounts(db, false)).toEqual({ fixed: 5, income: 2, senders: 0 }); // every unconfirmed candidate in the fixture, sure or not
  // Phase 2: the real queue is the fixture's unconfirmed, active rows (was [] before detection existed).
  expect((await listCandidates(db, false)).map((c) => [c.kind, c.name, c.sure])).toEqual([
    ['commitment', 'Odido', true], ['commitment', 'Gemeente', false], ['commitment', 'Sportschool', true], ['commitment', 'Disney+', true],
    ['commitment', 'Waterschap Aa en Maas', false], ['income', 'Vakantiegeld', false], ['income', '13e maand', false],
  ]);
  // Phase 4: real purchases live in liability_purchases (and bank instalments in liability_payments); the demo
  // seed has neither, so the real path lists nothing — an uncategorised manual row is no longer a purchase.
  expect(await listLiabilityPurchases(db, false)).toEqual([]);
  expect(await countIncomeSourcesToConfirm(db)).toBe(2); // Vakantiegeld and 13e maand, as listed above

  // getCommitmentPaidThisCycle (fix #6): Energie · Eneco (id 2) paid 1 Sep, inside the cycle -> paid.
  // Huur (id 1) paid 23 Aug, one day before the cycle starts -> null, which buildFixedDetail composes as
  // expectedOn below.
  const paidInCycle = await getCommitmentPaidThisCycle(db, 2, CYCLE_START, CYCLE_END);
  expect(paidInCycle).toEqual({ iso: '2026-09-01', cents: 14500 });
  const beforeCycle = await getCommitmentPaidThisCycle(db, 1, CYCLE_START, CYCLE_END);
  expect(beforeCycle).toBeNull();

  const commitments = await listCommitmentDetails(db);
  const due = await fixedDueAndPaid(db, CYCLE);

  // buildFixed: summary is composed from the real due/paid split, not the demo literal.
  const fixedModel = buildFixed({ now: DEMO_NOW, lang: 'nl', demo: false, payday: 24, commitments, due });
  expect(fixedModel.summary).toBe(
    fixedSummary(formatCents(due.dueCents + due.paidCents, { lang: 'nl', whole: true }), formatCents(due.paidCents, { lang: 'nl', whole: true }), formatCents(due.dueCents, { lang: 'nl', whole: true }), 'nl'),
  );
  // Final review M4: in nl the composed summary equals the demo literal, so the assertion above can't see a
  // removed demo gate. A perturbed input must change it.
  expect(buildFixed({ now: DEMO_NOW, lang: 'nl', demo: false, payday: 24, commitments, due: { ...due, dueCents: due.dueCents + 100 } }).summary).not.toBe(fixedModel.summary);

  // buildBudgets: total is composed from the real budgets' limitCents and cycle dates.
  const budgetRows = await listBudgetsWithSpend(db, CYCLE_START, CYCLE_END);
  const budgetsModel = buildBudgets({ now: DEMO_NOW, lang: 'nl', demo: false, payday: 24, budgets: budgetRows, cycle: { start: CYCLE_START, end: CYCLE_END } });
  expect(budgetsModel.total).toBe(
    perPeriodRange(formatCents(budgetRows.reduce((a, b) => a + b.limitCents, 0), { lang: 'nl', whole: true }), '24 Aug', '23 Sep', 'nl'),
  );

  // buildPlanHub: budgets row is composed from budgetsTotalCents, not the demo literal.
  const totals = await planTotals(db);
  const hubCounts = await getHubCounts(db, false);
  const candidates = await listCandidates(db, false);
  const budgetsTotalCents = budgetRows.reduce((a, b) => a + b.limitCents, 0);
  const hub = buildPlanHub({
    state: null,
    now: DEMO_NOW,
    lang: 'nl',
    demo: false,
    payday: 24,
    incomeCents: 0,
    incomeSourceCount: 0,
    counts: hubCounts,
    commitments, // all 14 active rows (the hub's "14 posten" figure, not the 10-row showInFixed subset — docs/DECISIONS.md's 14-vs-10 ruling)
    candidates,
    provisionsCents: totals.provisionsMonthlyCents,
    goals: totals.buffer ? [{ targetCents: totals.buffer.targetCents, manualBalanceCents: totals.buffer.savedCents, isBuffer: true }] : [],
    wishlist: [],
    liabilitiesCents: totals.liabilitiesOutstandingCents,
    budgetsTotalCents,
    contracts: [],
    alerts: [],
  });
  expect(hub.rows.find((r) => r.key === 'budgets')!.value).toBe(perPeriod(formatCents(budgetsTotalCents, { lang: 'nl', whole: true }), 'nl'));

  // buildProvisions: cost-row meta/amountText are composed from the real row, not the PROVISION_TEXT_IDS
  // literal; the income row's meta falls back to the generic "<month> · inkomen" shape.
  const provisions = await listProvisions(db);
  const calendarEvents = await listCalendarEvents(db);
  const provisionsCents = provisions.reduce((a, p) => a + p.monthlySetAsideCents, 0);
  const provisionsModel = buildProvisions({ now: DEMO_NOW, lang: 'nl', demo: false, provisionsCents, provisions, calendarEvents });
  const vakantie = provisions.find((p) => p.label === 'Vakantie')!;
  const [, nextMonth] = vakantie.nextDue!.split('-').map(Number);
  const monthsFull = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  expect(provisionsModel.rows[0].meta).toBe(provisionAnnual(monthsFull[nextMonth - 1], formatCents(vakantie.annualAmountCents, { lang: 'nl', whole: true }), 'nl'));
  // Final review M4: the same blind spot as buildFixed above. A perturbed annual amount must change the meta.
  const perturbed = provisions.map((p) => (p === vakantie ? { ...p, annualAmountCents: p.annualAmountCents + 10000 } : p));
  expect(buildProvisions({ now: DEMO_NOW, lang: 'nl', demo: false, provisionsCents, provisions: perturbed, calendarEvents }).rows[0].meta).not.toBe(provisionsModel.rows[0].meta);

  // buildFixedDetail (Huur, id 1): demo-only fields (history/contract/seriesCaption) are empty; status
  // still composes from the real paidThisCycle (fix #6).
  const detail = buildFixedDetail({ now: DEMO_NOW, lang: 'nl', demo: false, commitments, series: [], paidThisCycle: beforeCycle }, 1)!;
  expect(detail.history).toEqual([]);
  expect(detail.contract).toBeNull();
  expect(detail.seriesCaption).toBe('');
  expect(detail.status.tone).toBe('fine');
  expect(detail.status.text).toContain('verwacht');
});

/**
 * Final review I2: the Insights analytics repo and hooks were never demo-gated, so a real (non-demo)
 * install showed the demo analytics as its own. Outside demo every repo returns an empty slice and every
 * builder composes an empty model (the prototype has no Insights empty state). One block per hook, each
 * mirroring its queryFn against a real seeded db with demo: false.
 */
describe('demo: false never leaks demo analytics (per repo/hook)', () => {
  const cycle = cycleFor(24, DEMO_NOW);
  const setup = async () => {
    const { db } = makeTestDb();
    await seedDemo(db, null);
    return { db, budgets: await listBudgetsWithSpend(db, cycle.start, cycle.end) };
  };

  test('repos: every getter returns an empty slice outside demo, the demo module inside it', async () => {
    const { db } = await setup();
    expect(await getGroceriesTree(db, cycle, false)).toEqual([]);
    expect(await getProducts(db, 'fruit', false)).toEqual([]);
    expect((await getProduct(db, 'fruit', 'banaan', false)).cents).toBe(0);
    expect(await getMovers(db, cycle, false)).toEqual({ up: [], down: [] });
    // Phase 4: the comparison is computed from the rows themselves (here the previous cycle's rent), never
    // the demo module's per-budget figures.
    const prev = await getComparison(db, cycle, 'previous', false);
    expect(prev).not.toEqual(analyticsFor(true).prev);
    expect(Object.keys(prev).every((k) => !(k in analyticsFor(true).prev) || prev[k] !== analyticsFor(true).prev[k])).toBe(true);
    // Leaks (§11.10) are computed from the seeded rows themselves — never the demo module's five literal rows.
    const realLeaks = await getLeaks(db, cycle, false);
    expect(realLeaks).not.toBe(demoAnalytics.leaks);
    expect(realLeaks.map((l) => [l.name, l.totalCents, l.meta])).toEqual([['Snacks & drink on receipts', 1794, undefined], ['Coffee Company', 1680, undefined]]);
    expect(await getHealthSeries(db, false)).toEqual([]);
    // The donut is the cycle's own receipt lines by kind (A1), never the demo literal.
    const donut = await getDonut(db, cycle, false);
    expect(donut).not.toEqual(demoAnalytics.donut);
    const [[lines]] = (await db.values(sql`select sum(ri.line_total_cents) from receipt_items ri join receipts r on r.id = ri.receipt_id where r.purchased_at >= ${cycle.start} and r.purchased_at < ${addDays(cycle.end, 1)}`)) as unknown as number[][];
    expect(donut.reduce((a, s) => a + s.cents, 0)).toBe(Number(lines));
    // The seeded history has no earlier cycle: the series stay empty (hidden), as the sparkline does on a new install.
    expect(await getCategorySeries(db, 'boodschappen', false, cycle)).toEqual([]);
    // ... but the rent paid in the two cycles before is real history.
    const wonen = await getCategorySeries(db, 'wonen', false, cycle);
    expect(wonen).toHaveLength(12);
    expect(wonen[10]).toBe(1150);
    // The demo path is unchanged.
    expect(await getLeaks(db, cycle, true)).toBe(demoAnalytics.leaks);
    expect(await getCategorySeries(db, 'boodschappen', true)).toBe(demoAnalytics.groceries12);
  });

  test('useInsights: headline is the real variable spend with no delta; no demo donut/online/leaks/health', async () => {
    const { db, budgets } = await setup();
    const analytics = { ...analyticsFor(false), donut: [], leaks: await getLeaks(db, cycle, false) };
    const m = buildInsights({ now: DEMO_NOW, lang: 'nl', demo: false, cycle, budgets, analytics, receiptsN: 0 });
    expect(m.variableCents).toBe(budgets.reduce((a, b) => a + b.spentCents, 0));
    expect(m.variableCents).not.toBe(demoAnalytics.variableHeadlineCents);
    expect(m.deltaCents).toBe(0);
    expect(m.donut.slices).toEqual([]);
    expect(m.online.cents).toBe(0);
    expect(m.online.breakdown).not.toContain('bol.com');
    expect(m.leaks.map((l) => [l.name, l.totalCents])).toEqual([['Snacks & drank op bonnen', 1794], ['Coffee Company', 1680]]);
    expect(m.health).toEqual([]);
  });

  test('useCompare: previous column and totals come from real rows, never the demo PREV or literals', async () => {
    const { db, budgets } = await setup();
    const prev = await getComparison(db, cycle, 'previous', false);
    const m = buildCompare({ now: DEMO_NOW, lang: 'nl', demo: false, cycle, previousCycle: cycle, budgets, analytics: { ...analyticsFor(false), prev } }, 'previous');
    expect(m.rows.every((r) => r.previous === '€ 0')).toBe(true);
    expect(m.totals.a).toBe(formatCents(budgets.reduce((a, b) => a + b.spentCents, 0), { lang: 'nl', whole: true }));
    expect(m.totals.b).toBe('€ 0');
    expect(m.totals).not.toEqual({ a: '€ 642', b: '€ 522', delta: { text: '+ € 120', tone: 'tight' } });
  });

  test('useCategory: no demo 12-cycle series or stores, and a finite chart max', async () => {
    const { db, budgets } = await setup();
    for (const key of ['boodschappen', 'uiteten']) {
      const series = await getCategorySeries(db, key, false);
      const analytics = { ...analyticsFor(false), [key === 'boodschappen' ? 'groceries12' : 'fixedSeries']: series };
      const m = buildCategory({ now: DEMO_NOW, lang: 'nl', cycle: { elapsed: cycle.elapsed, days: cycle.days, end: cycle.end }, budgets, analytics }, key)!;
      expect(m.series).toEqual([]);
      expect(m.stores).toEqual([]);
      expect(Number.isFinite(m.seriesMax) && m.seriesMax > 0).toBe(true);
    }
  });

  test('useGroceries: no demo subcategory tree or basket', async () => {
    const { db, budgets } = await setup();
    const subcats = await getGroceriesTree(db, cycle, false);
    const m = buildGroceries({ now: DEMO_NOW, lang: 'nl', cycle, budgets, analytics: { ...analyticsFor(false), subcats } });
    expect(m.rows).toEqual([]);
    expect(m.basket).toEqual([]);
    // No receipt data: coverage is 0 % (never 100 % of nothing) and all of the real groceries spend is
    // "zonder bon".
    const spent = budgets.find((b) => b.key === 'boodschappen')?.spentCents ?? 0;
    expect(m.coveragePct).toBe(0);
    expect(m.withoutReceipt).toEqual({ cents: spent, pct: spent > 0 ? 100 : 0 });
    expect(buildGroceries({ now: DEMO_NOW, lang: 'nl', cycle, budgets: [], analytics: { ...analyticsFor(false), subcats } }).withoutReceipt).toEqual({ cents: 0, pct: 0 });
  });

  test('useLeaks from the rows; useHealth / useMovers: empty lists', async () => {
    const { db } = await setup();
    expect(buildLeaks({ now: DEMO_NOW, lang: 'nl', leaks: await getLeaks(db, cycle, false), colors: analyticsFor(false).leaksColors, demo: false }).totalCents).toBe(1680); // Q5: the receipt-kinds line (1794) is not added on top
    expect(buildHealth({ now: DEMO_NOW, lang: 'nl', cards: await getHealthSeries(db, false) })).toEqual([]);
    const { up, down } = await getMovers(db, cycle, false);
    const movers = buildMovers({ now: DEMO_NOW, lang: 'nl', cycle, up, down });
    expect([movers.up, movers.down]).toEqual([[], []]);
  });

  test('useSubcategory / useProduct: no demo products, visits, median or Banaan figures', async () => {
    const { db } = await setup();
    const a = analyticsFor(false);
    const subcatRow = resolveBySlug(a.subcats, 'fruit');
    const sub = buildSubcategory({ now: DEMO_NOW, lang: 'nl', cycle, products: await getProducts(db, 'fruit', false), subcatRow, extra: a.subcategoryExtras.Fruit }, 'Fruit');
    expect(sub.products).toEqual([]);
    expect(sub.amountCents).toBe(0);
    expect(sub.medianChip).toBeNull();
    const p = buildProduct({ now: DEMO_NOW, lang: 'nl', product: await getProduct(db, 'fruit', 'banaan', false) }, 'Fruit', 'Banaan');
    expect(p).toEqual(expect.objectContaining({ name: 'Banaan', sub: 'Fruit', cents: 0, series: [], pattern: [], stores: [], kiloprijsNuCents: 0 }));
  });
});
