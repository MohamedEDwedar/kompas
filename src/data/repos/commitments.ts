import { and, asc, count, eq, gte, isNotNull, lt, lte, sql } from 'drizzle-orm';
import { byNextNotice, estimateOf, healthInsuranceEnd, isFixedType, type FixedType } from '@/engine/fixedContract';
import { amsterdamDay } from '@/lib/dateMath';
import type { Cycle } from '@/engine/cycle';
import { cycleQuantities, payingDebit, type CycleQuantities } from '@/engine/budget';
import { debitRange, loadCycleInputs } from './engineInputs';
import type { Db } from '../db';
import { categories, commitments, transactions } from '../schema';
import { applyShares, loadSplitLines, parseSplitData, SPLIT_JSON, shareInfos, syntheticIds, type ShareInfo, type SplitData } from '@/sharing/yourShare';

// Ruling 12: the splits ride on one row (whichever the window numbers first) of a statement the reader already runs (null with none, one evaluation whatever the row count),
// so a household with splits costs a list no statement more; a reader with no rows asks once.
const SPLITS = sql<string | null>`case when row_number() over () = 1 then ${SPLIT_JSON} end`;
async function splitsFor(db: Db, rows: { splits: string | null }[]): Promise<SplitData | null> {
  return rows.length ? parseSplitData(rows.find((r) => r.splits != null)?.splits) : loadSplitLines(db);
}

export interface CommitmentRow {
  id: number;
  label: string;
  amountCents: number;
  dueDay: number;
  active: boolean;
  confirmed: boolean;
  cadence: 'monthly' | 'quarterly' | 'yearly';
  categoryKey: string;
  /** The owner's own monthly reserve of a quarterly or yearly cost; null: derived from the amount (engine/budget.ts reserveOf). */
  reserveCents?: number | null;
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
  /** The newest debit linked to it, whether or not the detector recognises the series. */
  lastDebitIso?: string;
  showInFixed: boolean;
  provider: string | null;
  type: FixedType | null;
  startDate: string | null;
  endDate: string | null;
  noticeDays: number | null;
  notes: string | null;
  amountUnknown: boolean;
  /** The end date is the 31 December a health insurance without one runs to (not stored). */
  endSuggested?: true;
  /** Only for a quarterly or yearly cost whose month is known. */
  dueMonth?: number;
  /** The owner's own amount set aside per month (0 counts); absent: derived from the amount (engine/budget.ts reserveOf). */
  reserveCents?: number;
  /** A converted or seeded yearly cost the owner has not edited: set aside for, never a bill, and not shared. */
  estimate?: true;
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
      type: commitments.type,
      startDate: commitments.startDate,
      endDate: commitments.endDate,
      noticeDays: commitments.noticeDays,
      notes: commitments.notes,
      amountUnknown: commitments.amountUnknown,
      dueMonth: commitments.dueMonth,
      reserveCents: commitments.reserveCents,
      merchantKey: commitments.merchantKey,
      lastDebit: sql<string | null>`(select max(t.booking_date) from transactions t where t.commitment_id = ${commitments.id} and t.amount_cents < 0)`,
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
      ...(r.lastDebit && { lastDebitIso: r.lastDebit }),
      showInFixed: !!r.showInFixed,
      provider: r.provider,
      type: isFixedType(r.type) ? r.type : null,
      startDate: r.startDate,
      endDate: r.endDate,
      noticeDays: r.noticeDays,
      notes: r.notes,
      amountUnknown: !!r.amountUnknown,
      ...(r.dueMonth != null && { dueMonth: r.dueMonth }),
      ...(r.reserveCents != null && { reserveCents: r.reserveCents }),
      ...(estimateOf(r) && { estimate: true as const }),
      ...(r.others && { householdOn: true as const }),
    };
  });
  const data = await splitsFor(db, rows);
  if (!data) return out;
  // The owner's rows say "shared · your share"; a member's phone has no such commitment, so each split it was sent is a row of its own (a negative id).
  const infos = shareInfos(data);
  const names = new Map((await db.select({ key: categories.key, name: categories.name }).from(categories)).map((c) => [c.key, c.name]));
  const mine = out.map((r) => (infos.has(r.id) ? { ...r, share: infos.get(r.id) } : r));
  const sid = syntheticIds(data.lines.map((l) => l.shareId));
  const synthetic = data.lines.flatMap((l): CommitmentDetailRow[] => l.attachedId != null || !infos.has(sid.get(l.shareId)!) ? [] : [{
    id: sid.get(l.shareId)!, label: l.label, amountCents: l.amountCents, cadence: l.cadence as CommitmentDetailRow['cadence'], dueDay: l.dueDay ?? 1, categoryKey: l.categoryKey, categoryLabel: names.get(l.categoryKey) ?? l.categoryKey,
    confirmed: true, detectedSeen: null, lastSeenIso: null, showInFixed: true, provider: null, type: null, startDate: null, endDate: null, noticeDays: null, notes: null, amountUnknown: false, ...(l.dueMonth != null && { dueMonth: l.dueMonth }), share: infos.get(sid.get(l.shareId)!),
  }]);
  return [...mine, ...synthetic];
}

