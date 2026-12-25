import { eq, isNull } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { applyMigration, dbAt } from '@/data/__tests__/migrateTo';
import { insertAlerts } from '@/data/repos/alerts';
import { currentCycle } from '@/data/repos/engineInputs';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { linkRecurringTransactions, saveCommitment, upsertCandidates } from '@/data/repos/planWrite';
import { getSetting, setSetting } from '@/data/repos/settings';
import { alerts, commitments, cycles, incomeSources } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { detectRecurring, type Candidate } from '@/engine/recurring';
import { buildAlertContext } from '@/services/alerts/context';
import { freezeClock, NOW } from '@/test-utils/mailFixture';
import { rolloverCyclesIfNeeded } from '../../rollover';
import { runRepairs } from '../repairs';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => null }));
freezeClock(); // 20 Nov 2026

// Rent due on the last day of the month, booked on the next working day.
const RENT = ['2026-02-02', '2026-03-02', '2026-03-31', '2026-04-30', '2026-06-01', '2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30', '2026-11-02'];
const SALARY = ['2026-06-01', '2026-07-01', '2026-07-31', '2026-09-01', '2026-10-01', '2026-10-30']; // the 1st, or the working day before

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  let n = 0;
  const book = (merchantKey: string, amountCents: number, days: string[]) => insertTransactions(db, days.map((bookingDate) => ({
    accountId, bookingDate, amountCents, currency: 'EUR', descriptionRaw: 'x', merchantKey, source: 'camt' as const, dedupeHash: `t${n++}`, needsReview: 0, createdAt: 't' })));
  const cost = async (key: string) => (await db.select().from(commitments).where(eq(commitments.merchantKey, key)))[0];
  const income = async (key: string) => (await db.select().from(incomeSources).where(eq(incomeSources.merchantKey, key)))[0];
  return { db, book, cost, income };
}
/** What detection found before: `typicalDay` was the plain median. */
const found = (o: Partial<Candidate> & { seen: string[] }): Candidate => ({
  kind: 'commitment', merchantKey: 'name:RENT', displayName: 'Rent', cadence: 'monthly', medianAmountCents: 100000, typicalDay: 16, typicalMonth: null,
  occurrences: o.seen.length, firstSeen: o.seen.at(-1)!, lastSeen: o.seen[0], confidence: 1, suggestedCategoryId: null, role: null, ...o,
});
const newestFirst = (days: string[]) => [...days].reverse();

test('a rent paid on time is never asked about, nor announced after it was paid', async () => {
  const { db, book } = await setup();
  await book('name:RENT', -100000, RENT);
  const first = RENT.slice(0, 4).map((bookingDate) => ({ merchantKey: 'name:RENT', displayName: 'Rent', bookingDate, amountCents: -100000, categoryId: null }));
  await upsertCandidates(db, detectRecurring(first, NOW), new Set());
  await linkRecurringTransactions(db);
  await book('name:SHOP', -500, ['2026-11-28']); // how far the bank data reaches
  const said: string[] = [];
  for (let day = 3; day <= 27; day++) {
    const today = `2026-11-${String(day).padStart(2, '0')}`;
    const c = await buildAlertContext(db, new Date(`${today}T10:00:00+01:00`), { newTransactionIds: [] });
    for (const m of c.missingCommitments) said.push(`${today} missing since ${m.expectedDate}`);
    for (const k of c.commitments) if (!k.paidThisCycle && k.dueDate < '2026-11-28') said.push(`${today} due ${k.dueDate}`);
  }
  expect(said).toEqual([]);
});

