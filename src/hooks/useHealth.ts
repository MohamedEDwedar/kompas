import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getHealthSeries } from '@/data/repos/analytics';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr } from '@/i18n';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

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
  // `value` needs tr() too, not just label/meaning: Buffer's "0,4 mnd" has its own dictionary entry
  // ("0,4 mo" in English, design/reference/en/insights-health.png) — the other three cards' "N %"
  // values have no Dutch word in them, so tr() is a no-op there.
  return i.cards.map((c) => ({ ...c, value: tr(c.value, i.lang), label: tr(c.label, i.lang), meaning: tr(c.meaning, i.lang) }));
}

export function useHealth() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['health', demo, state, lang],
    queryFn: async (): Promise<HealthCardModel[]> => {
      const cards = await getHealthSeries(getDb(), demo);
      return buildHealth({ now, lang, cards });
    },
  });
}
