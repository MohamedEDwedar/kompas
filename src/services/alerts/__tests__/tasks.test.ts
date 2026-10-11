import { makeTestDb } from '@/data/__tests__/testDb';
import { countUnreadAlerts, listAlerts, localStamp, raiseAlert, scheduledCandidates } from '@/data/repos/alerts';
import { alertTime, inboxRows } from '@/hooks/useInbox';
import { planNotifications } from '@/services/notifications/plan';
import { DEFAULT_NOTIFICATION_SETTINGS } from '@/services/notifications/settings';
import { getTask, insertTask, setTaskStatus, updateTask, type NewTask, type TaskRow } from '@/data/repos/tasks';
import { alerts } from '@/data/schema';
import type { Db } from '@/data/db';
import { amsterdamStamp } from '@/lib/dates';
import { alertCopy } from '../copy';
import { alertsForTask, dropTaskAlerts, onTaskSaved } from '../tasks';

// Nav drawer & mail triage Task 7 (spec §4.5): an urgent "Te doen" item and the evening before an appointment.
// Monday 12 Oct 2026, 10:00 in Amsterdam (CEST, UTC+2).
const NOW = new Date('2026-10-12T08:00:00.000Z');

function task(o: Partial<NewTask> = {}): NewTask {
  return {
    source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Controle tandarts', sender: 'praktijk@tandarts.nl',
    startsAt: null, endsAt: null, dueAt: null, place: null, urgency: 0, confidence: 0.9, needsCheck: 0, change: null,
    createdAt: NOW.toISOString(), ...o,
  };
}
async function add(db: Db, o: Partial<NewTask> = {}): Promise<TaskRow> {
  const id = (await insertTask(db, task(o)))!;
  return (await getTask(db, id))!;
}
// Spec §4.5: task_urgent is an inbox message and a notification — due a minute after it is raised (the scheduler
// only takes future times), so quiet hours still apply. Review B7: in Amsterdam wall-clock time, like appointment_soon.
const soon = (now: Date) => `${amsterdamStamp(new Date(now.getTime() + 60_000))}:00`;
const rows = async (db: Db) => (await db.select().from(alerts)).map((a) => ({ kind: a.kind, dedupeKey: a.dedupeKey, severity: a.severity, scheduledFor: a.scheduledFor, payload: JSON.parse(a.payloadJson) }));

test('an action at urgency 3 raises one task_urgent for the inbox and a notification, once', async () => {
  const { db } = makeTestDb();
  const t = await add(db, { kind: 'action', title: 'Machtiging terugsturen', urgency: 3 });
  await alertsForTask(db, t, NOW);
  await alertsForTask(db, t, NOW);
  expect(await rows(db)).toEqual([{
    kind: 'task_urgent', dedupeKey: `task_urgent:${t.id}`, severity: 'warn', scheduledFor: soon(NOW),
    payload: { taskId: t.id, title: 'Machtiging terugsturen', sender: 'praktijk@tandarts.nl', startsAt: null, dueAt: null, kind: 'action', route: `/agenda?item=${t.id}` },
  }]);
});

test('task_urgent and appointment_soon are both scheduled in Amsterdam wall-clock time, whatever the device zone', async () => {
  const { db } = makeTestDb();
  const t = await add(db, { startsAt: '2026-10-13T16:00' });
  await alertsForTask(db, t, NOW); // 08:00 UTC = 10:00 in Amsterdam; the test host runs in UTC
  expect((await rows(db)).map((a) => [a.kind, a.scheduledFor])).toEqual([['task_urgent', '2026-10-12T10:01:00'], ['appointment_soon', '2026-10-12T18:00:00']]);
});

