import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { useSession } from '@/state/session';
import { testQueryClient, withQueryClient } from '@/test-utils/query';
import { useAffordView } from '../useAfford';
import { useAgenda, useComingUp } from '../useAgenda';
import { useGoals } from '../useGoals';
import { useHealth } from '../useHealth';
import { useLiabilities } from '../useLiabilities';
import { useToday } from '../useToday';

jest.mock('@/data/db', () => ({ getDb: () => require('@/data/__tests__/testDb').makeTestDb().db }));

// T7-g: what counts from today is keyed by the Amsterdam day, so it is not yesterday's after midnight (Due does the same).
const HOOKS: [string, () => unknown, string][] = [['Today', () => useToday(), 'today'], ['the Agenda', () => useAgenda('all'), 'agenda'], ['Coming up', () => useComingUp(), 'agenda'],
  ['Health', () => useHealth(), 'health'], ['Outstanding', () => useLiabilities(), 'liabilities'], ['Savings', () => useGoals(), 'goals'], ['Can I afford it?', () => useAffordView(null), 'afford']];
test.each(HOOKS)('%s is keyed by the day', async (_name, hook, root) => {
  useSession.setState({ demo: true, state: null, lang: 'en' });
  const client = testQueryClient();
  const { unmount } = await renderHook(hook, { wrapper: ({ children }: { children: ReactNode }) => withQueryClient(children, client) });
  const [q] = client.getQueryCache().getAll();
  expect(q.queryKey[0]).toBe(root);
  expect(q.queryKey.at(-1)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await unmount();
  useSession.setState({ demo: false });
});
