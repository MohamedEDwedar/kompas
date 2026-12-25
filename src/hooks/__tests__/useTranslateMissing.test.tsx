import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { log } from '@/lib/log';
import type { ReadItem } from '@/services/translate/read';
import { useSession } from '@/state/session';
import { useTranslateMissing } from '../useTranslateMissing';

jest.mock('@/data/db', () => ({ getDb: () => 'the-db' }));
const mockRequest = jest.fn(async (..._a: unknown[]) => 0);
jest.mock('@/services/translate/lazy', () => ({ requestLazy: (...a: unknown[]) => mockRequest(...a) }));
const missing: ReadItem[] = [{ key: 1, raw: 'Huur januari van Lisa', item: { kind: 'order_line', raw: 'Huur januari van Lisa', known: [] } }];
async function use(m: ReadItem[] | undefined) {
  const client = new QueryClient();
  const refresh = jest.spyOn(client, 'invalidateQueries');
  const h = await renderHook(({ m: x }: { m: ReadItem[] | undefined }) => useTranslateMissing(x), { initialProps: { m }, wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await act(async () => { await new Promise((r) => setImmediate(r)); });
  return { ...h, roots: () => refresh.mock.calls.map(([f]) => f?.queryKey?.[0]) };
}
beforeEach(() => { mockRequest.mockReset(); mockRequest.mockResolvedValue(0); useSession.setState({ demo: false, lang: 'en' }); });

test('what is missing is asked for once per list, and the pages read again when something was stored', async () => {
  mockRequest.mockResolvedValue(1);
  const { rerender, roots } = await use(missing);
  expect(mockRequest.mock.calls).toEqual([['the-db', missing, { lang: 'en', now: expect.any(Date) }]]);
  expect(roots()).toEqual(['transaction', 'agenda', 'agendaPast', 'receipt', 'translationSettings']);
  await rerender({ m: missing });
  expect(mockRequest).toHaveBeenCalledTimes(1);
});
test('nothing stored: nothing is read again; nothing missing, or the demo: nobody is asked', async () => {
  expect((await use(missing)).roots()).toEqual([]);
  mockRequest.mockClear();
  await use([]);
  await use(undefined);
  useSession.setState({ demo: true });
  await use(missing);
  expect(mockRequest).not.toHaveBeenCalled();
});
test('a failure is logged without the text', async () => {
  log.clear();
  mockRequest.mockRejectedValue(Object.assign(new Error('Failed query: update t\nparams: Huur januari van Lisa'), { name: 'DrizzleQueryError', cause: new Error('disk full') }));
  await use(missing);
  expect(JSON.stringify(log.entries())).toContain('disk full');
  expect(JSON.stringify(log.entries())).not.toContain('Lisa');
});
