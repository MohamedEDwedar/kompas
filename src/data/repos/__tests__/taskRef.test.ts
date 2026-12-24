import { makeTestDb } from '@/data/__tests__/testDb';
import { deleteTask, findTasksOfSender, getTask, insertTask, releaseBookingRef, type NewTask } from '../tasks';

const NOW = new Date('2026-10-05T10:00:00Z');
const row = (over: Partial<NewTask> = {}): NewTask => ({ source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Dentist', sender: 'care@dentist.nl', startsAt: '2026-10-08T14:30', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't', bookingRef: ' BK-77 ', mailAt: '2026-10-01T08:00:00Z', ...over });

test('a booking number is stored trimmed and lower-case, and found per sender', async () => {
  const { db } = makeTestDb();
  const id = (await insertTask(db, row()))!;
  expect((await getTask(db, id))!.bookingRef).toBe('bk-77');
  expect((await findTasksOfSender(db, 'care@dentist.nl')).map((t) => t.id)).toEqual([id]);
  expect(await findTasksOfSender(db, 'other@x.nl')).toEqual([]);
});

// The number can be a customer number that every mail repeats: two appointments must both fit.
test('one number can be on several items of a sender; only the same mail is refused', async () => {
  const { db } = makeTestDb();
  await insertTask(db, row({ sourceRef: 'a' }));
  expect(await insertTask(db, row({ sourceRef: 'b', startsAt: '2026-10-15T14:30' }))).not.toBeNull();
  expect(await insertTask(db, row({ sourceRef: 'b' }))).toBeNull();
  expect(await findTasksOfSender(db, 'care@dentist.nl')).toHaveLength(2);
});

test('releasing a number takes it from the finished items of an earlier day only', async () => {
  const { db } = makeTestDb();
  const done = (await insertTask(db, row({ sourceRef: 'a' })))!;
  const open = (await insertTask(db, row({ sourceRef: 'b' })))!;
  const gone = (await insertTask(db, row({ sourceRef: 'c' })))!;
  await deleteTask(db, gone, NOW);
  expect((await getTask(db, gone))).toMatchObject({ title: '', bookingRef: 'bk-77', mailAt: '2026-10-01T08:00:00Z' }); // the tombstone keeps what blocks re-adding
  const { setTaskStatus } = require('../tasks') as typeof import('../tasks');
  await setTaskStatus(db, done, 'done', NOW);
  const numbered = async () => (await findTasksOfSender(db, 'care@dentist.nl')).filter((t) => t.bookingRef).map((t) => t.id).sort();
  await releaseBookingRef(db, 'care@dentist.nl', 'BK-77', '2026-10-08'); // their own day: kept
  expect(await numbered()).toEqual([done, open, gone]);
  await releaseBookingRef(db, 'care@dentist.nl', 'BK-77', '2026-10-15');
  expect(await numbered()).toEqual([open]);
});
