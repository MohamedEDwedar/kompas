import Database from 'better-sqlite3';
import { makeTestDb } from '@/data/__tests__/testDb';
import migrations from '@/data/migrations/migrations';
import { mailMessages, tasks } from '@/data/schema';
import { sha256Hex } from '@/lib/hash';
import type { Db } from '@/data/db';
import { insertMailAccount, insertMessage } from '../mail';
import {
  backfillSourceRefs, bumpTriageTries, closePastAppointments, countOpenTasks, findChangeTarget, taskSourceRef, insertTask, listTasks, markOldMailTriaged, markTriaged, pendingTriage, setTaskFeedback, setTaskStatus, updateTask, type NewTask,
} from '../tasks';

// Nav drawer & mail triage Task 2 (spec §4.4): the "Te doen" items read out of mail, and the triage columns.
const NOW = new Date('2026-10-12T08:00:00.000Z');

let n = 0;
async function mail(db: Db, o: Partial<{ sender: string; receivedAt: string }> = {}): Promise<number> {
  n += 1;
  return insertMessage(db, { mailAccountId: 1, messageId: `msg-${n}`, sender: o.sender ?? 'praktijk@tandarts.nl', subject: `Onderwerp ${n}`, receivedAt: o.receivedAt ?? '2026-10-12T07:00:00.000Z' });
}
function task(mailMessageId: number, o: Partial<NewTask> = {}): NewTask {
  return {
    source: 'mail', mailMessageId, kind: 'appointment', title: 'Controle tandarts', sender: 'praktijk@tandarts.nl',
    startsAt: null, endsAt: null, dueAt: null, place: null, urgency: 0, confidence: 0.9, needsCheck: 0, change: null,
    createdAt: NOW.toISOString(), ...o,
  };
}

test('one task per mail: a second insert for the same mail returns null', async () => {
  const { db } = makeTestDb();
  const m = await mail(db);
  const id = await insertTask(db, task(m, { startsAt: '2026-10-14T10:30' }));
  expect(id).toEqual(expect.any(Number));
  expect(await insertTask(db, task(m, { title: 'Nog een keer' }))).toBeNull();
  const [row] = await listTasks(db, 'open');
  expect(row).toMatchObject({ id, title: 'Controle tandarts', status: 'open', feedback: null, doneAt: null, startsAt: '2026-10-14T10:30' });
});

test('open tasks are ordered by start or due date (no date last), then by urgency', async () => {
  const { db } = makeTestDb();
  await insertTask(db, task(await mail(db), { title: 'geen datum, laag', urgency: 1 }));
  await insertTask(db, task(await mail(db), { title: 'geen datum, hoog', kind: 'action', urgency: 3 }));
  await insertTask(db, task(await mail(db), { title: 'woensdag', startsAt: '2026-10-14T10:30' }));
  await insertTask(db, task(await mail(db), { title: 'dinsdag deadline', kind: 'action', dueAt: '2026-10-13', urgency: 2 }));
  await insertTask(db, task(await mail(db), { title: 'woensdag deadline, urgent', kind: 'action', dueAt: '2026-10-14', urgency: 3 }));
  expect((await listTasks(db, 'open')).map((t) => t.title)).toEqual([
    'dinsdag deadline', 'woensdag deadline, urgent', 'woensdag', 'geen datum, hoog', 'geen datum, laag',
  ]);
});

test('done and dismissed tasks leave the open list and the count; feedback and patches are stored', async () => {
  const { db } = makeTestDb();
  const a = (await insertTask(db, task(await mail(db), { title: 'a' })))!;
  const b = (await insertTask(db, task(await mail(db), { title: 'b' })))!;
  const c = (await insertTask(db, task(await mail(db), { title: 'c', needsCheck: 1 })))!;
  expect(await countOpenTasks(db)).toBe(3);
  await setTaskStatus(db, a, 'done', NOW);
  await setTaskFeedback(db, c, 'wrong');
  await setTaskStatus(db, c, 'dismissed', NOW);
  expect(await countOpenTasks(db)).toBe(1);
  expect((await listTasks(db, 'open')).map((t) => t.id)).toEqual([b]);
  const done = await listTasks(db, 'done');
  expect(done).toEqual([expect.objectContaining({ id: a, status: 'done', doneAt: NOW.toISOString() })]);
  await setTaskStatus(db, a, 'open', NOW);
  expect((await listTasks(db, 'open')).find((t) => t.id === a)?.doneAt).toBeNull();
  await updateTask(db, b, { change: 'cancelled', startsAt: '2026-10-15T09:00' });
  expect((await listTasks(db, 'open')).find((t) => t.id === b)).toMatchObject({ change: 'cancelled', startsAt: '2026-10-15T09:00' });
  const all = await db.query.tasks.findMany();
  expect(all.find((t) => t.id === c)).toMatchObject({ status: 'dismissed', feedback: 'wrong' });
});

