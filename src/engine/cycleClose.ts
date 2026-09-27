import type { Cycle } from './cycle';
import type { CycleQuantities } from './budget';

// The record a closed cycle keeps (cycles.summary_json): planned against actual, so analytics read the
// past from summaries instead of re-scanning transactions. Health score fields arrive with Phase 8.
export interface CategoryActual { categoryKey: string; label: string; limitCents: number | null; spentCents: number }
export interface CycleSummary {
  version: 1;
  start: string;
  end: string;
  income: { expectedCents: number; receivedCents: number; varianceCents: number };
  fixed: { dueCents: number; paidCents: number };
  variable: { plannedCents: number; spentCents: number; byCategory: { key: string; label: string; limitCents: number | null; spentCents: number; deltaCents: number | null }[] };
  savings: { targetCents: number; movedCents: number };
}

export function closeCycle(q: CycleQuantities, cycle: Cycle, categories: CategoryActual[], savingsMovedCents: number): CycleSummary {
  const byCategory = categories.map((c) => ({ key: c.categoryKey, label: c.label, limitCents: c.limitCents, spentCents: c.spentCents, deltaCents: c.limitCents == null ? null : c.spentCents - c.limitCents }));
  return {
    version: 1,
    start: cycle.start,
    end: cycle.end,
    income: { expectedCents: q.incomeExpectedCents, receivedCents: q.incomeReceivedCents, varianceCents: q.incomeReceivedCents - q.incomeExpectedCents },
    fixed: { dueCents: q.fixedDueCents, paidCents: q.fixedPaidCents },
    variable: { plannedCents: byCategory.reduce((a, c) => a + (c.limitCents ?? 0), 0), spentCents: byCategory.reduce((a, c) => a + c.spentCents, 0), byCategory },
    savings: { targetCents: q.savingsTargetCents, movedCents: savingsMovedCents },
  };
}