/** The "With an end date" filter: active fixed costs that end (a health insurance without a date ends 31 December), nearest notice deadline first. */
export async function listEndingCommitments(db: Db, now: Date): Promise<CommitmentDetailRow[]> {
  const rows = (await listCommitmentDetails(db)).filter((r) => r.id > 0).map((r) => (r.endDate == null && r.type === 'health_insurance' ? { ...r, endDate: healthInsuranceEnd(now), endSuggested: true as const } : r));
  return byNextNotice(rows, amsterdamDay(now));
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
      reserveCents: commitments.reserveCents,
      categoryKey: categories.key,
      dueMonth: commitments.dueMonth,
      splits: SPLITS,
    })
    .from(commitments)
    .innerJoin(categories, eq(commitments.categoryId, categories.id));
  const own = rows.map(({ dueMonth: _m, splits: _s, ...r }) => ({ ...r, dueDay: r.dueDay ?? 1, active: !!r.active, confirmed: !!r.confirmed }));
  const data = await splitsFor(db, rows);
  if (!data) return own;
  // Your share of a shared cost (ruling 9), the active ones only: an inactive commitment's split is gone with it.
  const a = applyShares(rows.filter((r) => r.active).map((r) => ({ id: r.id, label: r.label, amountCents: r.amountCents, cadence: r.cadence, dueDay: r.dueDay, dueMonth: r.dueMonth, categoryKey: r.categoryKey, reserveCents: r.reserveCents })), data.lines, data.members, data.me, null, {});
  const share = new Map(a.commitments.map((c) => [c.id, { amountCents: c.amountCents, reserveCents: c.reserveCents ?? null }]));
  return [...own.map((r) => (r.active && share.has(r.id) ? { ...r, ...share.get(r.id)! } : r)), ...a.commitments.filter((c) => c.id < 0).map((c) => ({ id: c.id, label: c.label, amountCents: c.amountCents, dueDay: c.dueDay ?? 1, active: true, confirmed: true, cadence: c.cadence as CommitmentRow['cadence'], categoryKey: c.categoryKey }))];
}

/** The Fixed summary, taken from the engine's quantities so it agrees with Today: only confirmed
 *  costs that fall due in this cycle (a yearly one in the cycle that holds its date), paid = a debit linked to it. */
export function fixedViewOf(q: CycleQuantities): FixedDueAndPaid {
  const n = q.remaining[0];
  return { dueCents: q.fixedRemainingCents, paidCents: q.fixedPaidCents, next: n ? { label: n.label, date: n.dueDate, amountCents: n.amountCents } : null };
}

export async function fixedDueAndPaid(db: Db, cycle: Cycle): Promise<FixedDueAndPaid> {
  return fixedViewOf(cycleQuantities(await loadCycleInputs(db, cycle)));
}

/** The "found" total with no payday set, so no cycle to place anything in: every active fixed cost once. An estimate is no bill (cycleQuantities leaves it out too): it is only set aside for. */
export async function fixedFound(db: Db): Promise<FixedDueAndPaid> {
  const rows = await db.select({ cents: commitments.amountCents, merchantKey: commitments.merchantKey, detectedJson: commitments.detectedJson, cadence: commitments.cadence, reserveCents: commitments.reserveCents }).from(commitments).where(eq(commitments.active, 1));
  return { dueCents: rows.reduce((a, r) => a + (estimateOf(r) ? 0 : r.cents), 0), paidCents: 0, next: null };
}

interface PaidRow { iso: string; cents: number }
/** The debit that paid the bill of the cycle, of each fixed cost that has one (engine payingDebit), or of the one with `id`. */
async function paidRows(db: Db, cycle: Pick<Cycle, 'start' | 'end'>, id?: number): Promise<Map<number, PaidRow>> {
  const near = debitRange(cycle);
  const rows = await db.select({ id: commitments.id, cadence: commitments.cadence, dueDay: commitments.dueDay, dueMonth: commitments.dueMonth, iso: transactions.bookingDate, cents: transactions.amountCents })
    .from(transactions).innerJoin(commitments, eq(commitments.id, transactions.commitmentId))
    .where(and(id === undefined ? isNotNull(transactions.commitmentId) : eq(transactions.commitmentId, id), lt(transactions.amountCents, 0), gte(transactions.bookingDate, near.from), lte(transactions.bookingDate, near.to)));
  const debits = new Map<number, typeof rows>();
  for (const r of rows) debits.set(r.id, [...(debits.get(r.id) ?? []), r]);
  const out = new Map<number, PaidRow>();
  for (const [cost, own] of debits) {
    const iso = payingDebit(own[0], cycle, own.map((r) => r.iso));
    if (iso) out.set(cost, { iso, cents: -own.find((r) => r.iso === iso)!.cents });
  }
  return out;
}

/** The booking day of the debit that paid each commitment's bill of the cycle, for the Fixed screen's "paid on". */
export async function paidDatesInCycle(db: Db, cycle: Cycle): Promise<Record<number, string>> {
  return Object.fromEntries([...(await paidRows(db, cycle))].map(([id, r]) => [id, r.iso]));
}

// PlanFixedDetail's own status chip (task-5-fix2.md fix #6): "betaald" when a real transaction paid this
// commitment's bill of the current cycle, otherwise "verwacht" — real for any commitment/cycle, demo and
// non-demo alike (unlike the Gezien history/contract literals below, which have no real backing table).
export async function getCommitmentPaidThisCycle(db: Db, commitmentId: number, cycleStart: string, cycleEnd: string): Promise<{ iso: string; cents: number } | null> {
  return (await paidRows(db, { start: cycleStart, end: cycleEnd }, commitmentId)).get(commitmentId) ?? null;
}