test('a new urgent task is one notification candidate; in quiet hours it waits for their end', async () => {
  const { db } = makeTestDb();
  const late = new Date(2026, 9, 12, 23, 30); // device-local 23:30, inside the default 22:00–07:00
  const t = await add(db, { kind: 'action', urgency: 3 });
  await alertsForTask(db, t, late);
  const cands = await scheduledCandidates(db, late);
  expect(cands.map((c) => [c.kind, c.route])).toEqual([['task_urgent', `/agenda?item=${t.id}`]]);
  const [planned, ...rest] = planNotifications(cands.map((c) => ({ ...c, kind: 'task_urgent' as const })), { now: late, settings: DEFAULT_NOTIFICATION_SETTINGS });
  expect(rest).toEqual([]);
  expect(planned).toMatchObject({ kind: 'task_urgent', channel: 'kompas-warn', route: `/agenda?item=${t.id}` });
  expect(planned.fireAt).toEqual(new Date(2026, 9, 13, 7, 0));
  const noon = new Date('2026-10-13T10:00:00.000Z'); // 12:00 in Amsterdam; the phone reads scheduled_for as its (Amsterdam) wall clock
  const u = await add(db, { kind: 'action', urgency: 3, title: 'midday' });
  await alertsForTask(db, u, noon);
  const p2 = planNotifications((await scheduledCandidates(db, noon)).filter((c) => c.payload.taskId === u.id).map((c) => ({ ...c, kind: 'task_urgent' as const })), { now: noon, settings: DEFAULT_NOTIFICATION_SETTINGS });
  expect(p2.map((x) => x.fireAt)).toEqual([new Date(2026, 9, 13, 12, 1)]);
});

// Task 8b: the notification waits a minute (and for quiet hours), the inbox row does not.
test('task_urgent raised at 12:00 is in the inbox (and the unread count) at 12:00; its notification is still 12:01', async () => {
  const { db } = makeTestDb();
  const noon = new Date('2026-10-13T10:00:00.000Z'); // 12:00 in Amsterdam; the phone reads scheduled_for as its (Amsterdam) wall clock
  const t = await add(db, { kind: 'action', urgency: 3, title: 'Machtiging terugsturen' });
  await alertsForTask(db, t, noon);
  // Another kind scheduled in the future keeps waiting for its time.
  await raiseAlert(db, { kind: 'appointment_soon', dedupeKey: 'appointment_soon:99:2026-10-14', severity: 'info', payload: {}, scheduleAt: '2026-10-13T18:00:00', route: '/agenda?filter=todos' }, noon);
  const shown = inboxRows(await listAlerts(db), { now: noon, lang: 'nl', demo: false });
  expect(shown.map((r) => [r.kind, r.title])).toEqual([['task_urgent', 'Vandaag regelen: Machtiging terugsturen']]);
  // Its time is when it was raised, not the notification's minute.
  expect(shown[0].time).toBe(alertTime(noon.toISOString(), noon, 'nl'));
  expect(await countUnreadAlerts(db, noon)).toBe(1);
  const cands = await scheduledCandidates(db, noon);
  expect(cands.filter((c) => c.kind === 'task_urgent').map((c) => c.scheduleAt)).toEqual(['2026-10-13T12:01:00']);
  const planned = planNotifications(cands.filter((c) => c.kind === 'task_urgent').map((c) => ({ ...c, kind: 'task_urgent' as const })), { now: noon, settings: DEFAULT_NOTIFICATION_SETTINGS });
  expect(planned.map((x) => x.fireAt)).toEqual([new Date(2026, 9, 13, 12, 1)]);
});

test('in quiet hours task_urgent is in the inbox at once; the notification still waits for their end', async () => {
  const { db } = makeTestDb();
  const late = new Date(2026, 9, 12, 23, 30);
  const t = await add(db, { kind: 'action', urgency: 3 });
  await alertsForTask(db, t, late);
  expect(inboxRows(await listAlerts(db), { now: late, lang: 'en', demo: false }).map((r) => r.kind)).toEqual(['task_urgent']);
  const [planned] = planNotifications((await scheduledCandidates(db, late)).map((c) => ({ ...c, kind: 'task_urgent' as const })), { now: late, settings: DEFAULT_NOTIFICATION_SETTINGS });
  expect(planned.fireAt).toEqual(new Date(2026, 9, 13, 7, 0));
});

