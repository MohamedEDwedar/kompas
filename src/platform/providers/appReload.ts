import { DevSettings } from 'react-native';
import * as Updates from 'expo-updates';
import type { AppReload } from '../types';

export const appReload: AppReload = {
  async reload() {
    if (__DEV__) DevSettings.reload();
    else await Updates.reloadAsync();
  },
};
