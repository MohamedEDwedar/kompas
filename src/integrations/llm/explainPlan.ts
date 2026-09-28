import type { Db } from '@/data/db';
import type { PlanProposal } from '@/engine/plan';
import { t, tr } from '@/i18n';
import { log } from '@/lib/log';
import { formatCents } from '@/lib/money';
import type { Lang } from '@/state/session';
import { complete } from './openaiCompatible';
import { EXPLAIN_PROMPT_VERSION, explainPrompt } from './prompts/explain';
import type { ChatMessage } from './types';
import { validateNumbers } from './validateNumbers';
import { passesToneGuard } from './toneGuard';

// Phase 8 Task 8: Plan → Voorstel's paragraph. The model words the generator's explanation; prose quoting an
// amount the input did not carry, or no model at all, gives the template instead (§27.7). M8 (Jev everywhere): so
// does prose the tone guard blocks (advice, guessed causes, judgement, or the wrong language).
type Explanation = PlanProposal['explanation'];
export type ExplainLlm = (messages: ChatMessage[]) => Promise<string>;
const euros = (c: number) => formatCents(Math.abs(c), { whole: true });

export function proposalTemplate(e: Explanation, lang: Lang): string {
  const cutTotal = e.cut.reduce((a, c) => a - c.deltaCents, 0);
  const parts = [
    e.gapCents > 0 ? tr(`Je medianen liggen ${euros(e.gapCents)} boven wat er na vaste lasten, potjes en sparen overblijft.`, lang) : t('je-medianen-passen-binnen-wat-er-na-vaste-lasten', lang),
    e.cut.length === 1 ? tr(`Dit voorstel verlaagt 1 categorie met ${euros(cutTotal)}.`, lang)
      : e.cut.length > 1 ? tr(`Dit voorstel verlaagt ${e.cut.length} categorieën met samen ${euros(cutTotal)}.`, lang)
      : e.gapCents <= 0 ? t('je-budgetten-volgen-dan-je-medianen', lang) : '',
    e.remainingGapCents > 0 ? tr(`Er blijft ${euros(e.remainingGapCents)} tekort; kijk ook naar je vaste lasten.`, lang) : '',
  ];
  return parts.filter(Boolean).join(' ');
}

export async function explainPlan(db: Db, e: Explanation, labels: Record<string, string>, lang: Lang, llm?: ExplainLlm, opts: { jevFetch?: typeof fetch } = {}): Promise<string> {
  const label = (k: string) => tr(labels[k] ?? k, lang);
  const input = {
    gap_cents: e.gapCents, gap: euros(e.gapCents),
    kept_at_median: e.keptAtMedian.map(label),
    cuts: e.cut.map((c) => ({ category: label(c.key), delta_cents: c.deltaCents, delta: `− ${euros(c.deltaCents)}` })),
    total_cut_cents: e.cut.reduce((a, c) => a - c.deltaCents, 0),
    remaining_gap_cents: e.remainingGapCents, buffer_on_track: e.bufferOnTrack,
  };
  const call = llm ?? (async (m: ChatMessage[]) => (await complete<string>(db, 'explain', m, { promptVersion: EXPLAIN_PROMPT_VERSION, maxTokens: 400 })).data);
  try {
    const prose = (await call([{ role: 'system', content: explainPrompt(lang) }, { role: 'user', content: JSON.stringify(input) }])).trim();
    if (prose && validateNumbers(prose, input)) {
      if (await passesToneGuard(db, prose, lang, opts)) return prose;
    } else log.warn('explain: prose quoted an amount the input did not carry');
  } catch (err) {
    log.info('explain: no model prose', String(err).slice(0, 80));
  }
  return proposalTemplate(e, lang);
}