test('an action due this week (urgency 2) raises nothing', async () => {
  const { db } = makeTestDb();
  await alertsForTask(db, await add(db, { kind: 'action', urgency: 2 }), NOW);
  expect(await rows(db)).toEqual([]);
});

test('an appointment 30 h away: task_urgent now, and appointment_soon at 18:00 Amsterdam the evening before', async () => {
  const { db } = makeTestDb();
  const t = await add(db, { startsAt: '2026-10-13T16:00' }); // Tuesday 16:00 local = 30 h after Monday 10:00
  await alertsForTask(db, t, NOW);
  const r = await rows(db);
  expect(r.map((a) => [a.kind, a.dedupeKey, a.severity, a.scheduledFor])).toEqual([
    ['task_urgent', `task_urgent:${t.id}`, 'warn', soon(NOW)],
    ['appointment_soon', `appointment_soon:${t.id}:2026-10-13`, 'info', '2026-10-12T18:00:00'],
  ]);
  expect(r[1].payload).toEqual({ taskId: t.id, title: 'Controle tandarts', sender: 'praktijk@tandarts.nl', startsAt: '2026-10-13T16:00', dueAt: null, kind: 'appointment', route: `/agenda?item=${t.id}` });
});

test('an appointment 5 days away: only appointment_soon', async () => {
  const { db } = makeTestDb();
  const t = await add(db, { startsAt: '2026-10-17T09:15', urgency: 3 });
  await alertsForTask(db, t, NOW);
  expect((await rows(db)).map((a) => [a.kind, a.dedupeKey, a.scheduledFor])).toEqual([['appointment_soon', `appointment_soon:${t.id}:2026-10-17`, '2026-10-16T18:00:00']]);
});

// Review Focus 2: the clocks go back on Sunday 25 Oct 2026 (the last Sunday of October).
test('across the DST change: an appointment on Monday 26 Oct is reminded on Sunday 25 Oct at 18:00 local', async () => {
  const { db } = makeTestDb();
  const t = await add(db, { startsAt: '2026-10-26T10:30' });
  await alertsForTask(db, t, new Date('2026-10-20T08:00:00.000Z'));
  expect((await rows(db)).map((a) => [a.kind, a.dedupeKey, a.scheduledFor])).toEqual([['appointment_soon', `appointment_soon:${t.id}:2026-10-26`, '2026-10-25T18:00:00']]);
});

test('across the DST change: the 48 hours are real hours, not wall-clock hours', async () => {
  const { db } = makeTestDb();
  const sat = new Date('2026-10-24T18:00:00.000Z'); // Saturday 20:00 CEST
  const far = await add(db, { startsAt: '2026-10-26T19:30' }); // Monday 19:30 CET = 48.5 h later (47.5 h on the wall clock)
  const near = await add(db, { startsAt: '2026-10-26T18:30' }); // 47.5 h later
  await alertsForTask(db, far, sat);
  await alertsForTask(db, near, sat);
  expect((await rows(db)).filter((a) => a.kind === 'task_urgent').map((a) => a.dedupeKey)).toEqual([`task_urgent:${near.id}`]);
});

test('an appointment tomorrow morning found after 18:00: task_urgent only; a past appointment: nothing', async () => {
  const { db } = makeTestDb();
  const evening = new Date('2026-10-12T18:30:00.000Z'); // Monday 20:30 local
  const t = await add(db, { startsAt: '2026-10-13T09:00' });
  await alertsForTask(db, t, evening);
  expect((await rows(db)).map((a) => a.kind)).toEqual(['task_urgent']);
  const past = await add(db, { startsAt: '2026-10-12T09:00' });
  await alertsForTask(db, past, evening);
  expect(await rows(db)).toHaveLength(1);
});

// Review B5: an appointment known by its day only (stored as due_at) is reminded the evening before too.
test('an appointment with a day but no time, 5 days away: appointment_soon at 18:00 the evening before', async () => {
  const { db } = makeTestDb();
  const t = await add(db, { dueAt: '2026-10-17' });
  await alertsForTask(db, t, NOW);
  const r = await rows(db);
  expect(r.map((a) => [a.kind, a.dedupeKey, a.scheduledFor])).toEqual([['appointment_soon', `appointment_soon:${t.id}:2026-10-17`, '2026-10-16T18:00:00']]);
  expect(r[0].payload).toEqual({ taskId: t.id, title: 'Controle tandarts', sender: 'praktijk@tandarts.nl', startsAt: null, dueAt: '2026-10-17', kind: 'appointment', route: `/agenda?item=${t.id}` });
});