describe('days stored before', () => {
  test('a day on which nothing was ever booked is put right, and what was asked because of it is closed', async () => {
    const { db, cost } = await setup();
    await upsertCandidates(db, [found({ seen: newestFirst(RENT) })], new Set());
    const { id } = await cost('name:RENT');
    await insertAlerts(db, [{ kind: 'commitment_missing', dedupeKey: `commitment_missing:${id}:2026-11-16`, severity: 'warn', payload: { commitmentId: id }, scheduleAt: null, route: null }], NOW);
    expect((await cost('name:RENT')).dueDay).toBe(16);
    expect(await runRepairs(db, NOW)).toMatchObject({ plan: true });
    expect((await cost('name:RENT')).dueDay).toBe(31);
    expect(await db.select().from(alerts).where(isNull(alerts.acknowledgedAt))).toMatchObject([{ kind: 'new_recurring' }]);
    expect(await runRepairs(db, NOW)).toEqual({ receipts: 0, rekeyed: 0 });
  });

  test('left alone: a day the owner set, a cost once booked in the middle of a month, one never on both sides of its end', async () => {
    const { db, cost } = await setup();
    await upsertCandidates(db, [
      found({ merchantKey: 'name:OWN', displayName: 'Own', seen: newestFirst(RENT) }),
      found({ merchantKey: 'name:MID', displayName: 'Mid', seen: newestFirst([...RENT, '2026-11-16']) }),
      found({ merchantKey: 'name:LATE', displayName: 'Late', seen: ['2026-10-30', '2026-09-30', '2026-08-31'] }),
    ], new Set());
    const own = await cost('name:OWN');
    await saveCommitment(db, { id: own.id, label: 'Own', amountCents: 100000, cadence: 'monthly', dueDay: 17, dueMonth: null, categoryId: own.categoryId });
    await runRepairs(db, NOW);
    expect([(await cost('name:OWN')).dueDay, (await cost('name:MID')).dueDay, (await cost('name:LATE')).dueDay]).toEqual([17, 16, 16]);
  });

  test('a yearly cost gets a day of the month it has', async () => {
    const { db, cost } = await setup();
    await upsertCandidates(db, [found({ cadence: 'yearly', typicalDay: 15, typicalMonth: 3, seen: ['2026-03-02', '2025-02-28', '2024-02-29', '2023-03-01'] })], new Set());
    await runRepairs(db, NOW);
    expect(await cost('name:RENT')).toMatchObject({ dueDay: 2, dueMonth: 3 });
  });

  const salary = () => found({ kind: 'income', merchantKey: 'iban:NL01', displayName: 'Employer', medianAmountCents: 300000, role: 'primary-income', seen: newestFirst(SALARY) });
  test('a payday the app chose follows; closed periods keep their summary', async () => {
    const { db, book, income } = await setup();
    await book('iban:NL01', 300000, SALARY);
    await upsertCandidates(db, [salary()], new Set());
    expect(await getSetting(db, 'payday')).toBe(16);
    await rolloverCyclesIfNeeded(db, new Date('2026-10-20T10:00:00Z'));
    await rolloverCyclesIfNeeded(db, NOW);
    const closed = () => db.select().from(cycles).where(eq(cycles.closed, 1));
    const before = await closed();
    expect(before).toMatchObject([{ startDate: '2026-10-16', endDate: '2026-11-15' }]);
    expect(await runRepairs(db, NOW)).toMatchObject({ plan: true, cycles: 1 });
    expect([await getSetting(db, 'payday'), await getSetting(db, 'payday.source'), (await income('iban:NL01')).dayOfMonth]).toEqual([1, 'detected', 1]);
    expect((await currentCycle(db, NOW)).cycle).toMatchObject({ start: '2026-10-30', end: '2026-11-30' });
    await rolloverCyclesIfNeeded(db, NOW);
    expect(await closed()).toEqual(before);
    expect(await db.select().from(cycles).where(eq(cycles.closed, 0))).toMatchObject([{ startDate: '2026-10-30', endDate: '2026-11-30' }]);
    expect(await runRepairs(db, NOW)).toEqual({ receipts: 0, rekeyed: 0 });
  });

  test('a payday the owner chose stays, and so does the day of that income', async () => {
    const { db, income } = await setup();
    await upsertCandidates(db, [salary()], new Set());
    await setSetting(db, 'payday.source', 'manual');
    await runRepairs(db, NOW);
    expect([await getSetting(db, 'payday'), (await income('iban:NL01')).dayOfMonth]).toEqual([16, 16]);
  });
});

