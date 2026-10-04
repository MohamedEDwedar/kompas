import type { Db } from '@/data/db';
import { engineFor } from '@/integrations/ai/route';
import { band, buildBatch, classify, classifierLimits, type YesNoQuestion } from '@/integrations/classifier';
import { log } from '@/lib/log';
import { nameNorm } from '@/normalise/item';
import type { Quote } from '@/engine/priceTypes';
import { EQUIVALENCE_VERSION, MAX_EQUIVALENCE_PAIRS, PRODUCT_EQUIVALENCE_TASK, equivalenceQuestion } from './shoppingQuestions';

// Is what a shop sells the product on the list? Exact name and size need no question; the rest go to the classifier
// (names and sizes only), banded: act -> use, ask -> alternative, else drop. Without a classifier only the exact match counts.

export interface Wanted { name: string; unit: 'kg' | 'l' | 'pc' | null; sizeNorm: number | null }
export type Judged = { quote: Quote; verdict: 'use' | 'alternative' | 'drop'; yes: number | null };

const norm = (s: string) => nameNorm(s) || s.trim().toLowerCase();
const exact = (w: Wanted, q: Quote) => norm(w.name) === norm(q.title) && w.unit === q.unit && w.sizeNorm === q.sizeNorm;
const ruled = (quote: Quote, w: Wanted): Judged => ({ quote, verdict: exact(w, quote) ? 'use' : 'drop', yes: null });

export async function judgeEquivalence(db: Db, wanted: Map<number, Wanted>, found: Map<number, Quote[]>, deps: { fetch?: typeof fetch } = {}): Promise<Map<number, Judged[]>> {
  const out = new Map<number, Judged[]>();
  const asked: { w: Wanted; quote: Quote; slot: Judged[]; at: number }[] = [];
  for (const [id, quotes] of found) {
    const w = wanted.get(id);
    if (!w) continue;
    const list: Judged[] = quotes.map((q) => ruled(q, w));
    out.set(id, list);
    quotes.forEach((q, at) => { if (!exact(w, q)) asked.push({ w, quote: q, slot: list, at }); });
  }
  const pairs = asked.slice(0, MAX_EQUIVALENCE_PAIRS); // the surplus keeps its rule verdict
  if (!pairs.length || (await engineFor(db, PRODUCT_EQUIVALENCE_TASK)) !== 'classifier') return out;

  const side = (name: string, unit: string | null, size: number | null) => ({ name, unit, size });
  const batches = buildBatch(
    pairs.map((p) => ({ state: { wanted: side(p.w.name, p.w.unit, p.w.sizeNorm), found: { title: p.quote.title, unit: p.quote.unit, size: p.quote.sizeNorm } }, questions: (path: string) => ({ [path]: equivalenceQuestion(path) }) })),
    (_, i) => `e${i}`,
    classifierLimits().maxStateTokens,
  );
  for (const b of batches) {
    try {
      const answers = await classify(db, { task: PRODUCT_EQUIVALENCE_TASK, promptVersion: EQUIVALENCE_VERSION, state: b.state, questions: b.questions as Record<string, YesNoQuestion> }, { fetch: deps.fetch });
      for (const [path, a] of Object.entries(answers)) {
        const p = pairs[Number(path.slice(1))];
        const level = band(PRODUCT_EQUIVALENCE_TASK, a.yes);
        p.slot[p.at] = { quote: p.quote, verdict: level === 'act' ? 'use' : level === 'ask' ? 'alternative' : 'drop', yes: a.yes };
      }
    } catch (e) {
      log.warn('shopping: classifier productEquivalence failed, using the rule', String(e).slice(0, 120)); // that batch keeps its rule verdicts
    }
  }
  return out;
}
