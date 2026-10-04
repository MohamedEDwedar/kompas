// What a real (non-demo) database holds for the Settings screens (closeout B): the settings rows Phase 1
// writes (`ai.<task>` / `ai.default`, `backup.*`) and the D3/6a `notifications.*` keys, the live bank sessions, the
// accounts without a live link, and this period's photo receipts. Demo mode never reads it: the Settings
// builders in useSettingsDemo.ts keep the prototype's fixture values there.
import { useQuery } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { countUnlinkedAccounts, listBankConnections, type BankConnectionRow } from '@/data/repos/banks';
import { countReceiptsSince } from '@/data/repos/receipts';
import { countReceiptsThisCycle, getSourceRow } from '@/data/repos/receiptSources';
import { mailAdapter } from '@/integrations/mail/registry';
import { listMailAccounts } from '@/data/repos/mail';
import { descriptors } from '@/integrations/receipts/registry';
import { mailSenders, purchases, shareMembers } from '@/data/schema';
import { KEEP_HISTORY, type KeepHistory } from '@/services/history';
import { and, count, eq, gte, isNull, lte } from 'drizzle-orm';
import { ownPurchases } from '@/data/repos/purchases';
import { currentCycle } from '@/data/repos/engineInputs';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { getSettings } from '@/data/repos/today';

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
  backup: { folderUri: string | null; passphraseSet: boolean; includeImages: boolean; lastAt: string | null; lastBytes: number | null; keep: KeepHistory };
  // Phase 7: a store logged in (null when not), its last successful sync and receipts this period; mail's orders.
  receiptSources: Record<string, StoreSourceState | null> & { mail: { connected: boolean; orders: number; providers: string[]; senders: number } };
  // Household sharing: the members of this phone's household (0: none).
  shareMembers: number;
}
export interface StoreSourceState { status: 'ok' | 'error' | 'not_logged_in'; lastSync: string | null; receipts: number }

async function storeState(db: Db, id: string, cycle: { start: string; end: string }): Promise<StoreSourceState | null> {
  const row = await getSourceRow(db, id);
  if (!row || row.status === 'not_logged_in') return null;
  return { status: row.status, lastSync: row.lastSync, receipts: await countReceiptsThisCycle(db, id, cycle.start, cycle.end) };
}
async function mailState(db: Db, cycle: { start: string; end: string }) {
  const live = (await listMailAccounts(db)).filter((a) => a.status === 'connected');
  const [s] = await db.select({ n: count() }).from(mailSenders).where(eq(mailSenders.status, 'active'));
  const [r] = await db.select({ n: count() }).from(purchases).where(and(ownPurchases, eq(purchases.source, 'mail'), gte(purchases.purchasedAt, cycle.start), lte(purchases.purchasedAt, cycle.end)));
  return { connected: live.length > 0, orders: r?.n ?? 0, providers: [...new Set(live.map((a) => mailAdapter(a.provider).descriptor.name))], senders: s?.n ?? 0 };
}

export async function loadSettingsSnapshot(db: Db, now: Date): Promise<SettingsSnapshot> {
  // Performance A: every setting the screens read, in one statement (it was one per key).
  const st = await getSettings(db, ['payday', 'notifications.quiet', 'notifications.kinds', 'ai.default', 'backup.folderUri', 'backup.passphraseSet', 'backup.includeImages', 'backup.lastAt', 'backup.lastBytes', KEEP_HISTORY, ...AI_TASKS.map((task) => `ai.${task}`)]);
  const get = <T,>(key: string) => (st.get(key) ?? null) as T | null;
  const { cycle } = await currentCycle(db, now, { payday: get<number>('payday') });
  const [connections, unlinkedAccounts, photoReceipts] = await Promise.all([listBankConnections(db), countUnlinkedAccounts(db), countReceiptsSince(db, 'photo', cycle.start)]);
  const quiet = get<{ from: string; to: string }>('notifications.quiet');
  const notificationKinds = get<Record<string, boolean>>('notifications.kinds');
  const aiDefault = get<AiTaskConfig>('ai.default');
  const [folderUri, passphraseSet, includeImages, lastAt, lastBytes] = [get<string>('backup.folderUri'), get<boolean>('backup.passphraseSet'), get<boolean>('backup.includeImages'), get<string>('backup.lastAt'), get<number>('backup.lastBytes')];
  const aiTasks = AI_TASKS.map((task) => get<AiTaskConfig>(`ai.${task}`));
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
      keep: get<KeepHistory>(KEEP_HISTORY) ?? 'all',
    },
    shareMembers: (await db.select({ n: count() }).from(shareMembers).where(isNull(shareMembers.removedAt)))[0]?.n ?? 0,
    receiptSources: { ...Object.fromEntries(await Promise.all(descriptors().filter((d) => d.kind === 'store').map(async (d) => [d.id, await storeState(db, d.id, cycle)]))), mail: await mailState(db, cycle) },
  };
}

/** Real-mode snapshot; undefined in demo (never queried) and while it loads. */
export function useSettingsSnapshot(): SettingsSnapshot | undefined {
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const q = useQuery({ queryKey: [qk.settingsSnapshot, demo], enabled: !demo, queryFn: () => loadSettingsSnapshot(getDb(), now) });
  return demo ? undefined : q.data;
}
