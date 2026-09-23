import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listBudgetsWithSpend, type BudgetWithSpend } from '@/data/repos/budgets';
import { getSetting } from '@/data/repos/settings';
import { propose, type ProposalBudget, type ProposalRow } from '@/engine/proposal';
import { t, tr } from '@/i18n';
import { formatCents } from '@/lib/money';
import { cycleFor } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

export interface ProposalTableRow {
  key: string;
  label: string;
  current: string;
  proposed: string;
  delta: { text: string; tone: 'tight' | 'ink-2' };
}

export interface ProposalModel {
  narration: string;
  rows: ProposalTableRow[];
  totalCurrent: string;
  totalProposed: string;
  totalDelta: string;
}

export interface ProposalInput {
  now: Date;
  lang: Lang;
  budgets: BudgetWithSpend[];
}

// prototype/parts/3-scan-plan.html Screen/PlanProposal's demo table cuts Uit eten (€ 90 → € 70), Bezorgd
// (€ 60 → € 40) and Kleding (€ 150 → € 100) and keeps every other row, including the other discretionary
// row (Koffie & snacks) — task-4-brief.md ruling A (refined by review): the cut set is "discretionary AND
// carries an explicit proposedCents", not "discretionary AND below median". ponytail: proposedCents isn't
// a persisted `budgets` column yet (Phase 8 computes real proposals) — the demo supplies the prototype's
// own literal cut-set values directly, same pattern as usePlan.ts's BUDGETS_HEADLINE_CENTS.
const DISCRETIONARY_KEYS = new Set(['uiteten', 'bezorgd', 'koffie', 'kleding']);
const PROPOSED_CENTS: Record<string, number> = { uiteten: 7000, bezorgd: 4000, kleding: 10000 };

function toRow(r: ProposalRow, lang: Lang): ProposalTableRow {
  return {
    key: r.key,
    label: tr(r.label, lang),
    current: formatCents(r.currentCents, { whole: true }),
    proposed: formatCents(r.proposedCents, { whole: true }),
    delta: r.deltaCents === 0 ? { text: '—', tone: 'ink-2' } : { text: formatCents(r.deltaCents, { sign: 'plus', whole: true }), tone: 'tight' },
  };
}

export function buildProposal(i: ProposalInput): ProposalModel {
  const budgets: ProposalBudget[] = i.budgets.map((b) => {
    const discretionary = DISCRETIONARY_KEYS.has(b.key);
    const proposedCents = PROPOSED_CENTS[b.key];
    return { key: b.key, label: b.label, limitCents: b.limitCents, medianCents: b.medianCents, discretionary, ...(discretionary && proposedCents != null ? { proposedCents } : {}) };
  });
  const { rows, totalCurrent, totalProposed } = propose(budgets);
  return {
    narration: t('je-variabele-uitgaven-liggen-eur-120-boven-je-li', i.lang),
    rows: rows.map((r) => toRow(r, i.lang)),
    totalCurrent: formatCents(totalCurrent, { whole: true }),
    totalProposed: formatCents(totalProposed, { whole: true }),
    totalDelta: formatCents(totalProposed - totalCurrent, { sign: 'plus', whole: true }),
  };
}

export function useProposal() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['proposal', demo, state, lang],
    queryFn: async (): Promise<ProposalModel> => {
      const db = getDb();
      const payday = (await getSetting<number>(db, 'payday')) ?? 1;
      const cycle = cycleFor(payday, now);
      const budgets = await listBudgetsWithSpend(db, cycle.start, cycle.end);
      return buildProposal({ now, lang, budgets });
    },
  });
}
