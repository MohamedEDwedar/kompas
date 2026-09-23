import { t } from '@/i18n';
import { useSession } from '@/state/session';

export interface ChatModel {
  // null in the `state=empty` case (prototype/parts/4c-extra-screens.html Screen/Chat-Empty): no
  // exchange has happened yet, only the intro paragraph + suggestions show.
  thread: { me: string; aiChip: string; aiText: string } | null;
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
      : {
          me: t('hoeveel-gaf-ik-uit-aan-snacks', lang),
          aiChip: t('opgezocht-bonnen-deze-periode', lang),
          aiText: t('eur-71-aan-snacks-en-drank-op-3-bonnen-deze-peri', lang),
        },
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
