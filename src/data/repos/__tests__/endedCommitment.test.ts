import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { alerts, commitments } from '@/data/schema';
import { insertAlerts, type AlertInsert } from '@/data/repos/alerts';
import { categoryIdByKey } from '@/data/repos/categories';
import { deactivateCommitment, deleteCommitment, saveCommitment } from '@/data/repos/planWrite';
import { answerQuestion } from '@/services/alerts/answers';
import { CATEGORY_KEY } from '@/lib/categoryKeys';

// C10 final review: a fixed cost that ended is not announced, warned of or asked about any more. Cost 1 ends, cost 11 goes on.
const FAR = '2099-01-01T09:00:00';
const row = (kind: string, rest: string, scheduleAt: string | null, payload: AlertInsert['payload'] = {}): AlertInsert => ({ kind, dedupeKey: `${kind}:${rest}`, severity: 'info', payload, scheduleAt, route: null });
async function world() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const categoryId = (await categoryIdByKey(db, CATEGORY_KEY.subscriptions))!;
  for (const id of [1, 11]) await db.insert(commitments).values({ id, label: `Cost ${id}`, amountCents: 1399, cadence: 'monthly', dueDay: 10, categoryId, merchantKey: `name:${id}`, confirmed: 1, active: 1 });
  for (const id of [1, 11]) await insertAlerts(db, [
    row('commitment_due', `${id}:2099-01-03`, FAR), row('commitment_due', `${id}:2020-01-03`, '2020-01-01T19:00:00'),
    row('contract_expiring', `${id}:2099-01-01`, FAR),
    row('commitment_missing', `${id}:2020-01-10`, null, { commitmentId: id, expectedDate: '2020-01-10' }),
    row('commitment_missing', `${id}:2019-12-10`, null), // stored before C10: its payload names no cost
    row('commitment_price_rise', `${id}:1599`, null, { commitmentId: id, fromCents: 1399, toCents: 1599 }),
    row('invoice_match_question', `${id}:9000:F-1`, null, { commitmentId: id, fromCents: 1399, toCents: 9000 }),
  ], new Date('2020-01-15T10:00:00Z'));
  const left = async (id: number) => (await db.select().from(alerts)).filter((a) => a.dedupeKey.split(':')[1] === String(id));
  const open = async (id: number) => (await left(id)).filter((a) => !a.acknowledgedAt).map((a) => a.dedupeKey);
  return { db, categoryId, left, open };
}
type World = Awaited<ReturnType<typeof world>>;

test.each<[string, (w: World) => Promise<unknown>]>([
  ['deleted', (w) => deleteCommitment(w.db, 1)],
  ['no longer active', (w) => deactivateCommitment(w.db, 1)],
  ['ended from the Inbox', async (w) => answerQuestion(w.db, (await w.left(1)).find((a) => a.dedupeKey === 'commitment_missing:1:2020-01-10')!.id, true, new Date())],
])('a cost %s: its pending reminders go and its open rows close; another cost keeps its own', async (_, end) => {
  const w = await world();
  await end(w);
  expect(await w.open(1)).toEqual(['commitment_due:1:2020-01-03']); // shown already: it stays in the Inbox
  expect((await w.left(1)).map((a) => a.dedupeKey)).not.toContain('commitment_due:1:2099-01-03');
  expect((await w.left(1)).map((a) => a.dedupeKey)).not.toContain('contract_expiring:1:2099-01-01');
  expect(await w.open(11)).toHaveLength(7);
});

test('a hand edit of the amount closes the open rise; another edit leaves it', async () => {
  const w = await world();
  const save = (label: string, amountCents: number) => saveCommitment(w.db, { id: 1, label, amountCents, cadence: 'monthly', dueDay: 10, dueMonth: null, categoryId: w.categoryId });
  await save('Netflix', 1399);
  expect(await w.open(1)).toContain('commitment_price_rise:1:1599');
  await save('Netflix', 1499);
  expect(await w.open(1)).not.toContain('commitment_price_rise:1:1599');
  expect(await w.open(1)).toContain('commitment_missing:1:2020-01-10'); // the amount says nothing about a payment
  expect((await w.db.select().from(commitments).where(eq(commitments.id, 1)))[0].amountCents).toBe(1499);
});
