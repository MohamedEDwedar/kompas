import { act, render, fireEvent } from '@testing-library/react-native';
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
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true }) }));

beforeEach(() => { mockDb = makeTestDb().db; mockPush.mockClear(); mockBack.mockClear(); useSession.setState({ lang: 'en', demo: true }); });

// Behavioural order test (D3 ruling 3): the pixel gate can't see same-shape rows in the wrong order.
// getAllByText walks the render tree in document order (Inbox.test.tsx's own pattern).
test('shows the header, title and the five sources in prototype order', async () => {
  const { getByTestId, getByText, getAllByText } = await render(withQueryClient(<Receipts />));
  expect(getByTestId('screen-settings-receipts')).toBeTruthy();
  expect(getByText('Sources')).toBeTruthy();
  expect(getByText('Shop apps')).toBeTruthy();

  const names = ['Lidl Plus', 'Albert Heijn', 'Jumbo', 'Photo', 'E-mail'];
  const found = getAllByText(new RegExp(`^(${names.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(names);
  expect(getAllByText('signed in')).toHaveLength(2); // Lidl Plus + Albert Heijn
});

test('Jumbo "Sign in" pushes the WebView login route', async () => {
  const { getByText } = await render(withQueryClient(<Receipts />));
  await fireEvent.press(getByText('Sign in'));
  expect(mockPush).toHaveBeenCalledWith('/settings/sources/shops/login/jumbo');
});

test('e-mail "Manage" pushes the mail settings route', async () => {
  const { getByText } = await render(withQueryClient(<Receipts />));
  await fireEvent.press(getByText('Manage'));
  expect(mockPush).toHaveBeenCalledWith('/settings/sources/email');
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
    expect(getByText('receipts from approved senders')).toBeTruthy();
    expect(getByText('always on')).toBeTruthy();
  });

  test('Arabic', async () => {
    useSession.setState({ lang: 'ar' });
    const { findByText, getAllByText } = await render(withQueryClient(<Receipts />));
    expect(await findByText('مسح بالكاميرا · ٠ إيصالًا هذه الفترة')).toBeTruthy();
    expect(getAllByText('غير مسجّل الدخول')).toHaveLength(2);
  });
});

// Phase 7 Task 7: outside demo the stores' buttons log in (the WebView, then a sync) and out.
const mockLogin = jest.fn(async (_ctx: unknown) => undefined);
const mockLogout = jest.fn(async () => undefined);
jest.mock('@/integrations/receipts/registry', () => ({ ...jest.requireActual('@/integrations/receipts/registry'), sourceById: (id: string) => ({ id, displayName: id === 'lidl' ? 'Lidl Plus' : id === 'jumbo' ? 'Jumbo' : 'Albert Heijn', auth: 'webview_oauth', login: mockLogin, logout: mockLogout }) }));
const mockSync = jest.fn(async (_t: string) => ({}));
jest.mock('@/services/sync/appSync', () => ({ runAppSync: (t: string) => mockSync(t) }));

describe('store logins outside demo', () => {
  beforeEach(() => { useSession.setState({ demo: false, lang: 'en' }); mockLogin.mockClear(); mockLogout.mockClear(); mockSync.mockClear(); });

  test('"Sign in" on Lidl Plus runs its login, syncs and says it is connected', async () => {
    const { findAllByText } = await render(withQueryClient(<Receipts />));
    const [lidl] = await findAllByText('Sign in');
    await act(async () => { fireEvent.press(lidl); });
    expect(mockLogin).toHaveBeenCalledTimes(1);
    expect(mockSync).toHaveBeenCalledWith('manual');
    expect(require('@/state/overlay').useOverlay.getState().toast?.text).toBe('Lidl Plus connected');
  });

  test('a logged-in store shows its last sync and "Sign out" logs it out', async () => {
    const { upsertSourceRow } = require('@/data/repos/receiptSources');
    await upsertSourceRow(mockDb, { sourceId: 'ah', status: 'ok', lastSync: '2026-09-05T08:00:00Z' });
    const { findByText } = await render(withQueryClient(<Receipts />));
    expect(await findByText('last sync 5 Sep · 0 receipts')).toBeTruthy();
    await act(async () => { fireEvent.press(await findByText('Sign out')); });
    expect(mockLogout).toHaveBeenCalledTimes(1);
  });

  // U13: two quick taps on Sign in run one login; a sign-out says so.
  test('a second tap on Sign in while the login runs does nothing', async () => {
    let finish!: () => void;
    mockLogin.mockImplementationOnce(() => new Promise<undefined>((r) => { finish = () => r(undefined); }));
    const { findAllByText } = await render(withQueryClient(<Receipts />));
    const [lidl] = await findAllByText('Sign in');
    await act(async () => { fireEvent.press(lidl); fireEvent.press(lidl); });
    expect(mockLogin).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); });
    await act(async () => { fireEvent.press((await findAllByText('Sign in'))[0]); });
    expect(mockLogin).toHaveBeenCalledTimes(2); // free again once the first one ended
  });

  test('Sign out confirms with a toast', async () => {
    const { upsertSourceRow } = require('@/data/repos/receiptSources');
    await upsertSourceRow(mockDb, { sourceId: 'ah', status: 'ok', lastSync: '2026-09-05T08:00:00Z' });
    const { findByText } = await render(withQueryClient(<Receipts />));
    require('@/state/overlay').useOverlay.setState({ toast: null });
    await act(async () => { fireEvent.press(await findByText('Sign out')); });
    expect(require('@/state/overlay').useOverlay.getState().toast?.text).toBe('Disconnected');
  });

  // Jumbo signs in on jumbo.com in the WebView (its source's auth is webview_oauth), then syncs like the others.
  test('"Sign in" on Jumbo runs its login through openWebView, syncs and says it is connected', async () => {
    const { findAllByText } = await render(withQueryClient(<Receipts />));
    await act(async () => { fireEvent.press((await findAllByText('Sign in'))[2]); });
    expect(mockLogin).toHaveBeenCalledTimes(1);
    expect(mockLogin.mock.calls[0][0]).toEqual(expect.objectContaining({ openWebView: expect.any(Function) }));
    expect(mockPush).not.toHaveBeenCalledWith('/settings/sources/shops/login/jumbo'); // the login opens the route itself
    expect(require('@/state/overlay').useOverlay.getState().toast?.text).toBe('Jumbo connected');
  });

  test('the WebView stores say the sign-in was refused, not wrong password; an unknown error says to try again', async () => {
    const { StoreLoginError } = require('@/integrations/receipts/storeAuth');
    mockLogin.mockRejectedValueOnce(new StoreLoginError('ah', 'credentials', 'x'));
    const { findAllByText } = await render(withQueryClient(<Receipts />));
    await act(async () => { fireEvent.press((await findAllByText('Sign in'))[1]); });
    expect(require('@/state/overlay').useOverlay.getState().toast?.text).toBe('Sign-in was refused. Try again.');
    mockLogin.mockRejectedValueOnce(new Error('SecureStore'));
    await act(async () => { fireEvent.press((await findAllByText('Sign in'))[1]); });
    expect(require('@/state/overlay').useOverlay.getState().toast?.text).toBe('Connecting failed. Try again.');
  });

  test('a cancelled login says nothing', async () => {
    mockLogin.mockRejectedValueOnce(new Error('cancelled'));
    const { findAllByText } = await render(withQueryClient(<Receipts />));
    require('@/state/overlay').useOverlay.setState({ toast: null });
    await act(async () => { fireEvent.press((await findAllByText('Sign in'))[1]); });
    expect(mockSync).not.toHaveBeenCalled();
    expect(require('@/state/overlay').useOverlay.getState().toast).toBeNull();
  });

  test.each([
    ['credentials', 'Sign-in was refused. Try again.'], // a WebView store: the password is typed on the store's page
    ['changed', 'The shop changed its sign-in. Update Kompas and try again.'],
    ['network', 'No connection. Try again.'],
  ])('a %s login failure shows its own message', async (failure, text) => {
    const { StoreLoginError } = require('@/integrations/receipts/storeAuth');
    mockLogin.mockRejectedValueOnce(new StoreLoginError('jumbo', failure, 'x'));
    const { findAllByText } = await render(withQueryClient(<Receipts />));
    await act(async () => { fireEvent.press((await findAllByText('Sign in'))[2]); });
    expect(require('@/state/overlay').useOverlay.getState().toast?.text).toBe(text);
  });

  test.each([
    ['en', 'receipts from the shop and its website'],
    ['nl', 'bonnen uit de winkel en van de website'],
    ['ar', 'إيصالات من المتجر ومن موقعه'],
  ])('the signed-out Jumbo row says %s: %s', async (lang, sub) => {
    useSession.setState({ lang: lang as 'en' });
    const { findByText } = await render(withQueryClient(<Receipts />));
    expect(await findByText(sub)).toBeTruthy();
  });
});
