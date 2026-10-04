import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { categories, cycles, healthScores, incomeSources } from '@/data/schema';
import { upsertAccount, insertTransactions } from '@/data/repos/import';
import { setSetting, getSetting } from '@/data/repos/settings';
import { listHealth } from '@/data/repos/health';
import { getHealthSeries } from '@/data/repos/analytics';
import { currentCycle } from '@/data/repos/engineInputs';
import { rolloverCyclesIfNeeded } from '../rollover';
import { backfillHealth } from '../healthBackfill';
import { createOrchestrator } from '../SyncOrchestrator';
import { runTool } from '@/integrations/llm/tools';
import '@/integrations/llm/tools/read';

// 14 months of history, payday the 1st: salary on the 1st, groceries mid-month, from 15 Aug 2025 to 10 Oct 2026.
const NOW = new Date('2026-10-15T12:00:00+02:00');

async function history() {
  const { db, raw } = makeTestDb() as ReturnType<typeof makeTestDb> & { raw?: unknown };
  await seedTaxonomy(db);
  const [cat] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'boodschappen'));
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR', balanceCents: 100000, balanceAsOf: '2026-10-10' });
  const [inc] = await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 1, isPrimary: 1, confirmed: 1, active: 1, merchantKey: 'iban:NL01' }).returning({ id: incomeSources.id });
  const rows = [];
  let n = 0;
  for (let m = 0; m < 14; m++) {
    const d = new Date(Date.UTC(2025, 7 + m, 1));
    const ym = d.toISOString().slice(0, 7);
    const base = { accountId: acc, currency: 'EUR', needsReview: 0, createdAt: 't', source: 'camt' as const };
    if (m > 0) rows.push({ ...base, bookingDate: `${ym}-01`, amountCents: 300000, descriptionRaw: 'salaris', merchantKey: 'iban:NL01', incomeSourceId: inc.id, categoryId: null, dedupeHash: `s${n++}` });
    rows.push({ ...base, bookingDate: `${ym}-${m === 0 ? '15' : '12'}`, amountCents: -20000, descriptionRaw: 'ah', merchantKey: 'name:AH', categoryId: cat.id, dedupeHash: `g${n++}` });
  }
  await insertTransactions(db, rows);
  return { db, raw };
}

test('setting a payday on 14 months of history stores 13 health rows (full cycles only), oldest first', async () => {
  const { db } = await history();
  await setSetting(db, 'payday', 1);
  const r = await backfillHealth(db, NOW);
  expect(r.filled).toBe(13);
  const rows = await listHealth(db, 20);
  expect(rows).toHaveLength(13);
  expect(rows[0].cycleStart).toBe('2025-09-01');
  expect(rows[12].cycleStart).toBe('2026-09-01');
  expect(rows[12].savingsRateBps).toBe(0);
  expect(rows[12].discretionaryRatioBps).toBeGreaterThanOrEqual(0);
  expect((await db.select().from(cycles).where(eq(cycles.closed, 1)))).toHaveLength(13);
});

test('without a payday nothing is stored', async () => {
  const { db } = await history();
  expect(await backfillHealth(db, NOW)).toEqual({ filled: 0 });
  expect(await db.select().from(healthScores)).toHaveLength(0);
});

test('running it again adds nothing, with or without the marker', async () => {
  const { db } = await history();
  await setSetting(db, 'payday', 1);
  await backfillHealth(db, NOW);
  expect(await backfillHealth(db, NOW)).toEqual({ filled: 0 });
  await setSetting(db, 'healthBackfill', null); // marker lost: the skip-existing rule still holds
  expect(await backfillHealth(db, NOW)).toEqual({ filled: 0 });
  expect(await db.select().from(healthScores)).toHaveLength(13);
  expect(typeof (await getSetting(db, 'healthBackfill'))).toBe('string');
});

