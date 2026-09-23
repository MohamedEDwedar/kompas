import { Stack, useGlobalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { loadPersistedDemo, sessionPatch, useSession } from '@/state/session';
import { AppProviders } from '@/components/AppProviders';
import { OverlayHost } from '@/components/OverlayHost';
import { DemoGate } from '@/components/DemoGate';

export default function RootLayout() {
  const params = useGlobalSearchParams();
  const set = useSession((s) => s.set);
  // Native-only persisted demo flag (Task 8), read once before the params effect below — on native
  // there's no query string to race with (sessionPatch's `demo` stays unset there), and on web
  // loadPersistedDemo() is a no-op so ?demo=1 always wins.
  useEffect(() => { loadPersistedDemo(); }, []);
  useEffect(() => { set(sessionPatch(params as Record<string, string | string[] | undefined>, useSession.getState().demo)); }, [params, set]);
  return (
    <AppProviders>
      <DemoGate>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />
      </DemoGate>
      <OverlayHost />
    </AppProviders>
  );
}
