import cfg from '../../../../config/typesafe.json';
import type { Db } from '@/data/db';
import { buildBatch, STATE_TOKEN_LIMIT } from '../batch';
import { systemOne, type Answer, type Question, type SystemOneRequest } from '../client';

// Jev everywhere (spec §4): runs one area's question over a small labelled set against recorded answers (committed
// fixtures in tests/fixtures/jev/, the documented response shape) or a live Jev (opt-in, needs a key), and reports
// the accuracy per confidence band, so each questions file's act / ask thresholds can be tuned on evidence.
//
// One question per case, at the case id as its path: a Choice is right when it names the expected option; a Noul
// predicts yes from the check band up and is right when that matches the expected true / false. The band of a
// Choice or Score is its `confidence`; the band of a Noul is its own value (Kompas acts on a high "yes").

export interface EvalCase {
  id: string;
  state: unknown;
  /** The right option (Choice), level (Score) or yes / no (Noul). */
  expected: string | number | boolean;
  /** Choice options for this case, when they differ per case (fixed costs, known products). */
  options?: string[];
}
export interface EvalSet { name: string; task?: string; cases: EvalCase[] }

/** The documented response shape; only `answers` is read (and `model`, for the report). */
export interface RecordedResponse { model?: string; answers: Record<string, unknown> }
/** A live asker: one System One call per request (liveAsk wraps the client). */
export type Ask = (req: SystemOneRequest) => Promise<Record<string, Answer>>;

export type Band = 'act' | 'ask' | 'ignore';
export interface BandResult { n: number; correct: number; accuracy: number | null }
export interface EvalReport {
  set: string;
  model: string | null;
  perBand: Record<Band, BandResult>;
  cases: { id: string; band: Band; predicted: string | number | boolean; expected: EvalCase['expected']; correct: boolean; confidence: number }[];
}

export interface EvalOptions {
  /** The bands to judge by; default config/typesafe.json (act 0.80, check 0.50). */
  bands?: { act: number; check: number };
  maxTokens?: number;
}

const bandOf = (x: number, b: { act: number; check: number }): Band => (x >= b.act ? 'act' : x >= b.check ? 'ask' : 'ignore');

/** One answer checked against the question the way the client checks a live reply. */
function checked(id: string, q: Question, a: unknown): Answer {
  const x = (a ?? {}) as Record<string, unknown>;
  const bad = (why: string) => new Error(`runEval: answer ${id} ${why}`);
  if (x.type !== q.type) throw bad(a === undefined ? 'is missing' : `is a ${String(x.type)}, not a ${q.type}`);
  if (q.type === 'choice' && !(typeof x.choice === 'string' && x.choice in q.criteria)) throw bad(`names an unknown option ${String(x.choice)}`);
  if (q.type === 'noul' ? typeof x.noul !== 'number' : typeof x.confidence !== 'number') throw bad('has no value');
  return (q.type === 'score' ? { ...x, level: Math.round(Number(x.score)) } : x) as Answer;
}

export async function runEval(set: EvalSet, questionFor: (c: EvalCase, path: string) => Question, answers: RecordedResponse | Ask, opts: EvalOptions = {}): Promise<EvalReport> {
  const bands = opts.bands ?? cfg.bands;
  const byId = new Map(set.cases.map((c) => [c.id, c]));
  const reqs = buildBatch(set.cases.map((c) => ({ state: c.state, questions: (path: string) => ({ [path]: questionFor(c, path) }) })), (_, i) => set.cases[i].id, opts.maxTokens ?? STATE_TOKEN_LIMIT);
  let model: string | null = null;
  const got: Record<string, unknown> = {};
  if (typeof answers === 'function') {
    for (const r of reqs) Object.assign(got, await answers(r));
  } else {
    model = answers.model ?? null;
    Object.assign(got, answers.answers);
  }

  const report: EvalReport = { set: set.name, model, perBand: { act: { n: 0, correct: 0, accuracy: null }, ask: { n: 0, correct: 0, accuracy: null }, ignore: { n: 0, correct: 0, accuracy: null } }, cases: [] };
  for (const r of reqs) {
    for (const [id, q] of Object.entries(r.questions)) {
      const c = byId.get(id)!;
      const a = checked(id, q, got[id]);
      let predicted: string | number | boolean;
      let confidence: number;
      if (a.type === 'noul') {
        confidence = a.noul;
        predicted = a.noul >= bands.check;
      } else {
        confidence = a.confidence;
        predicted = a.type === 'choice' ? a.choice : a.level;
      }
      const band = bandOf(confidence, bands);
      const correct = predicted === c.expected;
      report.cases.push({ id, band, predicted, expected: c.expected, correct, confidence });
      report.perBand[band].n++;
      if (correct) report.perBand[band].correct++;
    }
  }
  for (const b of Object.values(report.perBand)) b.accuracy = b.n ? b.correct / b.n : null;
  return report;
}

/** A live run (opt-in, needs a TypeSafe key): each request logged in llm_calls under the set's area task. */
export const liveAsk = (db: Db, key: string, task: string, fetchImpl?: typeof fetch): Ask => (req) => systemOne(db, key, req, fetchImpl, { task, promptVersion: 'eval' });
