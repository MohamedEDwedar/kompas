import * as Clipboard from 'expo-clipboard';
import type { Clipboard as ClipboardFacility } from '../types';

export const clipboard: ClipboardFacility = {
  setText: async (text) => { await Clipboard.setStringAsync(text); },
  getText: () => Clipboard.getStringAsync(),
};
