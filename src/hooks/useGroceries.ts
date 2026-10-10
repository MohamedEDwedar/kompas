import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { analyticsFor, getBasket, getGroceries } from '@/data/repos/analytics';
import { currentCycle } from '@/data/repos/engineInputs';
import { listBudgetsWithSpend, type BudgetWithSpend } from '@/data/repos/budgets';
import { demoAnalytics } from '@/data/demo/analytics';
import { t, tr, trStored } from '@/i18n';
import { cycleRange } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { slugify } from '@/lib/slug';
import { paceStatus, type PaceStatus } from '@/engine/budget';
import type { Cycle } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { analyticsInput } from './analyticsInput';
import { FORMATTED } from '@/lib/queryMeta';

export interface GroceriesRow {
  slug: string;
  name: string;
  cents: number;
  pct: number;
  delta: string;
  trend: 'up' | 'down' | 'flat';
  discretionary: boolean;
}

export interface GroceriesModel {
  title: string;
  rangeLabel: string;
  spentCents: number;
  limitCents: number;
  status: PaceStatus;
  rows: GroceriesRow[];
  withoutReceipt: { cents: number; pct: number };
  coveragePct: number;
  basket: typeof demoAnalytics.basket;
  /** Deferred item 6: how many staples the basket prices (the demo's 30). */
  basketStaples?: number;
}

export interface GroceriesInput {
  now: Date;
  lang: Lang;
  cycle: Cycle;
  budgets: BudgetWithSpend[];
  analytics: typeof demoAnalytics;
}

export function buildGroceries(i: GroceriesInput): GroceriesModel {
  const b = i.budgets.find((x) => x.key === CATEGORY_KEY.groceries);
  const spentCents = b?.spentCents ?? 0;
  const limitCents = b?.limitCents ?? 0;
  const hasReceiptData = i.analytics.subcats.length > 0;
  return {
    title: b ? trStored(b.label, i.lang) : t('groceries', i.lang),
    rangeLabel: cycleRange(formatDay(i.cycle.start, 'en'), formatDay(i.cycle.end, 'en'), i.lang),
    spentCents,
    limitCents,
    status: paceStatus(spentCents, limitCents, i.cycle),
    // The goods subcategory reads the "Household@2" id (Arabic منزلي); trStored would take the first "Huishouden" id, the idea Household (الأسرة).
    // slug is derived from the Dutch source name (never the translated one), so it stays stable across
    // languages — see src/lib/slug.ts's header comment on the Phase-4 stub this routes against.
    rows: i.analytics.subcats.map((s) => ({ ...s, slug: slugify(s.name), name: s.name === 'Huishouden' ? t('household-2-2', i.lang) : trStored(s.name, i.lang), delta: tr(s.delta, i.lang) })),
    // No receipt data at all (a real install before Phase 4's receipt analytics, EMPTY_ANALYTICS): nothing
    // is covered by a receipt, so coverage is 0 % and all of the period's spend is "zonder bon" — never
    // 100 % coverage of nothing.
    withoutReceipt: hasReceiptData ? i.analytics.withoutReceipt : { cents: spentCents, pct: spentCents > 0 ? 100 : 0 },
    coveragePct: hasReceiptData ? 100 - i.analytics.withoutReceipt.pct : 0,
    basket: i.analytics.basket,
  };
}

export function useGroceries() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const client = useQueryClient();
  return useQuery({
    queryKey: [qk.groceries, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<GroceriesModel> => {
      const db = getDb();
      const { cycle, payday: stored, salaryDates } = await currentCycle(db, now, { demo });
      const input = demo ? undefined : await analyticsInput(client, db, cycle, { demo, state, payday: stored, salaryDates });
      const [{ subcats, withoutReceipt }, budgets, basket] = await Promise.all([getGroceries(db, cycle, demo, input), listBudgetsWithSpend(db, cycle.start, cycle.end), getBasket(db, now, demo)]);
      return { ...buildGroceries({ now, lang, cycle, budgets, analytics: { ...analyticsFor(demo), subcats, withoutReceipt, basket: basket.rows } }), basketStaples: basket.staples };
    },
  });
}
