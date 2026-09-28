import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { setSetting } from '@/data/repos/settings';
import { alerts } from '@/data/schema';
import { evaluateAlerts } from '../evaluateAlerts';
import * as context from '../context';

// Performance A: the alert step builds its context (~30 reads) only when the database changed since the last
// evaluation, or the hour did, or the sync brought new rows; otherwise the rules could raise nothing new.
test('an unchanged database within the hour is not evaluated again; a write, a new hour or new rows are', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const build = jest.spyOn(context, 'buildAlertContext');
  const now = new Date('2026-09-13T12:00:00+02:00');
  const first = await evaluateAlerts(db, now);
  expect(first).toBeGreaterThan(0);
  expect(build).toHaveBeenCalledTimes(1);
  expect(await evaluateAlerts(db, new Date('2026-09-13T12:40:00+02:00'))).toBe(0);
  expect(build).toHaveBeenCalledTimes(1); // skipped: nothing written, same hour
  await setSetting(db, 'householdType', 'single'); // any write
  await evaluateAlerts(db, new Date('2026-09-13T12:41:00+02:00'));
  expect(build).toHaveBeenCalledTimes(2);
  await evaluateAlerts(db, new Date('2026-09-13T13:01:00+02:00')); // a new hour
  expect(build).toHaveBeenCalledTimes(3);
  await evaluateAlerts(db, new Date('2026-09-13T13:02:00+02:00'), { newTransactionIds: [1] }); // new rows
  expect(build).toHaveBeenCalledTimes(4);
  // What an evaluation writes is what the next one finds: raising alerts is not a change that forces a rerun.
  expect((await db.select().from(alerts)).length).toBeGreaterThan(0);
  build.mockRestore();
});
