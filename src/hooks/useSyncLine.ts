import { useClock } from '@/lib/clock';
import { carrierInfo } from '@/sharing/carriers/registry';
import { syncLine, type SyncLine } from '@/sharing/syncStatus';
import { useSession, type Lang } from '@/state/session';
import { changesWaiting, lastFileFailed, lastFileText, needsSignIn, syncedWhen, waitingForPhone } from '@/i18n/compose';
import { tr } from '@/i18n';
import { fileWhen, seenWhen, useSharing } from './useSharing';

// The words of the SyncLine, under the balance on Plan → Shared and under the household's card in Settings (kompas-ui-spec.md §5.56): what is known, and nothing more.

/** `send`: this phone's turn, with a button to the Send sheet. `end`: a small second text at the end of the line. */
export interface SyncLineView { text: string; end?: string; send?: boolean }

export function syncLineView(line: SyncLine, o: { now: Date; others: readonly string[]; /** When the last file was made. */ sentAt?: string; carrier: string }, lang: Lang): SyncLineView | null {
  const only = o.others.length === 1 ? o.others[0] : null;
  switch (line.kind) {
    case 'none': return null;
    case 'toSend': return { text: changesWaiting(line.n, only ?? tr('the others', lang), lang), send: true };
    case 'waiting': {
      const file = fileWhen(o.sentAt ?? null, o.now);
      return { text: waitingForPhone(line.name, lang), ...(file.day && { end: lastFileText(file.day, file.time, lang) }) };
    }
    case 'synced': return { text: syncedWhen(seenWhen(new Date(o.now.getTime() - line.minutes * 60_000).toISOString(), o.now)!, lang) };
    case 'problem':
      if (line.problem === 'auth') return { text: needsSignIn(tr(o.carrier, lang), lang) };
      if (line.problem === 'folder-gone') return { text: tr('The shared folder is gone.', lang) };
      return { text: only ? lastFileFailed(only, lang) : tr("A member's last file could not be opened.", lang) };
  }
}

/** The demo's frames: 12 changes wait for Sara; "Synced 5 min ago" where the balance is another one; everything sent and nothing back (?state=waiting). */
const demoLine = (state: string | null): SyncLine =>
  (state === 'waiting' ? { kind: 'waiting', name: 'Sara' } : state === 'owe' || state === 'even' ? { kind: 'synced', minutes: 5 } : { kind: 'toSend', n: 12 });

export function useSyncLine(): SyncLineView | null {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { model } = useSharing();
  if (demo) return syncLineView(demoLine(state), { now, others: ['Sara'], sentAt: '2026-09-12T19:14:00.000Z', carrier: '' }, lang);
  if (!model?.sync) return null;
  const { sync } = model;
  return syncLineView(syncLine({ now, ...sync }), {
    now, others: sync.peers.map((p) => p.name), sentAt: sync.manual ? sync.sent?.at : undefined, carrier: carrierInfo(model.household!.carrier)?.label ?? 'The shared folder',
  }, lang);
}
