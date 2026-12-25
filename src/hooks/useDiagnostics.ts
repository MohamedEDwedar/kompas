// Settings → Diagnose and Logboek (closeout #57). Demo mode keeps the prototype's fixture rows
// (hooks/settings/diagnostics.ts's diagnosticsModel/logLines, synchronous so the visual gate sees them on the first
// frame); a real database reads `sync_runs`, `llm_calls` and the log files instead, with no demo rows.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clipboard } from '@/platform/registry';
import { getSetting } from '@/data/repos/settings';
import { listSalaryDates, loadCycleInputs } from '@/data/repos/engineInputs';
import { cycleFor } from '@/engine/cycle';
import { cycleQuantities } from '@/engine/budget';
import { getDb } from '@/data/db';
import { listSyncRuns, type SyncRunRow } from '@/data/repos/syncRuns';
import { llmCallsSince } from '@/data/repos/llmCalls';
import { t, tr } from '@/i18n';
import { backgroundSyncStatus, setBackgroundSyncEnabled } from '@/services/background/task';
import { platformAdapter } from '@/services/notifications/Scheduler';
import type { NotificationsAdapter } from '@/platform/notificationsTypes';
import { aiCallsPerTask, aiCallsThisMonth, bankRequestsToday, dotLine, lastSyncDuration, syncResult } from '@/i18n/compose';
import { amsterdamDay, formatDay, formatTime } from '@/lib/dates';
import { getClock, useClock } from '@/lib/clock';
import { useEffect, useState } from 'react';
import { log, type LogEntry } from '@/lib/log';
import { descriptorOf } from '@/integrations/receipts/registry';
import { exportLog, readLogEntries } from '@/lib/logStore';
import { useSession, type Lang } from '@/state/session';
import { diagnosticsModel, logLines, type DiagnosticsModel, type LogFilter } from './settings/diagnostics';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

// The daily bank-request cap the prototype shows ("2 van 4"); Phase 5 counts it per connection.
const BANK_REQUESTS_PER_DAY = 4;

// Brand names stay as they are in every language (like the demo's "Lidl Plus"); the rest are string ids.
// Phase 5's per-account rows are `bank:<iban>`: labelled by their source, like a plain `bank` row.
export function jobLabel(job: string, lang: Lang): string {
  switch (job.split(':')[0]) {
    case 'bank': return t('bank', lang);
    case 'camt': return t('import', lang);
    case 'mail': return t('e-mail-2', lang);
    default: return descriptorOf(job.split(':')[0])?.name ?? job;
  }
}

// Phase 5 also writes a `sync` summary row per run (its steps have their own rows) and `throttled`/`cap`
// rows for a skipped bank call (no request made): neither is a source result, so the list leaves them out.
const listed = (r: SyncRunRow) => r.job !== 'sync' && r.status !== 'throttled' && r.status !== 'cap';

export function buildDiagnostics(runs: SyncRunRow[], bankToday: number, lang: Lang): DiagnosticsModel {
  return {
    requestsToday: bankRequestsToday(bankToday, BANK_REQUESTS_PER_DAY, lang),
    runs: runs.filter(listed).slice(0, 10).map((r) => {
      const time = formatTime(r.startedAt, lang);
      const error = r.status === 'error';
      // An error message is a technical log text (never translated, like the log lines themselves).
      return { job: jobLabel(r.job, lang), sub: error ? dotLine([time, r.error ?? t('error', lang)], lang) : syncResult(time, r.inserted, r.skipped, lang), status: error ? 'error' : 'ok' };
    }),
  };
}

