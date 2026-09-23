import type { Db } from '../db';
import { SENDERS, type SenderRaw } from '../demo/senders';

export type { SenderRaw };

// The demo's own proposed senders only — mirrors candidates.ts's listCandidates (no ingestion table yet,
// Phase 2): a real database has none to propose.
export async function listSenders(_db: Db, demo: boolean): Promise<SenderRaw[]> {
  return demo ? SENDERS : [];
}
