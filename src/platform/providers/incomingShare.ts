import { useIncomingShare } from 'expo-sharing';
import type { IncomingShare } from '../types';

// Text shared into the app (Android SEND text/plain; the plugin in app.json adds the intent filter).
export const incomingShare: IncomingShare = {
  useText() {
    const { sharedPayloads, clearSharedPayloads } = useIncomingShare();
    const text = sharedPayloads.filter((p) => p.shareType === 'text' || p.shareType === 'url').map((p) => p.value).join(' ').trim();
    return { text: text || null, clear: clearSharedPayloads };
  },
};
