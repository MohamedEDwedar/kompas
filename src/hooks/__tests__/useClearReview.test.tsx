import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { upsertAccount, insertTransactions } from '@/data/repos/import';
import { transactions } from '@/data/schema';
import { useSession } from '@/state/session';
import type { Db } from '@/data/db';
import { useClearReview } from '../useClearReview';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: new QueryClient() }, children);

async function row(categoryId: number | null) {
  mockDb = makeTestDb().db;
  await seedTaxonomyAndRules(mockDb);
  const acc = await upsertAccount(mockDb, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted: [id] } = await insertTransactions(mockDb, [{ accountId: acc, bookingDate: '2026-09-01', amountCents: -100, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:X', categoryId, source: 'camt', dedupeHash: 'h', needsReview: 1, createdAt: 't' }]);
  return id;
}
const review = async (id: number) => (await mockDb.select().from(transactions).where(eq(transactions.id, id)))[0].needsReview;
afterEach(() => useSession.setState({ demo: false }));

// Phase 1 Task 6: a categorised row's "?" chip clears once the owner has opened it.
test('opening a categorised row that asks for review clears the flag', async () => {
  const id = await row(1);
  renderHook(() => useClearReview({ id, kind: 'transaction', needsReview: true, categoryKey: 'boodschappen' }), { wrapper });
  await waitFor(async () => expect(await review(id)).toBe(0));
});

test('an uncategorised row keeps asking, and the demo never changes', async () => {
  const id = await row(null);
  renderHook(() => useClearReview({ id, kind: 'transaction', needsReview: true, categoryKey: null }), { wrapper });
  useSession.setState({ demo: true });
  renderHook(() => useClearReview({ id, kind: 'transaction', needsReview: true, categoryKey: 'boodschappen' }), { wrapper });
  await new Promise((r) => setTimeout(r, 20));
  expect(await review(id)).toBe(1);
});
