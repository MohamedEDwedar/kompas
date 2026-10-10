import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertMailAccount, insertMessage } from '@/data/repos/mail';
import { insertTask, setTaskStatus } from '@/data/repos/tasks';
import { raiseAlert } from '@/data/repos/alerts';
import { alerts } from '@/data/schema';
import { useSession } from '@/state/session';
import type { Db } from '@/data/db';
import { loadTaskSources, mailUrl, taskLists, taskView, useOpenTaskCount, useTasks, type TaskSource } from '../useTasks';

// Nav drawer & mail triage Task 2: the drawer's "Te doen" badge.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

function run() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return renderHook(useOpenTaskCount, { wrapper });
}

beforeEach(() => {
  mockDb = makeTestDb().db;
});
afterAll(() => useSession.setState({ demo: false, state: null, lang: 'en' }));

test('demo shows four open items', async () => {
  useSession.setState({ demo: true });
  const { result } = await run();
  expect(result.current).toBe(4);
});

test('outside demo: the open tasks in the database', async () => {
  useSession.setState({ demo: false });
  const m = await insertMessage(mockDb, { mailAccountId: 1, messageId: 'a', sender: 'x@y.nl', subject: 'Afspraak', receivedAt: '2026-10-12T07:00:00.000Z' });
  await insertTask(mockDb, { source: 'mail', mailMessageId: m, kind: 'appointment', title: 'Afspraak', sender: 'x@y.nl', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: '2026-10-12T08:00:00.000Z' });
  const { result } = await run();
  await waitFor(() => expect(result.current).toBe(1));
});

// Task 8: "Open e-mail" goes to the message in the mailbox's own web app; a task whose mail row is gone has none.
test('mailUrl: Gmail by message id, Outlook by the encoded Graph id', () => {
  expect(mailUrl('gmail_api', '18c2f0a')).toBe('https://mail.google.com/mail/u/0/#all/18c2f0a');
  expect(mailUrl('graph', 'AAMk/AD+x=')).toBe('https://outlook.live.com/mail/0/inbox/id/AAMk%2FAD%2Bx%3D');
});

// Review B8: Gmail opens the mailbox the mail is in (not whichever is /u/0); a work or school Microsoft account
// cannot open outlook.live.com, so it gets Outlook on the web's deeplink.
test('mailUrl: Gmail by mailbox address; Outlook.com on outlook.live.com, a work or school account on outlook.office.com', () => {
  expect(mailUrl('gmail_api', '18c2f0a', 'jan.de.vries+x@gmail.com')).toBe('https://mail.google.com/mail/?authuser=jan.de.vries%2Bx%40gmail.com#all/18c2f0a');
  for (const a of ['me@outlook.com', 'me@hotmail.nl', 'me@live.nl', 'me@msn.com', 'me@outlook.be']) {
    expect(mailUrl('graph', 'AAMk/AD+x=', a)).toBe('https://outlook.live.com/mail/0/inbox/id/AAMk%2FAD%2Bx%3D');
  }
  expect(mailUrl('graph', 'AAMk/AD+x=', 'j.devries@bedrijf.nl')).toBe('https://outlook.office.com/mail/deeplink/read/AAMk%2FAD%2Bx%3D');
});

// Follow-up to B8: the kind read from the Microsoft sign-in decides; without one (connected earlier), the domain guess.
test('mailUrl for Outlook: the stored account kind decides; without one, the address domain', () => {
  expect(mailUrl('graph', 'AAMk/AD+x=', 'gezin@devries.nl', 'consumer')).toBe('https://outlook.live.com/mail/0/inbox/id/AAMk%2FAD%2Bx%3D');
  expect(mailUrl('graph', 'AAMk/AD+x=', 'me@outlook.com', 'work')).toBe('https://outlook.office.com/mail/deeplink/read/AAMk%2FAD%2Bx%3D');
  expect(mailUrl('graph', 'AAMk/AD+x=', 'j@bedrijf.nl', null)).toBe('https://outlook.office.com/mail/deeplink/read/AAMk%2FAD%2Bx%3D');
  expect(mailUrl('graph', 'AAMk/AD+x=', 'me@hotmail.com', null)).toBe('https://outlook.live.com/mail/0/inbox/id/AAMk%2FAD%2Bx%3D');
});

