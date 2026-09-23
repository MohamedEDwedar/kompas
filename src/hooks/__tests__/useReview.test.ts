import { renderHook } from '@testing-library/react-native';
import { useReview } from '../useReview';
import { useSession } from '@/state/session';

afterEach(() => useSession.setState({ lang: 'en' }));

test('composes the range, the "spent of limit" amount, and the cleanup list in order', async () => {
  useSession.setState({ lang: 'en' });
  const { result } = await renderHook(() => useReview());
  expect(result.current.rangeLabel).toBe('7 – 13 Sep');
  expect(result.current.variable).toEqual({ spentCents: 21800, limitCents: 25300, label: 'Variable', amountLabel: '€ 218 of € 253' });
  expect(result.current.upcoming).toEqual([{ label: 'Odido, 15 Sep', cents: 2700 }]);
  expect(result.current.balanceAfter).toEqual({ label: 'Balance after', cents: 178540 });
  expect(result.current.cleanup.map((c) => c.link)).toEqual(['/transactions?review=1', '/scan/review/1', '/plan/confirm', '/plan/wishlist']);
});

test('translates into Dutch and Arabic', async () => {
  useSession.setState({ lang: 'nl' });
  expect((await renderHook(() => useReview())).result.current.rangeLabel).toBe('7 – 13 sep');
  useSession.setState({ lang: 'ar' });
  expect((await renderHook(() => useReview())).result.current.rangeLabel).toBe('7 – 13 سبتمبر');
});
