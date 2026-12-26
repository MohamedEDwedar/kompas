import type { Db } from '@/data/db';
import { accounts, syncRuns } from '@/data/schema';
import { setSetting } from '@/data/repos/settings';
import type { BankAggregator } from '@/integrations/bank/types';
import { syncBank, type SyncBankResult } from '@/integrations/bank/syncBank';
import { evaluateAlerts } from '@/services/alerts/evaluateAlerts';
import { beginSyncRun, endSyncRun } from '@/integrations/classifier';
import { log } from '@/lib/log';

// Phase 9: 'background' is the opt-in OS task — throttled like 'open', never forced.
const SLOW_MS = 5000;

export type SyncTrigger = 'open' | 'foreground' | 'manual' | 'background';
export type StepStatus = 'ok' | 'skipped' | 'throttled' | 'cap' | 'error';
/**
 * Performance A: what a run changed, so the screens refresh only the queries that read it (DbGate maps it onto the
 * query keys) — and none when nothing changed. Counts are rows; the flags say "something in that area moved".
 */
export interface SyncChanges {
  transactions: number; // new or re-categorised rows, linked fixed costs, matched receipts
  cycles: number; // periods closed
  alerts: number; // alerts raised
  alertsClosed: boolean; // alert rows the sync settled, or a mail's refund or invoice or a question about a wish wrote: the Inbox and badge refresh, nothing is rescheduled
  tasks: number; // "To do" items made or changed
  receipts: number; // receipts fetched or linked
  plan: boolean; // candidates, liabilities, wishes bought, medians
  accounts: boolean; // balances read from the bank
  mail: boolean; // messages stored
  backups: boolean; // a backup written
  stores: boolean; // Winkels: stores merged, named, labelled or excluded
  lists: boolean; // shopping lists: one renewed, closed or an item checked off by a receipt
  share: boolean; // sharing: something moved (items sent or received, a carrier error) - the members, last sync time and errors
  lastSync: boolean; // the run's time (lastSyncAt) moved: Today's "updated 14:02" without a bank
}
export const noChanges = (): SyncChanges => ({ transactions: 0, cycles: 0, alerts: 0, alertsClosed: false, tasks: 0, receipts: 0, plan: false, accounts: false, mail: false, backups: false, stores: false, lists: false, share: false, lastSync: false });
export const hasChanges = (c: SyncChanges) => Object.values(c).some((v) => (typeof v === 'number' ? v > 0 : v));
export interface SyncSummary { startedAt: string; finishedAt: string; steps: { name: string; status: StepStatus; error?: string; inserted?: number; ms?: number }[]; changes?: SyncChanges }

// The steps' own results, read for what they changed (each step keeps its own result type; missing fields count 0).
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const field = (r: unknown, k: string) => (r && typeof r === 'object' ? (r as Record<string, unknown>)[k] : undefined);

