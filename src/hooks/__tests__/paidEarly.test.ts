import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { seedDemo } from '@/data/demo/seed';
import { loadCycleInputsMany } from '@/data/repos/cycleBatch';
import { currentCycle, loadCycleInputs } from '@/data/repos/engineInputs';
import { loadDue } from '@/data/repos/payments';
import { setSetting } from '@/data/repos/settings';
import { accounts, categories, commitments, cycles, incomeSources, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { cycleQuantities } from '@/engine/budget';
import { buildAlertContext } from '@/services/alerts/context';
import { runRules } from '@/services/alerts/rules';
import { rolloverCyclesIfNeeded } from '@/services/sync/rollover';
import { useSession } from '@/state/session';
import { testQueryClient, withQueryClient } from '@/test-utils/query';
import { useFixed } from '../useFixed';
import { useFixedDetail } from '../useFixedDetail';
import { loadToday } from '../useToday';

// T7-i / C6 M-7, the household of the final review of C6: rent 1.000 of payday (the 24th) goes off on the 23rd. On 17 January the app said "Rent is at risk.
// On Sunday you are € 700 short", every period, and Today and Fixed costs held the rent as still to pay.
let mockDb: Db;
let mockNow = new Date('2027-01-17T11:00:00Z');
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), useClock: () => mockNow }));
afterEach(() => useSession.setState({ lang: 'en', demo: false, state: null }));

async function read<T>(hook: () => { data?: T | undefined }): Promise<T> {
  const client = testQueryClient();
  const { result, unmount } = await renderHook(hook, { wrapper: ({ children }: { children: ReactNode }) => withQueryClient(children, client) });
  await waitFor(() => expect(result.current.data).toBeDefined());
  const data = result.current.data as T;
  await unmount();
  return data;
}

async function household() {
  const { db } = makeTestDb();
  mockDb = db;
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const [{ id: accountId }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents: 65000, createdAt: 't' }).returning({ id: accounts.id });
  const [{ id: salary }] = await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 }).returning({ id: incomeSources.id });
  const [{ id: rent }] = await db.insert(commitments).values({ label: 'Rent', amountCents: 100000, cadence: 'monthly', dueDay: 24, categoryId: cat.wonen, confirmed: 1, active: 1, merchantKey: 'name:RENT', detectedJson: '{"seen":4,"lastSeen":"2026-12-23"}' }).returning({ id: commitments.id });
  let n = 0;
  const booked = async (date: string, cents: number, o: Partial<typeof transactions.$inferInsert> = {}) => {
    n++;
    await db.insert(transactions).values({ accountId, bookingDate: date, amountCents: cents, descriptionRaw: `t${n}`, merchantKey: `name:t${n}`, categoryId: cat.wonen, source: 'camt', dedupeHash: `h${n}`, createdAt: 't', ...o });
  };
  for (const m of ['2026-10', '2026-11', '2026-12']) {
    await booked(`${m}-23`, -100000, { commitmentId: rent });
    await booked(`${m}-24`, 300000, { incomeSourceId: salary });
  }
  await booked('2027-01-10', -154000, { categoryId: cat.boodschappen }); // on schedule: 24 days of the 2.000 that are for daily life
  return { db, cat, rent, booked };
}

test('the rent that went off the day before payday is paid in the new period, everywhere', async () => {
  const { db, rent } = await household();
  const now = mockNow;
  const { cycle } = await currentCycle(db, now);
  expect([cycle.start, cycle.end]).toEqual(['2026-12-24', '2027-01-23']);
  const inputs = await loadCycleInputs(db, cycle);
  const q = cycleQuantities(inputs);
  expect([q.fixedRemainingCents, q.fixedPaidCents, q.safeCents]).toEqual([0, 100000, 46000]);
  expect((await loadCycleInputsMany(db, [cycle]))[0]).toEqual(inputs);

  // No critical notice a week before the next salary, and none that it did not come.
  const drafts = runRules(await buildAlertContext(db, now, { newTransactionIds: [] }));
  expect(drafts.filter((d) => ['commitment_risk', 'commitment_missing'].includes(d.kind))).toEqual([]);

  const today = await loadToday(db, { now, lang: 'en', demo: false, state: null });
  expect(today.fixed).toMatchObject({ remainingCents: 0, foundCents: 100000, next: null });
  const list = await read(useFixed);
  expect(list.groups.flatMap((g) => g.rows).map((r) => [r.label, r.status.text])).toEqual([['Rent', 'paid 23 Dec']]);
  expect((await read(() => useFixedDetail(rent)))!.status.text).toBe('paid 23 Dec');
  // Due goes by the same days: the next rent only.
  expect((await loadDue(db, now)).items.map((i) => i.day)).toEqual(['2027-01-24', '2027-02-24']);
});

