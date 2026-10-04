import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import type { Db } from '@/data/db';
import { useSession } from '@/state/session';
import { storeInsight } from '@/services/stores/insight';
import { useStoreInsight } from '../useStoreDetail';

// K11: the store insight describes the current cycle, so a new cycle asks again instead of showing the last one's sentence.
let mockDb: Db;
let mockNow = new Date('2026-09-23T10:00:00Z');
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), useClock: () => mockNow }));
jest.mock('@/services/stores/insight', () => ({ storeInsight: jest.fn(async (_db: Db, _k: string, _l: string, w: { cycle: { start: string } }) => `insight for ${w.cycle.start}`) }));

const view = {} as never;
test('after payday the insight is asked again for the new cycle', async () => {
  mockDb = makeTestDb().db;
  await setSetting(mockDb, 'payday', 24);
  useSession.setState({ demo: false, lang: 'en' });
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const { result, rerender } = await renderHook(() => useStoreInsight('name:ALBERT HEIJN', view), { wrapper });
  await waitFor(() => expect(result.current).toBe('insight for 2026-08-24'));
  mockNow = new Date('2026-09-25T10:00:00Z'); // past the 24th: the next cycle
  rerender({});
  await waitFor(() => expect(result.current).toBe('insight for 2026-09-24'));
  expect(storeInsight).toHaveBeenCalledTimes(2);
});
