// What a real (non-demo) database holds for the Settings screens (closeout B): the settings rows Phase 1
// writes (`ai.<task>` / `ai.default`, `backup.*`) and the D3/6a `notifications.*` keys, the live bank sessions, the
// accounts without a live link, and this period's photo receipts. Demo mode never reads it: the Settings
// builders in hooks/settings/*.ts keep the prototype's fixture values there.
import { useQuery } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { countUnlinkedAccounts, listBankConnections, type BankConnectionRow } from '@/data/repos/banks';
import { countReceiptsSince } from '@/data/repos/receipts';
import { countReceiptsThisCycle, getSourceRow } from '@/data/repos/receiptSources';
import { mailAdapter } from '@/integrations/mail/registry';
import { countActiveSenders, listMailAccounts } from '@/data/repos/mail';
import { descriptors } from '@/integrations/receipts/registry';
import { KEEP_HISTORY, type KeepHistory } from '@/services/history';
import { countActiveShareMembers } from '@/data/repos/shareMembers';
import { currentCycle } from '@/data/repos/engineInputs';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { bankStatus, lostSignIn, mailStatus, shopStatus, type SourceStatus } from '@/services/status/sourceStatus';
import type { ConnectionStatus } from '@/data/repos/bankConnections';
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
  // Every bank, mailbox and signed-in (or signed-out-by-the-shop) store with what is wrong with it, as of readAt (Settings → Sources).
  sources: SourceStatus[];
  readAt: Date;
}
export interface StoreSourceState { status: 'ok' | 'error' | 'not_logged_in'; lastSync: string | null; receipts: number }

async function storeState(db: Db, id: string, name: string, cycle: { start: string; end: string }, now: Date): Promise<{ state: StoreSourceState | null; source: SourceStatus | null }> {
  const row = await getSourceRow(db, id);
  if (!row) return { state: null, source: null };
  if (row.status === 'not_logged_in') return { state: null, source: lostSignIn(row) ? shopStatus(row, name, now) : null };
  return { state: { status: row.status, lastSync: row.lastSync, receipts: await countReceiptsThisCycle(db, id, cycle.start, cycle.end) }, source: shopStatus(row, name, now) };
}
async function mailState(db: Db, cycle: { start: string; end: string }, now: Date) {
  const all = await listMailAccounts(db);
  const live = all.filter((a) => a.status === 'connected');
  const senders = await countActiveSenders(db);
  const orders = await countReceiptsThisCycle(db, 'mail', cycle.start, cycle.end);
  return { state: { connected: live.length > 0, orders, providers: [...new Set(live.map((a) => mailAdapter(a.provider).descriptor.name))], senders }, sources: all.map((a) => mailStatus(a, now)) };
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
  const stores = await Promise.all(descriptors().filter((d) => d.kind === 'store').map(async (d) => [d.id, await storeState(db, d.id, d.name, cycle, now)] as const));
  const mail = await mailState(db, cycle, now);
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
    shareMembers: await countActiveShareMembers(db),
    receiptSources: { ...Object.fromEntries(stores.map(([id, x]) => [id, x.state])), mail: mail.state } as SettingsSnapshot['receiptSources'],
    sources: [
      // A stored 'expired' or 'error' counts; the dates are deriveStatus's (bankStatus).
      ...(connections as BankConnectionRow[]).map((c) => bankStatus({ ...c, status: c.status as ConnectionStatus }, now)),
      ...mail.sources,
      ...stores.flatMap(([, x]) => (x.source ? [x.source] : [])),
    ],
    readAt: now,
  };
}

/** Real-mode snapshot; undefined in demo (never queried) and while it loads. */
export function useSettingsSnapshot(): SettingsSnapshot | undefined {
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const q = useQuery({ queryKey: [qk.settingsSnapshot, demo], enabled: !demo, queryFn: () => loadSettingsSnapshot(getDb(), now) });
  return demo ? undefined : q.data;
}
