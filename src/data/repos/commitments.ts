import { and, asc, count, desc, eq, gte, isNotNull, lt, lte, sql } from 'drizzle-orm';
import type { Cycle } from '@/engine/cycle';
import { cycleQuantities, type CycleQuantities } from '@/engine/budget';
import { loadCycleInputs } from './engineInputs';
import type { Db } from '../db';
import { categories, commitments, transactions } from '../schema';
import { GYM_CENTS, NETFLIX_CENTS } from '../demo/whatIf';

export interface CommitmentRow {
  id: number;
  label: string;
  amountCents: number;
  dueDay: number;
  active: boolean;
  confirmed: boolean;
  cadence: 'monthly' | 'quarterly' | 'yearly';
  categoryKey: string;
}

/**
 * PlanFixed/PlanFixedDetail's full per-row shape (task-5-fix1.md ruling R1) — the ONE query both
 * `useFixed.ts`/`useFixedDetail.ts` and the test fixture view (`src/hooks/__tests__/views.ts`) build
 * their `CommitmentDetail` objects to match, so hook and builder can't drift apart again. `detectedSeen`/
 * `lastSeenIso` come from parsing `detectedJson` here (once, not duplicated at each call site).
 */
export interface CommitmentDetailRow {
  id: number;
  label: string;
  amountCents: number;
  cadence: 'monthly' | 'quarterly' | 'yearly';
  dueDay: number;
  categoryKey: string;
  categoryLabel: string;
  confirmed: boolean;
  detectedSeen: number | null;
  lastSeenIso: string | null;
  showInFixed: boolean;
  provider: string | null;
}

export function parseDetected(json: string | null): { seen: number | null; lastSeenIso: string | null } {
  if (!json) return { seen: null, lastSeenIso: null };
  try {
    const d = JSON.parse(json) as { seen?: number; lastSeen?: string };
    return { seen: d.seen ?? null, lastSeenIso: d.lastSeen ?? null };
  } catch {
    return { seen: null, lastSeenIso: null };
  }
}

export async function listCommitmentDetails(db: Db): Promise<CommitmentDetailRow[]> {
  const rows = await db
    .select({
      id: commitments.id,
      label: commitments.label,
      amountCents: commitments.amountCents,
      cadence: commitments.cadence,
      dueDay: commitments.dueDay,
      categoryKey: categories.key,
      categoryLabel: categories.name,
      confirmed: commitments.confirmed,
      detectedJson: commitments.detectedJson,
      showInFixed: commitments.showInFixed,
      provider: commitments.provider,
    })
    .from(commitments)
    .innerJoin(categories, eq(commitments.categoryId, categories.id))
    .where(eq(commitments.active, 1))
    // Screen/PlanFixed's row order isn't id order (ruling R2) — sortOrder first (nulls last), id as a
    // stable tiebreak for rows that don't carry one yet.
    .orderBy(sql`${commitments.categoryId} asc, ${commitments.sortOrder} is null, ${commitments.sortOrder} asc`, asc(commitments.id));
  return rows.map((r) => {
    const { seen, lastSeenIso } = parseDetected(r.detectedJson);
    return {
      id: r.id,
      label: r.label,
      amountCents: r.amountCents,
      cadence: r.cadence,
      dueDay: r.dueDay ?? 1,
      categoryKey: r.categoryKey,
      categoryLabel: r.categoryLabel,
      confirmed: !!r.confirmed,
      detectedSeen: seen,
      lastSeenIso,
      showInFixed: !!r.showInFixed,
      provider: r.provider,
    };
  });
}

export interface FixedDueAndPaid {
  dueCents: number;
  paidCents: number;
  next: { label: string; date: string; amountCents: number } | null;
}

export async function listCommitments(db: Db): Promise<CommitmentRow[]> {
  const rows = await db
    .select({
      id: commitments.id,
      label: commitments.label,
      amountCents: commitments.amountCents,
      dueDay: commitments.dueDay,
      active: commitments.active,
      confirmed: commitments.confirmed,
      cadence: commitments.cadence,
      categoryKey: categories.key,
    })
    .from(commitments)
    .innerJoin(categories, eq(commitments.categoryId, categories.id));
  return rows.map((r) => ({ ...r, dueDay: r.dueDay ?? 1, active: !!r.active, confirmed: !!r.confirmed }));
}

