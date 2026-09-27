import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertMessage } from '@/data/repos/mail';
import { insertTask } from '@/data/repos/tasks';
import { useSession } from '@/state/session';
import type { Db } from '@/data/db';
import { useOpenTaskCount } from '../useTasks';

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
