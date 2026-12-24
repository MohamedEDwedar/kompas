import { makeTestDb } from '@/data/__tests__/testDb';
import { getTask, insertTask, type NewTask } from '@/data/repos/tasks';
import { onTaskSaved } from '@/services/alerts/tasks';
import { raiseAlert } from '@/data/repos/alerts';
import { alerts, tasks } from '@/data/schema';
import type { Db } from '@/data/db';
import { answerTaskCheck, closePastTasksDaily } from '../useTasks';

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

// "Is this right?" (C10): needsCheck 2 asks about a match Kompas guessed, 1 about a mail it was unsure of.
describe('the answer to "Is this right?"', () => {
  const NOW = new Date('2026-10-12T08:00:00.000Z');
  const make = async (over: Partial<NewTask>) => (await insertTask(mockDb, {
    source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'x@y.nl', startsAt: '2026-10-20T10:00', urgency: 0, confidence: 0.9, needsCheck: 2, createdAt: 't', ...over,
  }))!;
  const keys = async () => (await mockDb.select().from(alerts)).map((a) => a.dedupeKey);
  const answer = async (id: number, right: boolean) => { await answerTaskCheck(mockDb, id, right, NOW); return (await getTask(mockDb, id))!; };

  test('No after a guessed cancellation removes the chip and keeps the appointment, with its reminder', async () => {
    const id = await make({ change: 'cancelled', endsAt: '2026-10-21T09:00', movedFrom: '2026-10-20T10:00' });
    await onTaskSaved(mockDb, id, NOW);
    expect(await keys()).toEqual([]);
    expect(await answer(id, false)).toMatchObject({ status: 'open', change: null, needsCheck: 0, startsAt: '2026-10-20T10:00', endsAt: '2026-10-21T09:00', feedback: 'wrong' });
    expect(await keys()).toEqual([`appointment_soon:${id}:2026-10-20`]);
  });

  test('No after a guessed move restores the start, drops an end that no longer fits and moves the reminder back', async () => {
    const id = await make({ change: 'changed', startsAt: '2026-10-27T10:00', endsAt: '2026-10-27T11:00', movedFrom: '2026-10-20T10:00' });
    await onTaskSaved(mockDb, id, NOW);
    expect(await answer(id, false)).toMatchObject({ status: 'open', change: null, needsCheck: 0, startsAt: '2026-10-20T10:00', endsAt: null, dueAt: null });
    expect(await keys()).toEqual([`appointment_soon:${id}:2026-10-20`]);
  });

  test('No restores an appointment known by its day only', async () => {
    const id = await make({ change: 'changed', startsAt: '2026-10-27T10:00', movedFrom: '2026-10-20' });
    expect(await answer(id, false)).toMatchObject({ startsAt: null, dueAt: '2026-10-20' });
  });

  test('No on an item the owner edited removes the chip only', async () => {
    const id = await make({ change: 'changed', ownerEdited: 1, startsAt: '2026-10-22T10:00', endsAt: '2026-10-22T11:00', movedFrom: '2026-10-20T10:00' });
    expect(await answer(id, false)).toMatchObject({ status: 'open', change: null, needsCheck: 0, startsAt: '2026-10-22T10:00', endsAt: '2026-10-22T11:00' });
  });

  test('No on a mail Kompas was unsure of dismisses it', async () => {
    const id = await make({ needsCheck: 1 });
    expect(await answer(id, false)).toMatchObject({ status: 'dismissed', feedback: 'wrong' });
  });

  test('No opens again an item that was closed only because its guessed day passed', async () => {
    const id = await make({ change: 'changed', startsAt: '2026-10-11T10:00', movedFrom: '2026-10-20T10:00' });
    await mockDb.update(tasks).set({ status: 'done', doneAt: '2026-10-12T07:00:00.000Z' });
    expect(await answer(id, false)).toMatchObject({ status: 'open', doneAt: null, startsAt: '2026-10-20T10:00' });
    expect(await keys()).toEqual([`appointment_soon:${id}:2026-10-20`]);
  });

  test.each([['2026-10-14T10:00', '2026-10-20T10:00'], ['2026-10-05T10:00', '2026-10-11T10:00']])('No leaves a done item done (guessed %s, restored %s)', async (startsAt, movedFrom) => {
    const id = await make({ change: 'changed', startsAt, movedFrom });
    await mockDb.update(tasks).set({ status: 'done' });
    expect(await answer(id, false)).toMatchObject({ status: 'done', startsAt: movedFrom });
  });

  test.each([1, 2])('Yes clears the question (%s)', async (needsCheck) => {
    const id = await make({ needsCheck, change: 'changed' });
    expect(await answer(id, true)).toMatchObject({ status: 'open', change: 'changed', needsCheck: 0, feedback: 'right' });
  });
});