export async function loadDiagnostics(db: ReturnType<typeof getDb>, now: Date, lang: Lang): Promise<DiagnosticsModel> {
  const today = amsterdamDay(now);
  const month = today.slice(0, 7);
  const [runs, recentBank, calls] = await Promise.all([
    listSyncRuns(db, { limit: 30 }), // ponytail: filtered in JS to 10 listed rows; a busier log needs the filter in SQL
    // Two days back, then the Amsterdam calendar day in JS: "today" is a local day, started_at is UTC.
    listSyncRuns(db, { job: 'bank', since: new Date(now.getTime() - 2 * 86_400_000).toISOString() }),
    // 32 days back, then the Amsterdam calendar month in JS, for the same reason.
    llmCallsSince(db, new Date(now.getTime() - 32 * 86_400_000).toISOString()),
  ]);
  const thisMonth = calls.filter((c) => amsterdamDay(new Date(c.createdAt)).startsWith(month));
  // A throttled or capped run made no bank request, so it does not count against the daily cap. The cap
  // is per account (Phase 5): the line shows the busiest account's accesses today.
  const perAccount = new Map<string, number>();
  for (const r of recentBank) if (listed(r) && amsterdamDay(new Date(r.startedAt)) === today) perAccount.set(r.job, (perAccount.get(r.job) ?? 0) + 1);
  const byTask: Record<string, number> = {};
  for (const c of thisMonth) byTask[c.task] = (byTask[c.task] ?? 0) + 1;
  const lastSync = runs.find((r) => r.job === 'sync' && r.finishedAt);
  return {
    ...buildDiagnostics(runs, Math.max(0, ...perAccount.values()), lang),
    aiCalls: aiCallsThisMonth(thisMonth.length, thisMonth.reduce((a, c) => a + c.tokens, 0), lang),
    aiPerTask: aiCallsPerTask(byTask, lang) ?? undefined,
    lastSync: lastSync ? lastSyncDuration(Date.parse(lastSync.finishedAt!) - Date.parse(lastSync.startedAt), lang) : undefined,
  };
}

// Phase 6a Task 11: Diagnose → Meldingen, outside demo only (not on the prototype's reference). Each has the
// title it will show, in the language it was scheduled in (one without: its alert kind); the time is the Amsterdam day and hour.
export interface NotificationDiagnostics { permission: string; scheduled: number; next: { title: string; at: string }[] }
const PERMISSION = { granted: 'allowed', denied: 'denied', undetermined: 'not-asked-yet' } as const;
export async function loadNotificationDiagnostics(adapter: Pick<NotificationsAdapter, 'list' | 'permissionState'>, lang: Lang): Promise<NotificationDiagnostics> {
  const [list, permission] = await Promise.all([adapter.list(), adapter.permissionState()]);
  const next = list.filter((n) => n.fireAt).sort((a, b) => a.fireAt!.getTime() - b.fireAt!.getTime()).slice(0, 5);
  return {
    permission: t(PERMISSION[permission], lang),
    scheduled: list.length,
    next: next.map((n) => ({ title: n.title || n.kind, at: `${formatDay(amsterdamDay(n.fireAt!), lang)} ${formatTime(n.fireAt!.toISOString(), lang)}` })),
  };
}

export function useNotificationDiagnostics(): NotificationDiagnostics | undefined {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  return useQuery({ queryKey: [qk.diagnosticsNotifications, lang], meta: FORMATTED, enabled: !demo, queryFn: () => loadNotificationDiagnostics(platformAdapter(), lang) }).data;
}

