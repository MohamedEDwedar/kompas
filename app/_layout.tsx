import { Stack, useGlobalSearchParams } from 'expo-router';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { Text } from 'react-native';
import { sessionFromParams, useSession } from '@/state/session';
import { AppProviders } from '@/components/AppProviders';
import { getDb, useDbReady } from '@/data/db';
import { seedDemo } from '@/data/demo/seed';
import { isDemoState, type DemoState } from '@/data/demo/states';
import { memoryReposActive } from '@/data/demo/memoryRepos';
import { log } from '@/lib/log';

function DbGate({ demo, state, children }: PropsWithChildren<{ demo: boolean; state: DemoState | null }>) {
  const { ready, error } = useDbReady();
  const [seeded, setSeeded] = useState(!demo);
  useEffect(() => {
    if (!demo || !ready) return;
    seedDemo(getDb(), state)
      .then(() => setSeeded(true))
      .catch((e) => log.error('seedDemo', String(e)));
  }, [demo, ready, state]);
  if (error) return <Text testID="db-error">{String(error.message)}</Text>;
  if (!ready || !seeded) return null;
  return <>{children}</>;
}

function DemoGate({ children }: PropsWithChildren) {
  const { demo, state } = useSession();
  const demoState = isDemoState(state) ? state : null;
  // Web demo reads the fixture from memory (see memoryRepos.ts): opening the database would throw there.
  if (memoryReposActive(demo)) return <>{children}</>;
  return <DbGate demo={demo} state={demoState}>{children}</DbGate>;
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
    </AppProviders>
  );
}
