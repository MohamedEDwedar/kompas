import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Db } from '@/data/db';
import { useSession } from '@/state/session';
import { storeDb } from '@/test-utils/storeFixture';
import { useStoreLink } from '../useStoreLink';

// Winkels Task 7 (stores spec §3.1): the store a detail screen's shop name opens.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } }) }, children);
afterEach(() => useSession.setState({ demo: false }));

test('real data: a shop\'s key or printed name opens its store; a person does not link', async () => {
  const s = await storeDb();
  mockDb = s.db;
  await s.rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  await s.bank('name:ALBERT HEIJN', '2026-09-12', -6742);
  await s.bank('iban:NL99BANK0000009876', '2026-09-06', -2500, { displayName: 'J. Jansen' });
  const shop = await renderHook(() => useStoreLink({ key: 'name:ALBERT HEIJN' }), { wrapper });
  await waitFor(() => expect(shop.result.current).toBe('/shopping/shops/name%3AALBERT%20HEIJN'));
  const printed = await renderHook(() => useStoreLink({ name: 'Albert Heijn', hasDocs: true }), { wrapper });
  await waitFor(() => expect(printed.result.current).toBe('/shopping/shops/name%3AALBERT%20HEIJN'));
  const person = await renderHook(() => useStoreLink({ key: 'iban:NL99BANK0000009876' }), { wrapper });
  await new Promise((r) => setTimeout(r, 30));
  expect(person.result.current).toBeNull();
});

test('the demo opens its own stores, by key or by name', async () => {
  useSession.setState({ demo: true });
  expect((await renderHook(() => useStoreLink({ key: 'albert heijn' }), { wrapper })).result.current).toBe('/shopping/shops/albert%20heijn');
  expect((await renderHook(() => useStoreLink({ name: 'Lidl' }), { wrapper })).result.current).toBe('/shopping/shops/lidl');
  expect((await renderHook(() => useStoreLink({ key: 'woningstichting' }), { wrapper })).result.current).toBeNull();
});
