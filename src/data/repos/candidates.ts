import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, commitments, incomeSources } from '../schema';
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
  // Phase 2: the table the row lives in, and a key unique across both tables (ids can repeat).
  kind?: 'commitment' | 'income';
  key?: string;
}

// Demo: the prototype's own candidates. Real: the unconfirmed, active rows of `commitments` and
// `income_sources` the recurring detector wrote (Phase 2), fixed costs first.
export async function listCandidates(db: Db, demo: boolean): Promise<CandidateRaw[]> {
  if (demo) return CANDIDATES;
  const fixed = await db
    .select({ c: commitments, key: categories.key })
    .from(commitments)
    .innerJoin(categories, eq(commitments.categoryId, categories.id))
    .where(and(eq(commitments.confirmed, 0), eq(commitments.active, 1)))
    .orderBy(asc(commitments.id));
  const income = await db.select().from(incomeSources).where(and(eq(incomeSources.confirmed, 0), eq(incomeSources.active, 1))).orderBy(asc(incomeSources.id));
  return [
    ...fixed.map(({ c, key }) => toRaw('commitment', c.id, c.label, key, c.amountCents, c.cadence, c.dueDay, c.dueMonth, c.detectedJson, c.lastSeen)),
    ...income.map((s) => toRaw('income', s.id, s.label, CATEGORY_KEY.income, s.amountCents, s.cadence === 'once' || s.cadence === 'fourweekly' ? 'monthly' : s.cadence, s.dayOfMonth, s.month, s.detectedJson, s.lastSeen)),
  ];
}

function toRaw(kind: 'commitment' | 'income', id: number, name: string, categoryKey: string, amountCents: number, cadence: CandidateRaw['cadence'], day: number | null, month: number | null, json: string | null, lastSeen: string | null): CandidateRaw {
  let d: { seen?: number; lastSeen?: string; sure?: boolean; confidence?: number; dates?: string[]; role?: CandidateRaw['role'] } = {};
  try {
    d = JSON.parse(json ?? '{}');
  } catch {
    d = {};
  }
  const lastSeenIso = lastSeen ?? d.lastSeen ?? '';
  return {
    id, kind, name, categoryKey, amountCents, cadence,
    seenCount: d.seen ?? 0,
    lastSeenIso,
    // The stored flag decides (H1: false at a high formula confidence when Jev is unsure of the kind).
    sure: typeof d.sure === 'boolean' ? d.sure : (d.confidence ?? 0) >= 0.8,
    day: day ?? (lastSeenIso ? Number(lastSeenIso.slice(8, 10)) : 1),
    month,
    role: d.role ?? null,
    dates: d.dates ?? (lastSeenIso ? [lastSeenIso] : []),
  };
}
