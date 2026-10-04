import { render, fireEvent } from '@testing-library/react-native';
import { I18nManager, Platform } from 'react-native';
import { Language } from '../Language';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { getDb } from '@/data/db';
import { setSetting } from '@/data/repos/settings';
import { withQueryClient } from '@/test-utils/query';
import { __setPlatformForTests } from '@/platform/registry';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack, canGoBack: () => true }) }));
jest.mock('@/data/db', () => ({ getDb: jest.fn(() => 'fake-db') }));
jest.mock('@/data/repos/settings', () => ({ setSetting: jest.fn(async () => undefined) }));
const mockReload = jest.fn();
const mockSetSetting = setSetting as unknown as jest.Mock;
const mockGetDb = getDb as unknown as jest.Mock;

jest.setTimeout(15000); // font loading + fake timers push this file close to jest's 5s default

beforeEach(() => {
  jest.useFakeTimers();
  __setPlatformForTests({ appReload: { reload: async () => { mockReload(); } } });
});
afterEach(() => {
  useSession.setState({ lang: 'en', themeMode: 'light', theme: 'light', digits: 'auto' });
  useOverlay.setState({ toast: null });
  mockBack.mockClear();
  mockSetSetting.mockClear();
  mockGetDb.mockClear();
  mockReload.mockClear();
  __setPlatformForTests();
  jest.useRealTimers();
});

function renderScreen() {
  useSession.setState({ lang: 'en', themeMode: 'light', theme: 'light' });
  return render(withQueryClient(<Language />));
}

// Settings → Taal & thema (27 Sep 2026, kompas-ui-spec.md §5.40): each language is written in itself, with its
// name in the current language under it (not under the one in use); themes are previews; digits only in Arabic.
test('languages show their own name, the one in use ticked, the others named in the current language', async () => {
  const { getByText, getByTestId, queryByText } = await renderScreen();
  expect(getByText('Nederlands')).toBeTruthy();
  expect(getByText('English')).toBeTruthy();
  expect(getByText('العربية')).toBeTruthy();
  expect(getByText('Dutch')).toBeTruthy();
  expect(getByText('Arabic')).toBeTruthy();
  expect(getByTestId('lang-en').props.accessibilityState).toEqual({ selected: true });
  expect(getByTestId('lang-nl').props.accessibilityState).toEqual({ selected: false });
  expect(queryByText('Digits')).toBeNull(); // Arabic only
});

test('picking a language sets session.lang and persists it', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Nederlands'));
  expect(useSession.getState().lang).toBe('nl');
  expect(mockSetSetting).toHaveBeenCalledWith('fake-db', 'lang', 'nl');
});

test('switching to Arabic flips native RTL and reloads (same-direction switch does not)', async () => {
  // React Native's own I18nManager.isRTL is a constant baked in at module load (real forceRTL only
  // takes effect after the native relaunch AppProviders' comment already calls out) — so the only thing
  // observable in a test is that forceRTL/reloadAsync were CALLED, not that .isRTL flipped live.
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { get: () => 'ios' });
  const forceRTL = jest.spyOn(I18nManager, 'forceRTL');
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Nederlands')); // en -> nl, both ltr: no reload
  expect(mockReload).not.toHaveBeenCalled();
  expect(forceRTL).not.toHaveBeenCalled();
  await fireEvent.press(getByText('العربية')); // nl -> ar: ltr -> rtl
  expect(forceRTL).toHaveBeenCalledWith(true);
  expect(mockReload).toHaveBeenCalledTimes(1);
  forceRTL.mockRestore();
  Object.defineProperty(Platform, 'OS', { get: () => originalOS });
});

test('picking a theme preview sets themeMode and the resolved theme, and persists it', async () => {
  const { getByText, getByTestId } = await renderScreen();
  expect(getByTestId('theme-light').props.accessibilityState).toEqual({ selected: true });
  await fireEvent.press(getByText('Dark'));
  expect(useSession.getState().themeMode).toBe('dark');
  expect(useSession.getState().theme).toBe('dark');
  expect(mockSetSetting).toHaveBeenCalledWith('fake-db', 'themeMode', 'dark');
});

test('in Arabic the digits can be chosen: Arabic-Indic is stored and used', async () => {
  useSession.setState({ lang: 'ar', digits: 'latn' });
  const { getByText, getByTestId } = await render(withQueryClient(<Language />));
  expect(getByText('الأرقام')).toBeTruthy();
  expect(getByTestId('digits-latn').props.accessibilityState).toEqual({ selected: true });
  await fireEvent.press(getByTestId('digits-arab'));
  expect(useSession.getState().digits).toBe('arab');
  expect(mockSetSetting).toHaveBeenCalledWith('fake-db', 'digits', 'arab');
});

// English first (Task 4): never chosen ('auto') shows Arabic-Indic ticked and stores nothing until the owner picks Latin.
test('in Arabic Arabic-Indic is ticked until the owner picks; a pick of Latin is stored', async () => {
  useSession.setState({ lang: 'ar', digits: 'auto' });
  const { getByTestId } = await render(withQueryClient(<Language />));
  expect(getByTestId('digits-arab').props.accessibilityState).toEqual({ selected: true });
  await fireEvent.press(getByTestId('digits-arab'));
  expect(mockSetSetting).not.toHaveBeenCalledWith('fake-db', 'digits', expect.anything());
  await fireEvent.press(getByTestId('digits-latn'));
  expect(useSession.getState().digits).toBe('latn');
  expect(mockSetSetting).toHaveBeenCalledWith('fake-db', 'digits', 'latn');
});

// English first (Task 5): the note under the pickers is true again — each language formats amounts and dates its own way.
test.each([
  ['en', 'Amounts and dates follow the language you choose.'],
  ['nl', 'Bedragen en datums volgen de taal die je kiest.'],
  ['ar', 'تتبع المبالغ والتواريخ اللغة التي تختارها.'],
] as const)('the note says amounts and dates follow the chosen language (%s)', async (lang, note) => {
  useSession.setState({ lang });
  const { getByText, queryByText } = await render(withQueryClient(<Language />));
  expect(getByText(note)).toBeTruthy();
  expect(queryByText(/Dutch notation|Nederlandse notatie|الصيغة الهولندية/)).toBeNull();
});

// U7: the row is stored before the app reloads for the new direction, and a failed write does not reload at all.
test('a switch to Arabic waits for the stored language before reloading; a failed write never reloads', async () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { get: () => 'ios' });
  let release!: () => void;
  mockSetSetting.mockImplementationOnce(() => new Promise<void>((r) => { release = r; }));
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('العربية'));
  expect(mockReload).not.toHaveBeenCalled(); // still writing
  await jest.requireActual('@testing-library/react-native').act(async () => { release(); });
  expect(mockReload).toHaveBeenCalledTimes(1);
  mockReload.mockClear();
  mockSetSetting.mockRejectedValueOnce(new Error('disk'));
  useSession.setState({ lang: 'en' });
  await fireEvent.press(getByText('العربية'));
  expect(mockReload).not.toHaveBeenCalled();
  Object.defineProperty(Platform, 'OS', { get: () => originalOS });
});
