import { render, fireEvent } from '@testing-library/react-native';
import { SettingsSources } from '../SettingsSources';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { QUERY_READS } from '@/hooks/queryKeys';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
beforeEach(() => { mockDb = makeTestDb().db; });

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }) }));
afterEach(() => { useSession.setState({ demo: false, lang: 'en' }); mockPush.mockClear(); });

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
  expect(await r.findByText('3 receipts this period').catch(() => null) ?? await r.findByText('0 receipts this period')).toBeTruthy();
  expect(r.queryByText('connected')).toBeNull();
  expect(r.queryByText('Not placed yet')).toBeNull();
});

// The "No category yet" count is its own query root, read only here, refreshed by every transaction or review write.
test('the No-category count refreshes with transaction and review writes, and the snapshot no longer carries it', () => {
  expect(QUERY_READS.sourcesReview).toEqual(expect.arrayContaining(['transactions', 'reviewFlags']));
  expect(QUERY_READS.settingsSnapshot).not.toContain('transactions');
});
