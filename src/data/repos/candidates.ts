import type { Db } from '../db';
import { CANDIDATES, type CandidateRaw } from '../demo/candidates';

export type { CandidateRaw };

// Repo-level (pre-translation) row — buildX composes categoryLabel/cadenceLabel/seenLabel with lang.
export interface CandidateModel {
  id: number;
  name: string;
  initials: string;
  categoryKey: string;
  categoryLabel: string;
  amountCents: number;
  cadence: 'monthly' | 'quarterly' | 'yearly';
  cadenceLabel: string;
  seenLabel: string;
  sure: boolean;
  day: number;
  seen: { date: string; cents: number }[];
}

// The demo's own candidates only — no `recurring_candidates` table exists yet (Phase 2), so a real
// (non-demo) database has no candidates to detect and this honours that empty state rather than showing
// demo data (task-5-fix2.md ruling W4).
export async function listCandidates(_db: Db, demo: boolean): Promise<CandidateRaw[]> {
  return demo ? CANDIDATES : [];
}