// Clarity C6: whatever was said about the old day goes, also the notice of 30 days and the one still to come; another cost keeps its own.
test('every notice about the wrong day is closed, none of another cost', async () => {
  const { db, cost } = await setup();
  await upsertCandidates(db, [found({ cadence: 'quarterly', typicalMonth: null, seen: newestFirst(['2026-02-01', '2026-05-01', '2026-07-31', '2026-10-31']) }), found({ merchantKey: 'name:OTHER', displayName: 'Other', typicalDay: 5, seen: ['2026-11-05', '2026-10-05', '2026-09-05'] })], new Set());
  const { id } = await cost('name:RENT'), other = (await cost('name:OTHER')).id;
  const draft = (kind: string, dedupeKey: string, scheduleAt: string | null = null) => ({ kind: kind as 'commitment_missing', dedupeKey, severity: 'warn' as const, payload: {}, scheduleAt, route: null });
  for (const x of [id, other]) await insertAlerts(db, [draft('commitment_missing', `commitment_missing:${x}:2026-10-16`), draft('calendar_upcoming', `calendar_upcoming:c${x}:2026-12-16`), draft('commitment_due', `commitment_due:${x}:2026-12-16`, '2026-12-14T09:00')], NOW);
  await runRepairs(db, NOW);
  const open = (await db.select().from(alerts).where(isNull(alerts.acknowledgedAt))).map((a) => a.dedupeKey).filter((k) => !k.startsWith('new_recurring'));
  expect(open.sort()).toEqual([`calendar_upcoming:c${other}:2026-12-16`, `commitment_due:${other}:2026-12-16`, `commitment_missing:${other}:2026-10-16`]);
});

// The day repair and migration 0045 (Clarity C6) can come in either order: build 64 had the repair, a phone that skips it gets both at once.
// A quarterly cost had no month before 0045, and from a wrong day 0045 can tell none.
describe('with migration 0045', () => {
  const EARLY = ['2026-02-01', '2026-05-01', '2026-07-31', '2026-10-31']; // of the 1st: the last one is November's
  const LATE = ['2026-01-30', '2026-05-01', '2026-07-30', '2026-11-01']; // of the 31st: the last one is October's
  async function phone(repaired: boolean) {
    const { raw, db } = dbAt(44);
    await seedTaxonomy(db);
    const wonen = (raw.prepare("select id from categories where key = 'wonen'").get() as { id: number }).id;
    const add = raw.prepare('insert into commitments (id, label, amount_cents, cadence, due_day, category_id, confirmed, active, merchant_key, last_seen, detected_json) values (?, ?, 9500, ?, ?, ?, 1, 1, ?, ?, ?)');
    const put = (id: number, days: string[], day: number) => add.run(id, `Bill ${id}`, 'quarterly', repaired ? day : 16, wonen, `name:BILL${id}`, days.at(-1), JSON.stringify({ dates: newestFirst(days) }));
    put(1, EARLY, 1);
    put(2, LATE, 31);
    if (repaired) await setSetting(db, 'recurring.day.v1', 'done');
    applyMigration(raw, 45);
    const due = async () => (await db.select().from(commitments).orderBy(commitments.id)).map((c) => [c.dueDay, c.dueMonth]);
    return { db, due };
  }
  test('the repair ran first, in build 64', async () => {
    const { db, due } = await phone(true);
    await runRepairs(db, NOW);
    expect(await due()).toEqual([[1, 11], [31, 10]]);
  });
  test('both at once', async () => {
    const { db, due } = await phone(false);
    expect(await due()).toEqual([[16, null], [16, null]]);
    await runRepairs(db, NOW);
    expect(await due()).toEqual([[1, 11], [31, 10]]);
  });
});
