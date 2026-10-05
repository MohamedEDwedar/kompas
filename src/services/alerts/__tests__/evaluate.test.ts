import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { alerts } from '@/data/schema';
import { acknowledge, listAlerts, scheduledCandidates, setNotificationIds, countUnreadAlerts } from '@/data/repos/alerts';
import { evaluate } from '../evaluate';
import { base } from '@/test-utils/alertContext';

test('inserts once per dedupe key; a second evaluation inserts nothing', async () => {
  const { db } = makeTestDb();
  const ctx = base({ commitments: [{ id: 9, label: 'Disney+', amountCents: 899, dueDate: '2026-09-11', paidThisCycle: false, riskShortCents: null }], today: '2026-09-10' });
  expect((await evaluate(db, ctx)).inserted).toBeGreaterThan(0);
  expect(await db.select().from(alerts).where(eq(alerts.dedupeKey, 'commitment_due:9:2026-09-11'))).toHaveLength(1);
  expect((await evaluate(db, ctx)).inserted).toBe(0);
});

test('an acknowledged alert is not re-inserted while its condition persists', async () => {
  const { db } = makeTestDb();
  const ctx = base({ pace: [{ categoryKey: 'uiteten', label: 'Uit eten', spentCents: 9600, limitCents: 9000, status: 'over' }] });
  await evaluate(db, ctx);
  const row = (await listAlerts(db)).find((a) => a.kind === 'over_budget')!;
  await acknowledge(db, row.id, new Date());
  expect((await evaluate(db, ctx)).inserted).toBe(0);
  expect((await listAlerts(db)).find((a) => a.kind === 'over_budget')?.readAt).not.toBeNull();
});

test("the route and schedule are stored; yesterday's allowance rows are acknowledged", async () => {
  const { db } = makeTestDb();
  await evaluate(db, base({}));
  const [row] = await db.select().from(alerts).where(eq(alerts.dedupeKey, 'daily_allowance:2026-09-14'));
  expect([row.scheduledFor, row.severity, JSON.parse(row.payloadJson).route]).toEqual(['2026-09-14T07:30:00', 'info', '/']);
  const unreadBefore = await countUnreadAlerts(db);
  await evaluate(db, base({ now: new Date('2026-09-15T12:00:00+02:00'), today: '2026-09-15' }));
  const [past] = await db.select().from(alerts).where(eq(alerts.dedupeKey, 'daily_allowance:2026-09-14'));
  expect(past.acknowledgedAt).not.toBeNull();
  expect(await countUnreadAlerts(db)).toBeGreaterThan(0);
  expect(unreadBefore).toBeGreaterThan(0);
});

test('scheduled candidates are the open alerts with a future schedule; notification ids are stored', async () => {
  const { db } = makeTestDb();
  await evaluate(db, base({}));
  const now = new Date('2026-09-13T12:00:00');
  const cands = await scheduledCandidates(db, now);
  expect(cands.find((c) => c.kind === 'daily_allowance')).toMatchObject({ scheduleAt: '2026-09-14T07:30:00', route: '/' });
  expect(cands.every((c) => c.scheduleAt >= '2026-09-13T12:00:00')).toBe(true);
  await setNotificationIds(db, [{ id: cands[0].id, notificationId: 'n1' }]);
  const [row] = await db.select().from(alerts).where(eq(alerts.id, cands[0].id));
  expect(row.notificationId).toBe('n1');
});
