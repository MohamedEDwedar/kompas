// prototype/parts/3-scan-plan.html Screen/PlanProposal: cut every budget in the proposal's cut set
// down to its median; groceries and every other row not in the cut set are untouched. A row joins the
// cut set by being discretionary AND carrying a proposedCents key (ruling A, task-4-brief.md) — being
// discretionary with a median below the limit is not enough on its own (Koffie & snacks stays put).
export interface ProposalRow {
  key: string;
  label: string;
  currentCents: number;
  proposedCents: number;
  deltaCents: number;
  note?: string;
}

export interface ProposalBudget {
  key: string;
  label: string;
  limitCents: number;
  medianCents: number | null;
  discretionary: boolean;
  proposedCents?: number | null;
}

export function propose(budgets: ProposalBudget[]): { rows: ProposalRow[]; totalCurrent: number; totalProposed: number } {
  const rows: ProposalRow[] = budgets.map((b) => {
    const inCutSet = b.discretionary && 'proposedCents' in b;
    const proposedCents = inCutSet ? b.proposedCents ?? b.medianCents ?? b.limitCents : b.limitCents;
    return { key: b.key, label: b.label, currentCents: b.limitCents, proposedCents, deltaCents: proposedCents - b.limitCents };
  });
  return {
    rows,
    totalCurrent: rows.reduce((sum, r) => sum + r.currentCents, 0),
    totalProposed: rows.reduce((sum, r) => sum + r.proposedCents, 0),
  };
}
