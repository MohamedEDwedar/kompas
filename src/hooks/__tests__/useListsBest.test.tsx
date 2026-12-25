import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { addItem, createList, saveQuotes, saveVerdicts } from '@/data/repos/shopping';
import { refreshListBest } from '@/services/shopping/listBest';
import { EQUIVALENCE_VERSION } from '@/services/shopping/shoppingQuestions';
import { useSession } from '@/state/session';
import { useLists } from '../useLists';

// Clarity C11 step 5: the Shopping page stays mounted for days. What it read this morning must not name a total the list no longer has.
let mockDb: Db;
let mockNow = new Date('2026-10-05T08:00:00Z');
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), getClock: () => () => mockNow, useClock: () => mockNow }));
beforeEach(() => useSession.setState({ lang: 'en', demo: false, state: null }));

test('the best shop goes from a page that is still open when its prices are six hours old', async () => {
  const { db } = makeTestDb();
  mockDb = db;
  const list = await createList(db, { name: 'Weekly', rhythm: 'week', startsOn: '2026-10-05', endsOn: '2026-10-11', stores: ['ah', 'lidl'] }, mockNow);
  await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, mockNow);
  const at = mockNow.toISOString();
  const size = { sizeNorm: 1, unit: 'pc' as const };
  await saveVerdicts(db, ['ah', 'lidl'].map((store) => ({ wantedNorm: 'melk', store, titleNorm: 'melk', ...size, verdict: 'use' as const, yes: 0.95, promptVersion: EQUIVALENCE_VERSION, judgedAt: at })));
  await saveQuotes(db, [['ah', 120], ['lidl', 100]].map(([storeKey, priceCents]) => ({ queryNorm: 'melk', storeKey: String(storeKey), sourceId: String(storeKey), kind: 'app' as const, title: 'melk', ...size, priceCents: Number(priceCents), unitPriceCents: null, offerJson: null, url: null, fetchedAt: at, cachedAt: at })));
  await refreshListBest(db, list, mockNow);
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity, staleTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const r = await renderHook(() => useLists(), { wrapper });
  await waitFor(() => expect(r.result.current.current?.[0].best).toEqual({ store: 'lidl', cents: 100, estimated: false, until: '2026-10-05T14:00:00.000Z' }));
  mockNow = new Date('2026-10-05T14:00:00Z');
  await r.rerender(undefined);
  expect(r.result.current.current?.map((l) => [l.name, l.best])).toEqual([['Weekly', null]]);
});
