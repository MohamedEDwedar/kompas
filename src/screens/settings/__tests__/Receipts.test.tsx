import { render, fireEvent } from '@testing-library/react-native';
import { Receipts } from '../Receipts';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { receipts } from '@/data/schema';
import type { Db } from '@/data/db';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));

beforeEach(() => { mockDb = makeTestDb().db; mockPush.mockClear(); mockBack.mockClear(); useSession.setState({ lang: 'en', demo: true }); });

// Behavioural order test (D3 ruling 3): the pixel gate can't see same-shape rows in the wrong order.
// getAllByText walks the render tree in document order (Inbox.test.tsx's own pattern).
test('shows the header, title and the five sources in prototype order', async () => {
  const { getByTestId, getByText, getAllByText } = await render(withQueryClient(<Receipts />));
  expect(getByTestId('screen-settings-receipts')).toBeTruthy();
  expect(getByText('Settings')).toBeTruthy();
  expect(getByText('Receipts')).toBeTruthy();

  const names = ['Lidl Plus', 'Albert Heijn', 'Jumbo', 'Photo', 'E-mail'];
  const found = getAllByText(new RegExp(`^(${names.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(names);
  expect(getAllByText('signed in')).toHaveLength(2); // Lidl Plus + Albert Heijn
});

test('Jumbo "Sign in" pushes the WebView login route', async () => {
  const { getByText } = await render(withQueryClient(<Receipts />));
  await fireEvent.press(getByText('Sign in'));
  expect(mockPush).toHaveBeenCalledWith('/settings/receipts/login/jumbo');
});

test('e-mail "Manage" pushes the mail settings route', async () => {
  const { getByText } = await render(withQueryClient(<Receipts />));
  await fireEvent.press(getByText('Manage'));
  expect(mockPush).toHaveBeenCalledWith('/settings/mail');
});

// The prototype's Lidl/Albert Heijn "Uitloggen" button has no onclick at all (ruling 0) — it renders
// but does nothing when pressed, unlike Jumbo/e-mail's wired buttons above.
test('"Sign out" is inert, matching the prototype', async () => {
  const { getAllByText } = await render(withQueryClient(<Receipts />));
  const [signOut] = getAllByText('Sign out');
  await fireEvent.press(signOut);
  expect(mockPush).not.toHaveBeenCalled();
});

// Closeout B: a real database shows the truthful state of each source, never the demo's logins/counts.
describe('outside demo', () => {
  beforeEach(() => useSession.setState({ demo: false }));

  test('no logins, no mailbox, and the real photo receipts of this period', async () => {
    const now = new Date();
    const day = (offset: number) => new Date(now.getTime() + offset * 86_400_000).toISOString();
    await mockDb.insert(receipts).values([
      { source: 'photo', merchant: 'Plus', purchasedAt: day(0), totalCents: 1200, status: 'confirmed', createdAt: day(0) },
      { source: 'lidl', merchant: 'Lidl', purchasedAt: day(0), totalCents: 900, status: 'confirmed', createdAt: day(0) },
      { source: 'photo', merchant: 'Aldi', purchasedAt: day(-400), totalCents: 700, status: 'confirmed', createdAt: day(-400) },
    ]);
    const { findByText, getAllByText, queryByText, getByText } = await render(withQueryClient(<Receipts />));
    expect(await findByText('scan with the camera · 1 receipt this period')).toBeTruthy();
    expect(getAllByText('not signed in')).toHaveLength(2);
    expect(queryByText('signed in')).toBeNull();
    expect(queryByText('Sign out')).toBeNull();
    expect(queryByText('connected')).toBeNull();
    expect(getByText('orders from approved senders')).toBeTruthy();
    expect(getByText('always on')).toBeTruthy();
  });

  test('Arabic', async () => {
    useSession.setState({ lang: 'ar' });
    const { findByText, getAllByText } = await render(withQueryClient(<Receipts />));
    expect(await findByText('مسح بالكاميرا · 0 إيصالًا هذه الفترة')).toBeTruthy();
    expect(getAllByText('غير مسجّل الدخول')).toHaveLength(2);
  });
});
