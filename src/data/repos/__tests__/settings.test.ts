import { makeTestDb } from '../../__tests__/testDb';
import { getSetting, muteFor24h } from '../settings';
import { settings } from '../../schema';
import { log } from '@/lib/log';

// Closeout #59 / Phase 6a Task 5: the mute ends exactly 24 hours after `now` and is stored where the
// planner will read it.
test('muteFor24h stores and returns now + 24 h', async () => {
  const { db } = makeTestDb();
  const until = await muteFor24h(db, new Date('2026-09-13T12:10:00.000Z'));
  expect(until).toBe('2026-09-14T12:10:00.000Z');
  expect(await getSetting<string>(db, 'notifications.mutedUntil')).toBe(until);
});

test('a malformed invoice setting is logged without the invoice number', async () => {
  const { db } = makeTestDb();
  const error = jest.spyOn(log, 'error').mockImplementation(() => {});
  await db.insert(settings).values({ key: 'invoice.ref:VATTENFALL:f-778899', value: 'f-778899', updatedAt: '2026-09-13T12:00:00Z' });
  expect(await getSetting(db, 'invoice.ref:VATTENFALL:f-778899')).toBeNull();
  expect(error).toHaveBeenCalled();
  expect(JSON.stringify(error.mock.calls)).not.toContain('778899');
  error.mockRestore();
});
test('S-32: a malformed list of names is logged without a letter of it', async () => {
  const { db } = makeTestDb();
  const error = jest.spyOn(log, 'error').mockImplementation(() => {});
  await db.insert(settings).values({ key: 'translate.names', value: 'Noor de Wit', updatedAt: '2026-09-13T12:00:00Z' });
  expect(await getSetting(db, 'translate.names')).toBeNull();
  expect(error).toHaveBeenCalled();
  expect(JSON.stringify(error.mock.calls)).not.toMatch(/noor|wit/i);
  error.mockRestore();
});