/** The Fixed summary and What-if's fixed total, taken from the engine's quantities so they agree with Today: only confirmed
 *  costs that fall due in this cycle (a yearly one in the cycle that holds its date), paid = a debit linked to it. */
export function fixedViewOf(q: CycleQuantities): FixedDueAndPaid {
  const n = q.remaining[0];
  return { dueCents: q.fixedRemainingCents, paidCents: q.fixedPaidCents, next: n ? { label: n.label, date: n.dueDate, amountCents: n.amountCents } : null };
}

export async function fixedDueAndPaid(db: Db, cycle: Cycle): Promise<FixedDueAndPaid> {
  return fixedViewOf(cycleQuantities(await loadCycleInputs(db, cycle)));
}

/** The "found" total with no payday set, so no cycle to place anything in: every active fixed cost once. */
export async function fixedFound(db: Db): Promise<FixedDueAndPaid> {
  const [r] = await db.select({ n: sql<number>`coalesce(sum(${commitments.amountCents}), 0)` }).from(commitments).where(eq(commitments.active, 1));
  return { dueCents: Number(r.n), paidCents: 0, next: null };
}

/** The booking day of the debit that paid each commitment in the cycle (the latest one), for the Fixed screen's "paid on". */
export async function paidDatesInCycle(db: Db, cycle: Cycle): Promise<Record<number, string>> {
  const rows = await db.select({ id: transactions.commitmentId, d: sql<string>`max(${transactions.bookingDate})` }).from(transactions)
    .where(and(isNotNull(transactions.commitmentId), lt(transactions.amountCents, 0), gte(transactions.bookingDate, cycle.start), lte(transactions.bookingDate, cycle.end)))
    .groupBy(transactions.commitmentId);
  return Object.fromEntries(rows.map((r) => [r.id as number, r.d]));
}

/**
 * Commitments the detector proposed and the owner has not confirmed yet — the "te bevestigen" badge
 * on Today (not in the brief's Interfaces block; `listCommitments` deliberately omits `confirmed`/detected
 * fields, so this is a small additional query rather than widening that shape).
 */
export async function countCommitmentsToConfirm(db: Db): Promise<number> {
  // Every candidate waiting in Plan → To confirm, sure or not (Oct 2026, owner: the chip counts what the list shows).
  const [row] = await db.select({ n: count() }).from(commitments).where(and(eq(commitments.confirmed, 0), eq(commitments.active, 1)));
  return row.n;
}

// PlanWhatIf's two toggles (task-5-fix1.md ruling R5) — see src/data/demo/whatIf.ts.
// ponytail: non-demo mode has no per-toggle commitment mapping yet (which real commitment is "the
// gym"/"Netflix" isn't modelled) — 0 for a toggle whose commitment isn't in the (real, still-empty this
// phase) table; a real mapping table replaces this label lookup if that's ever wrong in practice.
export async function getWhatIfToggleCents(db: Db, demo: boolean): Promise<{ gymCents: number; netflixCents: number }> {
  if (demo) return { gymCents: GYM_CENTS, netflixCents: NETFLIX_CENTS };
  const rows = await db.select({ label: commitments.label, amountCents: commitments.amountCents }).from(commitments).where(eq(commitments.active, 1));
  const byLabel = new Map(rows.map((r) => [r.label, r.amountCents]));
  return { gymCents: byLabel.get('Sportschool') ?? 0, netflixCents: byLabel.get('Netflix') ?? 0 };
}

// PlanFixedDetail's own status chip (task-5-fix2.md fix #6): "betaald" when a real transaction for this
// commitment landed in the current cycle, otherwise "verwacht" — real for any commitment/cycle, demo and
// non-demo alike (unlike the Gezien history/contract literals below, which have no real backing table).
export async function getCommitmentPaidThisCycle(db: Db, commitmentId: number, cycleStart: string, cycleEnd: string): Promise<{ iso: string; cents: number } | null> {
  const [row] = await db
    .select({ bookingDate: transactions.bookingDate, amountCents: transactions.amountCents })
    .from(transactions)
    .where(and(eq(transactions.commitmentId, commitmentId), gte(transactions.bookingDate, cycleStart), lte(transactions.bookingDate, cycleEnd)))
    .orderBy(desc(transactions.bookingDate))
    .limit(1);
  return row ? { iso: row.bookingDate, cents: -row.amountCents } : null;
}

