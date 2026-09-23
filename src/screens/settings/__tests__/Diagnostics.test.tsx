import { render, fireEvent } from '@testing-library/react-native';
import { Diagnostics } from '../Diagnostics';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, replace: mockReplace }) }));

// showToast's 2500ms auto-hide would otherwise leave a real timer running past the test (same
// reasoning as src/components/sheets/__tests__/sheets.test.tsx).
beforeEach(async () => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  useSession.setState({ lang: 'en', demo: false });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  const AsyncStorage = require('@react-native-async-storage/async-storage');
  await AsyncStorage.clear();
});
afterEach(() => jest.useRealTimers());

test('four sync runs in prototype order, requests-today meta, ok/error chips', async () => {
  const { getByTestId, getByText, getAllByText } = await render(<Diagnostics />);
  expect(getByTestId('screen-settings-diagnostics')).toBeTruthy();
  expect(getByText('Bank requests today: 2 of 4')).toBeTruthy();
  // Rows in the prototype's own order: bank, Lidl Plus, Albert Heijn, bank (error).
  const names = getAllByText(/^(Bank|Lidl Plus|Albert Heijn)$/).map((n) => n.props.children);
  expect(names).toEqual(['Bank', 'Lidl Plus', 'Albert Heijn', 'Bank']);
  expect(getAllByText('ok')).toHaveLength(3);
  expect(getByText('error')).toBeTruthy();
});

test('"View log" navigates to the log route; "Export log" shows a toast', async () => {
  const { getByText } = await render(<Diagnostics />);
  await fireEvent.press(getByText('View log'));
  expect(mockPush).toHaveBeenCalledWith('/settings/diagnostics/log');
  await fireEvent.press(getByText('Export log'));
  expect(useOverlay.getState().toast?.text).toBe('Log exported');
});

test('back header reads "Settings" and calls router.back()', async () => {
  const { getByText } = await render(<Diagnostics />);
  await fireEvent.press(getByText('Settings'));
  expect(mockBack).toHaveBeenCalled();
});

// Native-only persisted demo switch (Task 8): visible under test (jest-expo's default platform is
// 'ios', not 'web'), toggling flips the session flag, persists to AsyncStorage and replaces to '/'.
test('demo switch toggles session.demo, persists kompas.demo, and replaces to /', async () => {
  const AsyncStorage = require('@react-native-async-storage/async-storage');
  const { getByLabelText } = await render(<Diagnostics />);
  const sw = getByLabelText('Demo data');
  await fireEvent.press(sw);
  expect(useSession.getState().demo).toBe(true);
  expect(mockReplace).toHaveBeenCalledWith('/');
  await Promise.resolve();
  expect(await AsyncStorage.getItem('kompas.demo')).toBe('1');
});
