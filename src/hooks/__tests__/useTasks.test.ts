import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTask } from '@/data/repos/tasks';
import { raiseAlert } from '@/data/repos/alerts';
import { alerts } from '@/data/schema';
import type { Db } from '@/data/db';
import { closePastTasksDaily } from '../useTasks';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

beforeEach(() => {
  mockDb = makeTestDb().db;
});

// Review B6: a past appointment closes itself when the Agenda is read, and loses its pending reminders.
test('a past appointment is done after the daily close, its reminder gone; a later one stays open', async () => {
  const now = new Date('2026-10-12T08:00:00.000Z');
  const base = { source: 'mail' as const, mailMessageId: null, kind: 'appointment' as const, sender: 'x@y.nl', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: '2026-10-01T08:00:00.000Z' };
  const past = (await insertTask(mockDb, { ...base, title: 'Gisteren', startsAt: '2026-10-11T10:00' }))!;
  const next = (await insertTask(mockDb, { ...base, title: 'Morgen', startsAt: '2026-10-13T10:00' }))!;
  await raiseAlert(mockDb, { kind: 'appointment_soon', dedupeKey: `appointment_soon:${past}:2026-10-11`, severity: 'info', payload: {}, scheduleAt: '2026-10-20T18:00:00', route: '/agenda?filter=todos' }, now);
  await closePastTasksDaily(mockDb, now);
  expect((await mockDb.query.tasks.findFirst({ where: (t, { eq }) => eq(t.id, past) }))?.doneAt).toBe(now.toISOString());
  expect((await mockDb.query.tasks.findFirst({ where: (t, { eq }) => eq(t.id, next) }))?.doneAt).toBeNull();
  expect(await mockDb.select().from(alerts)).toEqual([]);
});

test('K10: the day is marked closed only after closing succeeded, and concurrent callers share one run', async () => {
  const tasksRepo = require('@/data/repos/tasks') as typeof import('@/data/repos/tasks');
  const spy = jest.spyOn(tasksRepo, 'closePastAppointments').mockRejectedValueOnce(new Error('locked'));
  const now = new Date('2026-10-12T10:00:00Z');
  await expect(closePastTasksDaily(mockDb, now)).rejects.toThrow('locked');
  await Promise.all([closePastTasksDaily(mockDb, now), closePastTasksDaily(mockDb, now)]);
  expect(spy).toHaveBeenCalledTimes(2); // the failure did not mark the day; the two later callers made one run
  await closePastTasksDaily(mockDb, now);
  expect(spy).toHaveBeenCalledTimes(2);
  spy.mockRestore();
});