test('a cycle the rollover already closed is untouched', async () => {
  const { db } = await history();
  await setSetting(db, 'payday', 1);
  await rolloverCyclesIfNeeded(db, new Date('2025-10-05T12:00:00+02:00')); // closes nothing of note, opens 1 Oct 2025
  await rolloverCyclesIfNeeded(db, new Date('2025-11-05T12:00:00+02:00')); // closes 1 Oct 2025 with its summary
  const before = (await db.select().from(cycles).where(eq(cycles.startDate, '2025-10-01')))[0];
  const hBefore = await db.select().from(healthScores).where(eq(healthScores.cycleId, before.id));
  expect(before.closed).toBe(1);
  expect(hBefore).toHaveLength(1);
  await db.update(cycles).set({ summaryJson: before.summaryJson!.replace(/^\{/, '{"marker":1,') }).where(eq(cycles.id, before.id));
  const r = await backfillHealth(db, NOW);
  expect(r.filled).toBe(12); // 13 less the one the rollover had closed (its open Nov 2025 row is filled in place)
  const after = (await db.select().from(cycles).where(eq(cycles.startDate, '2025-10-01')))[0];
  expect(after.summaryJson).toContain('"marker":1');
  expect(await db.select().from(healthScores).where(eq(healthScores.cycleId, before.id))).toEqual(hBefore);
});

test('resumes: a run that stops part-way leaves rows and no marker, the next one finishes', async () => {
  const { db } = await history();
  await setSetting(db, 'payday', 1);
  const first = await backfillHealth(db, NOW, { maxCycles: 5 });
  expect(first.filled).toBe(5);
  expect(await getSetting(db, 'healthBackfill')).toBeNull();
  expect((await backfillHealth(db, NOW)).filled).toBe(8);
  expect(await db.select().from(healthScores)).toHaveLength(13);
});

test('a later import of older history fills the cycles it added', async () => {
  const { db } = await history();
  await setSetting(db, 'payday', 1);
  await backfillHealth(db, NOW);
  const [acc] = await db.select({ id: require('@/data/schema').accounts.id }).from(require('@/data/schema').accounts);
  await insertTransactions(db, [{ accountId: acc.id, currency: 'EUR', needsReview: 0, createdAt: 't', source: 'camt', bookingDate: '2025-06-10', amountCents: -5000, descriptionRaw: 'ah', merchantKey: 'name:AH', categoryId: null, dedupeHash: 'old1' }]);
  expect((await backfillHealth(db, NOW)).filled).toBe(1); // Aug 2025 is full now; Jul has no booking (a gap, no row); Jun starts mid-cycle
});

test('the open cycle shows with zero closed cycles, and the stored rows precede it', async () => {
  const { db } = await history();
  await setSetting(db, 'payday', 1);
  const { cycle } = await currentCycle(db, NOW);
  const solo = await getHealthSeries(db, false, cycle);
  expect(solo).toHaveLength(4);
  expect(solo[0].series).toHaveLength(1);
  await backfillHealth(db, NOW);
  expect((await getHealthSeries(db, false, cycle))[0].series).toHaveLength(12); // 11 stored + the open one
});

test('no payday, or a payday without a single booking, gives no cards (the screens explain why)', async () => {
  const { db } = makeTestDb();
  const { cycle } = await currentCycle(db, NOW);
  expect(await getHealthSeries(db, false, cycle)).toEqual([]);
  await setSetting(db, 'payday', 1);
  expect(await getHealthSeries(db, false, cycle)).toEqual([]);
});

test('the chat health tool reads the backfilled rows', async () => {
  const { db } = await history();
  await setSetting(db, 'payday', 1);
  await backfillHealth(db, NOW);
  const r = await runTool('get_health_score', JSON.stringify({ cycles: 12 }), { db, now: NOW, payday: 1, lang: 'en' });
  expect(r.ok).toBe(true);
  const rows = JSON.parse((r as { json: string }).json).rows;
  expect(rows).toHaveLength(12);
  expect(rows.at(-1).cycle_start).toBe('2026-09-01');
});

test('the sync runs the backfill as its own isolated step and reports the cycles it filled', async () => {
  const { db } = await history();
  await setSetting(db, 'payday', 1);
  const run = (backfill: () => Promise<unknown>) => createOrchestrator({
    db, now: () => NOW, bankAggregator: async () => null, invalidate: () => undefined,
    steps: { rolloverCyclesIfNeeded: async () => undefined, postProcess: async () => undefined, maybeBackup: async () => undefined, backfillHealth: backfill },
  }).runSync('manual');
  const bad = await run(async () => { throw new Error('boom'); });
  expect(bad.steps.find((x) => x.name === 'healthBackfill')).toMatchObject({ status: 'error' });
  expect(bad.steps.find((x) => x.name === 'postProcess')?.status).toBe('ok'); // later steps still ran
  const ok = await run(() => backfillHealth(db, NOW));
  expect(ok.changes?.cycles).toBe(13);
  expect(await db.select().from(healthScores)).toHaveLength(13);
});

// Round 1 review. Mutation: the todo loop's `c.end < current.start` widened to `c.end <= current.end` (the open period joins; `<= current.start` is an equivalent mutant: the previous period ends the day before the current one starts).
test('the open period is never backfilled: no closed row over now, no health row for it, and the rollover closes it later with its own summary', async () => {
  const { db } = await history();
  await setSetting(db, 'payday', 1);
  const mid = new Date('2026-10-15T12:00:00+02:00');
  const [acc] = await db.select({ id: require('@/data/schema').accounts.id }).from(require('@/data/schema').accounts);
  const [inc] = await db.select({ id: incomeSources.id }).from(incomeSources);
  await insertTransactions(db, [ // the open period has bookings of its own, so a backfill of it would not be skipped as a gap
    { accountId: acc.id, currency: 'EUR', needsReview: 0, createdAt: 't', source: 'camt', bookingDate: '2026-10-01', amountCents: 300000, descriptionRaw: 'salaris', merchantKey: 'iban:NL01', incomeSourceId: inc.id, categoryId: null, dedupeHash: 'oct1' },
    { accountId: acc.id, currency: 'EUR', needsReview: 0, createdAt: 't', source: 'camt', bookingDate: '2026-10-10', amountCents: -2000, descriptionRaw: 'ah', merchantKey: 'name:AH', categoryId: null, dedupeHash: 'oct2' },
  ]);
  await backfillHealth(db, mid);
  const over = (await db.select().from(cycles)).filter((c) => c.startDate <= '2026-10-15' && c.endDate >= '2026-10-15');
  expect(over.filter((c) => c.closed === 1)).toHaveLength(0);
  expect((await listHealth(db, 30)).map((h) => h.cycleStart)).not.toContain('2026-10-01');
  // Later (after the period ended) the rollover closes it with a summary that includes the October bookings.
  await rolloverCyclesIfNeeded(db, new Date('2026-10-15T12:00:00+02:00'));
  await rolloverCyclesIfNeeded(db, new Date('2026-11-05T12:00:00+01:00'));
  const [oct] = await db.select().from(cycles).where(eq(cycles.startDate, '2026-10-01'));
  expect(oct.closed).toBe(1);
  expect(oct.summaryJson).toContain('"start":"2026-10-01"');
  expect(await db.select().from(healthScores).where(eq(healthScores.cycleId, oct.id))).toHaveLength(1);
});

// Mutation: the clash guard `: !clashes(x)` replaced with `: true`.
test('a closed row with other boundaries (the payday moved from the 23rd to the 1st) is never overlapped or summarised twice', async () => {
  const { db } = await history();
  await setSetting(db, 'payday', 1);
  const OLD = JSON.stringify({ version: 1, start: '2026-03-23', end: '2026-04-22', income: { expectedCents: 1, receivedCents: 1, varianceCents: 0 }, fixed: { dueCents: 0, paidCents: 0 }, variable: { plannedCents: 0, spentCents: 0, byCategory: [] }, savings: { targetCents: 0, movedCents: 0 } });
  const [old] = await db.insert(cycles).values({ startDate: '2026-03-23', endDate: '2026-04-22', expectedIncomeCents: 1, closed: 1, summaryJson: OLD }).returning({ id: cycles.id });
  await backfillHealth(db, NOW);
  const rows = (await db.select().from(cycles)).filter((c) => c.startDate <= '2026-04-22' && c.endDate >= '2026-03-23');
  expect(rows.map((r) => r.id)).toEqual([old.id]);
  expect(rows[0].summaryJson).toBe(OLD);
});

// Round 1 review: there is no historical savings balance, so a backfilled period stores NO buffer (null) instead of today's
// balance repeated. Mutation: healthOf's buffer kept for backfilled rows.
test('backfilled periods store a null buffer; the Buffer card shows only real points, the other cards the whole history', async () => {
  const { db } = await history();
  await setSetting(db, 'payday', 1);
  await backfillHealth(db, NOW);
  const rows = await db.select().from(healthScores);
  expect(rows).toHaveLength(13);
  expect(rows.every((r) => r.bufferMonthsX100 === null)).toBe(true);
  const { cycle } = await currentCycle(db, NOW);
  const cards = await getHealthSeries(db, false, cycle);
  expect(cards[0].series).toHaveLength(12);
  expect(cards[1].series).toHaveLength(1); // the open period's buffer is real (today's balance)
  expect(cards[1].value).toMatch(/mo$/);
  const r = await runTool('get_health_score', JSON.stringify({ cycles: 12 }), { db, now: NOW, payday: 1, lang: 'en' });
  expect(JSON.parse((r as { json: string }).json).rows.every((x: { buffer_months: number | null }) => x.buffer_months === null)).toBe(true);
});

test('a period the rollover closes keeps its real buffer', async () => {
  const { db } = await history();
  await setSetting(db, 'payday', 1);
  await rolloverCyclesIfNeeded(db, new Date('2025-10-05T12:00:00+02:00'));
  await rolloverCyclesIfNeeded(db, new Date('2025-11-05T12:00:00+02:00'));
  const [row] = await db.select().from(healthScores);
  expect(row.bufferMonthsX100).not.toBeNull();
});
