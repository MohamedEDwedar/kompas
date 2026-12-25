import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { deleteTask } from '@/data/repos/tasks';
import { tasks } from '@/data/schema';
import { useSession } from '@/state/session';
import type { Db } from '@/data/db';
import { setSetting } from '@/data/repos/settings';
import { translationStore } from '@/data/repos/textTranslations';
import { useAgenda, useAgendaItem, useAgendaPast, useComingUp } from '../useAgenda';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
let mockClock: (() => Date) | null = null;
jest.mock('@/lib/clock', () => { const real = jest.requireActual('@/lib/clock'); return { ...real, useClock: () => (mockClock ? mockClock() : real.useClock()) }; });

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } }) }, children);
const base = { source: 'manual', sender: '', confidence: 1, createdAt: '2026-09-01T00:00:00Z' } as const;

beforeEach(() => {
  mockDb = makeTestDb().db;
  useSession.setState({ demo: false, state: null, lang: 'en', demoKnown: true });
});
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
  expect((await renderHook(() => useAgendaItem(2), { wrapper })).result.current).toMatchObject({ title: 'Tandarts — controle', notes: 'Halfjaarlijkse controle; neem je zorgpas mee.', texts: { title: { text: 'Dentist: check-up', original: 'Tandarts — controle', by: 'model' }, summary: { text: 'Half-yearly check-up; bring your care pass.', original: 'Halfjaarlijkse controle; neem je zorgpas mee.', by: 'model' } } }); // both sheets' frames
  expect((await renderHook(() => useAgendaItem(undefined), { wrapper })).result.current).toBeUndefined();
});

// The model is rebuilt once a minute (the markers say "5 min"), so a render on the other side of a minute gives a new object: the clock stands still here.
test('two renders with no data change return the same sections object', async () => {
  const now = new Date();
  mockClock = () => new Date(now);
  await mockDb.insert(tasks).values({ ...base, kind: 'action', title: 'Undated' });
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
  const stable = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const { result, rerender } = await renderHook(() => useAgenda('all'), { wrapper: stable });
  await waitFor(() => expect(result.current).toBeDefined());
  const first = result.current;
  await rerender({});
  expect(result.current).toBe(first);
  mockClock = null;
});

test('useAgendaItem says null for an item that is gone: no row, or the empty row a deleted mail item leaves', async () => {
  const gone = await renderHook(() => useAgendaItem(99), { wrapper });
  await waitFor(() => expect(gone.result.current).toBeNull());
  await mockDb.insert(tasks).values({ ...base, source: 'mail', sender: 'a@b.nl', kind: 'appointment', title: 'Dentist', startsAt: '2026-10-08T10:30', sourceRef: 'm1' });
  await deleteTask(mockDb, 1, new Date('2026-10-05T10:00:00Z'));
  const left = await renderHook(() => useAgendaItem(1), { wrapper });
  await waitFor(() => expect(left.result.current).toBeNull());
});

describe('a received text in the Agenda', () => {
  const mail = { source: 'mail', sender: 'info@school.nl', confidence: 1, createdAt: '2026-09-01T00:00:00Z' } as const;
  const ai = (source: string, text: string, lang: 'en' | 'ar') => ({ kind: 'agenda_text' as const, source, sourceLang: null, lang, text, origin: 'ai' as const, checked: 'ok' as const, leftBy: null });
  const titles = (d: ReturnType<typeof useAgenda>) => d!.sections.flatMap((s) => s.rows.map((r) => r.title));
  const TITLE = 'Ouderavond over de schoolreis';
  beforeEach(async () => {
    await setSetting(mockDb, 'translate.mode', 'mine'); // the owner turned it on
    await translationStore(mockDb).add([ai(TITLE, 'Parents’ evening on the school trip', 'en'), ai(TITLE, 'أمسية الأهل عن الرحلة', 'ar'), ai('Neem een pen mee.', 'Bring a pen.', 'en')], new Date('2026-10-01T10:00:00Z'));
  });

  test('the list, Today’s Coming up and Past show the title in the language of the app; a change of language reads again', async () => {
    await mockDb.insert(tasks).values([
      { ...mail, kind: 'appointment', title: TITLE, startsAt: '2031-01-01T10:00' },
      { ...mail, kind: 'action', title: TITLE, status: 'done', doneAt: '2026-09-20T10:00:00Z' },
    ]);
    const { result } = await renderHook(() => ({ all: useAgenda('all'), next: useComingUp(), past: useAgendaPast(true).data }), { wrapper });
    await waitFor(() => expect(result.current.all && result.current.past).toBeDefined());
    expect([titles(result.current.all), result.current.next.map((n) => n.title), result.current.past!.map((p) => p.title)]).toEqual([['Parents’ evening on the school trip'], ['Parents’ evening on the school trip'], ['Parents’ evening on the school trip']]);
    await act(async () => { useSession.setState({ lang: 'ar' }); });
    await waitFor(() => expect(titles(result.current.all)).toEqual(['أمسية الأهل عن الرحلة']));
  });
  test('a finished translation is drawn as it is: a Dutch word in it is no word to translate; a typed title keeps the word list', async () => {
    await translationStore(mockDb).add([ai('Lijstje voor de markt', 'List: Boodschappen', 'en')], new Date('2026-10-01T10:00:00Z'));
    await mockDb.insert(tasks).values([{ ...mail, kind: 'action', title: 'Lijstje voor de markt' }, { ...base, kind: 'action', title: 'Boodschappen' }]);
    const { result } = await renderHook(() => useAgenda('all'), { wrapper });
    await waitFor(() => expect(result.current).toBeDefined());
    expect(titles(result.current).sort()).toEqual(['Groceries', 'List: Boodschappen']);
  });
  test('the page knows what has no translation yet; an item keeps its received title beside what it shows', async () => {
    await mockDb.insert(tasks).values([{ ...mail, kind: 'action', title: 'Gymspullen meegeven' }, { ...mail, kind: 'action', title: TITLE, summary: 'Neem een pen mee.' }]);
    const { result } = await renderHook(() => ({ all: useAgenda('all'), item: useAgendaItem(2) }), { wrapper });
    await waitFor(() => expect(result.current.all && result.current.item).toBeDefined());
    expect(result.current.all!.missing!.map((m) => m.raw)).toEqual(['Gymspullen meegeven']);
    expect(result.current.item).toMatchObject({ title: TITLE, summary: 'Neem een pen mee.', missing: [], texts: { title: { text: 'Parents’ evening on the school trip', original: TITLE, by: 'model' }, summary: { text: 'Bring a pen.', original: 'Neem een pen mee.', by: 'model' } } });
  });
});
