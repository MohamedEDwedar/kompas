import { render, fireEvent } from '@testing-library/react-native';
import { I18nManager, Platform } from 'react-native';
import { Language } from '../Language';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { getDb } from '@/data/db';
import { setSetting } from '@/data/repos/settings';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack }) }));
jest.mock('@/data/db', () => ({ getDb: jest.fn(() => 'fake-db') }));
jest.mock('@/data/repos/settings', () => ({ setSetting: jest.fn() }));
const mockReload = jest.fn();
jest.mock('expo-updates', () => ({ reloadAsync: (...a: unknown[]) => mockReload(...a) }));
const mockSetSetting = setSetting as unknown as jest.Mock;
const mockGetDb = getDb as unknown as jest.Mock;

jest.setTimeout(15000); // font loading + fake timers push this file close to jest's 5s default

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  useSession.setState({ lang: 'en', themeMode: 'light', theme: 'light' });
  useOverlay.setState({ toast: null });
  mockBack.mockClear();
  mockSetSetting.mockClear();
  mockGetDb.mockClear();
  mockReload.mockClear();
  jest.useRealTimers();
});

function renderScreen() {
  useSession.setState({ lang: 'en', themeMode: 'light', theme: 'light' });
  return render(<Language />);
}

// Language.tsx's own options run through tr(), so at lang=en the "Nederlands" option is labelled
// "Dutch" (design/reference/en/settings-language.png — a dict id 'nederlands' really does translate it,
// unlike "العربية"/"English" at nl/ar which have no such id and stay literal). tr() no-ops entirely
// when the CURRENT lang is 'nl' (i18n/index.ts), so at nl the button reads "Nederlands" again.
test('picking a language sets session.lang and persists it', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Dutch'));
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
  await fireEvent.press(getByText('Dutch')); // en -> nl, both ltr: no reload
  expect(mockReload).not.toHaveBeenCalled();
  expect(forceRTL).not.toHaveBeenCalled();
  await fireEvent.press(getByText('العربية')); // nl -> ar: ltr -> rtl
  expect(forceRTL).toHaveBeenCalledWith(true);
  expect(mockReload).toHaveBeenCalledTimes(1);
  forceRTL.mockRestore();
  Object.defineProperty(Platform, 'OS', { get: () => originalOS });
});

test('picking a theme sets themeMode and the resolved theme, and persists it', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Dark'));
  expect(useSession.getState().themeMode).toBe('dark');
  expect(useSession.getState().theme).toBe('dark');
  expect(mockSetSetting).toHaveBeenCalledWith('fake-db', 'themeMode', 'dark');
});

test('the Arabic-Indic digits option is inert: no state change, only a toast', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('٠ ١ ٢ ٣'));
  expect(useOverlay.getState().toast?.text).toBe('Amounts and dates always use Dutch notation: € 1.234,56 and 12 Sep.');
  expect(mockSetSetting).not.toHaveBeenCalled();
});