test('findChangeTarget: a task from the same sender within a day of the given day, open ones first', async () => {
  const { db } = makeTestDb();
  const today = '2026-10-12';
  const hit = (await insertTask(db, task(await mail(db), { startsAt: '2026-10-14T10:30' })))!;
  await insertTask(db, task(await mail(db, { sender: 'info@kapper.nl' }), { sender: 'info@kapper.nl', startsAt: '2026-10-14T11:00' }));
  const done = (await insertTask(db, task(await mail(db), { startsAt: '2026-10-20T10:30' })))!;
  await setTaskStatus(db, done, 'done', NOW);
  expect((await findChangeTarget(db, 'praktijk@tandarts.nl', '2026-10-14', today))?.id).toBe(hit);
  expect((await findChangeTarget(db, 'praktijk@tandarts.nl', '2026-10-13', today))?.id).toBe(hit);
  expect((await findChangeTarget(db, 'praktijk@tandarts.nl', '2026-10-15', today))?.id).toBe(hit);
  // A change to a task already done is found as such (the caller leaves it alone).
  expect(await findChangeTarget(db, 'praktijk@tandarts.nl', '2026-10-20', today)).toMatchObject({ id: done, status: 'done' });
  expect(await findChangeTarget(db, 'someone@else.nl', '2026-10-14', today)).toBeNull();
  // Across a month end.
  const end = (await insertTask(db, task(await mail(db), { startsAt: '2026-10-31T09:00' })))!;
  expect((await findChangeTarget(db, 'praktijk@tandarts.nl', '2026-11-01', today))?.id).toBe(end);
});

test('findChangeTarget: a task with only a due day is a target too', async () => {
  const { db } = makeTestDb();
  const dated = (await insertTask(db, task(await mail(db), { dueAt: '2026-10-22' })))!;
  expect((await findChangeTarget(db, 'praktijk@tandarts.nl', '2026-10-21', '2026-10-12'))?.id).toBe(dated);
});

test('findChangeTarget: nothing on the day → the only open task from that sender in the next 60 days', async () => {
  const { db } = makeTestDb();
  const today = '2026-10-12';
  const only = (await insertTask(db, task(await mail(db), { startsAt: '2026-10-14T10:30' })))!;
  await insertTask(db, task(await mail(db), { startsAt: '2026-12-20T10:30' })); // past the 60 days
  await insertTask(db, task(await mail(db), { startsAt: '2026-10-01T10:30' })); // before today
  expect((await findChangeTarget(db, 'praktijk@tandarts.nl', '2026-11-03', today))?.id).toBe(only);
  expect((await findChangeTarget(db, 'praktijk@tandarts.nl', null, today))?.id).toBe(only);
  // Two candidates: which one the mail means is not known.
  await insertTask(db, task(await mail(db), { kind: 'action', dueAt: '2026-10-30' }));
  expect(await findChangeTarget(db, 'praktijk@tandarts.nl', null, today)).toBeNull();
  expect(await findChangeTarget(db, 'praktijk@tandarts.nl', '2026-11-03', today)).toBeNull();
});

// Follow-up to B1/B3: the fallback also sees tasks already done or dismissed, so a change to one of them adds nothing.
test('findChangeTarget fallback: open tasks first; with none open, a done or dismissed one in the window is returned as such', async () => {
  const { db } = makeTestDb();
  const today = '2026-10-12';
  const done = (await insertTask(db, task(await mail(db), { startsAt: '2026-10-20T10:30' })))!;
  await setTaskStatus(db, done, 'done', NOW);
  expect(await findChangeTarget(db, 'praktijk@tandarts.nl', null, today)).toMatchObject({ id: done, status: 'done' });
  const dismissed = (await insertTask(db, task(await mail(db), { dueAt: '2026-11-02' })))!;
  await setTaskStatus(db, dismissed, 'dismissed', NOW);
  expect((await findChangeTarget(db, 'praktijk@tandarts.nl', null, today))?.status).not.toBe('open');
  const open = (await insertTask(db, task(await mail(db), { startsAt: '2026-10-25T09:00' })))!;
  expect((await findChangeTarget(db, 'praktijk@tandarts.nl', null, today))?.id).toBe(open);
  await insertTask(db, task(await mail(db), { startsAt: '2026-10-27T09:00' }));
  expect(await findChangeTarget(db, 'praktijk@tandarts.nl', null, today)).toBeNull(); // two open: not known which
});

