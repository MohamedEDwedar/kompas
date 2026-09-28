import type { Db } from '@/data/db';
import { accounts, syncRuns } from '@/data/schema';
import { setSetting } from '@/data/repos/settings';
import type { EbClient } from '@/integrations/bank/enableBanking';
import { syncBank, type SyncBankResult } from '@/integrations/bank/syncBank';
import { evaluateAlerts } from '@/services/alerts/evaluateAlerts';
import { log } from '@/lib/log';

// Phase 9: 'background' is the opt-in OS task — throttled like 'open', never forced.
const SLOW_MS = 5000;

export type SyncTrigger = 'open' | 'foreground' | 'manual' | 'background';
export type StepStatus = 'ok' | 'skipped' | 'throttled' | 'cap' | 'error';
export interface SyncSummary { startedAt: string; finishedAt: string; steps: { name: string; status: StepStatus; error?: string; inserted?: number }[] }

export interface SyncDeps {
  db: Db;
  now: () => Date;
  bankClient: () => Promise<EbClient | null>;
  steps: {
    rolloverCyclesIfNeeded: (db: Db, now: Date) => Promise<unknown>;
    syncReceipts?: (db: Db, now: Date, force: boolean) => Promise<unknown>;
    /** `force`: a pull-to-refresh reads the mailboxes even inside their 2 h throttle. */
    syncMail?: (db: Db, now: Date, force: boolean) => Promise<unknown>;
    // Categorise, commitments/income, recurring, receipts, liabilities: postProcessNew, each step isolated there.
    postProcess: (db: Db, newTransactionIds: number[]) => Promise<unknown>;
    /** Winkels: Jev's store checks (name matching, payee type, best name and label) over what post-processing left. */
    refineStores?: (db: Db, now: Date) => Promise<unknown>;
    reschedule?: (db: Db, now: Date) => Promise<unknown>;
    maybeBackup: (db: Db, now: Date) => Promise<unknown>;
  };
  invalidate: () => void;
}

// One bank step's status from its accounts: any ok → ok; else the first error, cap or throttle.
function bankStatus(r: SyncBankResult): StepStatus {
  const all = r.perConnection.flatMap((c) => c.accounts.map((a) => a.status));
  if (!all.length) return 'skipped';
  if (all.includes('ok')) return 'ok';
  if (all.includes('error')) return 'error';
  return all.includes('cap') ? 'cap' : 'throttled';
}

/**
 * Phone spec §7: (1) close crossed cycles, (2) the banks, (3) receipts and (3b) mail when a later phase
 * provides them, (4) post-processing of the new rows, (4b) the Jev store checks, (5) alerts, (6) reschedule,
 * (7) backup; then refresh the screens and record the run. Every step is isolated; a second call while one runs
 * returns at once.
 */
export function createOrchestrator(deps: SyncDeps) {
  let running = false;
  async function runSync(trigger: SyncTrigger): Promise<SyncSummary> {
    const startedAt = deps.now().toISOString();
    if (running) return { startedAt, finishedAt: startedAt, steps: [] };
    running = true;
    const { db } = deps;
    const steps: SyncSummary['steps'] = [];
    const run = async <T>(name: string, fn: () => Promise<T>): Promise<T | undefined> => {
      try {
        const r = await fn();
        steps.push({ name, status: 'ok' });
        return r;
      } catch (e) {
        log.error(`sync.${name} failed`, String(e));
        steps.push({ name, status: 'error', error: String(e) });
        return undefined;
      }
    };
    try {
      await run('rollover', () => deps.steps.rolloverCyclesIfNeeded(db, deps.now()));
      let bank: SyncBankResult | undefined;
      const client = await deps.bankClient().catch(() => null);
      if (!client) steps.push({ name: 'bank', status: 'skipped' });
      else {
        bank = await run('bank', () => syncBank(db, { client, now: deps.now(), force: trigger === 'manual' }));
        if (bank) {
          const s = steps[steps.length - 1];
          s.status = bankStatus(bank);
          s.inserted = bank.newTransactionIds.length;
        }
      }
      if (deps.steps.syncReceipts) await run('receipts', () => deps.steps.syncReceipts!(db, deps.now(), trigger === 'manual'));
      // The steps below (post-processing of the new bank rows, alerts, the screen refresh) wait for the mail step.
      // Its Jev triage is bounded for that reason: triageBudgetMs (config/typesafe.json) plus the call in flight,
      // and it stops after a few Jev failures in a row; the mail it did not reach waits for the next sync.
      if (deps.steps.syncMail) await run('mail', () => deps.steps.syncMail!(db, deps.now(), trigger === 'manual'));
      await run('postProcess', () => deps.steps.postProcess(db, bank?.newTransactionIds ?? []));
      if (deps.steps.refineStores) await run('stores', () => deps.steps.refineStores!(db, deps.now()));
      await run('alerts', () => evaluateAlerts(db, deps.now(), { newTransactionIds: bank?.newTransactionIds ?? [] }));
      if (deps.steps.reschedule) await run('reschedule', () => deps.steps.reschedule!(db, deps.now()));
      await run('backup', () => deps.steps.maybeBackup(db, deps.now()));
      deps.invalidate();

      const finishedAt = deps.now().toISOString();
      // §19: a typical run stays under 5 s; a slower one is worth a line in the log (Diagnose shows every run's time).
      const ms = Date.parse(finishedAt) - Date.parse(startedAt);
      if (ms > SLOW_MS) log.warn('sync slow', { ms, trigger });
      const bankStep = steps.find((s) => s.name === 'bank')!;
      const failed = steps.some((s) => s.status === 'error');
      await db.insert(syncRuns).values({ job: 'sync', startedAt, finishedAt, status: failed ? 'error' : 'ok', inserted: bankStep.inserted ?? 0, skipped: 0, error: steps.find((s) => s.error)?.error ?? null });
      if (bank) {
        const ibans = new Map((await db.select({ id: accounts.id, iban: accounts.iban }).from(accounts)).map((a) => [a.id, a.iban]));
        for (const a of bank.perConnection.flatMap((c) => c.accounts)) {
          await db.insert(syncRuns).values({ job: `bank:${ibans.get(a.accountId) ?? a.accountId}`, startedAt, finishedAt, status: a.status, inserted: a.inserted, skipped: a.skipped, error: a.error ?? null });
        }
      }
      // "Bijgewerkt": the banks answered, or (no bank connected) the whole run went through.
      if (bankStep.status === 'ok' || (bankStep.status === 'skipped' && !failed)) await setSetting(db, 'lastSyncAt', finishedAt);
      return { startedAt, finishedAt, steps };
    } finally {
      running = false;
    }
  }
  return { runSync, isRunning: () => running };
}