test('a day-only appointment tomorrow or today is urgent now (tomorrow\'s also reminded tonight); yesterday\'s raises nothing', async () => {
  const { db } = makeTestDb();
  const tomorrow = await add(db, { dueAt: '2026-10-13' });
  await alertsForTask(db, tomorrow, NOW);
  expect((await rows(db)).map((a) => [a.kind, a.dedupeKey])).toEqual([['task_urgent', `task_urgent:${tomorrow.id}`], ['appointment_soon', `appointment_soon:${tomorrow.id}:2026-10-13`]]);
  const today = await add(db, { dueAt: '2026-10-12' });
  await alertsForTask(db, today, NOW);
  expect((await rows(db)).filter((a) => a.payload.taskId === today.id).map((a) => a.kind)).toEqual(['task_urgent']);
  const past = await add(db, { dueAt: '2026-10-11' });
  await alertsForTask(db, past, NOW);
  expect((await rows(db)).filter((a) => a.payload.taskId === past.id)).toEqual([]);
});

test('an action with a due day is still reminded only when urgent', async () => {
  const { db } = makeTestDb();
  await alertsForTask(db, await add(db, { kind: 'action', dueAt: '2026-10-13', urgency: 2 }), NOW);
  expect(await rows(db)).toEqual([]);
});

test('dropTaskAlerts removes the pending reminder of this task only', async () => {
  const { db } = makeTestDb();
  const t = await add(db, { startsAt: '2026-10-13T16:00' });
  await alertsForTask(db, t, NOW);
  const other = `appointment_soon:${t.id}1:2026-10-20`; // task 11, 12, … share the prefix without the colon
  await raiseAlert(db, { kind: 'appointment_soon', dedupeKey: other, severity: 'info', payload: {}, scheduleAt: '2026-10-19T18:00:00', route: '/agenda?filter=todos' }, NOW);
  await dropTaskAlerts(db, t.id, NOW);
  expect((await rows(db)).map((a) => a.dedupeKey).sort()).toEqual([other, `task_urgent:${t.id}`].sort());
});

test('re-evaluation: a moved appointment gets its new reminder; a cancelled, done or dismissed one loses it', async () => {
  const { db } = makeTestDb();
  const t = await add(db, { startsAt: '2026-10-17T09:15' });
  await alertsForTask(db, t, NOW);
  await updateTask(db, t.id, { change: 'changed', startsAt: '2026-10-19T11:00' });
  await onTaskSaved(db, t.id, NOW);
  expect((await rows(db)).map((a) => [a.dedupeKey, a.scheduledFor])).toEqual([[`appointment_soon:${t.id}:2026-10-19`, '2026-10-18T18:00:00']]);

  await updateTask(db, t.id, { change: 'cancelled' });
  await onTaskSaved(db, t.id, NOW);
  expect(await rows(db)).toEqual([]);

  for (const status of ['done', 'dismissed'] as const) {
    const u = await add(db, { startsAt: '2026-10-17T09:15', title: status });
    await alertsForTask(db, u, NOW);
    await setTaskStatus(db, u.id, status, NOW);
    await onTaskSaved(db, u.id, NOW);
    expect((await rows(db)).filter((a) => a.payload.taskId === u.id)).toEqual([]);
  }
});

test('onTaskSaved ignores a task that no longer exists', async () => {
  const { db } = makeTestDb();
  await expect(onTaskSaved(db, 999, NOW)).resolves.toBeUndefined();
});

