import { useEffect, useState, type PropsWithChildren } from 'react';
import { Platform, Text } from 'react-native';
import { useGlobalSearchParams } from 'expo-router';
import { useSession } from '@/state/session';
import { getDb, useDbReady } from '@/data/db';
import { seedDemo } from '@/data/demo/seed';
import { isDemoState } from '@/data/demo/states';
import { log } from '@/lib/log';
import { useOverlay, sheetIdFromPrototype } from '@/state/overlay';

// Extracted from app/_layout.tsx (Task 8 fix-round-1) so it's testable directly — the brief's context
// note assumed this file already existed; it didn't (DemoGate lived inline in RootLayout), but this is
// exactly what it describes now.
export function DemoGate({ children }: PropsWithChildren) {
  const { demo, state, demoKnown } = useSession();
  const demoState = isDemoState(state) ? state : null;
  const { ready, error } = useDbReady();
  const [seeded, setSeeded] = useState(!demo);
  const [seedError, setSeedError] = useState<string | undefined>(undefined);
  useEffect(() => {
    // Fix-round-1: `demo` alone isn't enough to gate this — on native it starts false and flips only
    // once loadPersistedDemo() (app/_layout.tsx's RootLayout) resolves, which is exactly the window
    // `useDbReady()` (keyed by dbNameFor(demo)) reports the REAL db ready in. Without `demoKnown`,
    // this effect (and the render guard below) would treat that stale `demo=false` as final and let
    // real/empty content flash before the persisted flag loads and swaps to kompas-demo.db.
    if (!demoKnown || !demo || !ready) return;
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
  }, [demo, demoKnown, ready, demoState]);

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
  // demoKnown first: nothing renders (not even the real/empty dataset) until the persisted `demo` flag
  // is resolved (native) or immediately (web) — see the comment on the effect above.
  if (!demoKnown || !ready || !seeded) return null;
  return <>{children}</>;
}
