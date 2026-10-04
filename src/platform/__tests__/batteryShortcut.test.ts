import { Platform } from 'react-native';

// Deferred item 5: the shortcut to Android's battery-optimisation list, so the background update is not held back.
const mockStart = jest.fn(async (_action: string) => ({ resultCode: 0 }));
jest.mock('expo-intent-launcher', () => ({
  ActivityAction: { IGNORE_BATTERY_OPTIMIZATION_SETTINGS: 'android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS' },
  startActivityAsync: (action: string) => mockStart(action),
}));
import { batteryShortcut } from '../providers/batteryShortcut';

const setOs = (os: string) => Object.defineProperty(Platform, 'OS', { get: () => os, configurable: true });
afterEach(() => { setOs('ios'); mockStart.mockClear(); });

test('Android only', () => {
  setOs('android');
  expect(batteryShortcut.available()).toBe(true);
  setOs('ios');
  expect(batteryShortcut.available()).toBe(false);
});

test('opens the system list of apps left out of battery optimisation', async () => {
  setOs('android');
  expect(await batteryShortcut.open()).toBe(true);
  expect(mockStart).toHaveBeenCalledWith('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
});

test('a phone without that screen: no throw, false', async () => {
  setOs('android');
  mockStart.mockRejectedValueOnce(new Error('ActivityNotFoundException'));
  expect(await batteryShortcut.open()).toBe(false);
});

test('not on Android: nothing is started', async () => {
  expect(await batteryShortcut.open()).toBe(false);
  expect(mockStart).not.toHaveBeenCalled();
});
