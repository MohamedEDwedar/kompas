import type { TranslationState } from '@/hooks/useTranslationSettings';

// Settings → Assistant → Translation in the demo: the prototype's frames by `?state=` (kompas-ui-spec.md §5.56). Nothing of it is
// stored, and nothing is asked of anybody.
export const DEMO_NAMES = ['Noor de Wit', 'نور دي ويت', 'Adam de Wit', 'آدم دي ويت'];
const WITH_KEY: TranslationState = { on: true, mode: 'mine', masked: '•••• 4f2a', key: 'works', used: 12_400, usedUp: false, names: DEMO_NAMES, household: true, modelRefused: null };

export function demoTranslation(state: string | null): TranslationState {
  switch (state) {
    case 'setup': return { ...WITH_KEY, on: false, masked: null, key: 'new', used: 0, names: [], household: false };
    case 'refused': return { ...WITH_KEY, on: false, key: 'refused' };
    case 'limit': return { ...WITH_KEY, used: 450_000, usedUp: true };
    case 'names': return { ...WITH_KEY, on: false, names: null };
    default: return WITH_KEY;
  }
}
