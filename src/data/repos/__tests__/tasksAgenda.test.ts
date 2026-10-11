import { makeTestDb } from '@/data/__tests__/testDb';
import { tasks } from '@/data/schema';
import { eq } from 'drizzle-orm';
import { addManualTask, deleteTask, editTask, findTaskOnDay, getTask, insertTask } from '../tasks';

const NOW = new Date('2026-10-05T08:00:00Z');
const mailTask = { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Tandarts', sender: 'praktijk@tandarts.nl', startsAt: '2026-10-08T10:30', endsAt: null, dueAt: null, place: 'Centrum', urgency: 0, confidence: 0.9, needsCheck: 0, change: null, createdAt: NOW.toISOString(), sourceRef: 'ref-1' } as const;

test('a typed item keeps its time, notes and alert', async () => {
  const { db } = makeTestDb();
  const id = await addManualTask(db, { kind: 'action', title: 'Call the bank', dueAt: '2026-10-08', dueTime: '17:00', notes: 'ask about the card', alertMode: '15m' }, NOW);
  expect(await getTask(db, id)).toMatchObject({ source: 'manual', kind: 'action', dueAt: '2026-10-08', dueTime: '17:00', notes: 'ask about the card', alertMode: '15m', ownerEdited: 0 });
});

test('editing a typed item changes its fields and does not flag it owner-edited', async () => {
  const { db } = makeTestDb();
  const id = await addManualTask(db, { kind: 'appointment', title: 'a', startsAt: '2026-10-08T10:00' }, NOW);
  await editTask(db, id, { title: 'b', startsAt: '2026-10-09T11:00', alertMode: '1d' }, NOW);
  expect(await getTask(db, id)).toMatchObject({ title: 'b', startsAt: '2026-10-09T11:00', alertMode: '1d', ownerEdited: 0, mailDay: null });
});

test('editing a mail item marks it owner-edited', async () => {
  const { db } = makeTestDb();
  const id = (await insertTask(db, { ...mailTask }))!;
  await editTask(db, id, { place: 'Home' }, NOW);
  expect(await getTask(db, id)).toMatchObject({ place: 'Home', ownerEdited: 1, source: 'mail' });
});

test('moving a mail item keeps the day the mail named, once, and a later mail for that day still finds it', async () => {
  const { db } = makeTestDb();
  const id = (await insertTask(db, { ...mailTask }))!;
  await editTask(db, id, { startsAt: '2026-10-09T09:00' }, NOW);
  await editTask(db, id, { startsAt: '2026-10-12T09:00' }, NOW);
  expect(await getTask(db, id)).toMatchObject({ startsAt: '2026-10-12T09:00', mailDay: '2026-10-08' });
  expect((await findTaskOnDay(db, mailTask.sender, '2026-10-08'))?.id).toBe(id);
});

test('deleting a typed item removes the row; deleting a mail item keeps a dismissed tombstone with its source reference', async () => {
  const { db } = makeTestDb();
  const typed = await addManualTask(db, { kind: 'action', title: 'x' }, NOW);
  await deleteTask(db, typed, NOW);
  expect(await getTask(db, typed)).toBeNull();

  const mail = (await insertTask(db, { ...mailTask }))!;
  await deleteTask(db, mail, NOW);
  const row = (await db.select().from(tasks).where(eq(tasks.id, mail)))[0];
  expect(row).toMatchObject({ status: 'dismissed', ownerEdited: 1, sourceRef: 'ref-1' });
  expect(row).toMatchObject({ title: '', summary: null, place: null, notes: null, sender: mailTask.sender, startsAt: mailTask.startsAt }); // the text is gone, the lookup columns stay
  expect(await insertTask(db, { ...mailTask })).toBeNull(); // the same mail does not add it again
});
