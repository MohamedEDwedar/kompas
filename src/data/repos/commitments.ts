import { and, asc, count, desc, eq, gte, isNotNull, lte, sql } from 'drizzle-orm';
import { toIso } from '@/lib/dateMath';
import { clampedDate } from '@/engine/cycle';
import type { Db } from '../db';
import { categories, commitments, transactions } from '../schema';
import { GYM_CENTS, NETFLIX_CENTS } from '../demo/whatIf';
import type { CommitmentRow as EngineRow } from '@/engine/budget';
import { applyShares, loadSplitLines, settledToPayer, shareInfos, syntheticIds, type ShareInfo, type SplitData } from '@/sharing/yourShare';

// Ruling 12: "any splits?" rides on a statement the reader already runs (a scalar column); a reader with no rows asks once.
const SPLITS = sql<number>`(select count(*) from share_splits where kind = 'commitment' and (until is null or until > date('now')))`;
async function splitsFor(db: Db, known: number | null | undefined): Promise<SplitData | null> {
  const n = known ?? Number((await db.values<[number]>(sql`select count(*) from share_splits where kind = 'commitment' and (until is null or until > date('now'))`))[0]?.[0] ?? 0);
  return Number(n) ? loadSplitLines(db) : null;
}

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
  /** Only for a quarterly or yearly cost. */
  dueMonth?: number;
  /** True when this phone is in a household with someone else to share with (the "Mark as shared" entry shows). */
  householdOn?: true;
  /** Set when the cost is shared with the household; amountCents stays the full amount. */
  share?: ShareInfo;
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
      dueMonth: commitments.dueMonth,
      others: sql<number>`(select count(*) from share_members where removed_at is null) > 1`,
      splits: SPLITS,
    })
    .from(commitments)
    .innerJoin(categories, eq(commitments.categoryId, categories.id))
    .where(eq(commitments.active, 1))
    // Screen/PlanFixed's row order isn't id order (ruling R2) — sortOrder first (nulls last), id as a
    // stable tiebreak for rows that don't carry one yet.
    .orderBy(sql`${commitments.categoryId} asc, ${commitments.sortOrder} is null, ${commitments.sortOrder} asc`, asc(commitments.id));
  const out = rows.map((r): CommitmentDetailRow => {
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
      ...(r.dueMonth != null && { dueMonth: r.dueMonth }),
      ...(r.others && { householdOn: true as const }),
    };
  });
  const data = await splitsFor(db, rows[0]?.splits);
  if (!data) return out;
  // The owner's rows say "shared · your share"; a member's phone has no such commitment, so each split it was sent is a row of its own (a negative id).
  const infos = shareInfos(data);
  const names = new Map((await db.select({ key: categories.key, name: categories.name }).from(categories)).map((c) => [c.key, c.name]));
  const mine = out.map((r) => (infos.has(r.id) ? { ...r, share: infos.get(r.id) } : r));
  const sid = syntheticIds(data.lines.map((l) => l.shareId));
  const synthetic = data.lines.flatMap((l): CommitmentDetailRow[] => l.attachedId != null || !infos.has(sid.get(l.shareId)!) ? [] : [{
    id: sid.get(l.shareId)!, label: l.label, amountCents: l.amountCents, cadence: l.cadence as CommitmentDetailRow['cadence'], dueDay: l.dueDay ?? 1, categoryKey: l.categoryKey, categoryLabel: names.get(l.categoryKey) ?? l.categoryKey,
    confirmed: true, detectedSeen: null, lastSeenIso: null, showInFixed: true, provider: null, share: infos.get(sid.get(l.shareId)!),
  }]);
  return [...mine, ...synthetic];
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
      cadence: commitments.cadence,
      dueMonth: commitments.dueMonth,
      splits: SPLITS,
    })
    .from(commitments)
    .innerJoin(categories, eq(commitments.categoryId, categories.id));
  const own = rows.map(({ cadence: _c, dueMonth: _m, splits: _s, ...r }) => ({ ...r, dueDay: r.dueDay ?? 1, active: !!r.active }));
  const data = await splitsFor(db, rows[0]?.splits);
  if (!data) return own;
  // Your share of a shared cost (ruling 9), the active ones only: an inactive commitment's split is gone with it.
  const a = applyShares(rows.filter((r) => r.active).map((r) => ({ id: r.id, label: r.label, amountCents: r.amountCents, cadence: r.cadence, dueDay: r.dueDay, dueMonth: r.dueMonth, categoryKey: r.categoryKey })), data.lines, data.members, data.me, null, {});
  const share = new Map(a.commitments.map((c) => [c.id, c.amountCents]));
  return [...own.map((r) => (r.active && share.has(r.id) ? { ...r, amountCents: share.get(r.id)! } : r)), ...a.commitments.filter((c) => c.id < 0).map((c) => ({ id: c.id, label: c.label, amountCents: c.amountCents, dueDay: c.dueDay ?? 1, active: true, categoryKey: c.categoryKey }))];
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
      splits: SPLITS,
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

  // Your share, not the whole bill (ruling 9); a member's synthetic lines count as paid once settled up (ruling 10).
  const data = await splitsFor(db, active[0]?.splits);
  if (data) {
    const engine: EngineRow[] = active.map((c) => ({ id: c.id, label: c.label, amountCents: c.amountCents, cadence: c.cadence, dueDay: c.dueDay, dueMonth: null, categoryKey: '' }));
    const a = applyShares(engine, data.lines, data.members, data.me, null, settledToPayer(data.settles, data.me, { start: cycleStart, end: cycleEnd }));
    active.splice(0, active.length, ...a.commitments.map((c) => ({ id: c.id, label: c.label, amountCents: c.amountCents, dueDay: c.dueDay, cadence: c.cadence, splits: 0 })));
    for (const id of a.paidSyntheticIds) paidIds.add(id);
  }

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

