// PlanProposal's demo cut table (prototype/parts/3-scan-plan.html Screen/PlanProposal): which budgets
// are "discretionary" (eligible for a cut) and the prototype's own literal proposed amounts for three of
// them. No real "discretionary" flag exists on a category/budget yet, and proposedCents isn't a persisted
// column (Phase 8 computes real proposals) — task-5-fix1.md ruling R5. Non-demo mode has nothing to serve
// these from yet, so useProposal.ts's repo call returns an empty cut set (every budget non-discretionary,
// propose() falls back to each budget's own medianCents) rather than applying the demo's numbers.
export const DISCRETIONARY_KEYS = ['uiteten', 'bezorgd', 'koffie', 'kleding'];
export const PROPOSED_CENTS: Record<string, number> = { uiteten: 7000, bezorgd: 4000, kleding: 10000 };
