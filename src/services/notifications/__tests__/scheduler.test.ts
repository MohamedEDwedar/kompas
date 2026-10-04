import { makeTestDb } from '@/data/__tests__/testDb';
import { insertAlerts } from '@/data/repos/alerts';
import { alerts } from '@/data/schema';
import { NotificationScheduler } from '../Scheduler';
import { createMemoryNotifications } from '@/test-utils/memoryNotifications';

const fake = createMemoryNotifications;
const allowance = { kind: 'daily_allowance', dedupeKey: 'daily_allowance:2026-09-14', severity: 'info' as const, payload: { perDayEuros: 23, daysLeft: 10, fixedCovered: true }, scheduleAt: '2026-09-14T07:30:00', route: '/' };

test('rescheduling twice leaves exactly one notification per event, with its id on the alert row', async () => {
  const { db } = makeTestDb();
  const a = fake();
  const now = new Date('2026-09-13T12:00:00');
  await insertAlerts(db, [allowance], now);
  await NotificationScheduler.reschedule(db, now, a);
  expect(await NotificationScheduler.reschedule(db, now, a)).toEqual({ planned: 1, scheduled: 1 });
  expect(a.store.size).toBe(1);
  const [p] = [...a.store.values()];
  expect([p.fireAt.getHours(), p.fireAt.getMinutes()]).toEqual([7, 30]);
  const [row] = await db.select().from(alerts);
  expect(row.notificationId).toBe([...a.store.keys()][0]);
});

test('no permission: nothing scheduled, ids cleared, no throw', async () => {
  const { db } = makeTestDb();
  const now = new Date('2026-09-13T12:00:00');
  await insertAlerts(db, [allowance], now);
  await NotificationScheduler.reschedule(db, now, fake(true));
  await expect(NotificationScheduler.reschedule(db, now, fake(false))).resolves.toEqual({ planned: 1, scheduled: 0 });
  const [row] = await db.select().from(alerts);
  expect(row.notificationId).toBeNull();
});
