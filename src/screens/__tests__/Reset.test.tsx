import { render, fireEvent, act } from '@testing-library/react-native';
import { Reset } from '../settings/Reset';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true, replace: mockReplace }) }));
jest.mock('@/data/db', () => ({ getDb: () => ({}) }));
const mockResetArea = jest.fn(async () => undefined);
const mockResetEverything = jest.fn(async () => undefined);
jest.mock('@/services/reset', () => ({ RESET_AREAS: ['transactions', 'banks', 'shops', 'plan', 'receipts', 'mail'], resetArea: (...a: unknown[]) => mockResetArea(...(a as [])), resetEverything: () => mockResetEverything() }));

let mockOthers: string[] | null = null;
const mockAskLeave = jest.fn();
jest.mock('@/hooks/useLeaveHousehold', () => ({ useLeaveHousehold: () => ({ others: mockOthers, ask: (...a: unknown[]) => mockAskLeave(...a) }) }));

type Dialog = { title: string; body: string; actions: { label: string; autofocus?: boolean; onPress: () => void }[] };
const dialog = () => useOverlay.getState().dialog as unknown as { id: string; props: Dialog };

beforeEach(() => { useOverlay.setState({ dialog: null, toast: null }); mockResetArea.mockClear(); mockResetEverything.mockClear(); mockAskLeave.mockReset(); mockOthers = null; });
afterEach(() => useSession.setState({ demo: true }));

test('each area asks first, naming it, with Cancel focused; Reset resets only that area', async () => {
  useSession.setState({ demo: false, lang: 'en' });
  const { getByText } = await render(withQueryClient(<Reset />));
  expect(getByText('Shop names, merges and what Kompas learned')).toBeTruthy();
  await fireEvent.press(getByText('Shops'));
  expect(dialog().id).toBe('reset');
  expect(dialog().props.title).toBe('Reset shops?');
  expect(dialog().props.actions.map((a) => [a.label, !!a.autofocus])).toEqual([['Cancel', true], ['Reset', false]]);
  await act(async () => { dialog().props.actions[1].onPress(); });
  expect(mockResetArea).toHaveBeenCalledWith({}, 'shops');
  expect(useOverlay.getState().toast?.text).toBe('Reset done');
});

test('Reset everything says what stays and returns to a first run', async () => {
  useSession.setState({ demo: false, lang: 'en' });
  const { getByText } = await render(withQueryClient(<Reset />));
  await fireEvent.press(getByText('Reset everything'));
  expect(dialog().props.body).toBe('All data on this phone is removed and Kompas starts as new. Your AI keys, language and theme stay.');
  await act(async () => { dialog().props.actions[1].onPress(); });
  expect(mockResetEverything).toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith('/');
});

// D-9: a reset that leaves the household out would leave the shared costs running on the other phone.
test('Reset everything in a household goes through leaving it first; only then it asks its own question', async () => {
  useSession.setState({ demo: false, lang: 'en' });
  mockOthers = ['Sara'];
  const { getByText } = await render(withQueryClient(<Reset />));
  await fireEvent.press(getByText('Reset everything'));
  expect(dialog().id).toBe('reset-household');
  expect(dialog().props.title).toBe('Leave the household first');
  expect(dialog().props.body).toBe('Reset everything clears only this phone. Your shared costs would go on for ⁨Sara⁩.');
  expect(dialog().props.actions.map((a) => [a.label, !!a.autofocus])).toEqual([['Cancel', true], ['Leave', false]]);
  await act(async () => { dialog().props.actions[1].onPress(); });
  expect(mockResetEverything).not.toHaveBeenCalled();
  const [left] = mockAskLeave.mock.calls[0] as [() => void];
  await act(async () => { left(); });
  expect([dialog().id, dialog().props.title]).toEqual(['reset', 'Reset everything?']);
  expect(mockResetEverything).not.toHaveBeenCalled();
});

test('an area of its own, and a household of one, need no leaving', async () => {
  useSession.setState({ demo: false, lang: 'en' });
  mockOthers = ['Sara'];
  const r = await render(withQueryClient(<Reset />));
  await fireEvent.press(r.getByText('Shops'));
  expect(dialog().id).toBe('reset');
  await r.unmount();
  mockOthers = [];
  const own = await render(withQueryClient(<Reset />));
  await fireEvent.press(own.getByText('Reset everything'));
  expect(dialog().id).toBe('reset');
});

test('the demo keeps its data and only says it is done', async () => {
  useSession.setState({ demo: true, lang: 'en' });
  const { getByText } = await render(withQueryClient(<Reset />));
  await fireEvent.press(getByText('Plan'));
  await act(async () => { dialog().props.actions[1].onPress(); });
  expect(mockResetArea).not.toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('Reset done');
});
