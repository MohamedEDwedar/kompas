import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getProposalOverrides, listBudgetsWithSpend, type BudgetWithSpend, type ProposalOverrides } from '@/data/repos/budgets';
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
    label: tr(r.label, lang),
    current: formatCents(r.currentCents, { whole: true }),
    proposed: formatCents(r.proposedCents, { whole: true }),
    delta: r.deltaCents === 0 ? { text: '—', tone: 'ink-2' } : { text: formatCents(r.deltaCents, { sign: 'plus', whole: true }), tone: 'tight' },
    // prototype/parts/3-scan-plan.html's Boodschappen row carries a second line ("waarvan snacks/drank
    // € 71") no other row has — a demo-literal figure (id waarvan-snacks-drank-eur-71), same tradeoff as
    // useBudgets.ts's own literal total (ruling 0), not derived from any receipt-item data that exists yet.
    sub: demo && r.key === 'boodschappen' ? t('waarvan-snacks-drank-eur-71', lang) : undefined,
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
    narration: i.demo ? t('je-variabele-uitgaven-liggen-eur-120-boven-je-li', i.lang) : null,
    rows: rows.map((r) => toRow(r, i.lang, i.demo)),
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
      const [budgets, overrides] = await Promise.all([listBudgetsWithSpend(db, cycle.start, cycle.end), getProposalOverrides(db, demo)]);
      return buildProposal({ now, lang, demo, budgets, overrides });
    },
  });
}
