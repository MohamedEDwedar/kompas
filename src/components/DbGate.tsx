import { useGlobalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { ErrorView } from './ErrorView';
import { appReload } from '@/platform/registry';
import { runtime } from '@/platform/runtime';
import { useSession } from '@/state/session';
import { dbNameFor, getDb, useDbReady } from '@/data/db';
import { seedDemo } from '@/data/demo/seed';
import { seedTaxonomy } from '@/data/seed';
import { runAppSync, setSyncInvalidate } from '@/services/sync/appSync';
import { isDemoState } from '@/data/demo/states';
import { log } from '@/lib/log';
import { useOverlay, sheetIdFromPrototype, sheetPropsFromPrototype } from '@/state/overlay';
import { invalidate, invalidateForSync } from '@/hooks/queryKeys';

export function DbGate({ children }: PropsWithChildren) {
  // Performance A: three fields, not the whole session (a language or theme change must not re-render the gate).
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const demoKnown = useSession((s) => s.demoKnown);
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
    // D3 task-8: `demo` alone isn't enough to gate this — on native it starts false and flips only
    // once loadPersistedDemo() (app/_layout.tsx's RootLayout) resolves, which is exactly the window
    // `useDbReady()` (keyed by dbNameFor(demo)) reports the REAL db ready in. Without `demoKnown`,
    // this effect (and the render guard below) would treat that stale `demo=false` as final and let
    // real/empty content flash before the persisted flag loads and swaps to kompas-demo.db.
    if (!demoKnown || !demo || !ready) return;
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
  }, [demo, demoKnown, ready, demoState, key, client]);

  // Phase 1: a real database gets the seed taxonomy (idempotent, missing keys only; no merchant rules since the
  // stores plan: they are learned from the owner's data). It
  // runs in the background — the rows are reference data, nothing is lost by rendering first — and the
  // cached queries refetch once it lands so category lists pick the new rows up.
  // Phase 5: then a sync (phone spec §7: cycle rollover, the banks, post-processing, alerts, backup), again
  // whenever the app comes back to the foreground. The orchestrator refuses a second run while one is going.
  // Never blocks rendering.
  useEffect(() => {
    if (!demoKnown || demo || !ready) return;
    // Performance A: a sync refreshes only the queries reading what it changed, and nothing when nothing did.
    setSyncInvalidate((changes) => { void invalidateForSync(client, changes); });
    const sync = (trigger: 'open' | 'foreground') => runAppSync(trigger).catch((e) => log.error('sync', String(e)));
    seedTaxonomy(getDb())
      .then((n) => { if (n.categories) void invalidate(client, 'categorySeed'); })
      .catch((e) => log.error('seedTaxonomy', String(e)))
      .then(() => sync('open'));
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void sync('foreground'); });
    return () => sub.remove();
  }, [demo, demoKnown, ready, client]);

  // Visual gate for sheets (task-8-brief.md): once the demo db is ready, `?sheet=<id>` opens that sheet
  // over the current route with no entrance animation, so a screenshot can be taken of it directly.
  const sheetParam = useGlobalSearchParams().sheet;
  const openSheet = useOverlay((s) => s.openSheet);
  useEffect(() => {
    if (!runtime.isWeb || !demo || !seeded) return;
    const raw = Array.isArray(sheetParam) ? sheetParam[0] : sheetParam;
    const id = raw ? sheetIdFromPrototype(raw) : null;
    if (id) openSheet(id, sheetPropsFromPrototype(raw!), true);
  }, [demo, seeded, sheetParam, openSheet]);

  // A database that will not open, or a demo seed that failed: the themed error view with a way to try again (U15).
  // What failed is in the log (db.ts, above); the screen does not print it.
  if (error || seedError) return <ErrorView testID="db-error" onRetry={() => { void appReload().reload(); }} />;
  // demoKnown first: nothing renders (not even the real/empty dataset) until the persisted `demo` flag
  // is resolved (native) or immediately (web) — see the comment on the seed effect above.
  if (!demoKnown || !ready || !seeded) return null;
  // The prototype's frame of the same view (Screen/StartupError, visual gate only).
  if (demo && state === 'startup-error') return <ErrorView onRetry={() => {}} />;
  return <>{children}</>;
}
