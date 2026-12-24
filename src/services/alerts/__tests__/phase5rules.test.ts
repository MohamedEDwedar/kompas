import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { alerts, bankConnections } from '@/data/schema';
import { setSetting } from '@/data/repos/settings';
import { deleteConnection } from '@/data/repos/bankConnections';
import { evaluateAlerts } from '../evaluateAlerts';

// Phase 5's two alerts, now through the Phase 6a rules and the real context (the orchestrator's entry point).
const now = new Date('2026-09-13T12:00:00+02:00');
async function setup() {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  await db.delete(alerts);
  return db;
}
const keys = async (db: Awaited<ReturnType<typeof setup>>) => (await db.select({ k: alerts.dedupeKey, s: alerts.severity }).from(alerts)).map((a) => [a.k, a.s]);

test('bank_session_expiring at 14 d and 3 d and when expired, once per consent per step', async () => {
  const db = await setup(); // demo: ABN AMRO until 12 Mar 2027, bunq until 16 Sep (3 days)
  await setSetting(db, 'lastSyncAt', now.toISOString());
  await evaluateAlerts(db, now);
  expect(await evaluateAlerts(db, now)).toBe(0);
  expect(await keys(db)).toContainEqual(['bank_session_expiring:2:2026-09-16:3', 'critical']);
  expect((await keys(db)).filter(([k]) => String(k).startsWith('bank_session_expiring:1'))).toEqual([]);
  await db.update(bankConnections).set({ validUntil: '2026-09-25' }).where(eq(bankConnections.id, 1));
  await evaluateAlerts(db, now);
  expect(await keys(db)).toContainEqual(['bank_session_expiring:1:2026-09-25:14', 'warn']);
  await evaluateAlerts(db, new Date('2026-09-17T12:00:00+02:00'));
  expect(await keys(db)).toContainEqual(['bank_session_expiring:2:2026-09-16:0', 'critical']);
});

test('stale_data when the last successful sync is over 3 days old; never synced is not stale', async () => {
  const db = await setup();
  for (const id of [1, 2]) await deleteConnection(db, id);
  await evaluateAlerts(db, now);
  expect((await keys(db)).some(([k]) => String(k).startsWith('stale_data'))).toBe(false);
  await setSetting(db, 'lastSyncAt', '2026-09-09T08:00:00.000Z');
  await evaluateAlerts(db, now);
  expect(await keys(db)).toContainEqual(['stale_data:2026-09-09', 'info']);
  expect(await evaluateAlerts(db, now)).toBe(0);
});
