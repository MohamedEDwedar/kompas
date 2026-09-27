import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useReview } from '../useReview';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const wrapper = ({ children }: { children: ReactNode }) => withQueryClient(children);
const renderHookQ = <T,>(fn: () => T) => renderHook(fn, { wrapper });

beforeEach(() => useSession.setState({ demo: true }));
afterEach(() => useSession.setState({ lang: 'en', demo: false }));

// Phase 6b Task 8: outside demo the week comes from the database — never the demo week.
test('outside demo the real (empty) week loads, never the demo week', async () => {
  mockDb = makeTestDb().db;
  useSession.setState({ demo: false, lang: 'en' });
  const { result } = await renderHookQ(() => useReview());
  await waitFor(() => expect(result.current).toBeTruthy());
  expect(result.current?.cleanup).toEqual([]);
  expect(result.current?.upcoming).toEqual([]);
  expect(result.current?.narration).toBeNull();
});

test('composes the range, the "spent of limit" amount, and the cleanup list in order', async () => {
  useSession.setState({ lang: 'en' });
  const result = { current: (await renderHookQ(() => useReview())).result.current! };
  expect(result.current.rangeLabel).toBe('7 – 13 Sep');
  expect(result.current.variable).toEqual({ spentCents: 21800, limitCents: 25300, label: 'Variable', amountLabel: '€ 218 of € 253' });
  expect(result.current.upcoming).toEqual([{ label: 'Odido, 15 Sep', cents: 2700 }]);
  expect(result.current.balanceAfter).toEqual({ label: 'Balance after', cents: 178540 });
  expect(result.current.cleanup.map((c) => c.link)).toEqual(['/transactions?review=1', '/scan/review/1', '/plan/confirm', '/plan/wishlist']);
});

test('translates into Dutch and Arabic', async () => {
  useSession.setState({ lang: 'nl' });
  expect((await renderHookQ(() => useReview())).result.current?.rangeLabel).toBe('7 – 13 sep');
  await act(() => useSession.setState({ lang: 'ar' }));
  expect((await renderHookQ(() => useReview())).result.current?.rangeLabel).toBe('7 – 13 سبتمبر');
});
