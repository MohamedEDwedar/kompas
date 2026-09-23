import { Stack, useGlobalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { sessionFromParams, useSession } from '@/state/session';
import { AppProviders } from '@/components/AppProviders';
import { DemoGate } from '@/components/DemoGate';
import { OverlayHost } from '@/components/OverlayHost';

export default function RootLayout() {
  const params = useGlobalSearchParams();
  const set = useSession((s) => s.set);
  useEffect(() => { set(sessionFromParams(params as Record<string, string | string[] | undefined>)); }, [params, set]);
  return (
    <AppProviders>
      <DemoGate>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />
      </DemoGate>
      <OverlayHost />
    </AppProviders>
  );
}
