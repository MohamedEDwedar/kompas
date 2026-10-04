import { backgroundTasks } from '@/platform/registry';
import type { BackgroundStatus } from '@/platform/types';
import { ensureMigrated, openDb, type Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { log } from '@/lib/log';
import type { SyncTrigger } from '@/services/sync/SyncOrchestrator';

// Phase 9 (phone spec §12.4, F30): an opt-in background sync through expo-background-task (expo-background-fetch,
// which the spec names, is deprecated for it). Best effort: the OS decides when it runs, if at all, and nothing the
// app shows depends on it — the sync on opening the app stays the real one. Off by default.
const SETTING = 'backgroundSync';
const MIN_GAP_MIN = 180;

export function planBackgroundRun(i: { enabled: boolean; lastSuccessAt: string | null; now: Date; minGapMinutes?: number }): 'run' | 'skip' {
  if (!i.enabled) return 'skip';
  if (!i.lastSuccessAt) return 'run';
  return (i.now.getTime() - Date.parse(i.lastSuccessAt)) / 60_000 >= (i.minGapMinutes ?? MIN_GAP_MIN) ? 'run' : 'skip';
}

export interface BackgroundDeps { db: () => Promise<Db>; sync: (t: SyncTrigger) => Promise<unknown>; now: () => Date }
// The owner's own database, never the demo one; migrated first, since the app may not be open.
const defaults: BackgroundDeps = {
  db: async () => { await ensureMigrated('kompas.db'); return openDb('kompas.db'); },
  // Required on first use: this module is the app's first import, and the sync graph is most of the bundle.
  sync: (t) => (require('@/services/sync/appSync') as typeof import('@/services/sync/appSync')).runAppSync(t),
  now: () => new Date(),
};

/** One background run. The orchestrator applies its own bank, receipt and mail throttles on top. */
export async function runBackgroundSync(deps: BackgroundDeps = defaults): Promise<'skipped' | 'ran' | 'failed'> {
  try {
    const db = await deps.db();
    const enabled = (await getSetting<boolean>(db, SETTING)) ?? false;
    if (planBackgroundRun({ enabled, lastSuccessAt: await getSetting<string>(db, 'lastSyncAt'), now: deps.now() }) === 'skip') return 'skipped';
    await deps.sync('background');
    await setSetting(db, 'lastBackgroundRunAt', deps.now().toISOString());
    return 'ran';
  } catch (e) {
    log.error('background sync failed', String(e).slice(0, 160));
    return 'failed';
  }
}

// Defined at import (app/_layout.tsx imports this module first), so the OS can start the task headless.
backgroundTasks().define(async () => ((await runBackgroundSync()) === 'failed' ? 'failed' : 'success'));

export async function setBackgroundSyncEnabled(db: Db, enabled: boolean): Promise<void> {
  await setSetting(db, SETTING, enabled);
  if (enabled) await backgroundTasks().register();
  else await backgroundTasks().unregister();
}

export const backgroundSyncStatus = (): Promise<BackgroundStatus> => backgroundTasks().status();
