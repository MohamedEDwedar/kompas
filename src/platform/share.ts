import { useIncomingShare } from 'expo-sharing';

// Phase 6b Task 3: text shared into the app (Android SEND text/plain; the plugin in app.json adds the intent
// filter). Platform-specific: the web build has no share target (share.web.ts).
export function useIncomingText(): { text: string | null; clear: () => void } {
  const { sharedPayloads, clearSharedPayloads } = useIncomingShare();
  const text = sharedPayloads.filter((p) => p.shareType === 'text' || p.shareType === 'url').map((p) => p.value).join(' ').trim();
  return { text: text || null, clear: clearSharedPayloads };
}
