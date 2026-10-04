import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, incomeSources, transactions } from '@/data/schema';
import { setSetting } from '@/data/repos/settings';
import { useSession } from '@/state/session';
import type { Db } from '@/data/db';
import { useGroceries } from '../useGroceries';
import { useMovers } from '../useMovers';

// Q2: the analytics screens use the same cycle as Today: the salary came on 22 Sep, three days before payday 25.
let mockDb: Db;
const mockNow = new Date('2026-10-10T12:00:00+02:00');
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), useClock: () => mockNow, getClock: () => () => mockNow }));

async function setup() {
  mockDb = makeTestDb().db;
  await seedTaxonomy(mockDb);
  await setSetting(mockDb, 'payday', 25);
  useSession.setState({ demo: false, state: null, lang: 'en' });
  const [{ id: src }] = await mockDb.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 25, isPrimary: 1, confirmed: 1, active: 1 }).returning({ id: incomeSources.id });
  const [{ id: acc }] = await mockDb.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents: 0, createdAt: 't' }).returning({ id: accounts.id });
  await mockDb.insert(transactions).values({ accountId: acc, bookingDate: '2026-09-22', amountCents: 300000, descriptionRaw: 's', merchantKey: 'name:s', incomeSourceId: src, source: 'camt', dedupeHash: 's1', createdAt: 't' });
}
const wrapper = () => { const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } }); return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children); };

test.each([['useGroceries', useGroceries], ['useMovers', useMovers]] as const)('%s starts its cycle on the real salary date', async (_n, hook) => {
  await setup();
  const { result } = await renderHook(() => hook(), { wrapper: wrapper() });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(result.current.data!.rangeLabel).toContain('22 Sep');
});
