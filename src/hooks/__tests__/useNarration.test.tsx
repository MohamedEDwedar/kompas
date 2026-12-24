import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { makeTestDb } from '@/data/__tests__/testDb';
import * as analytics from '@/data/repos/analytics';
import { setSetting } from '@/data/repos/settings';
import { usePeriod } from '@/state/period';
import { useSession } from '@/state/session';
import { useChanged } from '../useChanged';
import { useNarration } from '../useNarration';

const mockNow = new Date('2026-09-13T12:00:00+02:00');
let mockDb: unknown;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), useClock: () => mockNow, getClock: () => () => mockNow }));
const mockGenerate = jest.fn(async () => ({ text: 'A quiet period.' }));
jest.mock('@/integrations/model', () => ({ ...jest.requireActual('@/integrations/model'), generate: () => mockGenerate() }));
jest.mock('@/integrations/llm/toneGuard', () => ({ passesToneGuard: async () => true }));

const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
beforeEach(async () => {
  client.clear();
  mockGenerate.mockClear();
  const { db } = makeTestDb();
  await seedMoney(db);
  await setSetting(db, 'payday', 24);
  mockDb = db;
  usePeriod.getState().reset();
  useSession.setState({ lang: 'en', demo: false, state: null });
});
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 100)); });

test('the summary is about this period: another one, or a link still to be opened, asks no model', async () => {
  usePeriod.getState().set({ kind: 'cycle', offset: -1 });
  const r = await renderHook(({ on }: { on: boolean }) => useNarration(on), { wrapper, initialProps: { on: true } });
  await settle();
  await act(async () => usePeriod.getState().set({ kind: 'range', from: '2026-09-01', to: '2026-09-13' }));
  await settle();
  await r.rerender({ on: false });
  await act(async () => usePeriod.getState().reset());
  await settle();
  expect(mockGenerate).not.toHaveBeenCalled();
  await r.rerender({ on: true });
  await waitFor(() => expect(r.result.current.data?.text).toBe('A quiet period.'));
  expect(mockGenerate).toHaveBeenCalledTimes(1);
});

test('it reads the analytics the rows above it have loaded', async () => {
  const load = jest.spyOn(analytics, 'loadAnalyticsInput');
  const r = await renderHook(() => ({ rows: useChanged().data, text: useNarration().data }), { wrapper });
  await waitFor(() => expect(r.result.current.text).toBeTruthy());
  await waitFor(() => expect(r.result.current.rows).toBeTruthy());
  expect(load).toHaveBeenCalledTimes(1);
  load.mockRestore();
});
