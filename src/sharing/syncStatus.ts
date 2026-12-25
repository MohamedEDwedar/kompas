// The one line that says whether the other phone has what this one shared (C8). Pure: it shows only what is known. The share file is carried by
// hand, so a file that was made proves nothing; only a file back that names what this phone sent last does.
export type SyncProblem = 'auth' | 'folder-gone' | 'file';
export type SyncLine =
  | { kind: 'none' }
  /** `n` changes on this phone that no file or upload has carried yet: this phone's turn. */
  | { kind: 'toSend'; n: number }
  /** Everything went out, and this member's phone has not shown that it has it. */
  | { kind: 'waiting'; name: string }
  | { kind: 'synced'; minutes: number }
  | { kind: 'problem'; problem: SyncProblem };

/** Another member who is in the household now. */
export interface SyncPeer {
  name: string;
  /** Share file: the batches their last file says their phone has applied (not merely seen: a refused one is not in it); null without a file, or from a version that does not say. */
  got: readonly string[] | null;
  /** Share file: when that file was opened on this phone. */
  openedAt: string | null;
  /** Folder: when their phone last wrote there. */
  wroteAt: string | null;
}
export interface SyncState {
  now: Date;
  /** The share file: the owner carries it. False for a folder that both phones reach by themselves. */
  manual: boolean;
  problem: SyncProblem | null;
  /** Changes since the last file or upload: the recorded ones, and the rows a switch just turned on still has to send (sharing/backfill.ts backfillWaiting). */
  waiting: number;
  /** The last file made here with its batch ids, or the last upload to the folder; null when nothing ever went out. */
  sent: { ids: readonly string[]; at: string } | null;
  /** Folder: the last sync that went through. */
  lastSyncAt: string | null;
  peers: readonly SyncPeer[];
}

const time = (iso: string | null): number => (iso ? Date.parse(iso) : -Infinity); // never: furthest behind of all
const minutesSince = (now: Date, at: number): number => Math.max(0, Math.floor((now.getTime() - at) / 60_000));

/** With more than two members the line is about the one who is furthest behind. */
export function syncLine(s: SyncState): SyncLine {
  if (s.problem) return { kind: 'problem', problem: s.problem };
  if (!s.peers.length) return { kind: 'none' };
  if (s.waiting > 0) return { kind: 'toSend', n: s.waiting };
  const at = (p: SyncPeer) => time(s.manual ? p.openedAt : p.wroteAt);
  const behind = [...s.peers].sort((a, b) => at(a) - at(b));
  if (at(behind[0]) === -Infinity) return { kind: 'waiting', name: behind[0].name }; // nothing was ever heard from this phone, so nothing says that it has anything
  if (s.manual) {
    const ids = s.sent?.ids ?? [];
    if (!ids.length) return { kind: 'none' }; // nothing went out that they could confirm
    const open = behind.find((p) => !ids.every((id) => p.got?.includes(id)));
    return open ? { kind: 'waiting', name: open.name } : { kind: 'synced', minutes: minutesSince(s.now, at(behind[0])) };
  }
  if (!s.lastSyncAt) return { kind: 'none' };
  if (s.sent && at(behind[0]) <= time(s.sent.at)) return { kind: 'waiting', name: behind[0].name };
  return { kind: 'synced', minutes: minutesSince(s.now, time(s.lastSyncAt)) };
}
