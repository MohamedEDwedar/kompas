import { render, fireEvent } from '@testing-library/react-native';
import { Receipts } from '../Receipts';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));

beforeEach(() => { mockPush.mockClear(); mockBack.mockClear(); useSession.setState({ lang: 'en' }); });

// Behavioural order test (D3 ruling 3): the pixel gate can't see same-shape rows in the wrong order.
// getAllByText walks the render tree in document order (Inbox.test.tsx's own pattern).
test('shows the header, title and the five sources in prototype order', async () => {
  const { getByTestId, getByText, getAllByText } = await render(<Receipts />);
  expect(getByTestId('screen-settings-receipts')).toBeTruthy();
  expect(getByText('Settings')).toBeTruthy();
  expect(getByText('Receipts')).toBeTruthy();

  const names = ['Lidl Plus', 'Albert Heijn', 'Jumbo', 'Photo', 'E-mail'];
  const found = getAllByText(new RegExp(`^(${names.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(names);
  expect(getAllByText('signed in')).toHaveLength(2); // Lidl Plus + Albert Heijn
});

test('Jumbo "Sign in" pushes the WebView login route', async () => {
  const { getByText } = await render(<Receipts />);
  await fireEvent.press(getByText('Sign in'));
  expect(mockPush).toHaveBeenCalledWith('/settings/receipts/login/jumbo');
});

test('e-mail "Manage" pushes the mail settings route', async () => {
  const { getByText } = await render(<Receipts />);
  await fireEvent.press(getByText('Manage'));
  expect(mockPush).toHaveBeenCalledWith('/settings/mail');
});

// The prototype's Lidl/Albert Heijn "Uitloggen" button has no onclick at all (ruling 0) — it renders
// but does nothing when pressed, unlike Jumbo/e-mail's wired buttons above.
test('"Sign out" is inert, matching the prototype', async () => {
  const { getAllByText } = await render(<Receipts />);
  const [signOut] = getAllByText('Sign out');
  await fireEvent.press(signOut);
  expect(mockPush).not.toHaveBeenCalled();
});
