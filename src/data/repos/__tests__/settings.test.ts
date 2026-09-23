import { makeTestDb } from '../../__tests__/testDb';
import { getSetting, muteFor24h } from '../settings';

// Closeout #59 / Phase 6a Task 5: the mute ends exactly 24 hours after `now` and is stored where the
// planner will read it.
test('muteFor24h stores and returns now + 24 h', async () => {
  const { db } = makeTestDb();
  const until = await muteFor24h(db, new Date('2026-09-13T12:10:00.000Z'));
  expect(until).toBe('2026-09-14T12:10:00.000Z');
  expect(await getSetting<string>(db, 'notifications.mutedUntil')).toBe(until);
});