test('pendingTriage skips triaged mail and mail at the try limit; tries count up', async () => {
  const { db } = makeTestDb();
  const fresh = await mail(db, { receivedAt: '2026-10-12T07:00:00.000Z' });
  const triaged = await mail(db);
  const failing = await mail(db, { receivedAt: '2026-10-11T07:00:00.000Z' });
  const given = await mail(db);
  await markTriaged(db, triaged, NOW);
  await bumpTriageTries(db, failing);
  for (let i = 0; i < 3; i++) await bumpTriageTries(db, given);
  const pending = await pendingTriage(db, 3, 10);
  expect(pending.map((p) => p.id)).toEqual([fresh, failing]);
  expect(pending[0]).toEqual({ id: fresh, mailAccountId: 1, messageId: expect.any(String), sender: 'praktijk@tandarts.nl', subject: expect.any(String), receivedAt: '2026-10-12T07:00:00.000Z' });
  expect(await pendingTriage(db, 3, 1)).toHaveLength(1);
  expect(await pendingTriage(db, 3, 10, 1)).toHaveLength(2); // one mailbox's
  expect(await pendingTriage(db, 3, 10, 2)).toEqual([]);
  const rows = await db.select().from(mailMessages);
  expect(rows.find((r) => r.id === triaged)?.triagedAt).toBe(NOW.toISOString());
  expect(rows.find((r) => r.id === failing)?.triageTries).toBe(1);
});

// Task 4: switching the mail check on leaves the backlog before the last 14 days alone (marked triaged).
test('markOldMailTriaged marks untriaged mail received before the cut-off, and nothing newer', async () => {
  const { db } = makeTestDb();
  const old = await mail(db, { receivedAt: '2026-09-01T07:00:00.000Z' });
  const oldDone = await mail(db, { receivedAt: '2026-09-02T07:00:00.000Z' });
  const recent = await mail(db, { receivedAt: '2026-10-05T07:00:00.000Z' });
  const earlier = new Date('2026-09-03T00:00:00.000Z');
  await markTriaged(db, oldDone, earlier);
  expect(await markOldMailTriaged(db, '2026-09-28T08:00:00.000Z', NOW)).toBe(1);
  const rows = await db.select().from(mailMessages);
  expect(rows.find((r) => r.id === old)?.triagedAt).toBe(NOW.toISOString());
  expect(rows.find((r) => r.id === oldDone)?.triagedAt).toBe(earlier.toISOString());
  expect(rows.find((r) => r.id === recent)?.triagedAt).toBeNull();
});

