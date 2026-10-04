import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getMovers, type MoverRow } from '@/data/repos/analytics';
import { getSetting } from '@/data/repos/settings';
import { trStored } from '@/i18n';
import { itemName } from '@/i18n/itemName';
import { rangeVsPrevious } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { cycleFor, type Cycle } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { analyticsInput } from './analyticsInput';
import { FORMATTED } from '@/lib/queryMeta';

export interface MoverRowModel {
  name: string;
  category: string;
  deltaCents: number;
  colorKey: string;
}

export interface MoversModel {
  rangeLabel: string;
  up: MoverRowModel[];
  down: MoverRowModel[];
}

export interface MoversInput {
  now: Date;
  lang: Lang;
  cycle: Cycle;
  up: MoverRow[];
  down: MoverRow[];
}

// A product line (its nameEn is null or a string, never undefined) shows its name as a receipt item does; a subcategory
// keeps the word list.
function mapRow(r: MoverRow, lang: Lang): MoverRowModel {
  const name = r.nameEn === undefined ? trStored(r.name, lang) : itemName({ name: r.name, canonicalName: r.name, nameEn: r.nameEn, nameAr: r.nameAr ?? null }, lang).main;
  return { name, category: trStored(r.category, lang), deltaCents: r.deltaCents, colorKey: r.colorKey };
}

export function buildMovers(i: MoversInput): MoversModel {
  return {
    rangeLabel: rangeVsPrevious(formatDay(i.cycle.start, 'en'), formatDay(i.cycle.end, 'en'), i.lang),
    up: i.up.map((r) => mapRow(r, i.lang)),
    down: i.down.map((r) => mapRow(r, i.lang)),
  };
}

export function useMovers() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const client = useQueryClient();
  return useQuery({
    queryKey: [qk.movers, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<MoversModel> => {
      const db = getDb();
      const stored = await getSetting<number>(db, 'payday');
      const cycle = cycleFor(stored ?? 1, now);
      const input = demo ? undefined : await analyticsInput(client, db, cycle, { demo, state, payday: stored });
      const { up, down } = await getMovers(db, cycle, demo, input);
      return buildMovers({ now, lang, cycle, up, down });
    },
  });
}
