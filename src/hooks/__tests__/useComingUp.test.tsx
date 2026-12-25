import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { DEMO_COMING_UP } from '@/data/demo/agenda';
import { fixture } from '@/data/demo/fixture';
import { commitmentOf } from '@/data/repos/engineInputs';
import { setSetting } from '@/data/repos/settings';
import { categories, commitments, tasks } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { commitmentPayments } from '@/engine/agendaPayments';
import { formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { agendaTime } from '@/i18n/compose';
import { useSession } from '@/state/session';
import { eq } from 'drizzle-orm';
import { comingUpRowOf } from '../agendaRows';
import { useAgenda, useComingUp } from '../useAgenda';

// Clarity C6 (R3): Today's Coming up is the next three items of the Agenda, on the Agenda's own cached read, so the two cannot differ.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const mockRead = jest.fn();
jest.mock('@/services/agenda/load', () => {
  const real = jest.requireActual('@/services/agenda/load');
  return { ...real, loadAgenda: (...a: unknown[]) => { mockRead(); return real.loadAgenda(...a); } };
});

const client = () => new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
const wrapperOf = (c: QueryClient) => ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: c }, children);

beforeEach(() => {
  mockDb = makeTestDb().db;
  mockRead.mockClear();
  useSession.setState({ demo: false, state: null, lang: 'en', demoKnown: true });
});
afterAll(() => useSession.setState({ demo: false, state: null, lang: 'en' }));

