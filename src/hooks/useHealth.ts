import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getHealthSeries } from '@/data/repos/analytics';
import { listHealth } from '@/data/repos/health';
import { healthTrend, type HealthRow } from '@/engine/health';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr, trStored } from '@/i18n';
import { useClock } from '@/lib/clock';
import { sourceNumber } from '@/lib/format';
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

// Phase 8 (§11.8): outside demo the cards come from the stored rows — the latest value, up to twelve cycles of
// series and the trend. The printed arrow follows the number; the colour says whether that is good: a falling
// share of fixed or discretionary spend is.
const METRICS: { pick: (r: HealthRow) => number; scale: number; format: (v: number) => string; lowerIsBetter: boolean }[] = [
  { pick: (r) => r.savingsRateBps, scale: 100, format: (v) => `${Math.round(v)} %`, lowerIsBetter: false },
  { pick: (r) => r.bufferMonthsX100, scale: 100, format: (v) => `${sourceNumber(v, 1)} mo`, lowerIsBetter: false },
  { pick: (r) => r.fixedRatioBps, scale: 100, format: (v) => `${Math.round(v)} %`, lowerIsBetter: true },
  { pick: (r) => r.discretionaryRatioBps, scale: 100, format: (v) => `${Math.round(v)} %`, lowerIsBetter: true },
];
const flip = { up: 'down', down: 'up', flat: 'flat' } as const;

export function buildHealthCards(rows: (HealthRow & { cycleStart: string })[], lang: Lang): HealthCardModel[] {
  if (!rows.length) return [];
  // The labels, meanings and colours are the demo cards' own (prototype insights-health).
  return METRICS.map((m, i) => {
    const series = rows.map((r) => m.pick(r) / m.scale);
    const glyph = healthTrend(series);
    const d = demoAnalytics.health[i];
    return { value: tr(m.format(series[series.length - 1]), lang), label: trStored(d.label, lang), meaning: trStored(d.meaning, lang), tone: m.lowerIsBetter ? flip[glyph] : glyph, glyph, series, colorKey: d.colorKey };
  });
}

export function useHealth() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.health, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<HealthCardModel[]> => {
      if (!demo) return buildHealthCards(await listHealth(getDb(), 12), lang);
      const cards = await getHealthSeries(getDb(), demo);
      return buildHealth({ now, lang, cards });
    },
  });
}
