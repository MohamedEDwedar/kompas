// What a real (non-demo) database holds for the Settings screens (closeout B): the settings rows Phase 1
// writes (`ai.<task>` / `ai.default`, `backup.*`) and the D3/6a `notifications.*` keys, the live bank sessions, the
// accounts without a live link, and this period's photo receipts. Demo mode never reads it: the Settings
// builders in useSettingsDemo.ts keep the prototype's fixture values there.
import { useQuery } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { countUnlinkedAccounts, listBankConnections, type BankConnectionRow } from '@/data/repos/banks';
import { countReceiptsSince } from '@/data/repos/receipts';
import { countReceiptsThisCycle, getSourceRow } from '@/data/repos/receiptSources';
import { listMailAccounts } from '@/data/repos/mail';
import { purchases } from '@/data/schema';
import { and, count, eq, gte, lte } from 'drizzle-orm';
import { cycleFor } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';

export type AiTask = 'categorise' | 'receiptVision' | 'itemKinds' | 'explain' | 'chat';
export const AI_TASKS: AiTask[] = ['categorise', 'receiptVision', 'itemKinds', 'explain', 'chat'];
// Phase 1 Task 5's TaskConfig, stored as JSON under `ai.<task>`, with `ai.default` filling the text tasks.
export interface AiTaskConfig { providerId: string; baseUrl?: string; model: string }

export interface SettingsSnapshot {
  quiet: { from: string; to: string } | null;
  notificationKinds: Record<string, boolean> | null;
  connections: BankConnectionRow[];
  unlinkedAccounts: number;
  photoReceipts: number;
  ai: Record<AiTask, AiTaskConfig | null>;
  // Task 4b: the one model choice Settings → AI edits ("Slimme assistent"); the per-task entries above keep their fallback.
  aiDefault: AiTaskConfig | null;
  backup: { folderUri: string | null; passphraseSet: boolean; includeImages: boolean; lastAt: string | null; lastBytes: number | null };
  // Phase 7: a store logged in (null when not), its last successful sync and receipts this period; mail's orders.
  receiptSources: { lidl: StoreSourceState | null; ah: StoreSourceState | null; jumbo: StoreSourceState | null; mail: { connected: boolean; orders: number } };
}
export interface StoreSourceState { status: 'ok' | 'error'; lastSync: string | null; receipts: number }

async function storeState(db: Db, id: 'lidl' | 'ah' | 'jumbo', cycle: { start: string; end: string }): Promise<StoreSourceState | null> {
  const row = await getSourceRow(db, id);
  if (!row || row.status === 'not_logged_in') return null;
  return { status: row.status, lastSync: row.lastSync, receipts: await countReceiptsThisCycle(db, id, cycle.start, cycle.end) };
}
async function mailState(db: Db, cycle: { start: string; end: string }) {
  const connected = (await listMailAccounts(db)).some((a) => a.status === 'connected');
  const [r] = await db.select({ n: count() }).from(purchases).where(and(eq(purchases.source, 'mail'), gte(purchases.purchasedAt, cycle.start), lte(purchases.purchasedAt, cycle.end)));
  return { connected, orders: r?.n ?? 0 };
}

export async function loadSettingsSnapshot(db: Db, now: Date): Promise<SettingsSnapshot> {
  const payday = (await getSetting<number>(db, 'payday')) ?? 1;
  const cycle = cycleFor(payday, now);
  const [quiet, notificationKinds, connections, unlinkedAccounts, photoReceipts, aiDefault, folderUri, passphraseSet, includeImages, lastAt, lastBytes, ...aiTasks] = await Promise.all([
    getSetting<{ from: string; to: string }>(db, 'notifications.quiet'),
    getSetting<Record<string, boolean>>(db, 'notifications.kinds'),
    listBankConnections(db),
    countUnlinkedAccounts(db),
    countReceiptsSince(db, 'photo', cycle.start),
    getSetting<AiTaskConfig>(db, 'ai.default'),
    getSetting<string>(db, 'backup.folderUri'),
    getSetting<boolean>(db, 'backup.passphraseSet'),
    getSetting<boolean>(db, 'backup.includeImages'),
    getSetting<string>(db, 'backup.lastAt'),
    getSetting<number>(db, 'backup.lastBytes'),
    ...AI_TASKS.map((task) => getSetting<AiTaskConfig>(db, `ai.${task}`)),
  ]);
  // Vision needs its own model (Phase 1 Task 5: `ai.default` fills the text tasks only).
  const ai = Object.fromEntries(
    AI_TASKS.map((task, i) => [task, (aiTasks[i] as AiTaskConfig | null) ?? (task === 'receiptVision' ? null : (aiDefault as AiTaskConfig | null))]),
  ) as Record<AiTask, AiTaskConfig | null>;
  return {
    quiet: quiet as SettingsSnapshot['quiet'],
    notificationKinds: notificationKinds as SettingsSnapshot['notificationKinds'],
    connections: connections as BankConnectionRow[],
    unlinkedAccounts: unlinkedAccounts as number,
    photoReceipts: photoReceipts as number,
    ai,
    aiDefault: aiDefault as AiTaskConfig | null,
    backup: {
      folderUri: folderUri as string | null,
      passphraseSet: !!passphraseSet,
      // Owner decision #6: backups go without images unless switched on.
      includeImages: !!includeImages,
      lastAt: lastAt as string | null,
      lastBytes: lastBytes as number | null,
    },
    receiptSources: { lidl: await storeState(db, 'lidl', cycle), ah: await storeState(db, 'ah', cycle), jumbo: await storeState(db, 'jumbo', cycle), mail: await mailState(db, cycle) },
  };
}

/** Real-mode snapshot; undefined in demo (never queried) and while it loads. */
export function useSettingsSnapshot(): SettingsSnapshot | undefined {
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const q = useQuery({ queryKey: [qk.settingsSnapshot, demo], enabled: !demo, queryFn: () => loadSettingsSnapshot(getDb(), now) });
  return demo ? undefined : q.data;
}
