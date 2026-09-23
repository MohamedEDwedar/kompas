import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getMovers } from '@/data/repos/analytics';
import { getSetting } from '@/data/repos/settings';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr } from '@/i18n';
import { cycleFor } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

export interface MoverRowModel {
  name: string;
  category: string;
  deltaCents: number;
  colorKey: string;
}

export interface MoversModel {
  up: MoverRowModel[];
  down: MoverRowModel[];
}

export interface MoversInput {
  now: Date;
  lang: Lang;
  up: typeof demoAnalytics.moversUp;
  down: typeof demoAnalytics.moversDown;
}

function mapRow(r: { name: string; category: string; deltaCents: number; colorKey: string }, lang: Lang): MoverRowModel {
  return { name: tr(r.name, lang), category: tr(r.category, lang), deltaCents: r.deltaCents, colorKey: r.colorKey };
}

export function buildMovers(i: MoversInput): MoversModel {
  return { up: i.up.map((r) => mapRow(r, i.lang)), down: i.down.map((r) => mapRow(r, i.lang)) };
}

export function useMovers() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['movers', demo, state, lang],
    queryFn: async (): Promise<MoversModel> => {
      const db = getDb();
      const payday = (await getSetting<number>(db, 'payday')) ?? 1;
      const cycle = cycleFor(payday, now);
      const { up, down } = await getMovers(db, cycle);
      return buildMovers({ now, lang, up, down });
    },
  });
}
