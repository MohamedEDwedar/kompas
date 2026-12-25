import { useQuery } from '@tanstack/react-query';
import { currentCycle } from '@/data/repos/engineInputs';
import { getDb } from '@/data/db';
import { getHealthSeries, healthCardsOf, healthEmptyReason } from '@/data/repos/analytics';
import type { HealthRow } from '@/engine/health';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr, trStored } from '@/i18n';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export interface HealthCardModel {
  value: string;
  label: string;
  meaning: string;
  tone: 'up' | 'down' | 'flat'; // drives the card's colour
  glyph: 'up' | 'down' | 'flat'; // drives the printed arrow character (↑/↓/→) — can disagree with tone
  series: number[];
  colorKey: string;
}

export interface HealthInput {
  now: Date;
  lang: Lang;
  cards: typeof demoAnalytics.health;
}

export function buildHealth(i: HealthInput): HealthCardModel[] {
  // `value` needs translating too, not just label/meaning: Buffer's "0,4 mo" has its own dictionary entry
  // ("0,4 mnd" in Dutch) — the other three cards' "N %" values have no word in them, so it is a no-op there. A value is
  // app-made English source text in the source notation, so it goes through tr(), not trStored() (data, shown as written).
  return i.cards.map((c) => ({ ...c, value: tr(c.value, i.lang), label: trStored(c.label, i.lang), meaning: trStored(c.meaning, i.lang) }));
}

// Phase 8 (§11.8): outside demo the cards come from the stored rows plus the open cycle (getHealthSeries): the latest value,
// up to twelve cycles of series and the trend. The printed arrow follows the number; the colour says whether that is good.
export function buildHealthCards(rows: HealthRow[], lang: Lang): HealthCardModel[] {
  return buildHealth({ now: new Date(0), lang, cards: healthCardsOf(rows) });
}

/** Cards, or why there are none: no payday, or a payday and no booking yet (demo: the `nopayday` / `empty` states). */
export interface HealthModel { cards: HealthCardModel[]; empty: 'payday' | 'data' | null }

export function useHealth() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.health, demo, state, lang, amsterdamDay(now)], meta: FORMATTED,
    queryFn: async (): Promise<HealthModel> => {
      if (demo && (state === 'nopayday' || state === 'empty')) return { cards: [], empty: state === 'empty' ? 'data' : 'payday' };
      const { cycle } = await currentCycle(getDb(), now, { demo });
      const cards = await getHealthSeries(getDb(), demo, cycle);
      return { cards: buildHealth({ now, lang, cards }), empty: demo ? null : healthEmptyReason(cards, cycle) };
    },
  });
}
