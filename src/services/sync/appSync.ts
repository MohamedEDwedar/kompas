import { create } from 'zustand';
import { getDb } from '@/data/db';
import { getClock } from '@/lib/clock';
import { aggregatorFromStore } from '@/integrations/bank/credentials';
import { maybeBackup } from '@/integrations/backup/BackupService';
import { applyKeepHistory } from '@/services/history';
import { NotificationScheduler } from '@/services/notifications/Scheduler';
import { runMailStep } from '@/integrations/mail/sync';
import { narrateClosedCycle } from '@/integrations/llm/narration';
import { onTaskSaved, reconcileAgendaAlerts } from '@/services/alerts/tasks';
import { useSession } from '@/state/session';
import { log, safeErr } from '@/lib/log';
import { syncReceipts } from './syncReceipts';
import { runRepairs } from './steps/repairs';
import { postProcessNew } from './postProcess';
import { matchSettlements } from '@/sharing/settle';
import { renewDueLists } from '@/services/shopping/lists';
import { refineStores } from '@/services/stores/storeAi';
import { translateIncoming } from '@/services/translate/step';
import { rolloverCyclesIfNeeded } from './rollover';
import { backfillHealth } from './healthBackfill';
import { createOrchestrator, noChanges, type SyncChanges, type SyncSummary, type SyncTrigger } from './SyncOrchestrator';
import { runShareSync } from '@/sharing/sync';
import { householdCarrier } from '@/sharing/carriers/registry';
import { optimizeDb } from '@/data/optimize';

// The app's one orchestrator (phone spec §7) over the real database: opened by DbGate on start and on
// return to the foreground, by Today's pull-to-refresh with 'manual'. Outside demo only.
export const useSyncState = create<{ running: boolean; last: SyncSummary | null }>(() => ({ running: false, last: null }));

let invalidate: (changes: SyncChanges) => void = () => {};
/** The query client's refresh for what a run changed, handed in by DbGate (the orchestrator itself knows no React). */
export function setSyncInvalidate(fn: (changes: SyncChanges) => void) {
  invalidate = fn;
}

/**
 * Performance A: a sync the app starts on its own (on open, on return to the foreground, in the background) runs at
 * most once per FOREGROUND_GAP_MS; the owner's pull-to-refresh ('manual') always runs. The banks keep their own
 * throttle on top (throttle.ts: 3 h per account, 4 a day).
 */
export const FOREGROUND_GAP_MS = 15 * 60_000;
let lastStartedAt: number | null = null;
/** Tests: forget the last run. */
export function resetSyncThrottle() {
  lastStartedAt = null;
}

// Made on the first run: the database opens after the app starts (DbGate).
let orchestrator: ReturnType<typeof createOrchestrator> | null = null;
const make = () => createOrchestrator({
  db: getDb(),
  now: () => getClock()(),
  bankAggregator: () => aggregatorFromStore({ fetch: (...a) => fetch(...a), now: () => getClock()() }),
  steps: {
    rolloverCyclesIfNeeded,
    // Phase 7: Lidl Plus and Albert Heijn receipts (every 6 h per store).
    syncReceipts: (db, now, force) => syncReceipts(db, { force, now }),
    // Shops repair: stored card rows re-keyed and stored Lidl receipts fetched again, once each.
    repairs: (db, now) => runRepairs(db, now),
    // Phase 6c: the mailboxes (every 2 h), then announced purchases meet the bank rows already there. Mail triage:
    // each task the step creates, moves or cancels re-evaluates its alerts (task_urgent, appointment_soon).
    syncMail: (db, now, force) => runMailStep(db, now, { force, onTask: onTaskSaved }),
    postProcess: (db, ids) => postProcessNew(db, ids),
    // Financial health from day one: the imported history's closed cycles get their health rows.
    backfillHealth,
    // Winkels: Jev's store checks (nothing is sent without a TypeSafe key).
    refineStores: (db, now) => refineStores(db, now),
    // Agenda: a task that arrived or changed without the Agenda UI gets its alert, a stale alert goes.
    reconcileAgenda: reconcileAgendaAlerts,
    // Shopping lists: a list past its end is closed and the next made.
    renewDueLists: async (db, now) => ({ created: (await renewDueLists(db, now)).length }),
    // Household sharing: the household's carrier from the registry; without a household this is one select. The file carrier is manual and skipped.
    // After the files moved, a settle-up that just arrived meets the bank credit that paid it.
    share: async (db, now) => { const r = await runShareSync(db, await householdCarrier(db), now); return { ...r, linked: (await matchSettlements(db, now)).linked }; },
    settle: (db, now) => matchSettlements(db, now),
    maybeBackup,
    keepHistory: applyKeepHistory,
    // Phase 6a: the local notifications follow the alerts just evaluated.
    reschedule: (db, now) => NotificationScheduler.reschedule(db, now),
  },
  invalidate: (changes) => invalidate(changes),
  optimize: optimizeDb,
});

export async function runAppSync(trigger: SyncTrigger): Promise<SyncSummary> {
  orchestrator ??= make();
  if (orchestrator.isRunning()) return orchestrator.runSync(trigger); // returns at once, empty
  const at = getClock()().getTime();
  if (trigger !== 'manual' && lastStartedAt != null && at - lastStartedAt < FOREGROUND_GAP_MS) {
    const now = new Date(at).toISOString();
    return { startedAt: now, finishedAt: now, steps: [] };
  }
  lastStartedAt = at;
  useSyncState.setState({ running: true });
  try {
    const s = await orchestrator.runSync(trigger);
    useSyncState.setState({ last: s });
    // Deferred item 3: the closed period's narration goes into its inbox message after the sync, never holding
    // it up; the screens refresh only when the message changed.
    void narrateClosedCycle(getDb(), useSession.getState().lang, getClock()())
      .then((changed) => { if (changed) invalidate({ ...noChanges(), alerts: 1 }); })
      .catch((e) => log.warn('narration: period close failed', String(e).slice(0, 80)));
    // Received texts in the app language, after the run as well: nothing waits for a translation. Not in the background: the OS
    // gives that run little time. Without a saved key it does nothing.
    if (trigger !== 'background') {
      void translateIncoming(getDb(), { now: getClock()(), lang: useSession.getState().lang })
        .then((r) => { if (r.stored) invalidate({ ...noChanges(), translations: true }); })
        .catch((e) => log.warn('translate: after the sync failed', safeErr(e)));
    }
    return s;
  } finally {
    useSyncState.setState({ running: false });
  }
}