describe('real data, 10 October 2026, 12:00', () => {
  beforeEach(() => { jest.useFakeTimers({ now: new Date('2026-10-10T12:00:00+02:00'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask', 'clearTimeout', 'clearInterval'] }); });
  afterEach(() => { jest.useRealTimers(); });

  test('the next three of the Agenda, with one read between them', async () => {
    await seedTaxonomy(mockDb);
    await setSetting(mockDb, 'payday', 24);
    const [wonen] = await mockDb.select({ id: categories.id }).from(categories).where(eq(categories.key, 'wonen'));
    const cost = { categoryId: wonen.id, confirmed: 1, active: 1 };
    const [internet] = await mockDb.insert(commitments).values([
      { ...cost, label: 'Internet', amountCents: 4000, cadence: 'monthly', dueDay: 12, merchantKey: 'name:INTERNET', detectedJson: '{"seen":6}' },
      { ...cost, label: 'Verzekering', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 10 },
      { ...cost, label: 'Huur', amountCents: 100000, cadence: 'monthly', dueDay: 1 },
    ]).returning({ id: commitments.id });
    const by = { source: 'manual', sender: '', confidence: 1, createdAt: '2026-10-01T00:00:00Z' } as const;
    const ids = (await mockDb.insert(tasks).values([
      { ...by, kind: 'appointment', title: 'This morning', startsAt: '2026-10-10T09:00' },
      { ...by, kind: 'appointment', title: 'Hairdresser', startsAt: '2026-10-10T15:00' },
      { ...by, kind: 'appointment', title: 'Called off', startsAt: '2026-10-10T16:00', change: 'cancelled' },
      { ...by, kind: 'action', title: 'Form', dueAt: '2026-10-11' },
      { ...by, kind: 'action', title: 'Overdue', dueAt: '2026-10-01' },
      { ...by, kind: 'action', title: 'Undated' },
    ]).returning({ id: tasks.id })).map((r) => r.id);

    const { result } = await renderHook(() => ({ agenda: useAgenda('all'), next: useComingUp() }), { wrapper: wrapperOf(client()) });
    expect(result.current.next).toEqual([]); // nothing to draw until the read is in
    await waitFor(() => expect(result.current.next.length).toBeGreaterThan(0));
    expect(result.current.next).toEqual([
      { key: `task:${ids[1]}`, title: 'Hairdresser', dateLabel: '10 Oct', time: '15:00', amountText: null, certainty: null, taskId: ids[1] },
      { key: `task:${ids[3]}`, title: 'Form', dateLabel: '11 Oct', time: null, amountText: null, certainty: null, taskId: ids[3] },
      { key: `pay:fixed_cost:${internet.id}:2026-10-12`, title: 'Internet', dateLabel: '12 Oct', time: null, amountText: '€40.00', certainty: 'likely', target: { type: 'commitment', id: internet.id } },
    ]);
    // The Agenda's own rows by day, without the one that has passed and the one called off.
    const ahead = result.current.agenda!.sections.filter((s) => /^\d{4}-/.test(s.key)).flatMap((s) => s.rows).filter((r) => r.taskId !== ids[0] && r.taskId !== ids[2]);
    expect(ahead.slice(0, 3).map((r) => [r.key, r.title, r.amount])).toEqual(result.current.next.map((r) => [r.key, r.title, r.amountText]));
    expect(mockRead).toHaveBeenCalledTimes(1);
  });

  test('nothing ahead: no rows', async () => {
    const c = client();
    const { result } = await renderHook(() => useComingUp(), { wrapper: wrapperOf(c) });
    await waitFor(() => expect(c.isFetching()).toBe(0));
    expect(mockRead).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual([]);
  });
});

test('a payment says whether it is certain; an unknown amount and a notice show none; a calendar reminder and an appointment say neither', () => {
  const pay = { key: 'p', title: 'Energie', day: '2026-10-08', time: null, amountCents: 14500, target: { type: 'commitment', id: 2 } } as const;
  const row = (o: object) => { const r = comingUpRowOf({ ...pay, ...o }, 'en'); return [r.amountText, r.certainty]; };
  expect(row({ certain: true })).toEqual(['€145.00', 'certain']);
  expect(row({ certain: false })).toEqual(['€145.00', 'likely']);
  expect(row({ certain: true, amountCents: null })).toEqual([null, 'certain']);
  expect(row({ target: { type: 'calendar', id: 3 } })).toEqual(['€145.00', null]);
  expect(row({ target: undefined, amountCents: null, taskId: 4 })).toEqual([null, null]);
});

describe('the demo', () => {
  test.each(['en', 'nl', 'ar'] as const)('the three rows of the Today frames (%s), in every state, without a read', async (lang) => {
    for (const state of [null, 'payday', 'negative', 'consent-soon']) {
      useSession.setState({ demo: true, state, lang });
      const { result, unmount } = await renderHook(() => useComingUp(), { wrapper: wrapperOf(client()) });
      expect(result.current).toEqual([
        { key: expect.any(String), title: 'Odido', dateLabel: formatDay('2026-09-15', lang), time: null, amountText: formatCents(2700, { lang }), certainty: 'certain', target: { type: 'commitment', id: 3 } },
        { key: 'task:2', title: { en: 'Dentist: check-up', nl: 'Tandarts — controle', ar: 'طبيب الأسنان: فحص' }[lang], dateLabel: formatDay('2026-09-16', lang), time: agendaTime('10:30', lang), amountText: null, certainty: null, taskId: 2 },
        { key: expect.any(String), title: { en: 'Rent', nl: 'Huur', ar: expect.any(String) }[lang], dateLabel: formatDay('2026-09-24', lang), time: null, amountText: formatCents(115000, { lang }), certainty: 'certain', target: { type: 'commitment', id: 1 } },
      ]);
      await unmount();
    }
    expect(mockRead).not.toHaveBeenCalled();
  });

  test('its two payments are those of the demo\'s own fixed costs', () => {
    const rows = [3, 1].map((id) => fixture.commitments!.find((c) => c.id === id)!)
      .map((c) => commitmentOf([c.id!, c.label, c.amountCents, c.cadence, c.dueDay ?? null, c.dueMonth ?? null, 'wonen', c.startDate ?? null, c.endDate ?? null, c.noticeDays ?? null, c.reserveCents ?? null, c.detectedJson ?? null, c.merchantKey ?? null, c.reserveSince ?? null]));
    const pays = commitmentPayments({ commitments: rows, paidIds: new Set(), cycle: { start: '2026-08-24', end: '2026-09-23' }, today: '2026-09-13', to: '2026-09-24' });
    expect(DEMO_COMING_UP.filter((r) => r.target).map((r) => [r.key, r.day, r.amountCents, r.certain, r.target])).toEqual(pays.map((p) => [p.key, p.day, p.amountCents, p.certain, p.target]));
  });
});
