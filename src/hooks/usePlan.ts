import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useQuery } from '@tanstack/react-query';
import { currentCycle } from '@/data/repos/engineInputs';
import { getDb } from '@/data/db';
import { listAlertsOfKinds } from '@/data/repos/alerts';
import { getSettings } from '@/data/repos/today';
import { listCandidates, type CandidateModel, type CandidateRaw } from '@/data/repos/candidates';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { listCommitments } from '@/data/repos/commitments';
import { listContracts } from '@/data/repos/contracts';
import { listIncomeSources } from '@/data/repos/income';
import { getHubCounts, planTotals } from '@/data/repos/plan';
import { listWishlist } from '@/data/repos/wishlist';
import { contractIdFromAlerts } from './useContracts';
import { t } from '@/i18n';
import { labelIdOf } from '@/i18n/keyIds';
import { bufferPct, contractEndingShort, fixedMonthlyPosts, incomeOnPayday, parkedAmount, perPeriod, setAsideMonthly } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import type { IconName } from '@/components/icons.gen';
import { mapCandidate } from './useConfirmQueue';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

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
  demo: boolean;
  payday: number;
  incomeCents: number;
  // Active income sources, confirmed or not — part of the "is anything in the plan yet" test below.
  incomeSourceCount: number;
  counts: { fixed: number; income: number; senders: number };
  commitments: { amountCents: number; confirmed?: boolean; cadence?: 'monthly' | 'quarterly' | 'yearly' }[];
  candidates: CandidateRaw[];
  provisionsCents: number;
  goals: { targetCents: number; manualBalanceCents: number; isBuffer: boolean }[];
  wishlist: { amountCents: number; status: string }[];
  liabilitiesCents: number;
  budgetsTotalCents: number;
  contracts: { id: number; label: string; kind: string; endDate: string | null }[];
  alerts: { kind: string; payloadJson: string }[];
}

// PlanHub's and PlanBudgets' own "€ 1.120 per periode" (i18n id eur-1-120-per-periode) is the demo's own
// literal prototype text that doesn't reconcile with summing the demo budgets' limitCents (€ 1.020) — see
// src/data/analytics.ts's header comment for the same pattern on the Insights headline. A real cycle sums
// its own budgets' limitCents instead (task-5-fix2.md ruling W4); Phase 8 gives "Budgetten" a real,
// non-literal total for the demo too once the real proposal/budget total is defined.

// Which contract to name in the hub row — same "alerts names it" signal as useContracts.ts's own chip
// (reused from there so the two screens never disagree about which contract is "the interesting one").
// Looked up by real contract id (not array position — task-5-fix1.md ruling R4's "id-vs-index" fix).
// Composer arguments are Dutch-source (ruling R3): contractEndingShort itself calls tr().
function contractEndingRow(contracts: PlanHubInput['contracts'], alerts: PlanHubInput['alerts'], lang: Lang): string {
  const contractId = contractIdFromAlerts(alerts);
  const contract = contractId != null ? contracts.find((c) => c.id === contractId) : contracts.find((c) => c.endDate);
  if (!contract?.endDate) return t('contracts', lang);
  return contractEndingShort(labelIdOf(contract.kind), formatDay(contract.endDate, 'en'), lang);
}

