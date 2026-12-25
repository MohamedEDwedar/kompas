import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useQuery } from '@tanstack/react-query';
import { currentCycle } from '@/data/repos/engineInputs';
import { getDb } from '@/data/db';
import { getSettings } from '@/data/repos/today';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { listCommitments } from '@/data/repos/commitments';
import { listIncomeSources } from '@/data/repos/income';
import { planTotals } from '@/data/repos/plan';
import { listWishlist } from '@/data/repos/wishlist';
import { t } from '@/i18n';
import { bufferPct, fixedMonthlyPosts, owesYouAmount, incomeOnPayday, inWishes, perPeriod } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import type { IconName } from '@/components/icons.gen';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

// The hub's rows in the frame's order (Clarity C6). The empty hub shows only EMPTY_HUB_KEYS, in that order (Plan.tsx).
export type PlanRowKey = 'left' | 'due' | 'income' | 'fixed' | 'liabilities' | 'budgets' | 'savings' | 'shared' | 'wishlist';
export const EMPTY_HUB_KEYS: PlanRowKey[] = ['income', 'fixed', 'savings', 'budgets'];

/** `left` and `due` have no value here: Plan.tsx takes them from Today and from the Due page (useToday, useDue), so they cannot differ. `route` null: the row opens a sheet. */
export interface PlanHubModel {
  rows: { key: PlanRowKey; label: string; icon: IconName; colorKey: string; value: string; route: string | null }[];
  empty: boolean;
}

export interface PlanHubInput {
  state: string | null;
  now: Date;
  lang: Lang;
  demo: boolean;
  payday: number;
  incomeCents: number;
  // Active income sources — part of the "is anything in the plan yet" test below.
  incomeSourceCount: number;
  commitments: { amountCents: number; confirmed?: boolean; cadence?: 'monthly' | 'quarterly' | 'yearly'; reserveCents?: number | null }[];
  goals: { targetCents: number; manualBalanceCents: number; isBuffer: boolean }[];
  wishlist: { amountCents: number; status: string }[];
  liabilitiesCents: number;
  budgetsTotalCents: number;
}

// PlanHub's and PlanBudgets' own "€ 1.120 per periode" (i18n id eur-1-120-per-periode) is the demo's own
// literal prototype text that doesn't reconcile with summing the demo budgets' limitCents (€ 1.020) — see
// src/data/analytics.ts's header comment for the same pattern on the Insights headline. A real cycle sums
// its own budgets' limitCents instead (task-5-fix2.md ruling W4); Phase 8 gives "Budgetten" a real,
// non-literal total for the demo too once the real proposal/budget total is defined.

export function buildPlanHub(i: PlanHubInput): PlanHubModel {
  const buffer = i.goals.find((g) => g.isBuffer);
  const bufferPercent = buffer && buffer.targetCents > 0 ? Math.round((buffer.manualBalanceCents / buffer.targetCents) * 100) : 0;
  // Outside demo: confirmed costs only (all of them since auto-record; the guard stays), a quarterly or yearly one as what it sets aside a month (the owner's own amount, else its share: engine/budget.ts reserveOf).
  const monthsPer = { monthly: 1, quarterly: 3, yearly: 12 } as const;
  const perMonthOf = ({ amountCents, cadence = 'monthly', reserveCents }: PlanHubInput['commitments'][number]) => (cadence !== 'monthly' ? reserveCents : null) ?? Math.round(amountCents / monthsPer[cadence]);
  // The demo's yearly costs are not in its 1.830: their 165 is on Fixed costs' own yearly list.
  const counted = i.demo ? i.commitments.filter((c) => c.cadence !== 'yearly') : i.commitments.filter((c) => c.confirmed !== false);
  const fixedTotalCents = counted.reduce((a, c) => a + (i.demo ? c.amountCents : perMonthOf(c)), 0);
  const wishlistParkedCents = i.wishlist.filter((w) => w.status === 'parked').reduce((a, w) => a + w.amountCents, 0);

  const rows: PlanHubModel['rows'] = [
    { key: 'left', label: t('left-to-spend', i.lang), icon: 'sun', colorKey: 'brand', value: '', route: null },
    { key: 'due', label: t('due', i.lang), icon: 'calendar', colorKey: 'potjes', value: '', route: '/plan/due' },
    { key: 'income', label: t('income', i.lang), icon: 'cash', colorKey: CATEGORY_KEY.income, value: incomeOnPayday(formatCents(i.incomeCents, { lang: i.lang, whole: true }), i.payday, i.lang), route: '/plan/income' },
    { key: 'fixed', label: t('fixed-costs', i.lang), icon: 'bank', colorKey: CATEGORY_KEY.housing, value: fixedMonthlyPosts(formatCents(fixedTotalCents, { lang: i.lang, whole: true }), counted.length, i.lang), route: '/plan/fixed' },
    { key: 'liabilities', label: t('outstanding', i.lang), icon: 'tx', colorKey: CATEGORY_KEY.outstanding, value: formatCents(i.liabilitiesCents, { lang: i.lang, whole: true }), route: '/plan/outstanding' },
    { key: 'budgets', label: t('budgets', i.lang), icon: 'scale', colorKey: 'brand', value: i.demo ? t('eur-1-120-per-period', i.lang) : perPeriod(formatCents(i.budgetsTotalCents, { lang: i.lang, whole: true }), i.lang), route: '/plan/budgets' },
    { key: 'savings', label: t('savings', i.lang), icon: 'star', colorKey: CATEGORY_KEY.savings, value: bufferPct(bufferPercent, i.lang), route: '/plan/savings' },
    { key: 'shared', label: t('shared', i.lang), icon: 'users', colorKey: 'vers', value: i.demo ? owesYouAmount('Sara', formatCents(8640, { lang: i.lang }), i.lang) : '', route: '/plan/shared' },
    { key: 'wishlist', label: t('wishes', i.lang), icon: 'bookmark', colorKey: CATEGORY_KEY.delivery, value: inWishes(formatCents(wishlistParkedCents, { lang: i.lang, whole: true }), i.lang), route: '/plan/wishlist' },
  ];

  return {
    rows,
    // Screen/Plan-Empty comes from the data too, not only from the demo's ?state=empty: a real database
    // with nothing typed in, imported or detected yet has nothing for any of the four rows to show.
    empty: i.state === 'empty' || (
      i.incomeSourceCount === 0 && i.commitments.length === 0 &&
      i.goals.length === 0 && i.budgetsTotalCents === 0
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
      const [totals, commitments, incomeSources, wishlist, budgets] = await Promise.all([
        planTotals(db),
        listCommitments(db),
        listIncomeSources(db),
        listWishlist(db),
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
        commitments: commitments.filter((c) => c.active),
        goals: totals.buffer ? [{ targetCents: totals.buffer.targetCents, manualBalanceCents: totals.buffer.savedCents, isBuffer: true }] : [],
        wishlist,
        liabilitiesCents: totals.liabilitiesOutstandingCents,
        budgetsTotalCents: budgets.reduce((a, b) => a + b.limitCents, 0),
      });
    },
  });
}
