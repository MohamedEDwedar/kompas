import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, liabilityPurchases } from '@/data/schema';
import { addPurchase } from '@/data/repos/liabilities';
import { useSession } from '@/state/session';
import type { Db } from '@/data/db';
import { useToday, type TodayModel } from '../useToday';

// Bug (Performance A audit): Today's Openstaand bar drew one segment per pay-later purchase ever made — the paid-off
// ones too — because it read listLiabilityPurchases(db, false), the Outstanding screen's full history.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

test("Today's Openstaand parts are the purchases still owed, not the paid-off history", async () => {
  mockDb = makeTestDb().db;
  useSession.setState({ demo: false, state: null, lang: 'en' });
  await mockDb.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening', createdAt: '2026-09-01T00:00:00.000Z' });
  await addPurchase(mockDb, { provider: 'klarna', merchant: 'Coolblue', amountCents: 9000, plan: 'in_3', categoryId: null, firstDue: '2026-09-20', date: '2026-09-10' });
  const paid = await addPurchase(mockDb, { provider: 'klarna', merchant: 'Zalando', amountCents: 4000, plan: 'in_3', categoryId: null, firstDue: '2026-06-20', date: '2026-06-10' });
  await mockDb.update(liabilityPurchases).set({ remainingCents: 0 }).where(eq(liabilityPurchases.id, paid));
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const { result } = await renderHook(() => useToday(), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect((result.current.data as TodayModel).liabilityParts).toEqual([{ name: 'Coolblue', cents: 9000 }]);
});

// Q8: the segments are what is still owed, so a half-repaid purchase draws its remainder and the bar sums to the headline.
test("Today's Openstaand part of a half-repaid purchase is its remainder", async () => {
  mockDb = makeTestDb().db;
  useSession.setState({ demo: false, state: null, lang: 'en' });
  await mockDb.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening', createdAt: '2026-09-01T00:00:00.000Z' });
  const id = await addPurchase(mockDb, { provider: 'klarna', merchant: 'Coolblue', amountCents: 9000, plan: 'in_3', categoryId: null, firstDue: '2026-09-20', date: '2026-09-10' });
  await mockDb.update(liabilityPurchases).set({ remainingCents: 3000 }).where(eq(liabilityPurchases.id, id));
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const { result } = await renderHook(() => useToday(), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect((result.current.data as TodayModel).liabilityParts).toEqual([{ name: 'Coolblue', cents: 3000 }]);
});
