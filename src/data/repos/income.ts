import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { incomeSources, transactions } from '../schema';

export interface IncomeSourceRow {
  id: number;
  label: string;
  amountCents: number;
  cadence: 'monthly' | 'yearly' | 'once';
  dayOfMonth: number | null;
  month: number | null;
  isPrimary: boolean;
  confirmed: boolean;
  detectedSeen: number | null;
  // See src/data/schema.ts's own comment: not always derivable from `label` (task-5-fix1.md ruling R4).
  initials: string | null;
}

export async function listIncomeSources(db: Db): Promise<IncomeSourceRow[]> {
  const rows = await db.select().from(incomeSources).where(eq(incomeSources.active, 1));
  return rows.map((s) => {
    let detectedSeen: number | null = null;
    if (s.detectedJson) {
      try {
        detectedSeen = (JSON.parse(s.detectedJson) as { seen?: number }).seen ?? null;
      } catch {
        detectedSeen = null;
      }
    }
    return {
      id: s.id,
      label: s.label,
      amountCents: s.amountCents,
      cadence: s.cadence,
      dayOfMonth: s.dayOfMonth,
      month: s.month,
      isPrimary: !!s.isPrimary,
      confirmed: !!s.confirmed,
      detectedSeen,
      initials: s.initials,
    };
  });
}

/**
 * "Gezien" on PlanIncome (task-5-fix1.md ruling R4): every income-source credit, summed per date — 24
 * May combines the salary and Vakantiegeld payments into a single € 4.410,00 row, matching the prototype
 * exactly. Most recent first.
 */
export async function listIncomeSeen(db: Db): Promise<{ date: string; cents: number }[]> {
  const rows = await db
    .select({ date: transactions.bookingDate, cents: sql<number>`sum(${transactions.amountCents})`.mapWith(Number) })
    .from(transactions)
    .where(isNotNull(transactions.incomeSourceId))
    .groupBy(transactions.bookingDate)
    .orderBy(desc(transactions.bookingDate));
  return rows;
}

// Plan hub's non-demo "income to confirm" count (task-5-fix2.md ruling W4) — the income-source mirror of
// commitments.ts's countCommitmentsToConfirm: unconfirmed, active sources the detector is sure about.
export async function countIncomeSourcesToConfirm(db: Db): Promise<number> {
  const rows = await db
    .select({ detectedJson: incomeSources.detectedJson })
    .from(incomeSources)
    .where(and(eq(incomeSources.confirmed, 0), eq(incomeSources.active, 1)));
  return rows.filter((r) => {
    if (!r.detectedJson) return false;
    try {
      return (JSON.parse(r.detectedJson) as { sure?: boolean }).sure === true;
    } catch {
      return false;
    }
  }).length;
}
