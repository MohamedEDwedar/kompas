import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getGroceriesTree } from '@/data/repos/analytics';
import { getSetting } from '@/data/repos/settings';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr } from '@/i18n';
import { cycleFor } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

export interface GroceriesRow {
  name: string;
  cents: number;
  pct: number;
  delta: string;
  trend: 'up' | 'down' | 'flat';
  discretionary: boolean;
}

export interface GroceriesModel {
  rows: GroceriesRow[];
  withoutReceipt: { cents: number; pct: number };
  coveragePct: number;
  basket: typeof demoAnalytics.basket;
}

export interface GroceriesInput {
  now: Date;
  lang: Lang;
  analytics: typeof demoAnalytics;
}

export function buildGroceries(i: GroceriesInput): GroceriesModel {
  return {
    rows: i.analytics.subcats.map((s) => ({ ...s, name: tr(s.name, i.lang) })),
    withoutReceipt: i.analytics.withoutReceipt,
    coveragePct: 100 - i.analytics.withoutReceipt.pct,
    basket: i.analytics.basket,
  };
}

export function useGroceries() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['groceries', demo, state, lang],
    queryFn: async (): Promise<GroceriesModel> => {
      const db = getDb();
      const payday = (await getSetting<number>(db, 'payday')) ?? 1;
      const cycle = cycleFor(payday, now);
      const subcats = await getGroceriesTree(db, cycle);
      return buildGroceries({ now, lang, analytics: { ...demoAnalytics, subcats } });
    },
  });
}
