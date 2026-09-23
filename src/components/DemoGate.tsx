import { useGlobalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { Platform, Text } from 'react-native';
import { useSession } from '@/state/session';
import { dbNameFor, getDb, useDbReady } from '@/data/db';
import { seedDemo } from '@/data/demo/seed';
import { isDemoState } from '@/data/demo/states';
import { log } from '@/lib/log';
import { useOverlay, sheetIdFromPrototype } from '@/state/overlay';

export function DemoGate({ children }: PropsWithChildren) {
  const { demo, state } = useSession();
  const demoState = isDemoState(state) ? state : null;
  const { ready, error } = useDbReady();
  const client = useQueryClient();
  // `seeded` is tied to the dataset, not a flag: a new db or ?state= is unseeded from its first render,
  // so the old dataset never shows while the new one seeds (final review #3).
  const key = `${dbNameFor(demo)}:${demoState}`;
  const [seededKey, setSeededKey] = useState<string | null>(null);
  const seeded = !demo || seededKey === key;
  const [seedError, setSeedError] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!demo || !ready) return;
    let cancelled = false;
    setSeedError(undefined);
    seedDemo(getDb(), demoState)
      .then(() => {
        if (cancelled) return;
        // Cached results belong to the previous dataset; staleTime would otherwise serve them for a minute.
        client.resetQueries();
        setSeededKey(key);
      })
      .catch((e) => {
        // DrizzleError's own message is only "Failed to run the query '<sql>'"; the driver's real
        // error (what SQLite actually objected to) is on `cause`, so surface both or the screen and
        // the log both say nothing useful.
        const cause = e instanceof Error && e.cause ? ` — ${String((e.cause as Error).message ?? e.cause)}` : '';
        log.error('seedDemo', `${String(e)}${cause}`);
        if (!cancelled) setSeedError(`${e instanceof Error ? e.message : String(e)}${cause}`);
      });
    return () => { cancelled = true; };
  }, [demo, ready, demoState, key, client]);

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
