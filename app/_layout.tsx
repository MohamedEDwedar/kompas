import { Stack, useGlobalSearchParams } from 'expo-router';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { Text } from 'react-native';
import { sessionFromParams, useSession } from '@/state/session';
import { AppProviders } from '@/components/AppProviders';
import { OverlayHost } from '@/components/OverlayHost';
import { getDb, useDbReady } from '@/data/db';
import { seedDemo } from '@/data/demo/seed';
import { isDemoState } from '@/data/demo/states';
import { log } from '@/lib/log';

function DemoGate({ children }: PropsWithChildren) {
  const { demo, state } = useSession();
  const demoState = isDemoState(state) ? state : null;
  const { ready, error } = useDbReady();
  const [seeded, setSeeded] = useState(!demo);
  const [seedError, setSeedError] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!demo || !ready) return;
    let cancelled = false;
    setSeeded(false); // a different ?state= means a different dataset: never show the old one while reseeding
    setSeedError(undefined);
    seedDemo(getDb(), demoState)
      .then(() => !cancelled && setSeeded(true))
      .catch((e) => {
        log.error('seedDemo', String(e));
        if (!cancelled) setSeedError(e instanceof Error ? e.message : String(e));
      });
    return () => { cancelled = true; };
  }, [demo, ready, demoState]);
  if (error) return <Text testID="db-error">{String(error.message)}</Text>;
  if (seedError) return <Text testID="db-error">{seedError}</Text>;
  if (!ready || !seeded) return null;
  return <>{children}</>;
}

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
