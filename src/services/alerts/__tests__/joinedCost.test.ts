import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { alerts, commitments, transactions } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { upsertAccount } from '@/data/repos/import';
import { saveCommitment, upsertCandidates } from '@/data/repos/planWrite';
import { setSetting } from '@/data/repos/settings';
import type { Candidate } from '@/engine/recurring';
import * as clock from '@/lib/clock';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { buildAlertContext } from '../context';
import { evaluateAlerts } from '../evaluateAlerts';
import { runRules } from '../rules';

// Clarity C6 (rulings T5-a, T5-e): once the bank's debit has joined an estimate, or a cost typed by hand, it is a normal cost with the usual alerts. Nothing is asked about
// the period in which it was joined, but for a price the owner typed. Payday the 24th; the bill comes on 1 December.
const at = (day: string) => new Date(`${day}T10:00:00+01:00`);
const today = (day: string) => jest.spyOn(clock, 'getClock').mockReturnValue(() => at(day));
afterEach(() => jest.restoreAllMocks());

const ESTIMATE = { merchantKey: 'provision:3', detectedJson: '{"origin":"provision"}' };
const EDITED = { merchantKey: 'provision:3', detectedJson: '{"origin":"provision","edited":true}' };
const TYPED = { merchantKey: null, detectedJson: null };
// Still at the calendar's own amount, renamed by the owner: the only amount that is a guess (T5-e).
const SEEDED = { merchantKey: 'calendar:waterschapsbelasting', amountCents: 21200, detectedJson: '{"origin":"calendar"}' };

async function world(cost: Partial<typeof commitments.$inferInsert> | null) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const categoryId = (await categoryIdByKey(db, CATEGORY_KEY.other))!;
  if (cost) await db.insert(commitments).values({ id: 7, label: 'Fietsfonds', amountCents: 40000, cadence: 'yearly', dueDay: 1, dueMonth: 11, categoryId, confirmed: 1, active: 1, ...cost });
  const accountId = await upsertAccount(db, { iban: 'NL00TEST0000000001', provider: 'camt', currency: 'EUR' });
  let n = 0;
  const pay = async (day: string, cents: number, merchantKey = 'name:FIETSFONDS') => (await db.insert(transactions).values({ accountId, bookingDate: day, amountCents: -cents, descriptionRaw: 'x', merchantKey, source: 'camt', dedupeHash: `h${n++}`, createdAt: 't' }).returning({ id: transactions.id }))[0].id;
  // What detection does on `day` with the yearly debits so far.
  const detect = (day: string, cents: number, lastSeen: string) => {
    today(day);
    const c: Candidate = { kind: 'commitment', merchantKey: 'name:FIETSFONDS', displayName: 'Fietsfonds', cadence: 'yearly', medianAmountCents: cents, typicalDay: 1, typicalMonth: 12, occurrences: 3, firstSeen: '2023-12-01', lastSeen, seen: [], confidence: 0.7, suggestedCategoryId: null, role: null };
    return upsertCandidates(db, [c], new Set());
  };
  const kinds = async (day: string) => runRules(await buildAlertContext(db, at(day), { newTransactionIds: [] })).filter((d) => d.kind.startsWith('commitment_') || d.kind === 'calendar_upcoming').map((d) => [d.kind, d.dedupeKey.split(':').pop()]);
  const rises = async () => (await db.select().from(alerts).where(eq(alerts.kind, 'commitment_price_rise'))).map((a) => { const p = JSON.parse(a.payloadJson) as { fromCents: number; toCents: number }; return [p.fromCents, p.toCents]; });
  return { db, categoryId, pay, detect, kinds, rises };
}