test('loadTaskSources carries each Microsoft mailbox\'s stored kind', async () => {
  const { setSetting } = require('@/data/repos/settings') as typeof import('@/data/repos/settings');
  const work = await insertMailAccount(mockDb, { provider: 'graph', address: 'me@outlook.com', display: 'me', status: 'connected', secretRef: 'w', createdAt: '2026-10-01T00:00:00.000Z' });
  const old = await insertMailAccount(mockDb, { provider: 'graph', address: 'j@bedrijf.nl', display: 'j', status: 'connected', secretRef: 'o', createdAt: '2026-10-01T00:00:00.000Z' });
  await setSetting(mockDb, `mail.accountKind.${work}`, 'work');
  const base = { source: 'mail' as const, kind: 'action' as const, sender: 'x@y.nl', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: '2026-10-12T08:00:00.000Z' };
  const a = await insertTask(mockDb, { ...base, mailMessageId: await insertMessage(mockDb, { mailAccountId: work, messageId: 'w-1', sender: 'x@y.nl', subject: 'a', receivedAt: 't' }), title: 'A', dueAt: '2026-10-13' });
  const b = await insertTask(mockDb, { ...base, mailMessageId: await insertMessage(mockDb, { mailAccountId: old, messageId: 'o-1', sender: 'x@y.nl', subject: 'b', receivedAt: 't' }), title: 'B', dueAt: '2026-10-14' });
  const { open } = await loadTaskSources(mockDb, new Date('2026-10-12T10:00:00.000Z'));
  expect(open.map((t) => [t.id, t.mail?.kind])).toEqual([[a, 'work'], [b, null]]);
  const rows = taskLists(open, [], new Date('2026-10-12T10:00:00.000Z'), 'nl').groups.flatMap((g) => g.rows.map((r) => r.openUrl));
  expect(rows).toEqual(['https://outlook.office.com/mail/deeplink/read/w-1', 'https://outlook.office.com/mail/deeplink/read/o-1']);
});

test('loadTaskSources joins each task to its mail row and mailbox; a task without one has no link', async () => {
  const gmail = await insertMailAccount(mockDb, { provider: 'gmail_api', address: 'me@gmail.com', display: 'me', status: 'connected', secretRef: 'g', createdAt: '2026-10-01T00:00:00.000Z' });
  const outlook = await insertMailAccount(mockDb, { provider: 'graph', address: 'me@outlook.com', display: 'me', status: 'connected', secretRef: 'o', createdAt: '2026-10-01T00:00:00.000Z' });
  const m1 = await insertMessage(mockDb, { mailAccountId: gmail, messageId: 'g-1', sender: 'x@y.nl', subject: 'a', receivedAt: '2026-10-12T07:00:00.000Z' });
  const m2 = await insertMessage(mockDb, { mailAccountId: outlook, messageId: 'o/2', sender: 'x@y.nl', subject: 'b', receivedAt: '2026-10-12T07:00:00.000Z' });
  const base = { source: 'mail' as const, kind: 'action' as const, sender: 'x@y.nl', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: '2026-10-12T08:00:00.000Z' };
  const a = await insertTask(mockDb, { ...base, mailMessageId: m1, title: 'A', dueAt: '2026-10-13' });
  const b = await insertTask(mockDb, { ...base, mailMessageId: m2, title: 'B', dueAt: '2026-10-14' });
  const c = await insertTask(mockDb, { ...base, mailMessageId: null, title: 'C', dueAt: '2026-10-15' });
  await setTaskStatus(mockDb, c!, 'done', new Date('2026-10-12T09:00:00.000Z'));
  const { open, done } = await loadTaskSources(mockDb);
  expect(open.map((t) => [t.id, t.mail])).toEqual([[a, { provider: 'gmail_api', messageId: 'g-1', address: 'me@gmail.com', kind: null }], [b, { provider: 'graph', messageId: 'o/2', address: 'me@outlook.com', kind: null }]]);
  expect(done.map((t) => [t.id, t.mail])).toEqual([[c, null]]);
  const lists = taskLists(open, done, new Date('2026-10-12T10:00:00.000Z'), 'nl');
  expect(lists.groups.flatMap((g) => g.rows.map((r) => r.openUrl))).toEqual(['https://mail.google.com/mail/?authuser=me%40gmail.com#all/g-1', 'https://outlook.live.com/mail/0/inbox/id/o%2F2']);
  expect(lists.done[0].openUrl).toBeNull();
});

