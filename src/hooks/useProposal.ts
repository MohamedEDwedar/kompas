import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getProposalOverrides, listBudgetsWithSpend, type BudgetWithSpend, type ProposalOverrides } from '@/data/repos/budgets';
import { getSetting } from '@/data/repos/settings';
import { listSalaryDates, loadPlanInputs, currentCycle } from '@/data/repos/engineInputs';
import { applyBudgetLimits } from '@/data/repos/planWrite';
import { proposePlan, type PlanProposal } from '@/engine/plan';
import { explainPlan, proposalTemplate } from '@/integrations/llm/explainPlan';
import { propose, type ProposalBudget, type ProposalRow } from '@/engine/proposal';
import { t, trStored } from '@/i18n';
import { formatCents } from '@/lib/money';
import { cycleContaining, cycleFor } from '@/engine/cycle';
import { addDays } from '@/lib/dateMath';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { invalidate, qk } from './queryKeys';
import { FORMATTED, MODEL_PROSE } from '@/lib/queryMeta';

export interface ProposalTableRow {
  key: string;
  label: string;
  current: string;
  proposed: string;
  delta: { text: string; tone: 'tight' | 'ink-2' };
  sub?: string;
}

export interface ProposalModel {
  // The prototype's AI narration and the Boodschappen "waarvan snacks/drank" line are demo literals;
  // outside demo there is no AI narration yet (the AI phase), so narration is null and no sub line shows.
  narration: string | null;
  rows: ProposalTableRow[];
  totalCurrent: string;
  totalProposed: string;
  totalDelta: string;
  // Phase 8, outside demo: what "Toepassen" writes, and what the model words into the paragraph.
  changes?: { key: string; limitCents: number }[];
  explanation?: PlanProposal['explanation'];
  labels?: Record<string, string>;
}

export interface ProposalInput {
  now: Date;
  lang: Lang;
  demo: boolean;
  budgets: BudgetWithSpend[];
  overrides: ProposalOverrides;
}

// prototype/parts/3-scan-plan.html Screen/PlanProposal's demo table cuts Uit eten (€ 90 → € 70), Bezorgd
// (€ 60 → € 40) and Kleding (€ 150 → € 100) and keeps every other row, including the other discretionary
// row (Koffie & snacks) — task-4-brief.md ruling A (refined by review): the cut set is "discretionary AND
// carries an explicit proposedCents", not "discretionary AND below median". Demo-only (task-5-fix1.md
// ruling R5): i.overrides comes from src/data/repos/budgets.ts's getProposalOverrides, empty outside demo.

function toRow(r: ProposalRow, lang: Lang, demo: boolean): ProposalTableRow {
  return {
    key: r.key,
    label: trStored(r.label, lang),
    current: formatCents(r.currentCents, { lang, whole: true }),
    proposed: formatCents(r.proposedCents, { lang, whole: true }),
    delta: r.deltaCents === 0 ? { text: '—', tone: 'ink-2' } : { text: formatCents(r.deltaCents, { lang, sign: 'plus', whole: true }), tone: 'tight' },
    // prototype/parts/3-scan-plan.html's Boodschappen row carries a second line ("waarvan snacks/drank
    // € 71") no other row has — a demo-literal figure (id waarvan-snacks-drank-eur-71), same tradeoff as
    // useBudgets.ts's own literal total (ruling 0), not derived from any receipt-item data that exists yet.
    sub: demo && r.key === CATEGORY_KEY.groceries ? t('of-which-snacks-drink-eur-71', lang) : undefined,
  };
}

export function buildProposal(i: ProposalInput): ProposalModel {
  const budgets: ProposalBudget[] = i.budgets.map((b) => {
    const discretionary = i.overrides.discretionaryKeys.has(b.key);
    const proposedCents = i.overrides.proposedCents[b.key];
    return { key: b.key, label: b.label, limitCents: b.limitCents, medianCents: b.medianCents, discretionary, ...(discretionary && proposedCents != null ? { proposedCents } : {}) };
  });
  const { rows, totalCurrent, totalProposed } = propose(budgets);
  return {
    narration: i.demo ? t('your-variable-spending-is-eur-120-above-your-lim', i.lang) : null,
    rows: rows.map((r) => toRow(r, i.lang, i.demo)),
    totalCurrent: formatCents(totalCurrent, { lang: i.lang, whole: true }),
    totalProposed: formatCents(totalProposed, { lang: i.lang, whole: true }),
    totalDelta: formatCents(totalProposed - totalCurrent, { lang: i.lang, sign: 'plus', whole: true }),
  };
}

/** Phase 8 (§11.7): the generator's proposal as the screen's table; the paragraph is the template until the model's arrives. */
export function buildPlanProposal(p: PlanProposal, labels: Record<string, string>, lang: Lang): ProposalModel {
  const rows = p.rows.map((r) => toRow({ key: r.key, label: labels[r.key] ?? r.key, currentCents: r.currentCents, proposedCents: r.proposedCents, deltaCents: r.deltaCents }, lang, false));
  return {
    narration: proposalTemplate(p.explanation, lang),
    rows,
    totalCurrent: formatCents(p.totals.currentCents, { lang, whole: true }),
    totalProposed: formatCents(p.totals.proposedCents, { lang, whole: true }),
    totalDelta: formatCents(p.totals.deltaCents, { lang, sign: 'plus', whole: true }),
    changes: p.rows.filter((r) => r.deltaCents !== 0).map((r) => ({ key: r.key, limitCents: r.proposedCents })),
    explanation: p.explanation,
    labels,
  };
}

export function useProposal() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.proposal, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<ProposalModel> => {
      const db = getDb();
      if (!demo) {
        const payday = await getSetting<number>(db, 'payday');
        const salaryDates = await listSalaryDates(db);
        const cycle = cycleFor(payday, now, salaryDates);
        const previous = cycleContaining(payday, addDays(cycle.start, -1), salaryDates);
        const budgets = await listBudgetsWithSpend(db, cycle.start, cycle.end);
        return buildPlanProposal(proposePlan(await loadPlanInputs(db, cycle, previous)), Object.fromEntries(budgets.map((b) => [b.key, b.label])), lang);
      }
      const { cycle } = await currentCycle(db, now, { demo });
      const [budgets, overrides] = await Promise.all([listBudgetsWithSpend(db, cycle.start, cycle.end), getProposalOverrides(db, demo)]);
      return buildProposal({ now, lang, demo, budgets, overrides });
    },
  });
}

/** The model's wording of the proposal (template when there is no model or it quotes a number wrongly). */
export function useProposalProse(model: ProposalModel | undefined) {
  const lang = useSession((s) => s.lang);
  const e = model?.explanation;
  return useQuery({
    queryKey: [qk.proposalProse, lang, JSON.stringify(e ?? null)], meta: MODEL_PROSE,
    queryFn: () => explainPlan(getDb(), e!, model?.labels ?? {}, lang),
    enabled: !!e,
    staleTime: Infinity,
    retry: 0,
  });
}

/** "Toepassen": writes the proposed limits; everything that reads budgets refetches. */
export function useApplyProposal() {
  const client = useQueryClient();
  return useMutation({ mutationFn: (changes: { key: string; limitCents: number }[]) => applyBudgetLimits(getDb(), changes), onSuccess: () => invalidate(client, 'budgetLimits') });
}
