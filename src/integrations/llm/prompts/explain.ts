import { formatCents } from '@/lib/money';
import type { Digits, Lang } from '@/state/session';

// Phase 8 (phone spec §11.7, build spec §27.7): the plan generator's explanation object → a few plain sentences.
// v2 (English first): the example amount is in the owner's own notation, as the input writes it (explainPlan.ts).
export const EXPLAIN_PROMPT_VERSION = 'explain@v3';
const LANGUAGE: Record<Lang, string> = { nl: 'Dutch', en: 'English', ar: 'Arabic' };

export function explainPrompt(lang: Lang, digits?: Digits): string {
  return `You explain a budget proposal that the owner's finance app computed. Write at most 4 sentences in ${LANGUAGE[lang]}.
Use only the numbers in the input, written as euros the way the input writes them (${formatCents(4600, { lang, digits, whole: true })}). Do not add causes, advice or judgement.
Say how far the medians overshoot what is left after fixed costs, provisions and savings, which categories the proposal lowers and by how much, and whether a shortfall remains.`;
}
