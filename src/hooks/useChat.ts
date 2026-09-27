import { t } from '@/i18n';
import { deltaVsLastPeriod } from '@/i18n/compose';
import { useSession } from '@/state/session';
import { demoAnalytics } from '@/data/demo/analytics';
import { formatCents } from '@/lib/money';

// kompas-ui-spec.md §4 ChatBubble (24 Sep 2026): an answer leads with a figure card — the amount, a meta
// line and a chart — then the text, where Kompas looked it up, and follow-up pills. A `stack` chart is
// the period's budget spend, which the screen supplies (the same Today model PeriodBar reads).
export interface ChatAnswer {
  figureCents: number;
  meta: string;
  chart: { kind: 'stack' } | { kind: 'mini'; rows: { label: string; cents: number; colorKey: string }[] };
  text: string;
  source: string;
  followups: { label: string; route?: string }[];
}

export interface ChatModel {
  // null in the `state=empty` case (prototype/parts/4c-extra-screens.html Screen/Chat-Empty): no
  // exchange has happened yet, only the intro paragraph + suggestions show.
  thread: { me: string; ai: ChatAnswer }[] | null;
  suggestions: string[];
}

// Chat has no backing store yet (Phase 6b), so this is fixture-derived demo copy — same convention as
// useReview (src/hooks/useReview.ts). Kept as a hook (not a constant) since it already reads session
// state and is the natural seam for a real implementation later.
export function useChat(): ChatModel {
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const demo = useSession((s) => s.demo);
  // Outside demo there is no conversation to show yet (no chat store until Phase 8), so a real database
  // is always Screen/Chat-Empty — the running thread above is demo copy only.
  const empty = state === 'empty' || !demo;

  return {
    thread: empty
      ? null
      : [
          {
            me: t('waar-ging-mijn-geld-heen-deze-periode', lang),
            ai: {
              figureCents: demoAnalytics.variableHeadlineCents,
              meta: `${t('variabel-deze-periode', lang)} · ${deltaVsLastPeriod(formatCents(demoAnalytics.variableHeadlineCents - demoAnalytics.variablePrevHeadlineCents, { sign: 'plus', whole: true }), lang)}`,
              chart: { kind: 'stack' },
              text: t('je-variabele-uitgaven-waren-eur-642-eur-120-meer', lang),
              source: t('opgezocht-periodeoverzicht', lang),
              followups: [{ label: t('stijgers-en-dalers', lang), route: '/insights/movers' }, { label: t('vergelijk-met-vorige-periode', lang) }],
            },
          },
          {
            me: t('hoeveel-gaf-ik-uit-aan-snacks', lang),
            ai: {
              figureCents: demoAnalytics.snacks.cents,
              meta: t('snacks-drank-3-bonnen-23-van-je-boodschappen', lang),
              chart: { kind: 'mini', rows: demoAnalytics.snacks.stores.map((r) => ({ ...r, colorKey: 'boodschappen' })) },
              text: t('eur-71-aan-snacks-en-drank-op-3-bonnen-deze-peri', lang),
              source: t('opgezocht-bonnen-deze-periode', lang),
              followups: [{ label: t('per-bon', lang) }, { label: t('bekijk-boodschappen', lang), route: '/insights/groceries' }],
            },
          },
        ],
    // prototype/parts/1-head.html Screen/Chat has 3 suggestions (the running thread already answered
    // the 4th, "Hoeveel gaf ik uit aan snacks?"); Screen/Chat-Empty has all 4 (nothing asked yet).
    suggestions: empty
      ? [
          t('waar-ging-mijn-geld-heen-deze-periode', lang),
          t('wat-als-ik-de-sportschool-opzeg', lang),
          t('hoeveel-gaf-ik-uit-aan-snacks', lang),
          t('waar-gaf-ik-in-boodschappen-het-meest-aan-uit-en', lang),
        ]
      : [
          t('waar-ging-mijn-geld-heen-deze-periode', lang),
          t('wat-als-ik-de-sportschool-opzeg', lang),
          t('waar-gaf-ik-in-boodschappen-het-meest-aan-uit', lang),
        ],
  };
}
