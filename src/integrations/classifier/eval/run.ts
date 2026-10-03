import type { Db } from '@/data/db';
import { band, bandsFor, type Band } from '../bands';
import type { BandThresholds } from '../config';
import { buildBatch, type Batch } from '../batch';
import { classify, type ClassifyOptions } from '../index';
import { activeProvider, providerById } from '../registry';
import type { Answer, Question } from '../types';

// Jev everywhere (spec §4): runs one area's question over a small labelled set against recorded answers (committed
// fixtures in tests/fixtures/jev/, in the recording provider's own response shape) or the live classifier (opt-in,
// needs a key), and reports the accuracy per confidence band, so each questions file's act / ask thresholds can be
// tuned on evidence.
//
// One question per case, at the case id as its path: a Choice is right when it names the expected option; a yes/no
// question predicts yes from the ask band up and is right when that matches the expected true / false. The band of a
// Choice or Score is its `confidence`; the band of a yes/no answer is its `yes` value (Kompas acts on a high yes).

export interface EvalCase {
  id: string;
  state: unknown;
  /** The right option (Choice), level (Score) or yes / no. */
  expected: string | number | boolean;
  /** Choice options for this case, when they differ per case (fixed costs, known products). */
  options?: string[];
}
export interface EvalSet { name: string; task?: string; cases: EvalCase[] }

/**
 * A recorded reply in the recording provider's response shape (default the active one), decoded by that provider's
 * adapter the way a live reply is; `model` is reported.
 */
export interface RecordedResponse { provider?: string; model?: string; answers: Record<string, unknown> }
/** A live asker: one classifier call per request (liveAsk wraps classify). */
export type Ask = (req: Batch) => Promise<Record<string, Answer>>;

export type { Band };
export interface BandResult { n: number; correct: number; accuracy: number | null }
export interface EvalReport {
  set: string;
  model: string | null;
  perBand: Record<Band, BandResult>;
  cases: { id: string; band: Band; predicted: string | number | boolean; expected: EvalCase['expected']; correct: boolean; confidence: number }[];
}

export interface EvalOptions {
  /** The bands to judge by; default the set's task bands (config/classifier.json). */
  bands?: BandThresholds;
  maxTokens?: number;
}

export async function runEval(set: EvalSet, questionFor: (c: EvalCase, path: string) => Question, answers: RecordedResponse | Ask, opts: EvalOptions = {}): Promise<EvalReport> {
  const bands = opts.bands ?? bandsFor(set.task ?? '');
  const byId = new Map(set.cases.map((c) => [c.id, c]));
  const reqs = buildBatch(set.cases.map((c) => ({ state: c.state, questions: (path: string) => ({ [path]: questionFor(c, path) }) })), (_, i) => set.cases[i].id, opts.maxTokens ?? activeProvider().maxStateTokens);
  let model: string | null = null;
  const got: Record<string, Answer> = {};
  if (typeof answers === 'function') {
    for (const r of reqs) Object.assign(got, await answers(r));
  } else {
    const provider = answers.provider ? providerById(answers.provider) : activeProvider();
    // Decoded per request, so every case needs its answer, of its question's kind, as in a live reply.
    for (const r of reqs) Object.assign(got, provider.decode(r.questions, { model: answers.model, answers: answers.answers }).answers);
    model = answers.model ?? null;
  }

  const report: EvalReport = { set: set.name, model, perBand: { act: { n: 0, correct: 0, accuracy: null }, ask: { n: 0, correct: 0, accuracy: null }, ignore: { n: 0, correct: 0, accuracy: null } }, cases: [] };
  for (const r of reqs) {
    for (const [id, q] of Object.entries(r.questions)) {
      const c = byId.get(id)!;
      const a = got[id];
      if (!a || a.kind !== q.kind) throw new Error(`runEval: answer ${id} ${a ? `is a ${a.kind}, not a ${q.kind}` : 'is missing'}`);
      let predicted: string | number | boolean;
      let confidence: number;
      if (a.kind === 'yesno') {
        confidence = a.yes;
        predicted = band(set.task ?? '', a.yes, bands) !== 'ignore';
      } else {
        confidence = a.confidence;
        predicted = a.kind === 'choice' ? a.choice : a.level;
      }
      const b = band(set.task ?? '', confidence, bands);
      const correct = predicted === c.expected;
      report.cases.push({ id, band: b, predicted, expected: c.expected, correct, confidence });
      report.perBand[b].n++;
      if (correct) report.perBand[b].correct++;
    }
  }
  for (const b of Object.values(report.perBand)) b.accuracy = b.n ? b.correct / b.n : null;
  return report;
}

/**
 * The act band a report would have with its act threshold at `act` (the ask threshold unchanged): the cases whose
 * band value is at least `act`. For tuning: a yes/no's prediction depends on the ask threshold only, so this is exact.
 */
export function actAt(report: EvalReport, act: number): BandResult {
  const hit = report.cases.filter((c) => c.confidence >= act);
  const correct = hit.filter((c) => c.correct).length;
  return { n: hit.length, correct, accuracy: hit.length ? correct / hit.length : null };
}

/** A live run (opt-in, needs a key): each request logged in llm_calls under the set's area task. */
export const liveAsk = (db: Db, task: string, opts: ClassifyOptions = {}): Ask => (req) => classify(db, { task, promptVersion: 'eval', ...req }, opts);
