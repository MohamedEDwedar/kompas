import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareFields, shareOutbox, tasks } from '@/data/schema';
import { addManualTask, countOpenTasks, findChangeTarget, findTaskOnDay, insertTask, listTasks, setTaskStatus, taskMailLinks, updateTask } from '@/data/repos/tasks';
import { taskLists } from '@/hooks/useTasks';
import { createHouseholdRow, setSharedType } from '../repo';
import { taskAdapter } from '../adapters/task';
import { encodeHlc } from '../hlc';
import { NOW, outbox } from '../testHelpers';

async function shared() {
  const t = makeTestDb();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: 'me', now: NOW });
  await setSharedType(t.db, 'task', true);
  return t.db;
}
type D = Awaited<ReturnType<typeof shared>>;
const fields = async (db: D) => (await outbox(db)).map((r) => JSON.parse(r.record).field as string);
const todo = { kind: 'action' as const, title: 'Call the plumber', dueAt: '2026-10-12', place: 'Home' };
const mailTask = (db: D) => insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Tandarts', sender: 'praktijk@tandarts.nl', startsAt: '2026-10-14T10:30', endsAt: null, dueAt: null, place: null, urgency: 0, confidence: 0.9, needsCheck: 0, change: null, createdAt: NOW.toISOString(), sourceRef: 'x' });

test('a manual task is listed, counted and has no mail link, and renders', async () => {
  const db = await shared();
  const id = await addManualTask(db, todo, NOW);
  expect((await listTasks(db, 'open')).map((t) => t.id)).toEqual([id]);
  expect(await countOpenTasks(db)).toBe(1);
  expect((await taskMailLinks(db, [id])).size).toBe(0);
  const row = (await listTasks(db, 'open'))[0];
  expect(taskLists([{ ...row, mail: null }], [], NOW, 'en').groups[0].rows[0]).toMatchObject({ id, title: 'Call the plumber', openUrl: null });
  expect(row).toMatchObject({ source: 'manual', sender: '', mailMessageId: null, confidence: 1 });
});

test('a manual task records whitelisted fields only', async () => {
  const db = await shared();
  await addManualTask(db, todo, NOW);
  const f = await fields(db);
  expect(new Set(f)).toEqual(new Set(['_created', 'kind', 'title', 'summary', 'startsAt', 'endsAt', 'dueAt', 'dueTime', 'place', 'notes', 'status', 'doneAt']));
});

test('a mail task produces no record, also on status change and edit', async () => {
  const db = await shared();
  const id = (await mailTask(db))!;
  await setTaskStatus(db, id, 'done', NOW);
  await updateTask(db, id, { title: 'x' }, NOW);
  expect(await outbox(db)).toHaveLength(0);
  expect(await taskAdapter.isPrivate(db, id)).toBe(true);
});

test('a received task shows open; ticking it records status and doneAt; applying makes no outbox row', async () => {
  const db = await shared();
  const r = await taskAdapter.apply(db, 'abc123', { kind: 'action', title: 'Buy milk', sender: 'evil@x.nl' }, { author: 'p', now: NOW });
  expect((await listTasks(db, 'open'))[0]).toMatchObject({ id: r.localId, source: 'manual', sender: '', title: 'Buy milk' });
  expect(await outbox(db)).toHaveLength(0);
  await db.insert(shareFields).values({ shareId: 'abc123', field: '_created', hlc: encodeHlc({ wall: NOW.getTime() - 1000, counter: 0, member: 'b'.repeat(32) }) }); // as applyIncoming stores it
  await setTaskStatus(db, r.localId, 'done', NOW);
  expect(new Set(await fields(db))).toEqual(new Set(['status', 'doneAt']));
});

test('a private manual task sends nothing', async () => {
  const db = await shared();
  const id = await addManualTask(db, todo, NOW);
  await db.delete(shareOutbox);
  await db.update(tasks).set({ private: 1 }).where(eq(tasks.id, id));
  await setTaskStatus(db, id, 'done', NOW);
  expect(await outbox(db)).toHaveLength(0);
});

test('mail triage lookups never return a manual task', async () => {
  const db = await shared();
  await addManualTask(db, { ...todo, startsAt: '2026-10-14T10:30' }, NOW);
  expect(await findTaskOnDay(db, 'praktijk@tandarts.nl', '2026-10-14')).toBeNull();
  expect(await findChangeTarget(db, 'praktijk@tandarts.nl', null, '2026-10-12')).toBeNull();
});
