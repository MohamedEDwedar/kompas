import type { Lang } from '@/state/session';
import type { ChatMessage } from '../types';

// Winkels (stores spec §2.5.3): one sentence on the store detail comparing this period with the store's own
// average, written by the owner's model in the app's language from the store's aggregates only (no descriptions,
// no receipt lines, no IBANs). The numbers are checked against the input (validateNumbers) before it is shown.
export const STORE_INSIGHT_VERSION = 'storeInsight@v1';
/** The line is one sentence of at most this many characters. */
export const STORE_INSIGHT_MAX_CHARS = 140;
const LANGUAGE: Record<Lang, string> = { nl: 'Dutch', en: 'English', ar: 'Arabic' };

export interface StoreInsightInput {
  store: string;
  cycle_start: string;
  cycle_end: string;
  this_period_cents: number;
  monthly_average_cents: number;
  difference_cents: number;
  item_kinds_this_period: { kind: string; cents: number }[];
}

export function storeInsightSystem(lang: Lang): string {
  return `Write one sentence in ${LANGUAGE[lang]} about the owner's spending at the store in the input: compare this period's spend with the store's own monthly average, and name the item kind with the most spend when the input lists any.
When the store is "(name withheld)", do not name it; say "this payee" instead, in that language.
Use only numbers present in the input, written as euros (12345 cents → € 123,45, or rounded to whole euros). No advice, no praise or blame, no exclamation marks. At most ${STORE_INSIGHT_MAX_CHARS} characters.`;
}

export function buildStoreInsightMessages(input: StoreInsightInput, lang: Lang): ChatMessage[] {
  return [{ role: 'system', content: storeInsightSystem(lang) }, { role: 'user', content: JSON.stringify(input) }];
}