test('useTasks in the demo: the prototype\'s four open items and two done', async () => {
  useSession.setState({ demo: true, lang: 'nl' });
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const { result } = await renderHook(useTasks, { wrapper });
  expect(result.current?.groups.map((g) => [g.key, g.rows.map((r) => r.title)])).toEqual([
    ['today', ['Paspoort verlengen — afspraak maken']],
    ['week', ['Tandarts — controle', 'Formulier school terugsturen']],
    ['nodate', ['Huurverhoging bekijken']],
  ]);
  expect(result.current?.groups[0].rows[0].chips).toEqual(['urgent']);
  expect(result.current?.groups[1].rows[1].chips).toEqual(['check']);
  expect(result.current?.done).toHaveLength(2);
});

// Review B5: an appointment known by its day only is "op 14 okt", not "uiterlijk 14 okt"; an action keeps "uiterlijk".
test('taskView: a day-only appointment reads "op <day>" (vandaag / morgen when near); an action "uiterlijk <day>"', () => {
  const base: TaskSource = { id: 1, kind: 'appointment', title: 'APK-keuring', summary: null, sender: 'apk@garage.nl', startsAt: null, endsAt: null, dueAt: '2026-10-14', place: null, urgency: 0, needsCheck: 0, change: null, mail: null };
  const today = '2026-10-12';
  expect(taskView(base, today, 'nl')).toMatchObject({ meta: 'Garage · op 14 okt', when: '14 okt', due: null });
  expect(taskView(base, today, 'en')).toMatchObject({ meta: 'Garage · on 14 Oct', when: '14 Oct', due: null });
  expect(taskView(base, today, 'ar').meta).toBe('Garage · في ١٤ أكتوبر');
  expect(taskView({ ...base, dueAt: '2026-10-13' }, today, 'nl')).toMatchObject({ meta: 'Garage · morgen', when: 'morgen' });
  expect(taskView({ ...base, kind: 'action' }, today, 'nl')).toMatchObject({ meta: 'Garage · uiterlijk 14 okt', when: null, due: '14 okt' });
  expect(taskView({ ...base, kind: 'action' }, today, 'en').meta).toBe('Garage · by 14 Oct');
});

// Review B6: a past appointment closes itself when the list or the badge is read, and loses its pending reminders.
test('a past appointment is done when the tasks are read: under Gedaan, out of the badge, its reminder gone', async () => {
  useSession.setState({ demo: false });
  const now = new Date('2026-10-12T08:00:00.000Z');
  jest.useFakeTimers({ now, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask'] });
  try {
    const base = { source: 'mail' as const, mailMessageId: null, kind: 'appointment' as const, sender: 'x@y.nl', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: '2026-10-01T08:00:00.000Z' };
    const past = (await insertTask(mockDb, { ...base, title: 'Gisteren', startsAt: '2026-10-11T10:00' }))!;
    await insertTask(mockDb, { ...base, title: 'Morgen', startsAt: '2026-10-13T10:00' });
    await raiseAlert(mockDb, { kind: 'appointment_soon', dedupeKey: `appointment_soon:${past}:2026-10-11`, severity: 'info', payload: {}, scheduleAt: '2026-10-20T18:00:00', route: '/agenda?filter=todos' }, now);
    const { result } = await run();
    await waitFor(() => expect(result.current).toBe(1));
    const { open, done } = await loadTaskSources(mockDb, now);
    expect(open.map((t) => t.title)).toEqual(['Morgen']);
    expect(done.map((t) => t.title)).toEqual(['Gisteren']);
    expect((await mockDb.query.tasks.findFirst({ where: (t, { eq }) => eq(t.id, past) }))?.doneAt).toBe(now.toISOString());
    expect(await mockDb.select().from(alerts)).toEqual([]);
  } finally {
    jest.useRealTimers();
  }
});

test('K10: the day is marked closed only after closing succeeded, and concurrent callers share one run', async () => {
  const { closePastTasksDaily } = require('../useTasks') as typeof import('../useTasks');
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