// Phase 9 (F30): Diagnostics → "Background updates", real data only (hidden in the prototype's demo frame).
export function backgroundLastRun(iso: string | null, lang: Lang): string {
  if (!iso) return t('last-background-run-not-yet', lang);
  return tr(`Last background run: ${formatDay(amsterdamDay(new Date(iso)), 'en')} ${formatTime(iso, lang)}`, lang);
}
export interface BackgroundSyncModel { enabled: boolean; available: boolean; lastRun: string }
export function useBackgroundSync(): { model: BackgroundSyncModel | undefined; setEnabled: (on: boolean) => void } {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: [qk.diagnosticsBackground, lang], meta: FORMATTED,
    enabled: !demo,
    queryFn: async (): Promise<BackgroundSyncModel> => {
      const db = getDb();
      const [enabled, last, status] = await Promise.all([getSetting<boolean>(db, 'backgroundSync'), getSetting<string>(db, 'lastBackgroundRunAt'), backgroundSyncStatus()]);
      return { enabled: !!enabled, available: status.available, lastRun: backgroundLastRun(last, lang) };
    },
  });
  const m = useMutation({
    mutationFn: (on: boolean) => setBackgroundSyncEnabled(getDb(), on),
    onError: (e) => log.error('background toggle failed', String(e)),
    onSettled: () => client.invalidateQueries({ queryKey: [qk.diagnosticsBackground] }),
  });
  return { model: q.data, setEnabled: (on) => m.mutate(on) };
}

export function useDiagnostics(): DiagnosticsModel | undefined {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const now = useClock();
  const q = useQuery({ queryKey: [qk.diagnostics, demo, lang], meta: FORMATTED, enabled: !demo, queryFn: () => loadDiagnostics(getDb(), now, lang) });
  return demo ? diagnosticsModel(lang) : q.data;
}

// Log viewer lines in the prototype's own shape ("14:02:11 bank.sync abnamro ok inserted=3"): local
// Amsterdam time with seconds, the event, then its data. Never translated (log lines are LtrText).
const HMS = new Intl.DateTimeFormat('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Europe/Amsterdam' });
const scopeOf = (msg: string) => msg.split(/[.\s]/)[0];
export function realLogLines(entries: LogEntry[], filter: LogFilter): { text: string; error: boolean }[] {
  return entries
    .filter((e) => filter === 'all' || (filter === 'errors' ? e.level === 'error' : scopeOf(e.msg) === filter))
    .reverse() // newest first, like the prototype's list
    .map((e) => ({
      text: `${HMS.format(new Date(e.at))} ${e.msg}${e.data === undefined ? '' : ' ' + (typeof e.data === 'string' ? e.data : JSON.stringify(e.data))}`,
      error: e.level === 'error',
    }));
}

// Outside demo: the log files (earlier sessions too, src/lib/logStore.ts); the ring buffer until they are read.
export function useLogLines(filter: LogFilter): { text: string; error: boolean }[] {
  const demo = useSession((s) => s.demo);
  const [fromFile, setFromFile] = useState<LogEntry[] | null>(null);
  useEffect(() => {
    if (demo) return;
    let live = true;
    readLogEntries().then((e) => { if (live) setFromFile(e); }, () => {});
    return () => { live = false; };
  }, [demo]);
  return demo ? logLines(filter) : realLogLines(fromFile ?? log.entries(), filter);
}

// Diagnose / Logboek → "Exporteer logboek": the demo toasts like the prototype; the phone shares the log
// file (src/lib/logStore.ts), or says there is nothing yet.
export async function exportLogToast(demo: boolean, lang: Lang, showToast: (text: string) => void): Promise<void> {
  if (demo) return showToast(t('log-exported', lang));
  try {
    showToast(t((await exportLog()) ? 'log-exported' : 'nothing-yet', lang));
  } catch (e) {
    log.error('log.export failed', e);
    showToast(t('nothing-yet', lang));
  }
}

// Diagnose → "Kopieer periodecijfers" (Phase 3): this cycle's engine figures as JSON, for checking
// safe-to-spend by hand against the bank app (docs/superpowers/phase-3-acceptance.md).
export async function copyCycleFigures(db: ReturnType<typeof getDb> = getDb(), now: Date = getClock()()): Promise<void> {
  const payday = await getSetting<number>(db, 'payday');
  const cycle = cycleFor(payday, now, await listSalaryDates(db));
  const q = cycleQuantities(await loadCycleInputs(db, cycle));
  await clipboard().setText(JSON.stringify({ cycle, ...q }, null, 2));
}
