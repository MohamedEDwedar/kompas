import * as Sharing from 'expo-sharing';
import type { FileSharer } from '../types';

export const fileSharer: FileSharer = {
  isAvailable: () => Sharing.isAvailableAsync(),
  share: (uri, o) => Sharing.shareAsync(uri, { mimeType: o.mime, dialogTitle: o.title }),
};
