export type SyncProblem = 'auth' | 'folder-gone' | 'file';
export type SyncLine = { kind: 'none' } | { kind: 'toSend'; n: number } | { kind: 'waiting'; name: string } | { kind: 'synced'; minutes: number } | { kind: 'problem'; problem: SyncProblem };
export interface SyncPeer { name: string; got: readonly string[] | null; openedAt: string | null; wroteAt: string | null }
export interface SyncState { now: Date; manual: boolean; problem: SyncProblem | null; waiting: number; sent: { ids: readonly string[]; at: string } | null; lastSyncAt: string | null; peers: readonly SyncPeer[] }
// Not written yet: the tests come first.
export const syncLine = (_s: SyncState): SyncLine => ({ kind: 'none' });
