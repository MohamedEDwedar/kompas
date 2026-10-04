import * as Linking from 'expo-linking';
import type { UrlOpener } from '../types';

export const urlOpener: UrlOpener = {
  open: async (url) => { await Linking.openURL(url); },
  canOpen: (url) => Linking.canOpenURL(url),
};