export function buildPlanHub(i: PlanHubInput): PlanHubModel {
  const buffer = i.goals.find((g) => g.isBuffer);
  const bufferPercent = buffer && buffer.targetCents > 0 ? Math.round((buffer.manualBalanceCents / buffer.targetCents) * 100) : 0;
  // Outside demo: confirmed costs only, each as a month's share (a yearly premium / 12), like the contracts suggestions.
  const perMonth = { monthly: 1, quarterly: 3, yearly: 12 } as const;
  const counted = i.demo ? i.commitments : i.commitments.filter((c) => c.confirmed !== false);
  const fixedTotalCents = counted.reduce((a, c) => a + (i.demo ? c.amountCents : Math.round(c.amountCents / perMonth[c.cadence ?? 'monthly'])), 0);
  const wishlistParkedCents = i.wishlist.filter((w) => w.status === 'parked').reduce((a, w) => a + w.amountCents, 0);

  const rows: PlanHubModel['rows'] = [
    { key: 'income', label: t('income', i.lang), icon: 'cash', colorKey: CATEGORY_KEY.income, value: incomeOnPayday(formatCents(i.incomeCents, { lang: i.lang, whole: true }), i.payday, i.lang), route: '/plan/income' },
    { key: 'fixed', label: t('fixed-costs', i.lang), icon: 'bank', colorKey: CATEGORY_KEY.housing, value: fixedMonthlyPosts(formatCents(fixedTotalCents, { lang: i.lang, whole: true }), counted.length, i.lang), route: '/plan/fixed' },
    { key: 'provisions', label: t('provisions-calendar', i.lang), icon: 'plan', colorKey: 'potjes', value: setAsideMonthly(formatCents(i.provisionsCents, { lang: i.lang, whole: true }), i.lang), route: '/plan/provisions' },
    { key: 'goals', label: t('savings-goals', i.lang), icon: 'star', colorKey: CATEGORY_KEY.savings, value: bufferPct(bufferPercent, i.lang), route: '/plan/goals' },
    { key: 'budgets', label: t('budgets', i.lang), icon: 'scale', colorKey: 'brand', value: i.demo ? t('eur-1-120-per-period', i.lang) : perPeriod(formatCents(i.budgetsTotalCents, { lang: i.lang, whole: true }), i.lang), route: '/plan/budgets' },
    { key: 'wishlist', label: t('wishlist', i.lang), icon: 'bookmark', colorKey: CATEGORY_KEY.delivery, value: parkedAmount(formatCents(wishlistParkedCents, { lang: i.lang, whole: true }), i.lang), route: '/plan/wishlist' },
    { key: 'liabilities', label: t('outstanding', i.lang), icon: 'tx', colorKey: CATEGORY_KEY.outstanding, value: formatCents(i.liabilitiesCents, { lang: i.lang, whole: true }), route: '/plan/outstanding' },
    { key: 'contracts', label: t('contracts', i.lang), icon: 'file', colorKey: 'contracten', value: contractEndingRow(i.contracts, i.alerts, i.lang), route: '/plan/contracts' },
  ];

  return {
    counts: i.counts,
    preview: i.candidates.slice(0, 3).map((c) => mapCandidate(c, i.now, i.lang)),
    rows,
    // Screen/Plan-Empty comes from the data too, not only from the demo's ?state=empty: a real database
    // with nothing typed in, imported or detected yet has nothing for any of the five rows to show.
    empty: i.state === 'empty' || (
      i.incomeSourceCount === 0 && i.commitments.length === 0 && i.candidates.length === 0 && i.provisionsCents === 0 &&
      i.goals.length === 0 && i.budgetsTotalCents === 0 && i.counts.fixed + i.counts.income + i.counts.senders === 0
    ),
  };
}

export function usePlan() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.plan, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<PlanHubModel> => {
      const db = getDb();
      const settings = await getSettings(db, ['payday', 'householdType']);
      const { cycle, payday: pd } = await currentCycle(db, now, { demo, payday: (settings.get('payday') as number | undefined) ?? null });
      const payday = pd ?? 1;
      const [totals, counts, candidates, alerts, commitments, incomeSources, wishlist, contracts, budgets] = await Promise.all([
        planTotals(db),
        getHubCounts(db, demo),
        listCandidates(db, demo),
        // Performance A: the contract alerts only (it read every alert there is).
        listAlertsOfKinds(db, ['contract_ending']),
        listCommitments(db),
        listIncomeSources(db),
        listWishlist(db),
        listContracts(db),
        listBudgetsWithSpend(db, cycle.start, cycle.end, (settings.get('householdType') as string | undefined) ?? null),
      ]);
      const primaryIncomeCents = incomeSources.find((s) => s.isPrimary)?.amountCents ?? 0;
      return buildPlanHub({
        state,
        now,
        lang,
        demo,
        payday,
        incomeCents: primaryIncomeCents,
        incomeSourceCount: incomeSources.length,
        counts,
        commitments: commitments.filter((c) => c.active),
        candidates,
        provisionsCents: totals.provisionsMonthlyCents,
        goals: totals.buffer ? [{ targetCents: totals.buffer.targetCents, manualBalanceCents: totals.buffer.savedCents, isBuffer: true }] : [],
        wishlist,
        liabilitiesCents: totals.liabilitiesOutstandingCents,
        budgetsTotalCents: budgets.reduce((a, b) => a + b.limitCents, 0),
        contracts,
        alerts,
      });
    },
  });
}
