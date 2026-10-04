import { Platform } from 'react-native';
import { ActivityAction, startActivityAsync } from 'expo-intent-launcher';
import { log } from '@/lib/log';
import type { BatteryShortcut } from '../types';

// Deferred item 5: Android may hold the background update back to save battery; this opens the system list where
// the owner can leave Kompas out of battery optimisation. The list needs no permission (the direct "allow" dialog
// would). Android only: iOS and the web have no such setting.
export const batteryShortcut: BatteryShortcut = {
  available: (): boolean => Platform.OS === 'android',
  async open(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      await startActivityAsync(ActivityAction.IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
      return true;
    } catch (e) {
      log.warn('battery settings: could not open', String(e).slice(0, 80));
      return false;
    }
  },
};
