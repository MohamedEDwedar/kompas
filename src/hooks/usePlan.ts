import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listAlerts } from '@/data/repos/alerts';
import { listCandidates, type CandidateModel, type CandidateRaw } from '@/data/repos/candidates';
import { listCommitments } from '@/data/repos/commitments';
import { listContracts } from '@/data/repos/contracts';
import { listIncomeSources } from '@/data/repos/income';
import { planTotals } from '@/data/repos/plan';
import { getSetting } from '@/data/repos/settings';
import { listWishlist } from '@/data/repos/wishlist';
import { contractIdFromAlerts } from './useContracts';
import { t } from '@/i18n';
import { bufferPct, contractEndingShort, fixedMonthlyPosts, incomeOnPayday, parkedAmount, setAsideMonthly } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import type { IconName } from '@/components/icons.gen';
import { mapCandidate } from './useConfirmQueue';

export interface PlanHubModel {
  counts: { fixed: number; income: number; senders: number };
  preview: CandidateModel[];
  rows: { key: 'income' | 'fixed' | 'provisions' | 'goals' | 'budgets' | 'wishlist' | 'liabilities' | 'contracts'; label: string; icon: IconName; colorKey: string; value: string; route: string }[];
  empty: boolean;
}

export interface PlanHubInput {
  state: string | null;
  now: Date;
  lang: Lang;
  payday: number;
  incomeCents: number;
  commitments: { amountCents: number }[];
  candidates: CandidateRaw[];
  provisionsCents: number;
  goals: { targetCents: number; manualBalanceCents: number; isBuffer: boolean }[];
  wishlist: { amountCents: number; status: string }[];
  liabilitiesCents: number;
  contracts: { id: number; label: string; kind: string; endDate: string | null }[];
  alerts: { kind: string; payloadJson: string }[];
}

// prototype/parts/3-scan-plan.html Screen/Plan's three chip badges ("12 vaste lasten", "2 inkomen",
// "2 afzenders") are literal, hand-authored counts — the fixture's own `candidates` array only carries
// the 5 rows the To-Confirm screen renders in detail (a demo illustration, not the real backlog size),
// so these are reproduced as the prototype's own numbers rather than `candidates.length`.
const HUB_COUNTS = { fixed: 12, income: 2, senders: 2 };

// PlanHub's and PlanBudgets' own "€ 1.120 per periode" (i18n id eur-1-120-per-periode) is literal
// prototype text that doesn't reconcile with summing the demo budgets' limitCents (€ 1.020) — see
// src/data/demo/analytics.ts's header comment for the same pattern on the Insights headline. Reproduced
// as the prototype's own number (ruling 0); Phase 8 gives "Budgetten" a real total once the real
// proposal/budget total is defined.

// Which contract to name in the hub row — same "alerts names it" signal as useContracts.ts's own chip
// (reused from there so the two screens never disagree about which contract is "the interesting one").
// Looked up by real contract id (not array position — task-5-fix1.md ruling R4's "id-vs-index" fix).
// Composer arguments are Dutch-source (ruling R3): contractEndingShort itself calls tr().
function contractEndingRow(contracts: PlanHubInput['contracts'], alerts: PlanHubInput['alerts'], lang: Lang): string {
  const contractId = contractIdFromAlerts(alerts);
  const contract = contractId != null ? contracts.find((c) => c.id === contractId) : contracts.find((c) => c.endDate);
  if (!contract?.endDate) return t('contracten', lang);
  return contractEndingShort(t(contract.kind, 'nl'), formatDay(contract.endDate, 'nl'), lang);
}

export function buildPlanHub(i: PlanHubInput): PlanHubModel {
  const buffer = i.goals.find((g) => g.isBuffer);
  const bufferPercent = buffer && buffer.targetCents > 0 ? Math.round((buffer.manualBalanceCents / buffer.targetCents) * 100) : 0;
  const fixedTotalCents = i.commitments.reduce((a, c) => a + c.amountCents, 0);
  const wishlistParkedCents = i.wishlist.filter((w) => w.status === 'parked').reduce((a, w) => a + w.amountCents, 0);

  const rows: PlanHubModel['rows'] = [
    { key: 'income', label: t('inkomen', i.lang), icon: 'cash', colorKey: 'inkomen', value: incomeOnPayday(formatCents(i.incomeCents, { whole: true }), i.payday, i.lang), route: '/plan/income' },
    { key: 'fixed', label: t('vaste-lasten', i.lang), icon: 'bank', colorKey: 'wonen', value: fixedMonthlyPosts(formatCents(fixedTotalCents, { whole: true }), i.commitments.length, i.lang), route: '/plan/fixed' },
    { key: 'provisions', label: t('potjes-kalender', i.lang), icon: 'plan', colorKey: 'potjes', value: setAsideMonthly(formatCents(i.provisionsCents, { whole: true }), i.lang), route: '/plan/provisions' },
    { key: 'goals', label: t('spaardoelen', i.lang), icon: 'star', colorKey: 'sparen', value: bufferPct(bufferPercent, i.lang), route: '/plan/goals' },
    { key: 'budgets', label: t('budgetten', i.lang), icon: 'scale', colorKey: 'brand', value: t('eur-1-120-per-periode', i.lang), route: '/plan/budgets' },
    { key: 'wishlist', label: t('wensenlijst', i.lang), icon: 'bookmark', colorKey: 'bezorgd', value: parkedAmount(formatCents(wishlistParkedCents, { whole: true }), i.lang), route: '/plan/wishlist' },
    { key: 'liabilities', label: t('openstaand', i.lang), icon: 'tx', colorKey: 'openstaand', value: formatCents(i.liabilitiesCents, { whole: true }), route: '/plan/outstanding' },
    { key: 'contracts', label: t('contracten', i.lang), icon: 'file', colorKey: 'contracten', value: contractEndingRow(i.contracts, i.alerts, i.lang), route: '/plan/contracts' },
  ];

  return {
    counts: HUB_COUNTS,
    preview: i.candidates.slice(0, 3).map((c) => mapCandidate(c, i.now, i.lang)),
    rows,
    empty: i.state === 'empty',
  };
}

export function usePlan() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['plan', demo, state, lang],
    queryFn: async (): Promise<PlanHubModel> => {
      const db = getDb();
      const [payday, totals, candidates, alerts, commitments, incomeSources, wishlist, contracts] = await Promise.all([
        getSetting<number>(db, 'payday'),
        planTotals(db),
        listCandidates(db),
        listAlerts(db),
        listCommitments(db),
        listIncomeSources(db),
        listWishlist(db),
        listContracts(db),
      ]);
      const primaryIncomeCents = incomeSources.find((s) => s.isPrimary)?.amountCents ?? 0;
      return buildPlanHub({
        state,
        now,
        lang,
        payday: payday ?? 1,
        incomeCents: primaryIncomeCents,
        commitments: commitments.filter((c) => c.active),
        candidates,
        provisionsCents: totals.provisionsMonthlyCents,
        goals: totals.buffer ? [{ targetCents: totals.buffer.targetCents, manualBalanceCents: totals.buffer.savedCents, isBuffer: true }] : [],
        wishlist,
        liabilitiesCents: totals.liabilitiesOutstandingCents,
        contracts,
        alerts,
      });
    },
  });
}