test('on the last day of the period, when the next rent has gone off, this period shows its own', async () => {
  const { db, rent, booked } = await household();
  await booked('2027-01-23', -100000, { commitmentId: rent });
  mockNow = new Date('2027-01-23T11:00:00Z');
  try {
    expect((await read(useFixed)).groups[0].rows[0].status.text).toBe('paid 23 Dec');
    expect((await loadDue(db, mockNow)).items.map((i) => i.day)).toEqual(['2027-02-24', '2027-03-24']);
    mockNow = new Date('2027-01-24T11:00:00Z');
    expect((await read(useFixed)).groups[0].rows[0].status.text).toBe('paid 23 Jan');
    expect(cycleQuantities(await loadCycleInputs(db, (await currentCycle(db, mockNow)).cycle)).fixedRemainingCents).toBe(0);
  } finally {
    mockNow = new Date('2027-01-17T11:00:00Z');
  }
});

test('a period that closes keeps its rent as paid', async () => {
  const { db } = await household();
  await db.insert(cycles).values({ startDate: '2026-11-24', endDate: '2026-12-23', expectedIncomeCents: 300000, closed: 0 });
  await rolloverCyclesIfNeeded(db, new Date('2026-12-27T11:00:00Z'));
  const [closed] = await db.select().from(cycles);
  expect(JSON.parse(closed.summaryJson!).fixed).toEqual({ dueCents: 100000, paidCents: 100000 });
});

// C7 M-e: the salary of 24 January came on Friday the 22nd, so its period holds the rent of the 23rd twice: of January, and of February.
test('a bill that falls due twice in one period: the pages show the one that is open, and Left to spend takes one (K-9)', async () => {
  const { db, rent, booked } = await household();
  await db.update(commitments).set({ dueDay: 23 });
  await booked('2027-01-22', 300000, { incomeSourceId: 1, merchantKey: 'name:salary' });
  const read3 = async () => {
    const q = cycleQuantities(await loadCycleInputs(db, (await currentCycle(db, mockNow)).cycle));
    return [q.safeCents, q.fixedRemainingCents, (await read(useFixed)).groups[0].rows[0].status.text, (await read(() => useFixedDetail(rent)))!.status.text];
  };
  try {
    mockNow = new Date('2027-01-22T11:00:00Z');
    expect(await read3()).toEqual([200000, 200000, 'expected 23 Jan', 'expected 23 Jan']);
    await booked('2027-01-25', -100000, { commitmentId: rent });
    mockNow = new Date('2027-01-26T11:00:00Z');
    expect(await read3()).toEqual([200000, 100000, 'expected 23 Feb', 'expected 23 Feb']);
    await booked('2027-02-22', -100000, { commitmentId: rent });
    mockNow = new Date('2027-02-22T11:00:00Z');
    expect(await read3()).toEqual([200000, 0, 'paid 22 Feb', 'paid 22 Feb']);
  } finally {
    mockNow = new Date('2027-01-17T11:00:00Z');
  }
});

test('a rent that did not go off is still to pay', async () => {
  const { db } = await household();
  await db.delete(transactions);
  const q = cycleQuantities(await loadCycleInputs(db, (await currentCycle(db, mockNow)).cycle));
  expect([q.fixedRemainingCents, q.fixedPaidCents]).toEqual([100000, 0]);
});

test("the demo's rent stays as its frame has it: expected on the next payday", async () => {
  mockDb = makeTestDb().db;
  await seedDemo(mockDb, null);
  useSession.setState({ demo: true });
  mockNow = new Date('2026-09-13T12:10:00Z');
  try {
    expect((await read(() => useFixedDetail(1)))!.status.text).toBe('expected 24 Sep');
  } finally {
    mockNow = new Date('2027-01-17T11:00:00Z');
  }
});
