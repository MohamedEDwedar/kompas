import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { eq, like } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { alerts, tasks } from '@/data/schema';
import { useSession } from '@/state/session';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
import type { Db } from '@/data/db';
import { useAgenda, useAgendaWrites } from '../useAgenda';

// Spec 2026-10-05 §4: every Agenda write raises or moves the item's alert, asks for one reschedule and refreshes the list.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const mockReschedule = jest.fn();
jest.mock('@/services/notifications/Scheduler', () => ({ requestReschedule: (...a: unknown[]) => mockReschedule(...a) }));

const client = testQueryClient();
const wrapper = ({ children }: { children: ReactNode }) => createElement(() => withQueryClient(children, client));
const base = { source: 'mail', sender: 'praktijk@tandarts.nl', confidence: 1, createdAt: '2026-09-01T00:00:00Z' } as const;
const typed = { kind: 'appointment', title: 'Dentist', startsAt: '2099-01-05T10:00', endsAt: null, dueAt: null, dueTime: null, place: null, notes: null, alertMode: null } as const;

const agendaAlerts = () => mockDb.select().from(alerts).where(like(alerts.dedupeKey, 'agenda_alert:%'));
const titles = (h: { current: { a: ReturnType<typeof useAgenda> } }) => h.current.a?.sections.flatMap((s) => s.rows.map((r) => r.title)) ?? [];

async function setup() {
  const h = await renderHook(() => ({ w: useAgendaWrites(), a: useAgenda('all') }), { wrapper });
  await waitFor(() => expect(h.result.current.a).toBeDefined());
  return h;
}

beforeEach(() => {
  mockDb = makeTestDb().db;
  client.clear();
  mockReschedule.mockClear();
  useSession.setState({ demo: false, state: null, lang: 'en', demoKnown: true });
});
afterAll(() => useSession.setState({ demo: false, state: null, lang: 'en' }));

test('add: the row shows in the next read with its alert raised, and one reschedule is asked', async () => {
  const h = await setup();
  expect(titles(h.result)).toEqual([]);
  let id = 0;
  await act(async () => { id = await h.result.current.w.save(typed); });
  await settleQueries(client);
  await waitFor(() => expect(titles(h.result)).toEqual(['Dentist']));
  const rows = await agendaAlerts();
  expect(rows.map((a) => a.dedupeKey)).toEqual([`agenda_alert:${id}:2099-01-05T09:00`]); // a timed typed item: 1 hour before
  expect(mockReschedule).toHaveBeenCalledTimes(1);
});

test('edit: the alert moves with the item', async () => {
  const h = await setup();
  let id = 0;
  await act(async () => { id = await h.result.current.w.save(typed); });
  await act(async () => { await h.result.current.w.save({ id, startsAt: '2099-01-06T14:00', alertMode: '15m' }); });
  expect((await agendaAlerts()).map((a) => a.dedupeKey)).toEqual([`agenda_alert:${id}:2099-01-06T13:45`]);
  await settleQueries(client);
  await waitFor(() => expect(h.result.current.a!.sections.map((s) => s.title)).toEqual(['Tue 6 Jan']));
});

test('remove: a typed item is gone with its alert; a mail item becomes a dismissed tombstone', async () => {
  const h = await setup();
  let id = 0;
  await act(async () => { id = await h.result.current.w.save(typed); });
  await act(async () => { await h.result.current.w.remove(id); });
  expect(await mockDb.select().from(tasks).where(eq(tasks.id, id))).toEqual([]);
  expect(await agendaAlerts()).toEqual([]);
  await mockDb.insert(tasks).values({ ...base, kind: 'appointment', title: 'Controle', startsAt: '2099-02-01T09:00' });
  const [mail] = await mockDb.select().from(tasks).where(eq(tasks.source, 'mail'));
  await act(async () => { await h.result.current.w.remove(mail.id); });
  const [after] = await mockDb.select().from(tasks).where(eq(tasks.id, mail.id));
  expect(after.status).toBe('dismissed');
  await waitFor(() => expect(titles(h.result)).toEqual([]));
});

test('setDone drops the alert and takes the item out of the list; setDone(false) brings both back', async () => {
  const h = await setup();
  let id = 0;
  await act(async () => { id = await h.result.current.w.save({ ...typed, kind: 'action', startsAt: null, dueAt: '2099-01-05', dueTime: '10:00' }); });
  expect(await agendaAlerts()).toHaveLength(1);
  await act(async () => { await h.result.current.w.setDone(id, true); });
  expect(await agendaAlerts()).toHaveLength(0);
  await waitFor(() => expect(titles(h.result)).toEqual([]));
  await act(async () => { await h.result.current.w.setDone(id, false); });
  expect(await agendaAlerts()).toHaveLength(1);
  await waitFor(() => expect(titles(h.result)).toEqual(['Dentist']));
});

test('the demo asks for no reschedule', async () => {
  useSession.setState({ demo: true });
  const h = await renderHook(() => useAgendaWrites(), { wrapper });
  await act(async () => { await h.result.current.save(typed); });
  expect(mockReschedule).not.toHaveBeenCalled();
});
