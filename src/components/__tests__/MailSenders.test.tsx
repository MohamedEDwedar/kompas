import { render, fireEvent } from '@testing-library/react-native';
import { MailSenders } from '../MailSenders';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { upsertSender } from '@/data/repos/mail';
import type { Db } from '@/data/db';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

beforeEach(() => { useSession.setState({ lang: 'en', demo: true }); mockDb = makeTestDb().db; mockPush.mockClear(); });

// Inbox → E-mail (Oct 2026): the senders moved here from Settings → E-mail; every status chip now does something.
test('demo: the five active senders in prototype order, Blocked shows its own list, Proposed opens Plan → To confirm', async () => {
  const { getByText, getAllByText, queryByText } = await render(withQueryClient(<MailSenders />));
  const senders = ['bol.com', 'Klarna', 'Coolblue', 'Netflix', 'Tikkie'];
  expect(getAllByText(new RegExp(`^(${senders.join('|')})$`)).map((el) => el.children[0])).toEqual(senders);
  expect(getByText('… 7 more')).toBeTruthy();
  await fireEvent.press(getByText('Blocked · 1'));
  expect(getByText('Promo Deals')).toBeTruthy();
  expect(queryByText('bol.com')).toBeNull();
  await fireEvent.press(getByText('Proposed · 2'));
  expect(mockPush).toHaveBeenCalledWith('/settings/sources/email/senders');
});

test('outside demo: the database senders by status, and "Nothing yet" for an empty list', async () => {
  useSession.setState({ demo: false });
  await upsertSender(mockDb, { addressPattern: 'noreply@bol.com', displayName: 'bol.com', kindHint: 'purchase', status: 'active', seeded: 1 }, '');
  await upsertSender(mockDb, { addressPattern: 'info@thuisbezorgd.nl', displayName: 'Thuisbezorgd', kindHint: null, status: 'proposed', seeded: 0 }, '');
  const { findByText, getByText } = await render(withQueryClient(<MailSenders />));
  expect(await findByText('bol.com')).toBeTruthy();
  expect(getByText('Proposed · 1')).toBeTruthy();
  await fireEvent.press(getByText('Blocked · 0'));
  expect(getByText('Nothing yet')).toBeTruthy();
});