describe('copy', () => {
  const soon = { taskId: 1, title: 'Controle tandarts', sender: 'praktijk@tandarts.nl', startsAt: '2026-10-13T10:30', kind: 'appointment' };
  const action = { taskId: 2, title: 'Machtiging terugsturen', sender: 'post@utrecht.nl', startsAt: null, kind: 'action' };

  test('appointment_soon in nl, en and ar; the time keeps Latin digits and is isolated in Arabic', () => {
    expect(alertCopy('appointment_soon', soon, 'nl')).toEqual({ title: 'Afspraak morgen: Controle tandarts om 10:30', body: 'Uit een mail van Tandarts.', action: null });
    expect(alertCopy('appointment_soon', soon, 'en')).toEqual({ title: 'Appointment tomorrow: Controle tandarts at 10:30', body: 'In an e-mail from Tandarts.', action: null });
    expect(alertCopy('appointment_soon', soon, 'ar')).toEqual({ title: 'موعد غدًا: Controle tandarts الساعة ⁦١٠:٣٠⁩', body: 'في بريد إلكتروني من Tandarts.', action: null });
  });

  test('task_urgent for an action and for an appointment, in nl, en and ar', () => {
    expect(alertCopy('task_urgent', action, 'nl').title).toBe('Vandaag regelen: Machtiging terugsturen');
    expect(alertCopy('task_urgent', action, 'en').title).toBe('To do today: Machtiging terugsturen');
    expect(alertCopy('task_urgent', action, 'ar').title).toBe('للإنجاز اليوم: Machtiging terugsturen');
    expect(alertCopy('task_urgent', action, 'en').body).toBe('In an e-mail from Utrecht.');
    expect(alertCopy('task_urgent', soon, 'nl').title).toBe('Afspraak op dinsdag 13 okt: Controle tandarts om 10:30');
    expect(alertCopy('task_urgent', soon, 'en').title).toBe('Appointment on Tuesday 13 Oct: Controle tandarts at 10:30');
    expect(alertCopy('task_urgent', soon, 'ar').title).toBe('موعد يوم الثلاثاء ١٣ أكتوبر: Controle tandarts الساعة ⁦١٠:٣٠⁩');
  });

  test('a day-only appointment: tomorrow without a time, and on its weekday and day', () => {
    const day = { taskId: 3, title: 'APK-keuring', sender: 'apk@garage.nl', startsAt: null, dueAt: '2026-10-13', kind: 'appointment' };
    expect(alertCopy('appointment_soon', day, 'nl').title).toBe('Afspraak morgen: APK-keuring');
    expect(alertCopy('appointment_soon', day, 'en').title).toBe('Appointment tomorrow: APK-keuring');
    expect(alertCopy('appointment_soon', day, 'ar').title).toBe('موعد غدًا: APK-keuring');
    expect(alertCopy('task_urgent', day, 'nl').title).toBe('Afspraak op dinsdag 13 okt: APK-keuring');
    expect(alertCopy('task_urgent', day, 'en').title).toBe('Appointment on Tuesday 13 Oct: APK-keuring');
    expect(alertCopy('task_urgent', day, 'ar').title).toBe('موعد يوم الثلاثاء ١٣ أكتوبر: APK-keuring');
  });

  test('the sender is a proper name: never translated, in the title fallback nor in the body', () => {
    const gemeente = { ...action, title: '', sender: 'post@gemeente.nl' };
    expect(alertCopy('task_urgent', gemeente, 'en')).toEqual({ title: 'To do today: Mail from Gemeente', body: 'In an e-mail from Gemeente.', action: null });
    expect(alertCopy('task_urgent', gemeente, 'ar')).toEqual({ title: 'للإنجاز اليوم: بريد من Gemeente', body: 'في بريد إلكتروني من Gemeente.', action: null });
  });

  test('an empty stored title is named after the sender', () => {
    const blank = { ...action, title: '' };
    expect(alertCopy('task_urgent', blank, 'nl').title).toBe('Vandaag regelen: Mail van Utrecht');
    expect(alertCopy('task_urgent', blank, 'en').title).toBe('To do today: Mail from Utrecht');
    expect(alertCopy('task_urgent', blank, 'ar').title).toBe('للإنجاز اليوم: بريد من Utrecht');
  });
});
