import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, alerts, commitments, shareHousehold, shareMembers, shareSplits, transactions } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { saveCommitment } from '@/data/repos/planWrite';
import { setSetting } from '@/data/repos/settings';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { buildAlertContext } from '../context';
import { evaluate } from '../evaluate';
import { evaluateAlerts } from '../evaluateAlerts';
import { answerQuestion } from '../answers';
import { alertCopy } from '../copy';
import { rules } from '../rules';
import { settleFixedCostAlerts } from '../settle';

async function withNetflix(over: Partial<typeof commitments.$inferInsert> = {}) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const categoryId = (await categoryIdByKey(db, CATEGORY_KEY.subscriptions))!;
  const id = (await db.insert(commitments).values({ label: 'Netflix', amountCents: 1399, cadence: 'monthly', dueDay: 10, categoryId, merchantKey: 'name:netflix', confirmed: 1, active: 1, ...over }).returning({ id: commitments.id }))[0].id;
  return { db, id };
}
const at = (iso: string) => new Date(`${iso}T10:00:00+02:00`);
const missingOn = async (db: Awaited<ReturnType<typeof withNetflix>>['db'], iso: string) => (await buildAlertContext(db, at(iso), { newTransactionIds: [] })).missingCommitments;
type TestDb = Awaited<ReturnType<typeof withNetflix>>['db'];
let booked = 0;
// Some other payment on the account: it shows how far the bank data reaches.
async function bank(db: TestDb, day: string, source = 'camt', commitmentId: number | null = null) {
  const [a] = await db.select({ id: accounts.id }).from(accounts).limit(1);
  const accountId = a?.id ?? (await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening', createdAt: 't' }).returning({ id: accounts.id }))[0].id;
  booked += 1;
  await db.insert(transactions).values({ accountId, bookingDate: day, amountCents: -500, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:shop', commitmentId, source, dedupeHash: `b${booked}`, needsReview: 0, createdAt: 't' });
}
const rowsOf = (db: Awaited<ReturnType<typeof withNetflix>>['db']) => db.select().from(alerts).where(eq(alerts.kind, 'commitment_missing'));

test('four days after the due day nothing; five days after, one question, with the pair', async () => {
  const { db, id } = await withNetflix();
  await bank(db, '2026-10-15');
  expect(await missingOn(db, '2026-10-14')).toEqual([]);
  const c = await buildAlertContext(db, at('2026-10-15'), { newTransactionIds: [] });
  expect(c.missingCommitments).toEqual([{ id, label: 'Netflix', amountCents: 1399, expectedDate: '2026-10-10' }]);
  expect(rules.commitment_missing(c)[0]).toMatchObject({ dedupeKey: `commitment_missing:${id}:2026-10-10`, payload: { commitmentId: id, pair: `missing:${id}:2026-10-10` } });
});

test('nothing is asked until bank data reaches the fifth day after the due day', async () => {
  const { db } = await withNetflix();
  expect(await missingOn(db, '2026-10-20')).toEqual([]); // no bank data at all
  await bank(db, '2026-10-14');
  await bank(db, '2026-10-20', 'manual'); // entered by hand: says nothing about the bank
  expect(await missingOn(db, '2026-10-20')).toEqual([]);
  await bank(db, '2026-10-15');
  expect(await missingOn(db, '2026-10-20')).toHaveLength(1);
});

test('a new day alone asks, when the bank data already reaches day 5 and nothing else changed', async () => {
  const { db } = await withNetflix();
  await bank(db, '2026-10-15');
  await evaluateAlerts(db, at('2026-10-14'));
  expect(await rowsOf(db)).toEqual([]);
  await evaluateAlerts(db, at('2026-10-15'));
  expect(await rowsOf(db)).toHaveLength(1);
});

test('a fixed cost without a merchant key (hand-entered) is never missing', async () => {
  const { db } = await withNetflix({ merchantKey: null });
  await bank(db, '2026-10-15');
  expect(await missingOn(db, '2026-10-15')).toEqual([]);
});

// Clarity C6 (P-1): no bank payment can be matched to a cost made from a provision or a seeded yearly one, so "Cancelled?" would be asked about
// a bill that is paid. Not after the owner edited it either, whatever its frequency.
test.each([
  ['provision:3', '{"origin":"provision"}'],
  ['provision:3', '{"origin":"provision","edited":true}'],
  ['calendar:vakantie', '{"origin":"calendar"}'],
  ['calendar:vakantie', '{"origin":"calendar","edited":true}'],
])('a converted cost is never asked about: %s %s', async (merchantKey, detectedJson) => {
  for (const cadence of ['monthly', 'quarterly', 'yearly'] as const) {
    const { db } = await withNetflix({ merchantKey, detectedJson, cadence, dueMonth: cadence === 'monthly' ? null : 10 });
    await bank(db, '2026-10-15');
    expect(await missingOn(db, '2026-10-15')).toEqual([]);
  }
});

test('a fixed cost that ended before the missed day is not asked about', async () => {
  const { db } = await withNetflix({ endDate: '2026-10-01' });
  await bank(db, '2026-10-15');
  expect(await missingOn(db, '2026-10-15')).toEqual([]);
});

test('a yearly cost is asked only for the occurrence that was due', async () => {
  const { db } = await withNetflix({ cadence: 'yearly', dueMonth: 3, dueDay: 5 });
  await bank(db, '2026-10-15');
  expect(await missingOn(db, '2026-10-15')).toEqual([]);
  expect(await missingOn(db, '2026-03-10')).toEqual([expect.objectContaining({ expectedDate: '2026-03-05' })]);
});

test('an occurrence before the start date is never missing', async () => {
  const late = await withNetflix({ startDate: '2026-10-11' });
  await bank(late.db, '2026-10-15');
  expect(await missingOn(late.db, '2026-10-15')).toEqual([]);
  const onTheDay = await withNetflix({ startDate: '2026-10-10' });
  await bank(onTheDay.db, '2026-10-15');
  expect(await missingOn(onTheDay.db, '2026-10-15')).toHaveLength(1);
});

async function shared(payerId: 'me' | 'ann', over: { since?: string; until?: string | null; removedAt?: string | null } = {}) {
  const { db, id } = await withNetflix();
  await bank(db, '2026-10-15');
  await db.insert(shareHousehold).values({ id: 'h', name: 'Home', myMemberId: 'me', createdAt: 't' });
  const member = (m: string, removedAt: string | null) => ({ id: m, name: m, color: 'c1', publicKey: 'k', joinedAt: '2026-01-01T10:00:00Z', removedAt });
  await db.insert(shareMembers).values([member('me', null), member('ann', over.removedAt ?? null)]);
  await db.insert(shareSplits).values({ shareId: 's1', kind: 'commitment', attachedId: id, label: 'Netflix', amountCents: 1399, payerId, mode: 'equal', since: over.since ?? '2026-01-01', until: over.until ?? null, cadence: 'monthly', dueDay: 10, categoryKey: CATEGORY_KEY.subscriptions });
  return (await missingOn(db, '2026-10-15')).map((m) => m.amountCents);
}

test('a shared cost another member pays is never missing on this phone', async () => {
  expect(await shared('ann')).toEqual([]);
});

test('a shared cost I pay, or a split not live on the due day, is asked about with the full amount', async () => {
  expect(await shared('me')).toEqual([1399]);
  expect(await shared('ann', { since: '2026-10-11' })).toEqual([1399]); // marked shared after the due day
  expect(await shared('ann', { until: '2026-10-10' })).toEqual([1399]); // sharing stopped on the due day
  expect(await shared('ann', { removedAt: '2026-10-01T10:00:00Z' })).toEqual([1399]); // the payer left before it
  expect(await shared('ann', { until: '2026-10-11' })).toEqual([]); // still shared on the due day
});

test('a linked debit that came late, after the week around the due day, means the cost is alive', async () => {
  const { db, id } = await withNetflix();
  await bank(db, '2026-10-19', 'camt', id);
  expect(await missingOn(db, '2026-10-20')).toEqual([]);
});

test('day 31 after the due day still asks, day 32 does not', async () => {
  const { db } = await withNetflix({ cadence: 'yearly', dueMonth: 10 });
  await bank(db, '2026-10-15');
  expect(await missingOn(db, '2026-11-10')).toHaveLength(1);
  expect(await missingOn(db, '2026-11-11')).toEqual([]);
});

test('on day 31 a debit a week before the due day still counts as paid', async () => {
  const { db, id } = await withNetflix({ cadence: 'yearly', dueMonth: 10 });
  await bank(db, '2026-10-15');
  await bank(db, '2026-10-03', 'camt', id);
  expect(await missingOn(db, '2026-11-10')).toEqual([]);
});

test('an end date on the due day itself still asks', async () => {
  const { db } = await withNetflix({ endDate: '2026-10-10' });
  await bank(db, '2026-10-15');
  expect(await missingOn(db, '2026-10-15')).toHaveLength(1);
});

async function asked() {
  const { db, id } = await withNetflix();
  await bank(db, '2026-10-15');
  await evaluate(db, await buildAlertContext(db, at('2026-10-15'), { newTransactionIds: [] }));
  return { db, id, row: (await rowsOf(db))[0] };
}
const activeOf = async (db: TestDb, id: number) => (await db.select().from(commitments).where(eq(commitments.id, id)))[0].active;

test('Yes after the debit arrived closes the row and keeps the cost', async () => {
  const { db, id, row } = await asked();
  await bank(db, '2026-10-19', 'camt', id);
  await answerQuestion(db, row.id, true, at('2026-10-20'));
  expect(await activeOf(db, id)).toBe(1);
  expect((await rowsOf(db))[0].acknowledgedAt).not.toBeNull();
});

test('Yes with no debit since a week before the due day ends the cost', async () => {
  const { db, id, row } = await asked();
  await bank(db, '2026-10-02', 'camt', id); // the earlier occurrence: says nothing about this one
  await answerQuestion(db, row.id, true, at('2026-10-20'));
  expect(await activeOf(db, id)).toBe(0);
});

// Ruling T5-i: the owner reads the question, sees that the day is wrong and corrects it: a Yes on the old question must not end the cost any more.
test('the question about the old day closes when the owner corrects the day or the month, and stays when only the name changes', async () => {
  const ask = async (change: { label?: string; dueDay?: number; dueMonth?: number; endDate?: string }) => {
    const { db, id } = await withNetflix({ cadence: 'yearly', dueMonth: 10 });
    await bank(db, '2026-10-15');
    await evaluate(db, await buildAlertContext(db, at('2026-10-15'), { newTransactionIds: [] }));
    const [row] = await rowsOf(db);
    const [c] = await db.select().from(commitments).where(eq(commitments.id, id));
    await saveCommitment(db, { id, label: c.label, amountCents: c.amountCents, cadence: c.cadence, dueDay: c.dueDay, dueMonth: c.dueMonth, categoryId: c.categoryId, ...change });
    const open = (await rowsOf(db))[0].acknowledgedAt == null;
    await answerQuestion(db, row.id, true, at('2026-10-16'));
    return { open, active: await activeOf(db, id) };
  };
  expect(await ask({ dueDay: 25 })).toEqual({ open: false, active: 1 });
  expect(await ask({ dueMonth: 11 })).toEqual({ open: false, active: 1 });
  expect(await ask({ endDate: '2026-10-01' })).toEqual({ open: false, active: 1 });
  expect(await ask({ label: 'Streaming' })).toEqual({ open: true, active: 0 });
});

// Ruling T5-f: a debit pays a monthly bill from 7 days before its day on, a quarterly or yearly one from 14 days before.
test.each([['monthly', false], ['quarterly', true], ['yearly', true]] as const)('a debit ten days before the due day, booked late, answers the question of a %s cost: %s', async (cadence, answers) => {
  const { db, id } = await withNetflix({ cadence, dueMonth: cadence === 'monthly' ? null : 10 });
  await bank(db, '2026-10-15');
  await evaluate(db, await buildAlertContext(db, at('2026-10-15'), { newTransactionIds: [] }));
  await bank(db, '2026-09-30', 'camt', id);
  expect(await settleFixedCostAlerts(db, at('2026-10-16'))).toBe(answers ? 1 : 0);
  // The owner says Yes on a row that was still on the screen.
  await db.update(alerts).set({ acknowledgedAt: null });
  await answerQuestion(db, (await rowsOf(db))[0].id, true, at('2026-10-16'));
  expect(await activeOf(db, id)).toBe(answers ? 1 : 0);
});

test('Yes on a row that does not say which day was missed closes it without ending the cost', async () => {
  const { db, id, row } = await asked();
  await db.update(alerts).set({ payloadJson: JSON.stringify({ commitmentId: id }) }).where(eq(alerts.id, row.id));
  await answerQuestion(db, row.id, true, at('2026-10-20'));
  expect(await activeOf(db, id)).toBe(1);
  expect((await rowsOf(db))[0].acknowledgedAt).not.toBeNull();
});

test('the title and body read as a question; a stored row without a pair keeps the old copy', async () => {
  const payload = { label: 'Netflix', amountCents: 1399, expectedDate: '2026-10-10' };
  expect(alertCopy('commitment_missing', { ...payload, commitmentId: 1, pair: 'missing:1:2026-10-10' }, 'en')).toEqual({ title: 'Netflix did not come through', body: 'Cancelled?', action: null });
  expect(alertCopy('commitment_missing', payload, 'en').body).toBe('Expected on 10 Oct.');
});

test('Yes, end it deactivates and closes; No, wait is remembered for that occurrence only', async () => {
  const { db, id } = await withNetflix();
  await bank(db, '2026-10-15');
  const ctx = await buildAlertContext(db, at('2026-10-15'), { newTransactionIds: [] });
  await evaluate(db, ctx);
  const [row] = await rowsOf(db);
  await answerQuestion(db, row.id, false, at('2026-10-15')); // No, wait
  expect((await rowsOf(db))[0].acknowledgedAt).not.toBeNull();
  expect((await db.select().from(commitments).where(eq(commitments.id, id)))[0].active).toBe(1);
  expect((await evaluate(db, ctx)).inserted).toBe(0); // the same occurrence is never asked again
  await bank(db, '2026-11-15');
  await evaluate(db, await buildAlertContext(db, at('2026-11-15'), { newTransactionIds: [] })); // the November occurrence asks again
  const nov = (await db.select().from(alerts).where(eq(alerts.dedupeKey, `commitment_missing:${id}:2026-11-10`)))[0];
  await answerQuestion(db, nov.id, true, at('2026-11-15')); // Yes, end it
  const kept = await db.select().from(commitments).where(eq(commitments.id, id));
  expect(kept).toHaveLength(1); // deactivated, not deleted
  expect(kept[0].active).toBe(0);
});
