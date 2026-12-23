import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { alerts, commitments } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { setSetting } from '@/data/repos/settings';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { buildAlertContext } from '../context';
import { evaluate } from '../evaluate';
import { evaluateAlerts } from '../evaluateAlerts';
import { answerQuestion } from '../answers';
import { alertCopy } from '../copy';
import { rules } from '../rules';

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
const rowsOf = (db: Awaited<ReturnType<typeof withNetflix>>['db']) => db.select().from(alerts).where(eq(alerts.kind, 'commitment_missing'));

test('four days after the due day nothing; five days after, one question, with the pair', async () => {
  const { db, id } = await withNetflix();
  expect(await missingOn(db, '2026-10-14')).toEqual([]);
  const c = await buildAlertContext(db, at('2026-10-15'), { newTransactionIds: [] });
  expect(c.missingCommitments).toEqual([{ id, label: 'Netflix', amountCents: 1399, expectedDate: '2026-10-10' }]);
  expect(rules.commitment_missing(c)[0]).toMatchObject({ dedupeKey: `commitment_missing:${id}:2026-10-10`, payload: { commitmentId: id, pair: `missing:${id}:2026-10-10` } });
});

test('time passing alone raises the question: day 4 then day 5 with no new data', async () => {
  const { db } = await withNetflix();
  await evaluateAlerts(db, at('2026-10-14'));
  expect(await rowsOf(db)).toEqual([]);
  await evaluateAlerts(db, at('2026-10-15'));
  expect(await rowsOf(db)).toHaveLength(1);
});

test('a fixed cost without a merchant key (hand-entered) is never missing', async () => {
  const { db } = await withNetflix({ merchantKey: null });
  expect(await missingOn(db, '2026-10-15')).toEqual([]);
});

test('a fixed cost that ended before the missed day is not asked about', async () => {
  const { db } = await withNetflix({ endDate: '2026-10-01' });
  expect(await missingOn(db, '2026-10-15')).toEqual([]);
});

test('a yearly cost is asked only for the occurrence that was due', async () => {
  const { db } = await withNetflix({ cadence: 'yearly', dueMonth: 3, dueDay: 5 });
  expect(await missingOn(db, '2026-10-15')).toEqual([]);
  expect(await missingOn(db, '2026-03-10')).toEqual([expect.objectContaining({ expectedDate: '2026-03-05' })]);
});

test('the title and body read as a question; a stored row without a pair keeps the old copy', async () => {
  const payload = { label: 'Netflix', amountCents: 1399, expectedDate: '2026-10-10' };
  expect(alertCopy('commitment_missing', { ...payload, commitmentId: 1, pair: 'missing:1:2026-10-10' }, 'en')).toEqual({ title: 'Netflix did not come through', body: 'Cancelled?', action: null });
  expect(alertCopy('commitment_missing', payload, 'en').body).toBe('Expected on 10 Oct.');
});

test('Yes, end it deactivates and closes; No, wait is remembered for that occurrence only', async () => {
  const { db, id } = await withNetflix();
  const ctx = await buildAlertContext(db, at('2026-10-15'), { newTransactionIds: [] });
  await evaluate(db, ctx);
  const [row] = await rowsOf(db);
  await answerQuestion(db, row.id, false, at('2026-10-15')); // No, wait
  expect((await rowsOf(db))[0].acknowledgedAt).not.toBeNull();
  expect((await db.select().from(commitments).where(eq(commitments.id, id)))[0].active).toBe(1);
  expect((await evaluate(db, ctx)).inserted).toBe(0); // the same occurrence is never asked again
  await evaluate(db, await buildAlertContext(db, at('2026-11-15'), { newTransactionIds: [] })); // the November occurrence asks again
  const nov = (await db.select().from(alerts).where(eq(alerts.dedupeKey, `commitment_missing:${id}:2026-11-10`)))[0];
  await answerQuestion(db, nov.id, true, at('2026-11-15')); // Yes, end it
  const kept = await db.select().from(commitments).where(eq(commitments.id, id));
  expect(kept).toHaveLength(1); // deactivated, not deleted
  expect(kept[0].active).toBe(0);
});
