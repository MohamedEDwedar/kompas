import { render, fireEvent, act } from '@testing-library/react-native';
import { SettingsSources } from '../SettingsSources';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { QUERY_READS } from '@/hooks/queryKeys';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { insertConnection } from '@/data/repos/bankConnections';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
beforeEach(() => { mockDb = makeTestDb().db; });

const mockPush = jest.fn();
const mockRenew = jest.fn(async () => undefined);
jest.mock('@/hooks/useBankConnect', () => ({ useBankActions: () => ({ renew: mockRenew, hasApplication: async () => true }) }));
jest.mock('@/services/sync/appSync', () => ({ runAppSync: jest.fn() }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }) }));
afterEach(() => { jest.useRealTimers(); useSession.setState({ demo: false, lang: 'en', state: null }); mockPush.mockClear(); mockRenew.mockClear(); });

test('Sources: five rows with state chips, and the not-placed list; every row opens its place', async () => {
  useSession.setState({ demo: true, lang: 'en' });
  const r = await render(withQueryClient(<SettingsSources />));
  expect(r.getByTestId('screen-settings-sources')).toBeTruthy();
  for (const l of ['Bank', 'Statement import', 'Shop apps', 'E-mail', 'Scan', 'Not placed yet', 'No category yet']) expect(r.getByText(l)).toBeTruthy();
  expect(r.getAllByText('connected')).toHaveLength(3);
  for (const [label, route] of [['Bank', '/settings/sources/banks'], ['Statement import', '/settings/sources/import'], ['Shop apps', '/settings/sources/shops'], ['E-mail', '/settings/sources/email'], ['Scan', '/scan'], ['No category yet', '/money/transactions?review=1']]) {
    await fireEvent.press(r.getByText(label));
    expect(mockPush).toHaveBeenLastCalledWith(route);
  }
});

test('Sources on an empty real database: no chips and no not-placed list', async () => {
  useSession.setState({ demo: false, lang: 'en' });
  const r = await render(withQueryClient(<SettingsSources />));
  expect(await r.findByText('0 receipts this period')).toBeTruthy();
  expect(r.queryByText('connected')).toBeNull();
  expect(r.queryByText('Not placed yet')).toBeNull();
});

test('a consent ending soon: Reconnect renews in one tap, and the row still opens Banks', async () => {
  useSession.setState({ demo: false, lang: 'en' });
  // Only the date is pinned: the query and the renders need the real timers.
  jest.useFakeTimers({ now: new Date('2026-10-05T12:00:00Z'), doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  const id = await insertConnection(mockDb, { aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil: '2026-10-14', sessionIdRef: 'eb.session.1' });
  const r = await render(withQueryClient(<SettingsSources />));
  await act(async () => { fireEvent.press(await r.findByText('Reconnect')); });
  expect(mockRenew).toHaveBeenCalledWith(id, { name: 'ABN AMRO', country: 'NL' });
  expect(mockPush).not.toHaveBeenCalled();
  await fireEvent.press(r.getByText('Bank'));
  expect(mockPush).toHaveBeenLastCalledWith('/settings/sources/banks');
});

test('demo status frame: the sign-in chips, and Reconnect only toasts', async () => {
  useSession.setState({ demo: true, lang: 'en', state: 'status' });
  const r = await render(withQueryClient(<SettingsSources />));
  expect(r.getAllByText('Sign in again')).toHaveLength(2);
  await act(async () => { fireEvent.press(r.getByText('Reconnect')); });
  expect(mockRenew).not.toHaveBeenCalled();
});

// The "No category yet" count is its own query root, read only here, refreshed by every transaction or review write.
test('the No-category count refreshes with transaction and review writes, and the snapshot no longer carries it', () => {
  expect(QUERY_READS.sourcesReview).toEqual(expect.arrayContaining(['transactions', 'reviewFlags']));
  expect(QUERY_READS.settingsSnapshot).not.toContain('transactions');
});
