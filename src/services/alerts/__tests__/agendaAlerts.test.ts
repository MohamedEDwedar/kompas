import { makeTestDb } from '@/data/__tests__/testDb';
import { alerts, tasks } from '@/data/schema';
import { addManualTask, deleteTask, editTask, getTask, insertTask } from '@/data/repos/tasks';
import { eq } from 'drizzle-orm';
import { alertsForTask, dropTaskAlerts, reconcileAgendaAlerts } from '../tasks';
import { alertCopy } from '../copy';

const NOW = new Date('2026-10-05T08:00:00Z'); // 10:00 Amsterdam
type Db = Awaited<ReturnType<typeof makeTestDb>>['db'];
const rows = async (db: Db) => db.select().from(alerts);
const mailAppointment = (db: Db) => insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Tandarts', sender: 'p@t.nl', startsAt: '2026-10-12T10:30', endsAt: null, dueAt: null, place: null, urgency: 0, confidence: 0.9, needsCheck: 0, change: null, createdAt: NOW.toISOString(), sourceRef: 'r' });

test('a typed timed item raises one agenda_alert 1 h before, scheduled on the wall clock, routed to the Agenda', async () => {
  const { db } = makeTestDb();
  const id = await addManualTask(db, { kind: 'appointment', title: 'Dentist', startsAt: '2026-10-08T10:30' }, NOW);
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  const [a] = await rows(db);
  expect(a).toMatchObject({ kind: 'agenda_alert', dedupeKey: `agenda_alert:${id}:2026-10-08T09:30`, scheduledFor: '2026-10-08T09:30:00' });
  expect(JSON.parse(a.payloadJson).route).toBe(`/agenda?item=${id}`);
});

test('moving the item moves the alert: the pending one is dropped and a new one raised', async () => {
  const { db } = makeTestDb();
  const id = await addManualTask(db, { kind: 'appointment', title: 'Dentist', startsAt: '2026-10-08T10:30' }, NOW);
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  await editTask(db, id, { startsAt: '2026-10-09T10:30' }, NOW);
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  expect((await rows(db)).map((a) => a.scheduledFor)).toEqual(['2026-10-09T09:30:00']);
});

test('none, done, and an alert already in the past raise nothing', async () => {
  const { db } = makeTestDb();
  const none = await addManualTask(db, { kind: 'appointment', title: 'a', startsAt: '2026-10-08T10:30', alertMode: 'none' }, NOW);
  const past = await addManualTask(db, { kind: 'appointment', title: 'b', startsAt: '2026-10-05T10:30' }, NOW); // 09:30 has passed
  const done = await addManualTask(db, { kind: 'action', title: 'c', dueAt: '2026-10-08' }, NOW);
  await db.update(tasks).set({ status: 'done' }).where(eq(tasks.id, done));
  for (const id of [none, past, done]) await alertsForTask(db, (await getTask(db, id))!, NOW);
  expect(await rows(db)).toEqual([]);
});

test('dropTaskAlerts removes the pending agenda alert', async () => {
  const { db } = makeTestDb();
  const id = await addManualTask(db, { kind: 'action', title: 'Call', dueAt: '2026-10-08' }, NOW);
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  expect((await rows(db)).length).toBe(1);
  await dropTaskAlerts(db, id, NOW);
  expect(await rows(db)).toEqual([]);
});

test('a mail appointment keeps appointment_soon until the owner picks an alert, then agenda_alert replaces it', async () => {
  const { db } = makeTestDb();
  const id = (await mailAppointment(db))!;
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  expect((await rows(db)).map((a) => a.kind)).toEqual(['appointment_soon']);
  await editTask(db, id, { alertMode: '1h' }, NOW);
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  expect((await rows(db)).map((a) => a.kind)).toEqual(['agenda_alert']);
});

test('the mail alerts open the item itself (E2), not the to-dos filter that hides appointments', async () => {
  const { db } = makeTestDb();
  const id = (await mailAppointment(db))!;
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  expect(JSON.parse((await rows(db))[0].payloadJson).route).toBe(`/agenda?item=${id}`);
});