export interface SyncDeps {
  db: Db;
  now: () => Date;
  bankAggregator: () => Promise<BankAggregator | null>;
  steps: {
    rolloverCyclesIfNeeded: (db: Db, now: Date) => Promise<unknown>;
    syncReceipts?: (db: Db, now: Date, force: boolean) => Promise<unknown>;
    /** Shops repair: the one-time repairs (runRepairs); `{ receipts, rekeyed }` say what they changed. */
    repairs?: (db: Db, now: Date) => Promise<unknown>;
    /** `force`: a pull-to-refresh reads the mailboxes even inside their 2 h throttle. */
    syncMail?: (db: Db, now: Date, force: boolean) => Promise<unknown>;
    // Categorise, commitments/income, recurring, receipts, liabilities: postProcessNew, each step isolated there.
    postProcess: (db: Db, newTransactionIds: number[]) => Promise<unknown>;
    /** Health from day one: closes the cycles of the imported history that have no health row yet (marker-guarded, so a steady-state run is a few reads). After post-processing, so the salary credits are linked. */
    backfillHealth?: (db: Db, now: Date) => Promise<unknown>;
    /** Household sharing: send and receive through the carrier (one indexed select without a household). `areas` say what arrived; `error` is a carrier problem, not a failed step. */
    share?: (db: Db, now: Date) => Promise<unknown>;
    /** Household sharing: a bank credit that paid a settle-up this phone received is linked to it (after post-processing, so the new rows are categorised). */
    settle?: (db: Db, now: Date) => Promise<{ linked: number }>;
    /** Winkels: Jev's store checks (name matching, payee type, best name and label) over what post-processing left. */
    refineStores?: (db: Db, now: Date) => Promise<unknown>;
    /** Agenda: the agenda alerts equal what the open tasks call for (after the share step, which can bring tasks in). Returns how many tasks it fixed. */
    reconcileAgenda?: (db: Db, now: Date) => Promise<number>;
    /** Shopping lists: a due list is closed and the next one made (one indexed select when nothing is due). */
    renewDueLists?: (db: Db, now: Date) => Promise<unknown>;
    /** `ask`: the owner may be asked for the permission; not when nothing new is said. */
    reschedule?: (db: Db, now: Date, ask: boolean) => Promise<unknown>;
    maybeBackup: (db: Db, now: Date) => Promise<unknown>;
    /** Settings → Backup → Keep history: removes what aged out of the window (after the day's backup). Returns the rows removed. */
    keepHistory?: (db: Db, now: Date) => Promise<number>;
  };
  /** Refresh the screens for what the run changed; not called when nothing did. */
  invalidate: (changes: SyncChanges) => void;
  /** Performance A: the planner's statistics after a run that brought rows in. */
  optimize?: (db: Db) => Promise<unknown>;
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
  let planned = false; // the phone's notices, since the app started
  async function runSync(trigger: SyncTrigger): Promise<SyncSummary> {
    const startedAt = deps.now().toISOString();
    if (running) return { startedAt, finishedAt: startedAt, steps: [] };
    running = true;
    const { db } = deps;
    const steps: SyncSummary['steps'] = [];
    const run = async <T>(name: string, fn: () => Promise<T>): Promise<T | undefined> => {
      const t0 = performance.now();
      try {
        const r = await fn();
        steps.push({ name, status: 'ok', ms: Math.round(performance.now() - t0) });
        return r;
      } catch (e) {
        log.error(`sync.${name} failed`, String(e));
        steps.push({ name, status: 'error', error: String(e), ms: Math.round(performance.now() - t0) });
        return undefined;
      }
    };
    const changes = noChanges();
    beginSyncRun(trigger === 'manual'); // paired with endSyncRun in the finally below
    try {
      const rolled = await run('rollover', () => deps.steps.rolloverCyclesIfNeeded(db, deps.now()));
      changes.cycles += num(field(rolled, 'closed'));
      changes.transactions += num(field(rolled, 'linked'));
      if (changes.cycles) changes.plan = true; // the budgets' medians
      let bank: SyncBankResult | undefined;
      const aggregator = await deps.bankAggregator().catch(() => null);
      if (!aggregator) steps.push({ name: 'bank', status: 'skipped' });
      else {
        bank = await run('bank', () => syncBank(db, { aggregator, now: deps.now(), force: trigger === 'manual' }));
        if (bank) {
          const s = steps[steps.length - 1];
          s.status = bankStatus(bank);
          s.inserted = bank.newTransactionIds.length;
          changes.transactions += bank.newTransactionIds.length;
          // A bank that was asked and refused or could not be reached changed its connection's status too: Today and
          // Sources read it (the consent banner and Reconnect), not only the balances.
          if (s.status === 'ok' || s.status === 'error') changes.accounts = true;
        }
      }
      if (deps.steps.syncReceipts) {
        const r = await run('receipts', () => deps.steps.syncReceipts!(db, deps.now(), trigger === 'manual'));
        for (const v of r && typeof r === 'object' ? Object.values(r) : []) changes.receipts += num(field(v, 'inserted'));
      }
      // Shops repair: one-time data repairs (re-fetched store receipts, re-keyed card rows); each no-ops once done.
      // Either moves what the store screens show; replaced lines are receipts, re-keyed rows are transactions.
      if (deps.steps.repairs) {
        let partial: unknown; // a failing step's error carries the counts of the work it did
        const rp = await run('repairs', () => deps.steps.repairs!(db, deps.now()).catch((e) => { partial = field(e, 'counts'); throw e; }));
        const fixed = num(field(rp ?? partial, 'receipts')), rekeyed = num(field(rp ?? partial, 'rekeyed'));
        changes.receipts += fixed;
        changes.transactions += rekeyed;
        if (fixed || rekeyed) changes.stores = true;
        if (field(rp ?? partial, 'plan')) changes.plan = true; // a pay-later debt or a due day it put right
        changes.cycles += num(field(rp ?? partial, 'cycles')); // the payday moved, and every period with it
      }
      // The steps below (post-processing of the new bank rows, alerts, the screen refresh) wait for the mail step.
      // Its Jev triage is bounded for that reason: triageBudgetMs (config/classifier.json) plus the call in flight,
      // and it stops after a few Jev failures in a row; the mail it did not reach waits for the next sync.
      if (deps.steps.syncMail) {
        const m = await run('mail', () => deps.steps.syncMail!(db, deps.now(), trigger === 'manual'));
        changes.tasks += num(field(m, 'tasks'));
        changes.transactions += num(field(m, 'matched'));
        if (num(field(m, 'stored'))) changes.mail = true;
        // An invoice moves a fixed cost; a refund a receipt, its bank row and a pay-later debt. Both write rows in the Inbox (no notification).
        const refunds = num(field(m, 'refunds'));
        changes.receipts += refunds;
        changes.transactions += refunds;
        if (refunds || num(field(m, 'invoices'))) changes.plan = changes.alertsClosed = true;
      }
      const ids = bank?.newTransactionIds ?? [];
      const pp = await run('postProcess', () => deps.steps.postProcess(db, ids));
      // Also without new bank rows: post-processing retries the rows an earlier run left open.
      changes.receipts += num(field(pp, 'receiptsLinked'));
      changes.transactions += num(field(pp, 'ruled')) + num(field(pp, 'llm'));
      const liab = field(pp, 'liabilities');
      if (num(field(pp, 'wishesAsked'))) changes.alertsClosed = true; // a question in the Inbox, without a notification
      if (num(field(pp, 'candidates')) || num(field(pp, 'wishesBought')) || num(field(liab, 'created')) || num(field(liab, 'payments'))) changes.plan = true;
      if (deps.steps.settle) {
        const st = await run('settle', () => deps.steps.settle!(db, deps.now()));
        if (num(field(st, 'linked'))) { changes.transactions += num(field(st, 'linked')); changes.plan = true; changes.share = true; }
      }
      if (deps.steps.backfillHealth) {
        const bf = await run('healthBackfill', () => deps.steps.backfillHealth!(db, deps.now()));
        changes.cycles += num(field(bf, 'filled'));
      }
      if (deps.steps.share) {
        const sh = await run('share', () => deps.steps.share!(db, deps.now()));
        const areas = field(sh, 'areas');
        const got = (a: string) => areas instanceof Set && areas.has(a);
        if (got('plan')) changes.plan = true;
        if (num(field(sh, 'linked'))) { changes.transactions += num(field(sh, 'linked')); changes.plan = true; }
        if (got('lists')) changes.lists = true;
        if (got('tasks')) changes.tasks += 1;
        if (got('receipts')) changes.receipts += 1;
        if (num(field(sh, 'sent')) || num(field(sh, 'received')) || num(field(sh, 'rejected')) || field(sh, 'error')) changes.share = true;
      }
      if (deps.steps.reconcileAgenda) changes.alerts += num(await run('agendaAlerts', () => deps.steps.reconcileAgenda!(db, deps.now())));
      if (deps.steps.renewDueLists) {
        // After post-processing (receipts have ticked items off), before the store checks.
        const r = await run('lists', () => deps.steps.renewDueLists!(db, deps.now()));
        if (num(field(r, 'created')) > 0 || num(field(pp, 'listsChecked')) > 0) changes.lists = true;
      }
      // P5: the store catalogue is rebuilt from the whole history, so it runs only when this run brought rows (bank, receipts,
      // mail matches, a repair) or the owner pulled to refresh (a store edit is picked up then); not on every resume.
      if (deps.steps.refineStores && (changes.transactions > 0 || changes.receipts > 0 || changes.stores || trigger === 'manual')) {
        // Winkels: merged, named, labelled or excluded stores change the store screens (and the rows they group).
        const st = await run('stores', () => deps.steps.refineStores!(db, deps.now()));
        if (num(field(st, 'merged')) || num(field(st, 'named')) || num(field(st, 'labelled')) || num(field(st, 'excluded'))) changes.stores = true;
      }
      let dropped = false;
      changes.alerts += num(await run('alerts', () => evaluateAlerts(db, deps.now(), { newTransactionIds: ids, onClosed: () => { changes.alertsClosed = true; }, onDropped: () => { dropped = true; } })));
      // P6: the OS notifications follow the alerts. Edits and settings reschedule themselves (requestReschedule), so a sync
      // only does it when it raised alerts or took a reminder away (or the owner pulled to refresh), not cancel-and-recreate on every resume.
      // And once after the app starts (C7, C-61): what an older version planned, or a backup that was put back, is still on the phone.
      // Detached: it can wait on the permission prompt and then schedules one by one, so the sync (and "updating…") must not
      // wait for it. Scheduler serialises it; the step's ms is only the time to start it.
      if (deps.steps.reschedule && (changes.alerts > 0 || dropped || trigger === 'manual' || (!planned && trigger !== 'background'))) {
        planned = true;
        const ask = changes.alerts > 0 || trigger === 'manual';
        const t0 = performance.now();
        Promise.resolve().then(() => deps.steps.reschedule!(db, deps.now(), ask)).catch((e) => log.warn('notifications.reschedule failed', String(e)));
        steps.push({ name: 'reschedule', status: 'ok', ms: Math.round(performance.now() - t0) });
      }
      if ((await run('backup', () => deps.steps.maybeBackup(db, deps.now()))) === 'done') changes.backups = true;
      if (deps.steps.keepHistory && num(await run('history', () => deps.steps.keepHistory!(db, deps.now())))) {
        changes.transactions += 1;
        changes.receipts += 1;
        changes.plan = true;
      }

      const finishedAt = deps.now().toISOString();
      // §19: a typical run stays under 5 s; a slower one is worth a line in the log (Diagnose shows every run's time).
      const ms = Date.parse(finishedAt) - Date.parse(startedAt);
      // Durations only, never data: which step a slow run spent its time in.
      const where = steps.map((s) => `${s.name}:${s.ms ?? 0}`).join(',');
      if (ms > SLOW_MS) log.warn('sync slow', { ms, trigger, steps: where });
      else log.info('sync steps', { ms, trigger, steps: where });
      const bankStep = steps.find((s) => s.name === 'bank')!;
      const failed = steps.some((s) => s.status === 'error');
      await db.insert(syncRuns).values({ job: 'sync', startedAt, finishedAt, status: failed ? 'error' : 'ok', inserted: bankStep.inserted ?? 0, skipped: 0, error: steps.find((s) => s.error)?.error ?? null });
      if (bank) {
        const ibans = new Map((await db.select({ id: accounts.id, iban: accounts.iban }).from(accounts)).map((a) => [a.id, a.iban]));
        for (const a of bank.perConnection.flatMap((c) => c.accounts)) {
          await db.insert(syncRuns).values({ job: `bank:${ibans.get(a.accountId) ?? a.accountId}`, startedAt, finishedAt, status: a.status, inserted: a.inserted, skipped: a.skipped, error: a.error ?? null });
        }
      }
      // A bank answered, or no bank was asked (none connected, all refused, no application) and the whole run went through. This is
      // the run's own time: "updated 14:02" reads it only without a bank; with one, the connections' last syncs (oldestBankSync).
      if (bankStep.status === 'ok' || (bankStep.status === 'skipped' && !failed)) {
        await setSetting(db, 'lastSyncAt', finishedAt);
        changes.lastSync = true;
      }
      if (changes.transactions || changes.receipts || changes.cycles) await deps.optimize?.(db);
      // Performance A: only what changed refreshes (DbGate maps the changes onto the query keys); nothing, nothing.
      if (hasChanges(changes)) deps.invalidate(changes);
      return { startedAt, finishedAt, steps, changes };
    } finally {
      endSyncRun();
      running = false;
    }
  }
  return { runSync, isRunning: () => running };
}