describe('"did not come through. Cancelled?"', () => {
  // Three payments up to 2025, all imported on 10 December 2026: this year's has not come.
  async function imported(cost: Parameters<typeof world>[0]) {
    const w = await world(cost);
    for (const year of [2023, 2024, 2025]) await w.pay(`${year}-12-01`, 50000);
    await w.pay('2026-12-23', 500, 'name:shop');
    await w.detect('2026-12-10', 50000, '2025-12-01');
    return w;
  }

  test.each([['an estimate', ESTIMATE], ['an edited estimate', EDITED], ['a seeded cost', SEEDED], ['a cost typed by hand', TYPED]])('is not asked about the period in which %s was joined', async (_name, cost) => {
    const w = await imported(cost);
    expect(await w.db.select().from(commitments)).toHaveLength(1);
    expect(await w.kinds('2026-12-10')).toEqual([]);
    expect(await w.kinds('2026-12-23')).toEqual([]);
    expect(await w.kinds('2026-12-28')).toEqual([]); // in the next period, still about 1 December
  });

  test('a cost that was detected with no estimate is asked about, as ever', async () => {
    const w = await imported(null);
    expect(await w.kinds('2026-12-10')).toEqual([['commitment_missing', '2026-12-01']]);
  });

  test('new facts from detection and a save by the owner change nothing about that; from the next bill on the usual alerts come', async () => {
    const w = await imported(ESTIMATE);
    await w.detect('2026-12-28', 50100, '2025-12-01');
    expect(await w.kinds('2026-12-28')).toEqual([]);
    await saveCommitment(w.db, { id: 7, label: 'Fietsfonds', amountCents: 50000, cadence: 'yearly', dueDay: 1, dueMonth: 12, categoryId: w.categoryId });
    expect(await w.kinds('2026-12-28')).toEqual([]);
    expect(await w.kinds('2027-11-01')).toEqual([['calendar_upcoming', '2027-12-01']]);
    expect(await w.kinds('2027-11-29')).toEqual([['commitment_due', '2027-12-01'], ['calendar_upcoming', '2027-12-01']]);
    await w.pay('2027-12-06', 500, 'name:shop');
    expect(await w.kinds('2027-12-06')).toEqual([['commitment_missing', '2027-12-01']]);
  });
});

describe('the price rise', () => {
  // The third payment, 500, arrives and is what detection needed: the estimate is joined in that sync.
  async function synced(cost: Parameters<typeof world>[0], median: number) {
    const w = await world(cost);
    await w.pay('2024-12-01', 44000);
    await w.pay('2025-12-01', 46000);
    const id = await w.pay('2026-12-01', 50000);
    await w.detect('2026-12-02', median, '2026-12-01');
    const sync = async (day: string, ids: number[]) => { today(day); await evaluateAlerts(w.db, at(day), { newTransactionIds: ids }); return w.rises(); };
    return { ...w, sync, first: await sync('2026-12-02', [id]), id };
  }

  test.each([['', SEEDED], [', its name edited', { ...SEEDED, detectedJson: '{"origin":"calendar","edited":true}' }]])('a guess has no price to rise from%s: nothing is said when it takes the amount of the bank, and the next rise is', async (_name, cost) => {
    const w = await synced(cost, 46000);
    expect(w.first).toEqual([]);
    const next = await w.pay('2027-12-01', 56000);
    await w.detect('2027-12-02', 50000, '2027-12-01');
    expect(await w.sync('2027-12-02', [next])).toEqual([[46000, 56000]]);
  });

  test.each([['a provision', ESTIMATE], ['an edited estimate', EDITED], ['a cost typed by hand', TYPED]])('an amount the owner typed that differs from the debit is said once: %s', async (_name, cost) => {
    const w = await synced(cost, 46000);
    expect(w.first).toEqual([[40000, 50000]]);
    expect(await w.sync('2026-12-03', [w.id])).toEqual([[40000, 50000]]);
  });

  test('an amount the owner typed that is the one of the debit: nothing to say', async () => {
    expect((await synced({ ...EDITED, amountCents: 50000 }, 46000)).first).toEqual([]);
  });
});

// Ruling I-4: a wrong month in the sheet must not make the app ask about a bill that comes on its own day.
test('a yearly cost typed for March that the bank takes in December: nothing about March, the usual alerts in December', async () => {
  const w = await world({ ...TYPED, dueMonth: 3 });
  for (const year of [2024, 2025, 2026]) await w.pay(`${year}-12-01`, 40000);
  await w.detect('2026-12-02', 40000, '2026-12-01');
  await w.pay('2027-12-20', 500, 'name:shop');
  expect(await w.kinds('2027-02-27')).toEqual([]);
  expect(await w.kinds('2027-03-08')).toEqual([]);
  expect(await w.kinds('2027-11-29')).toEqual([['commitment_due', '2027-12-01'], ['calendar_upcoming', '2027-12-01']]);
});

// Ruling T5-h: typed as monthly, but the bank takes the same amount once a year: no question in the months without a debit.
test('a cost typed as monthly that comes once a year is asked about once a year', async () => {
  const w = await world({ ...TYPED, cadence: 'monthly', dueMonth: null, amountCents: 50000 });
  for (const year of [2024, 2025, 2026]) await w.pay(`${year}-12-01`, 50000);
  await w.detect('2026-12-02', 50000, '2026-12-01');
  await w.pay('2027-12-06', 500, 'name:shop');
  for (const day of ['2027-02-08', '2027-06-08', '2027-10-08']) expect(await w.kinds(day)).toEqual([]);
  expect(await w.kinds('2027-12-06')).toEqual([['commitment_missing', '2027-12-01']]);
});
