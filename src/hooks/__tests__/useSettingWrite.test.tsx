import { createElement, type ReactNode } from 'react';
import { renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting } from '@/data/repos/settings';
import { useSession } from '@/state/session';
import { requestReschedule } from '@/services/notifications/Scheduler';
import type { Db } from '@/data/db';
import { useSettingWrite } from '../useSettingWrite';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/services/notifications/Scheduler', () => ({ requestReschedule: jest.fn() }));
const client = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);

beforeEach(() => { mockDb = makeTestDb().db; (requestReschedule as jest.Mock).mockClear(); useSession.setState({ demo: false }); });

test('stores the value, refetches the settings readers and reschedules on request', async () => {
  const spy = jest.spyOn(client, 'invalidateQueries');
  const { result } = await renderHook(() => useSettingWrite(), { wrapper });
  await result.current('notifications.quiet', { from: '22:00', to: '07:00' }, { reschedule: true });
  expect(await getSetting(mockDb, 'notifications.quiet')).toEqual({ from: '22:00', to: '07:00' });
  expect(spy).toHaveBeenCalled();
  expect(requestReschedule).toHaveBeenCalledTimes(1);
});

test('no reschedule unless asked, and never in demo', async () => {
  const { result } = await renderHook(() => useSettingWrite(), { wrapper });
  await result.current('lang', 'nl');
  expect(requestReschedule).not.toHaveBeenCalled();
  useSession.setState({ demo: true });
  await result.current('lang', 'en', { reschedule: true });
  expect(requestReschedule).not.toHaveBeenCalled();
});
