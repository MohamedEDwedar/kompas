import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { deleteTask } from '@/data/repos/tasks';
import { tasks } from '@/data/schema';
import { useSession } from '@/state/session';
import type { Db } from '@/data/db';
import { useAgenda, useAgendaItem, useAgendaPast } from '../useAgenda';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } }) }, children);
const base = { source: 'manual', sender: '', confidence: 1, createdAt: '2026-09-01T00:00:00Z' } as const;

beforeEach(() => {
  mockDb = makeTestDb().db;
  useSession.setState({ demo: false, state: null, lang: 'en', demoKnown: true });
});
afterEach(() => { jest.useRealTimers(); });
afterAll(() => useSession.setState({ demo: false, state: null, lang: 'en' }));

test('Past lists done to-dos and past appointments (closed on read), never an upcoming or dismissed one', async () => {
  await mockDb.insert(tasks).values([
    { ...base, kind: 'appointment', title: 'long ago', startsAt: '2026-09-10T19:00' },
    { ...base, kind: 'action', title: 'ticked', dueAt: '2026-09-12', status: 'done', doneAt: '2026-09-20T10:00:00Z' },
    { ...base, kind: 'action', title: 'gone', status: 'dismissed' },
    { ...base, kind: 'action', title: 'open to-do' },
    { ...base, kind: 'appointment', title: 'next year', startsAt: '2031-01-01T10:00' },
  ]);
  const { result } = await renderHook(() => useAgendaPast(true), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(result.current.data!.map((r) => r.title).sort()).toEqual(['long ago', 'ticked']);
  expect(result.current.data!.find((r) => r.title === 'ticked')).toMatchObject({ tick: true, done: true, tone: 'past', sub: 'Added by hand' });
  expect(result.current.data!.find((r) => r.title === 'long ago')!.sub).toBe('10 Sep 19:00 · Added by hand');
});

test('the demo Agenda is the frame: six sections for the full day, none when empty, only to-dos when filtered', async () => {
  useSession.setState({ demo: true, state: null });
  const full = await renderHook(() => useAgenda('all'), { wrapper });
  expect(full.result.current!.sections.map((s) => s.title)).toEqual(['Overdue', 'Today', 'Tomorrow', 'Thu 8 Oct', 'Mon 12 Oct', 'No date']);
  expect(full.result.current!.pastCount).toBe(3);
  const todos = await renderHook(() => useAgenda('todos'), { wrapper });
  expect(todos.result.current!.sections.flatMap((s) => s.rows).every((r) => r.tick)).toBe(true);
  await act(async () => { useSession.setState({ state: 'empty' }); });
  const empty = await renderHook(() => useAgenda('all'), { wrapper });
  expect(empty.result.current).toMatchObject({ sections: [], empty: true });
});

test('outside demo the Agenda reads the database: a typed to-do under No date', async () => {
  await mockDb.insert(tasks).values({ ...base, kind: 'action', title: 'Undated' });
  const { result } = await renderHook(() => useAgenda('all'), { wrapper });
  await waitFor(() => expect(result.current).toBeDefined());
  expect(result.current!.sections.map((s) => s.title)).toEqual(['No date']);
  expect(result.current!.empty).toBe(false);
});

test('real data: the filter is applied over the one list, and pastCount counts done to-dos and earlier appointments', async () => {
  await mockDb.insert(tasks).values([
    { ...base, kind: 'action', title: 'Open to-do' },
    { ...base, kind: 'appointment', title: 'Dentist', startsAt: '2031-01-01T10:00' },
    { ...base, kind: 'action', title: 'Ticked', status: 'done' },
    { ...base, kind: 'appointment', title: 'Long ago', startsAt: '2026-09-10T19:00', status: 'done' },
  ]);
  const all = await renderHook(() => useAgenda('all'), { wrapper });
  await waitFor(() => expect(all.result.current).toBeDefined());
  expect(all.result.current!.pastCount).toBe(2);
  const titles = (f: 'appointments' | 'todos') => renderHook(() => useAgenda(f), { wrapper }).then(async (h) => {
    await waitFor(() => expect(h.result.current).toBeDefined());
    return h.result.current!.sections.flatMap((s) => s.rows.map((r) => r.title));
  });
  expect(await titles('appointments')).toEqual(['Dentist']);
  expect(await titles('todos')).toEqual(['Open to-do']);
});

test('useAgendaItem reads one task fresh; the demo has item 2 and no item for a new one', async () => {
  await mockDb.insert(tasks).values({ ...base, kind: 'action', title: 'Call', dueAt: '2026-10-08', dueTime: '17:00', alertMode: '15m' });
  const real = await renderHook(() => useAgendaItem(1), { wrapper });
  await waitFor(() => expect(real.result.current).toBeDefined());
  expect(real.result.current).toMatchObject({ id: 1, title: 'Call', dueTime: '17:00', alertMode: '15m', needsCheck: false });
  expect((await renderHook(() => useAgendaItem(undefined), { wrapper })).result.current).toBeUndefined();
  await mockDb.insert(tasks).values({ ...base, source: 'mail', sender: 'a@b.nl', kind: 'action', title: 'Mail', summary: 'One line.' });
  const mail = await renderHook(() => useAgendaItem(2), { wrapper });
  await waitFor(() => expect(mail.result.current).toBeDefined());
  expect(mail.result.current).toMatchObject({ summary: 'One line.', notes: null });
  useSession.setState({ demo: true });
  expect((await renderHook(() => useAgendaItem(2), { wrapper })).result.current).toMatchObject({ title: 'Tandarts — controle', notes: 'Halfjaarlijkse controle; neem je zorgpas mee.' }); // the note both sheets' frames show
  expect((await renderHook(() => useAgendaItem(undefined), { wrapper })).result.current).toBeUndefined();
});

test('two renders with no data change return the same sections object', async () => {
  // The markers go by the minute: with the real clock, a run in which the minute changes between the two renders rightly gets a new object.
  jest.useFakeTimers({ now: new Date('2026-10-10T12:00:00+02:00'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask', 'clearTimeout', 'clearInterval'] });
  await mockDb.insert(tasks).values({ ...base, kind: 'action', title: 'Undated' });
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
  const stable = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const { result, rerender } = await renderHook(() => useAgenda('all'), { wrapper: stable });
  await waitFor(() => expect(result.current).toBeDefined());
  const first = result.current;
  await rerender({});
  expect(result.current).toBe(first);
});

test('useAgendaItem says null for an item that is gone: no row, or the empty row a deleted mail item leaves', async () => {
  const gone = await renderHook(() => useAgendaItem(99), { wrapper });
  await waitFor(() => expect(gone.result.current).toBeNull());
  await mockDb.insert(tasks).values({ ...base, source: 'mail', sender: 'a@b.nl', kind: 'appointment', title: 'Dentist', startsAt: '2026-10-08T10:30', sourceRef: 'm1' });
  await deleteTask(mockDb, 1, new Date('2026-10-05T10:00:00Z'));
  const left = await renderHook(() => useAgendaItem(1), { wrapper });
  await waitFor(() => expect(left.result.current).toBeNull());
});