test('the notification copy is the title and the time, never the notes', () => {
  const copy = alertCopy('agenda_alert', { taskId: 1, title: 'Dentist', kind: 'appointment', startsAt: '2026-10-08T10:30', dueAt: null, dueTime: null, place: 'Centrum', sender: '' }, 'en');
  expect(copy.title).toBe('Dentist');
  expect(copy.body).toContain('10:30');
  expect(copy.body).toContain('Centrum');
});

describe('the notification copy in NL and AR (U1): no English words left in the body', () => {
  const base = { taskId: 1, title: 'Tandarts', kind: 'appointment', startsAt: null, dueAt: null, dueTime: null, place: null, sender: '' } as const;
  const hasLatinWord = (s: string) => /\b(on|at|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/.test(s);
  test.each(['nl', 'ar'] as const)('%s: an all-day item and a timed one', (lang) => {
    const allDay = alertCopy('agenda_alert', { ...base, dueAt: '2026-10-12' }, lang);
    const timed = alertCopy('agenda_alert', { ...base, startsAt: '2026-10-12T10:30' }, lang);
    expect(hasLatinWord(allDay.body)).toBe(false);
    expect(hasLatinWord(timed.body)).toBe(false);
    expect(allDay.body).not.toBe(alertCopy('agenda_alert', { ...base, dueAt: '2026-10-12' }, 'en').body);
  });
  test('nl all-day reads "op 12 okt"', () => expect(alertCopy('agenda_alert', { ...base, dueAt: '2026-10-12' }, 'nl').body).toBe('op 12 okt'));
});

describe('reconcile (ruling 7a): agenda_alert matches every open task that has an alert', () => {
  test('a typed task that arrived without an alert (from the household, or edited elsewhere) gets one; a second run changes nothing', async () => {
    const { db } = makeTestDb();
    const id = await addManualTask(db, { kind: 'appointment', title: 'Dentist', startsAt: '2026-10-08T10:30' }, NOW); // no alertsForTask call: it came in by the share step
    expect(await reconcileAgendaAlerts(db, NOW)).toBe(1);
    expect((await rows(db)).map((a) => a.dedupeKey)).toEqual([`agenda_alert:${id}:2026-10-08T09:30`]);
    expect(await reconcileAgendaAlerts(db, NOW)).toBe(0);
  });

  test('an alert whose item moved, was finished or was removed is dropped; a mail item without a chosen alert gets its appointment_soon back', async () => {
    const { db } = makeTestDb();
    const moved = await addManualTask(db, { kind: 'appointment', title: 'a', startsAt: '2026-10-08T10:30' }, NOW);
    const done = await addManualTask(db, { kind: 'action', title: 'b', dueAt: '2026-10-09' }, NOW);
    const gone = await addManualTask(db, { kind: 'action', title: 'c', dueAt: '2026-10-09' }, NOW);
    const mail = (await mailAppointment(db))!;
    await editTask(db, mail, { alertMode: '1h' }, NOW);
    await reconcileAgendaAlerts(db, NOW);
    expect(await rows(db)).toHaveLength(4);
    await db.update(tasks).set({ startsAt: '2026-10-09T10:30' }).where(eq(tasks.id, moved)); // changed elsewhere
    await db.update(tasks).set({ status: 'done' }).where(eq(tasks.id, done));
    await deleteTask(db, gone, NOW);
    await db.update(tasks).set({ alertMode: null }).where(eq(tasks.id, mail));
    expect(await reconcileAgendaAlerts(db, NOW)).toBeGreaterThan(0);
    expect((await rows(db)).map((a) => a.dedupeKey).sort()).toEqual([`agenda_alert:${moved}:2026-10-09T09:30`, `appointment_soon:${mail}:2026-10-12`]);
    expect(await reconcileAgendaAlerts(db, NOW)).toBe(0); // S2: the second run fixes nothing
  });

  test('a cancelled mail item has no alert', async () => {
    const { db } = makeTestDb();
    const id = (await mailAppointment(db))!;
    await editTask(db, id, { alertMode: '1h' }, NOW);
    await reconcileAgendaAlerts(db, NOW);
    await db.update(tasks).set({ change: 'cancelled' }).where(eq(tasks.id, id));
    await reconcileAgendaAlerts(db, NOW);
    expect(await rows(db)).toEqual([]);
  });
});