test('the migration applies on an empty database and on one at 0016 with mail rows', () => {
  const bundle = migrations.migrations as Record<string, string>;
  const apply = (raw: Database.Database, entries: { idx: number }[]) => {
    for (const e of entries) for (const stmt of bundle[`m${String(e.idx).padStart(4, '0')}`].split('--> statement-breakpoint')) raw.exec(stmt);
  };
  const entries = migrations.journal.entries;
  expect(entries.map((e) => e.idx)).toContain(17);

  const empty = new Database(':memory:');
  empty.pragma('foreign_keys = ON');
  apply(empty, entries);
  expect(empty.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tasks'").get()).toEqual({ name: 'tasks' });

  const old = new Database(':memory:');
  old.pragma('foreign_keys = ON');
  apply(old, entries.filter((e) => e.idx <= 16));
  old.prepare("INSERT INTO mail_messages (mail_account_id, message_id, sender, subject, received_at) VALUES (1, 'a', 'x@y.nl', 'Hoi', '2026-09-01T10:00:00.000Z')").run();
  apply(old, entries.filter((e) => e.idx > 16));
  expect(old.prepare('SELECT triaged_at, triage_tries FROM mail_messages').get()).toEqual({ triaged_at: null, triage_tries: 0 });
});

test('removing a mailbox keeps its tasks (the mail link is cleared)', async () => {
  const { db } = makeTestDb();
  const m = await mail(db);
  const id = (await insertTask(db, task(m)))!;
  await db.delete(mailMessages);
  expect((await listTasks(db, 'open')).map((t) => [t.id, t.mailMessageId])).toEqual([[id, null]]);
});

// Review B3: a task's source survives a restore (the mail rows are scrubbed) and a reconnect (new local ids).
test('taskSourceRef is the sha-256 hex of provider and provider message id, never the id itself', () => {
  const ref = taskSourceRef('gmail_api', '18c2f0a9');
  expect(ref).toBe(sha256Hex('gmail_api:18c2f0a9'));
  expect(ref).toMatch(/^[0-9a-f]{64}$/);
  expect(ref).not.toContain('18c2f0a9');
  expect(taskSourceRef('graph', '18c2f0a9')).not.toBe(ref);
});

test('insertTask: a second task from the same source (another local mail row) returns null', async () => {
  const { db } = makeTestDb();
  const ref = taskSourceRef('gmail_api', 'g-1');
  expect(await insertTask(db, task(await mail(db), { sourceRef: ref }))).toEqual(expect.any(Number));
  expect(await insertTask(db, task(await mail(db), { sourceRef: ref, title: 'Nog een keer' }))).toBeNull();
  expect(await insertTask(db, task(null as unknown as number, { sourceRef: null }))).toEqual(expect.any(Number)); // no source: never a conflict
  expect(await insertTask(db, task(null as unknown as number, { sourceRef: null }))).toEqual(expect.any(Number));
  expect((await listTasks(db, 'open')).map((t) => t.title)).toEqual(['Controle tandarts', 'Controle tandarts', 'Controle tandarts']);
});

test('backfillSourceRefs fills a task still joined to its mail and mailbox, and leaves the rest', async () => {
  const { db } = makeTestDb();
  const acct = await insertMailAccount(db, { provider: 'graph', address: 'me@outlook.com', display: 'me', status: 'connected', secretRef: 's', createdAt: 't' });
  const m = await insertMessage(db, { mailAccountId: acct, messageId: 'AAMk-1', sender: 'x@y.nl', subject: 's', receivedAt: 't' });
  const joined = (await insertTask(db, task(m)))!;
  const loose = (await insertTask(db, task(null as unknown as number)))!;
  const kept = (await insertTask(db, task(null as unknown as number, { sourceRef: 'already' })))!;
  expect(await backfillSourceRefs(db)).toBe(1);
  const refs = new Map((await db.select().from(tasks)).map((t) => [t.id, t.sourceRef]));
  expect([refs.get(joined), refs.get(loose), refs.get(kept)]).toEqual([taskSourceRef('graph', 'AAMk-1'), null, 'already']);
  expect(await backfillSourceRefs(db)).toBe(0);
});

test('migration 0019 adds tasks.source_ref (unique) to a database at 0018 with tasks', () => {
  const bundle = migrations.migrations as Record<string, string>;
  const apply = (raw: Database.Database, entries: { idx: number }[]) => {
    for (const e of entries) for (const stmt of bundle[`m${String(e.idx).padStart(4, '0')}`].split('--> statement-breakpoint')) raw.exec(stmt);
  };
  const entries = migrations.journal.entries;
  expect(entries.map((e) => e.idx)).toContain(19);
  const old = new Database(':memory:');
  old.pragma('foreign_keys = ON');
  apply(old, entries.filter((e) => e.idx <= 18));
  old.exec("INSERT INTO tasks (source, kind, title, sender, confidence, created_at) VALUES ('mail', 'action', 'a', 'x@y.nl', 0.9, 't'), ('mail', 'action', 'b', 'x@y.nl', 0.9, 't')");
  apply(old, entries.filter((e) => e.idx > 18));
  expect(old.prepare('SELECT source_ref AS r FROM tasks').all()).toEqual([{ r: null }, { r: null }]);
  old.exec("UPDATE tasks SET source_ref = 'r1' WHERE title = 'a'");
  expect(() => old.exec("UPDATE tasks SET source_ref = 'r1' WHERE title = 'b'")).toThrow(/UNIQUE/);
});

// Review B6: an appointment whose day has passed is done; it leaves "Vandaag & urgent" and the badge.
test('closePastAppointments closes open appointments before today (by start or day), and nothing else', async () => {
  const { db } = makeTestDb();
  const today = '2026-10-12';
  const past = (await insertTask(db, task(await mail(db), { startsAt: '2026-10-11T23:30' })))!;
  const pastDay = (await insertTask(db, task(await mail(db), { dueAt: '2026-10-10' })))!;
  const todays = (await insertTask(db, task(await mail(db), { startsAt: '2026-10-12T08:00' })))!;
  const overdue = (await insertTask(db, task(await mail(db), { kind: 'action', dueAt: '2026-10-01' })))!;
  const undated = (await insertTask(db, task(await mail(db))))!;
  const dismissed = (await insertTask(db, task(await mail(db), { startsAt: '2026-10-01T10:00' })))!;
  await setTaskStatus(db, dismissed, 'dismissed', NOW);
  expect((await closePastAppointments(db, today, NOW)).sort()).toEqual([past, pastDay].sort());
  expect((await listTasks(db, 'open')).map((t) => t.id).sort()).toEqual([todays, overdue, undated].sort());
  expect((await listTasks(db, 'done')).map((t) => [t.id, t.doneAt])).toEqual(expect.arrayContaining([[past, NOW.toISOString()], [pastDay, NOW.toISOString()]]));
  expect((await db.select().from(tasks)).find((t) => t.id === dismissed)?.status).toBe('dismissed');
  expect(await closePastAppointments(db, today, NOW)).toEqual([]);
});
