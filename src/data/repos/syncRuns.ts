import { and, desc, eq, gte } from 'drizzle-orm';
import type { Db } from '../db';
import { syncRuns } from '../schema';

export type SyncRunRow = typeof syncRuns.$inferSelect;

// Settings → Diagnose (closeout #57): the newest runs first. `job` is the run's source ('bank', 'camt',
// 'lidl', 'ah', 'mail' — Phase 1's recordSyncRun), `since` an ISO instant on `started_at`.
export async function listSyncRuns(db: Db, f: { job?: string; since?: string; limit?: number } = {}): Promise<SyncRunRow[]> {
  const q = db
    .select()
    .from(syncRuns)
    .where(and(f.job ? eq(syncRuns.job, f.job) : undefined, f.since ? gte(syncRuns.startedAt, f.since) : undefined))
    .orderBy(desc(syncRuns.startedAt), desc(syncRuns.id));
  return f.limit ? q.limit(f.limit) : q;
}
