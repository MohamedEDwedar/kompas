import { buildBatch, type Batch } from '../batch';
import { activeProvider } from '../registry';
import type { Answer, ClassifierState } from '../types';
import type { EvalArea } from './areas';
import type { RecordedResponse } from './run';

// Recording an area, reusable from Node (tools/jev-eval.ts) and from inside the app (the key stays in the phone's secure
// storage: the app passes a `classify` that already holds it). The function never sees, logs or writes a key: it asks
// every case the way the area's call site asks and returns the answers in the provider's response shape.

/** One classifier call: the app's classifier with its stored key, or the eval's with KOMPAS_TYPESAFE_KEY. */
export type Classify = (req: Batch) => Promise<Record<string, Answer>>;

const PER_CASE_PARALLEL = 4;

/**
 * Asks every case of the area once: one request per case (state at the root) for a perCase area, one per case with the
 * state at its path for a `single` area, else batched as the call site batches. Returns one recorded response per
 * request, answers keyed by case id, the model unset (only the reply knows it).
 */
export async function recordArea(area: EvalArea, classify: Classify): Promise<RecordedResponse[]> {
  const cases = area.set.cases;
  const reqs = buildBatch(cases.map((c) => ({ state: c.state, questions: (path: string) => ({ [path]: area.question(c, path) }) })), (_, i) => cases[i].id, undefined, area.single ? { maxQuestions: 1 } : {});
  const asks: Batch[] = area.perCase ? reqs.flatMap((r) => Object.entries(r.questions).map(([id, q]) => ({ state: (r.state as Record<string, ClassifierState>)[id], questions: { [id]: q } }))) : reqs;
  const out: RecordedResponse[] = [];
  const provider = activeProvider();
  for (let i = 0; i < asks.length; i += area.perCase ? PER_CASE_PARALLEL : 1) {
    const part = asks.slice(i, i + (area.perCase ? PER_CASE_PARALLEL : 1));
    const got = await Promise.all(part.map((r) => classify(r)));
    got.forEach((answers, j) => {
      const ids = Object.keys(part[j].questions);
      out.push({ provider: provider.id, answers: provider.encode(Object.fromEntries(ids.map((id) => [id, answers[id]]))) });
    });
  }
  return out;
}
