import { and, asc, desc, eq, gte, isNotNull, lte, sql } from 'drizzle-orm';
import { toIso } from '@/lib/dateMath';
import { clampedDate } from '@/engine/cycle';
import type { Db } from '../db';
import { categories, commitments, transactions } from '../schema';
import { GYM_CENTS, NETFLIX_CENTS } from '../demo/whatIf';

export interface CommitmentRow {
  id: number;
  label: string;
  amountCents: number;
  dueDay: number;
  active: boolean;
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
      categoryKey: categories.key,
    })
    .from(commitments)
    .innerJoin(categories, eq(commitments.categoryId, categories.id));
  return rows.map((r) => ({ ...r, dueDay: r.dueDay ?? 1, active: !!r.active }));
}

const CADENCE_MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, yearly: 12 };

/**
 * The single occurrence of a commitment's due day that falls in the cycle starting at `cycleStart` (the
 * payday). A commitment due on the payday itself belongs to the cycle before (docs/DECISIONS.md ruling C):
 * its occurrence for *this* cycle is one cadence period later, not `cycleStart` again. Phase 3 will replace
 * this with the full recurring-schedule engine; until then every active commitment is treated as due once
 * per cycle, same as the fixture comment in src/data/demo/fixture.ts.
 */
function occurrenceInCycle(dueDay: number, cadence: string, cycleStart: string): string {
  const months = CADENCE_MONTHS[cadence] ?? 1;
  const [sy, sm, sd] = cycleStart.split('-').map(Number);
  if (dueDay === sd) return toIso(clampedDate(sy, sm - 1 + months, dueDay));
  if (dueDay > sd) return toIso(clampedDate(sy, sm - 1, dueDay));
  return toIso(clampedDate(sy, sm, dueDay));
}

export async function fixedDueAndPaid(db: Db, cycleStart: string, cycleEnd: string): Promise<FixedDueAndPaid> {
  const active = await db
    .select({
      id: commitments.id,
      label: commitments.label,
      amountCents: commitments.amountCents,
      dueDay: commitments.dueDay,
      cadence: commitments.cadence,
    })
    .from(commitments)
    .where(eq(commitments.active, 1));

  const paidRows = await db
    .select({ commitmentId: transactions.commitmentId })
    .from(transactions)
    .where(
      and(
        isNotNull(transactions.commitmentId),
        gte(transactions.bookingDate, cycleStart),
        lte(transactions.bookingDate, cycleEnd),
      ),
    );
  const paidIds = new Set(paidRows.map((r) => r.commitmentId));

  const totalCents = active.reduce((a, c) => a + c.amountCents, 0);
  const paidCents = active.filter((c) => paidIds.has(c.id)).reduce((a, c) => a + c.amountCents, 0);
  const dueCents = totalCents - paidCents;

  const unpaid = active.filter((c) => !paidIds.has(c.id));
  let next: FixedDueAndPaid['next'] = null;
  for (const c of unpaid) {
    const date = occurrenceInCycle(c.dueDay ?? 1, c.cadence, cycleStart);
    if (!next || date < next.date) next = { label: c.label, date, amountCents: c.amountCents };
  }

  return { dueCents, paidCents, next };
}

/**
 * Commitments detected with high confidence but not yet confirmed by the owner — the "te bevestigen" badge
 * on Today (not in the brief's Interfaces block; `listCommitments` deliberately omits `confirmed`/detected
 * fields, so this is a small additional query rather than widening that shape).
 */
export async function countCommitmentsToConfirm(db: Db): Promise<number> {
  const rows = await db
    .select({ detectedJson: commitments.detectedJson })
    .from(commitments)
    .where(and(eq(commitments.confirmed, 0), eq(commitments.active, 1)));
  return rows.filter((r) => {
    if (!r.detectedJson) return false;
    try {
      return (JSON.parse(r.detectedJson) as { sure?: boolean }).sure === true;
    } catch {
      return false;
    }
  }).length;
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

