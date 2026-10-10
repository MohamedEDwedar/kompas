import { makeTestDb } from '@/data/__tests__/testDb';
import { editTask, getTask, insertTask } from '@/data/repos/tasks';
import { refreshOrMove } from '../sync';

const NOW = new Date('2026-10-05T08:00:00Z');
const row = { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Tandarts', sender: 'praktijk@tandarts.nl', startsAt: '2026-10-08T10:30', endsAt: null, dueAt: null, place: 'Centrum', urgency: 0, confidence: 0.9, needsCheck: 0, change: null, createdAt: NOW.toISOString(), sourceRef: 'ref-1' } as const;

test('a later mail changes nothing on a task the owner edited', async () => {
  const { db } = makeTestDb();
  const id = (await insertTask(db, { ...row }))!;
  await editTask(db, id, { startsAt: '2026-10-09T09:00' }, NOW);
  await refreshOrMove(db, (await getTask(db, id))!, { startsAt: '2026-10-08T11:00', place: 'Elsewhere' });
  expect(await getTask(db, id)).toMatchObject({ startsAt: '2026-10-09T09:00', place: 'Centrum', change: null });
});

test('a cancel mail marks an owner-edited task cancelled and keeps the owner\'s fields', async () => {
  const { db } = makeTestDb();
  const id = (await insertTask(db, { ...row }))!;
  await editTask(db, id, { startsAt: '2026-10-09T09:00' }, NOW);
  await refreshOrMove(db, (await getTask(db, id))!, { change: 'cancelled', summary: 'from the mail', needsCheck: 1 });
  expect(await getTask(db, id)).toMatchObject({ startsAt: '2026-10-09T09:00', change: 'cancelled', summary: null, needsCheck: 0, status: 'open' });
});

test('a mail task the owner has not edited is still refreshed', async () => {
  const { db } = makeTestDb();
  const id = (await insertTask(db, { ...row }))!;
  await refreshOrMove(db, (await getTask(db, id))!, { startsAt: '2026-10-08T11:00', place: 'Elsewhere' });
  expect(await getTask(db, id)).toMatchObject({ startsAt: '2026-10-08T11:00', place: 'Elsewhere' });
});
