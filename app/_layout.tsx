import { Stack, useGlobalSearchParams } from 'expo-router';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { Platform, Text } from 'react-native';
import { loadPersistedDemo, sessionFromParams, useSession } from '@/state/session';
import { AppProviders } from '@/components/AppProviders';
import { OverlayHost } from '@/components/OverlayHost';
import { getDb, useDbReady } from '@/data/db';
import { seedDemo } from '@/data/demo/seed';
import { isDemoState } from '@/data/demo/states';
import { log } from '@/lib/log';
import { useOverlay, sheetIdFromPrototype } from '@/state/overlay';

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
        // DrizzleError's own message is only "Failed to run the query '<sql>'"; the driver's real
        // error (what SQLite actually objected to) is on `cause`, so surface both or the screen and
        // the log both say nothing useful.
        const cause = e instanceof Error && e.cause ? ` — ${String((e.cause as Error).message ?? e.cause)}` : '';
        log.error('seedDemo', `${String(e)}${cause}`);
        if (!cancelled) setSeedError(`${e instanceof Error ? e.message : String(e)}${cause}`);
      });
    return () => { cancelled = true; };
  }, [demo, ready, demoState]);

  // Visual gate for sheets (task-8-brief.md): once the demo db is ready, `?sheet=<id>` opens that sheet
  // over the current route with no entrance animation, so a screenshot can be taken of it directly.
  const sheetParam = useGlobalSearchParams().sheet;
  const openSheet = useOverlay((s) => s.openSheet);
  useEffect(() => {
    if (Platform.OS !== 'web' || !demo || !seeded) return;
    const raw = Array.isArray(sheetParam) ? sheetParam[0] : sheetParam;
    const id = raw ? sheetIdFromPrototype(raw) : null;
    if (id) openSheet(id, undefined, true);
  }, [demo, seeded, sheetParam, openSheet]);

  if (error) return <Text testID="db-error">{String(error.message)}</Text>;
  if (seedError) return <Text testID="db-error">{seedError}</Text>;
  if (!ready || !seeded) return null;
  return <>{children}</>;
}

export default function RootLayout() {
  const params = useGlobalSearchParams();
  const set = useSession((s) => s.set);
  // Native-only persisted demo flag (Task 8), read once before the params effect below — on native
  // there's no query string to race with (sessionFromParams' `demo` stays unset there), and on web
  // loadPersistedDemo() is a no-op so ?demo=1 always wins.
  useEffect(() => { loadPersistedDemo(); }, []);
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
