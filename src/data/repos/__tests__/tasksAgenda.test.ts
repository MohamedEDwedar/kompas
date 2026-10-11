import { makeTestDb } from '@/data/__tests__/testDb';
import { tasks } from '@/data/schema';
import { eq } from 'drizzle-orm';
import { addManualTask, closePastAppointments, deleteTask, editTask, findTaskOnDay, getTask, insertTask, listDoneTasks, setTaskStatus } from '../tasks';
import { agendaPastCount } from '../agenda';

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

describe('Past (C5): one predicate for the list and the count', () => {
  const TODAY = '2026-10-10';
  const appt = (title: string, startsAt: string | null, dueAt: string | null = null) => addManualTask(db0(), { kind: 'appointment', title, startsAt, dueAt }, NOW);
  let current: ReturnType<typeof makeTestDb>['db'];
  const db0 = () => current;
  const past = async () => (await listDoneTasks(current, null, 50, TODAY)).rows.map((r) => r.title);

  test('done to-dos and appointments before today (any status), never dismissed or upcoming; a done appointment of today is not past', async () => {
    current = makeTestDb().db;
    const todo = await addManualTask(current, { kind: 'action', title: 'todo done' }, NOW);
    await setTaskStatus(current, todo, 'done', NOW);
    await addManualTask(current, { kind: 'action', title: 'todo open' }, NOW);
    await appt('appt open yesterday', '2026-10-09T10:00');
    const doneToday = await appt('appt done today', '2026-10-10T10:00');
    await setTaskStatus(current, doneToday, 'done', NOW);
    await appt('appt tomorrow', '2026-10-11T10:00');
    const gone = await appt('appt dismissed', '2026-10-01T10:00');
    await setTaskStatus(current, gone, 'dismissed', NOW);
    expect((await past()).sort()).toEqual(['appt open yesterday', 'todo done']);
    expect(await agendaPastCount(current, TODAY)).toBe(2);
  });

  test('appointments sort by their own day, latest first, whatever done_at says; closePastAppointments gives them one done_at', async () => {
    current = makeTestDb().db;
    await appt('old', '2026-09-01T10:00');
    await appt('newer', '2026-10-08T10:00');
    await appt('day only', null, '2026-10-05');
    await closePastAppointments(current, TODAY, NOW);
    expect(await past()).toEqual(['newer', 'day only', 'old']);
    expect(await agendaPastCount(current, TODAY)).toBe(3);
  });

  test('paging with the cursor loses and repeats nothing', async () => {
    current = makeTestDb().db;
    for (let d = 1; d <= 5; d++) await appt(`a${d}`, `2026-10-0${d}T10:00`);
    const first = await listDoneTasks(current, null, 2, TODAY);
    const second = await listDoneTasks(current, first.next, 2, TODAY);
    const third = await listDoneTasks(current, second.next, 2, TODAY);
    expect([...first.rows, ...second.rows, ...third.rows].map((r) => r.title)).toEqual(['a5', 'a4', 'a3', 'a2', 'a1']);
  });
});
