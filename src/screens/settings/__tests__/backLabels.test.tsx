import type React from 'react';
import { render, within } from '@testing-library/react-native';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { SettingsSources } from '../SettingsSources';
import { Banks } from '../Banks';
import { Import } from '../Import';
import { ImportBank } from '../ImportBank';
import { Receipts } from '../Receipts';
import { Mail } from '../Mail';
import { Ai } from '../Ai';
import { SharingInvite } from '../SharingInvite';
import { SharingConfirm } from '../SharingConfirm';
import { Backup } from '../Backup';
import { Reset } from '../Reset';
import { Language } from '../Language';
import { Notifications } from '../Notifications';
import { About } from '../About';
import { Diagnostics } from '../Diagnostics';
import { Log } from '../Log';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
beforeEach(() => { mockDb = makeTestDb().db; });
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true, replace: jest.fn() }),
  useLocalSearchParams: () => ({ bank: 'abnamro', id: 'abnamro' }),
}));

// Exempt: Sharing (a household has to be seeded; Sharing.test.tsx asserts its header) and SharingJoin (a camera screen with a close
// button, no back label).
// C2 ruling F9: each screen's back label is its primary parent's title (design/reference/<lang>/<frame>.png).
const CASES: [string, () => React.ReactElement, string][] = [
  ['Sources', () => <SettingsSources />, 'Settings'],
  ['Banks', () => <Banks />, 'Sources'],
  ['Statement import', () => <Import />, 'Sources'],
  ['ABN AMRO', () => <ImportBank />, 'Statement import'],
  ['Shop apps', () => <Receipts />, 'Sources'],
  ['E-mail', () => <Mail />, 'Sources'],
  ['Assistant', () => <Ai />, 'Settings'],
  ['Add a member', () => <SharingInvite />, 'Household'],
  ['Check the code', () => <SharingConfirm />, 'Household'],
  ['Backup', () => <Backup />, 'Settings'],
  ['Reset data', () => <Reset />, 'Backup'],
  ['Language', () => <Language />, 'Settings'],
  ['Notifications', () => <Notifications />, 'Settings'],
  ['', () => <About />, 'Settings'],
  ['Diagnostics', () => <Diagnostics />, 'Settings'],
  ['Log', () => <Log />, 'Diagnostics'],
];

test.each(CASES)('%s: back reads %s', async (title, screen, back) => {
  useSession.setState({ demo: true, lang: 'en' });
  const r = await render(withQueryClient(screen()));
  expect(within(r.getByTestId('header-back')).getByText(back)).toBeTruthy();
  if (title) expect(r.getAllByText(title).length).toBeGreaterThan(0);
});
