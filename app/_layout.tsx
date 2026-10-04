// First: secure random numbers for @noble's crypto (Hermes has no Web Crypto).
import '@/lib/cryptoPolyfill';
// Phase 9: defines the opt-in background sync task at startup, so the OS can start it without the UI.
import '@/services/background/task';
import { Stack, useGlobalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { runtime } from '@/platform/runtime';
import { loadPersistedDemo, sessionPatch, useSession } from '@/state/session';
import { ErrorView } from '@/components/ErrorView';
import { AppProviders } from '@/components/AppProviders';
import { OverlayHost } from '@/components/OverlayHost';
import { OverlayRouteGuard } from '@/components/OverlayRouteGuard';
import { DbGate } from '@/components/DbGate';
import { NotificationTaps } from '@/components/NotificationTaps';
import { ShareTarget } from '@/components/ShareTarget';
import { ReceiptSourceHosts } from '@/components/ReceiptSourceHosts';
import { CarrierHosts } from '@/sharing/carriers/Hosts';

// A screen that throws while rendering ends here (expo-router's own error screen is unstyled English).
export function ErrorBoundary({ retry }: { error: Error; retry: () => Promise<void> }) {
  return <ErrorView onRetry={() => { void retry(); }} />;
}

export default function RootLayout() {
  const params = useGlobalSearchParams();
  const set = useSession((s) => s.set);
  const demoKnown = useSession((s) => s.demoKnown);
  // Native-only persisted demo flag (Task 8), read once before the params effect below — on native
  // there's no query string to race with (sessionPatch's `demo` stays unset there), and on web
  // loadPersistedDemo() is a no-op so ?demo=1 always wins.
  useEffect(() => { loadPersistedDemo(); }, []);
  // Re-applied once the persisted demo flag is known (review M11): a native cold-start deep link carrying
  // ?state= on a persisted-demo device would otherwise be judged against demo=false and lose its state.
  // Only the web build reads ?demo=, ?lang=, ?theme= and ?state= (the visual gate and the prototype's links). On a phone
  // any app can send a kompas:// link, and one with ?demo=1 must not swap the owner's data for the demo (S11).
  useEffect(() => {
    if (!runtime.isWeb) return;
    set(sessionPatch(params as Record<string, string | string[] | undefined>, useSession.getState().demo));
  }, [params, set, demoKnown]);
  return (
    <AppProviders>
      <DbGate>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />
        <NotificationTaps />
        <ShareTarget />
      </DbGate>
      <ReceiptSourceHosts />
      <CarrierHosts />
      <OverlayHost />
      <OverlayRouteGuard />
    </AppProviders>
  );
}
