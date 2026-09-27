import { simulate as whatIf } from './whatIf';

// Phase 8 (phone spec §11.7, §11.9): the plan generator and the what-if behind the chat tool. Pure and in integer
// cents. A proposal is whole euros: a cut is rounded up to the euro so the gap closes, a cap down so it holds.
export const DISCRETIONARY = new Set(['uiteten', 'bezorgd', 'koffie', 'vermaak', 'kleding', 'elektronica', 'hobby', 'overig']);
export const PROTECTED = new Set(['gezondheid', 'vervoer', 'ov', 'parkeren']);
const GROCERIES = 'boodschappen';
const DISCRETIONARY_MAX = 0.3;
const GROCERIES_MAX = 0.15;
const REFERENCE_FLOOR = 0.8;

export interface PlanCategory { key: string; limitCents: number; medianCents: number | null; referenceCents: number | null; snackShareCents?: number }
export interface PlanInputs {
  incomeCents: number;
  fixedDueCents: number;
  provisionsCents: number;
  savingsTargetCents: number;
  days: number;
  commitments: { id: number; label: string; amountCents: number }[];
  categories: PlanCategory[];
}
export type ProposalReason = 'baseline' | 'discretionary_cut' | 'grocery_cut' | 'floor' | 'protected';
export interface PlanProposal {
  gapCents: number;
  rows: { key: string; currentCents: number; proposedCents: number; deltaCents: number; reason: ProposalReason }[];
  totals: { currentCents: number; proposedCents: number; deltaCents: number };
  explanation: { gapCents: number; keptAtMedian: string[]; cut: { key: string; deltaCents: number }[]; remainingGapCents: number; bufferOnTrack: boolean };
}

const euroDown = (c: number) => Math.max(0, Math.floor(c / 100) * 100);
const euroUp = (c: number) => Math.ceil(c / 100) * 100;
const baseline = (c: PlanCategory) => c.medianCents ?? c.limitCents;
/** The most one step may take: a share of the baseline, and never below 80 % of the Nibud reference. */
function capOf(c: PlanCategory, share: number): number {
  const b = baseline(c);
  const floor = c.referenceCents != null ? b - REFERENCE_FLOOR * c.referenceCents : Infinity;
  return euroDown(Math.min(share * b, floor));
}

export function proposePlan(i: PlanInputs): PlanProposal {
  const sumBase = i.categories.reduce((a, c) => a + baseline(c), 0);
  const gapCents = sumBase + i.fixedDueCents + i.provisionsCents + i.savingsTargetCents - i.incomeCents;
  const cuts = new Map<string, number>();
  let remaining = gapCents;

  if (gapCents > 0) {
    // Discretionary first, in proportion to their baselines; a category that reaches its cap leaves the pool and
    // the rest share what is left.
    let pool = i.categories.filter((c) => DISCRETIONARY.has(c.key) && !PROTECTED.has(c.key) && capOf(c, DISCRETIONARY_MAX) > 0);
    for (;;) {
      const total = pool.reduce((a, c) => a + baseline(c), 0);
      const capped = pool.filter((c) => capOf(c, DISCRETIONARY_MAX) <= (remaining * baseline(c)) / total);
      if (!capped.length) break;
      for (const c of capped) { cuts.set(c.key, capOf(c, DISCRETIONARY_MAX)); remaining -= capOf(c, DISCRETIONARY_MAX); }
      pool = pool.filter((c) => !capped.includes(c));
      if (remaining <= 0 || !pool.length) break;
    }
    if (remaining > 0 && pool.length) {
      const total = pool.reduce((a, c) => a + baseline(c), 0);
      for (const c of pool) cuts.set(c.key, Math.min(capOf(c, DISCRETIONARY_MAX), euroUp((remaining * baseline(c)) / total)));
    }
    remaining = gapCents - [...cuts.values()].reduce((a, x) => a + x, 0);
    // Then groceries: at most 15 %, and only what snacks, drinks, alcohol and ready meals on receipts account for.
    const g = i.categories.find((c) => c.key === GROCERIES);
    if (remaining > 0 && g?.snackShareCents) {
      const cut = Math.min(capOf(g, GROCERIES_MAX), euroDown(g.snackShareCents), euroUp(remaining));
      if (cut > 0) { cuts.set(g.key, cut); remaining -= cut; }
    }
  }

  const rows = i.categories.map((c) => {
    const cut = cuts.get(c.key) ?? 0;
    const proposedCents = baseline(c) - cut;
    const eligible = c.key === GROCERIES ? !!c.snackShareCents : DISCRETIONARY.has(c.key);
    const reason: ProposalReason = gapCents > 0 && PROTECTED.has(c.key) ? 'protected'
      : cut > 0 ? (c.key === GROCERIES ? 'grocery_cut' : 'discretionary_cut')
      : gapCents > 0 && eligible && c.referenceCents != null && capOf(c, c.key === GROCERIES ? GROCERIES_MAX : DISCRETIONARY_MAX) === 0 ? 'floor'
      : 'baseline';
    return { key: c.key, currentCents: c.limitCents, proposedCents, deltaCents: proposedCents - c.limitCents, reason };
  });
  const currentCents = rows.reduce((a, r) => a + r.currentCents, 0);
  const proposedCents = rows.reduce((a, r) => a + r.proposedCents, 0);
  const remainingGapCents = Math.max(0, remaining);
  return {
    gapCents,
    rows,
    totals: { currentCents, proposedCents, deltaCents: proposedCents - currentCents },
    explanation: {
      gapCents,
      keptAtMedian: rows.filter((r) => r.reason === 'baseline').map((r) => r.key),
      cut: rows.filter((r) => cuts.has(r.key)).map((r) => ({ key: r.key, deltaCents: -cuts.get(r.key)! })),
      remainingGapCents,
      // The savings target (Buffer first) stays in the plan only when the cuts close the gap.
      bufferOnTrack: remainingGapCents === 0,
    },
  };
}

export interface PlanSimulation { freeCents: number; perDayCents: number; savingsCents: number; gapCents: number; rows: { key: string; limitCents: number }[] }

/** §11.9: the cycle's free money with the limits changed, fixed costs dropped and another savings amount. */
export function simulatePlan(i: PlanInputs, changes: { key: string; deltaCents: number }[], commitmentRemovals: number[], savingsCents = i.savingsTargetCents): PlanSimulation {
  const rows = i.categories.map((c) => ({ key: c.key, limitCents: Math.max(0, c.limitCents + changes.filter((x) => x.key === c.key).reduce((a, x) => a + x.deltaCents, 0)) }));
  const r = whatIf({
    incomeCents: i.incomeCents, fixedCents: i.fixedDueCents, provisionsCents: i.provisionsCents, fixedBudgetsCents: 0, saveCents: savingsCents, days: i.days,
    sliders: rows.map((x) => ({ key: x.key, cents: x.limitCents })),
    toggles: i.commitments.map((c) => ({ key: String(c.id), cents: c.amountCents, off: commitmentRemovals.includes(c.id) })),
  });
  return { freeCents: r.periodCents, perDayCents: r.dayCents, savingsCents, gapCents: -r.periodCents, rows };
}
