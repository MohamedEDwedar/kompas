import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { alerts, bankConnections } from '@/data/schema';
import { setSetting } from '@/data/repos/settings';
import { deleteConnection } from '@/data/repos/bankConnections';
import { evaluateAlerts } from '../evaluateAlerts';

const now = new Date('2026-09-13T12:00:00+02:00');
async function setup() {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  await db.delete(alerts);
  return db;
}

test('bank_session_expiring at 14 d and 3 d and when expired, once per connection per threshold', async () => {
  const db = await setup(); // demo: ABN AMRO until 12 Mar 2027, bunq until 16 Sep (3 days)
  await setSetting(db, 'lastSyncAt', now.toISOString());
  expect(await evaluateAlerts(db, now)).toBe(1);
  expect(await evaluateAlerts(db, now)).toBe(0);
  const [a] = await db.select().from(alerts);
  expect([a.kind, a.dedupeKey, a.severity]).toEqual(['bank_session_expiring', 'bank_session_expiring:2:3d', 'critical']);
  expect(JSON.parse(a.payloadJson)).toEqual({ connectionId: 2, aspspName: 'bunq', validUntil: '2026-09-16T12:00:00.000Z' });
  await db.update(bankConnections).set({ validUntil: '2026-09-25' }).where(eq(bankConnections.id, 1));
  expect(await evaluateAlerts(db, now)).toBe(1);
  expect((await db.select().from(alerts)).map((x) => [x.dedupeKey, x.severity])).toContainEqual(['bank_session_expiring:1:14d', 'warn']);
  // Four days on: bunq has expired (new), ABN AMRO's 14-day alert is already there, and the data is stale.
  expect(await evaluateAlerts(db, new Date('2026-09-17T12:00:00+02:00'))).toBe(2);
});

test('stale_data when the last successful sync is over 3 days old, once a day; never synced is not stale', async () => {
  const db = await setup();
  for (const id of [1, 2]) await deleteConnection(db, id);
  expect(await evaluateAlerts(db, now)).toBe(0);
  await setSetting(db, 'lastSyncAt', '2026-09-09T08:00:00.000Z');
  expect(await evaluateAlerts(db, now)).toBe(1);
  expect(await evaluateAlerts(db, now)).toBe(0);
  const [a] = await db.select().from(alerts);
  expect([a.kind, a.dedupeKey, a.severity]).toEqual(['stale_data', 'stale_data:2026-09-13', 'info']);
});
