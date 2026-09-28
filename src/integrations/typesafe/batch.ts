import type { Question, SystemOneRequest } from './client';

// Jev everywhere (spec §1): one fan-out request per batch — a shared `state` object holding every item under its
// own path, and the questions pointing at the items by that path — within the documented limit of 32k tokens for
// the state plus the longest question (docs/typesafe.md "Limits"). Callers map answers back through the same paths.

/** docs /models: 32k tokens for the state plus the longest question (the context is 64k per request). */
export const STATE_TOKEN_LIMIT = 32_000;

/**
 * A cheap, conservative token estimate: one token per three characters of the JSON sent. Jev's tokenizer is not
 * public; English runs about four characters a token, Dutch names and numbers fewer, so three leaves headroom.
 */
export const estimateTokens = (x: unknown): number => Math.ceil(JSON.stringify(x ?? null).length / 3);

/** One item: its state (sent at `state[path]`) and its questions, built from the path they point at. */
export interface BatchItem { state: unknown; questions: (path: string) => Record<string, Question> }

export interface BatchOptions {
  /** State every request carries next to the items (e.g. `store`, `today`); counted against the cap. */
  shared?: Record<string, unknown>;
  /** Most questions per request (a fan-out cap on top of the token cap). */
  maxQuestions?: number;
}

/**
 * Packs items into as few requests as fit, in order: each request's state plus its longest question stays within
 * `maxTokens`. An item's path comes from `pathOf` (never from its batch), so it is the same whichever request the
 * item lands in, and the answers map back by it. An item too large on its own goes alone; Jev refuses it (422) and
 * the caller's fallback takes it.
 */
export function buildBatch<T extends BatchItem>(items: readonly T[], pathOf: (item: T, index: number) => string, maxTokens: number = STATE_TOKEN_LIMIT, opts: BatchOptions = {}): SystemOneRequest[] {
  const shared = opts.shared ?? {};
  const maxQuestions = opts.maxQuestions ?? Infinity;
  const seen = new Set(Object.keys(shared));
  const out: SystemOneRequest[] = [];
  let state: Record<string, unknown> = { ...shared };
  let questions: Record<string, Question> = {};
  let longest = 0;
  let held = 0; // items in the open request
  let asked = 0; // questions in the open request
  const flush = () => {
    if (held) out.push({ state, questions });
    state = { ...shared };
    questions = {};
    longest = 0;
    held = 0;
    asked = 0;
  };
  items.forEach((item, i) => {
    const path = pathOf(item, i);
    if (seen.has(path)) throw new Error(`buildBatch: path "${path}" is used twice`);
    seen.add(path);
    const qs = item.questions(path);
    const qLongest = Math.max(0, ...Object.values(qs).map(estimateTokens));
    const n = Object.keys(qs).length;
    // The whole state is estimated each time (a few hundred items at most), so the count matches what is sent.
    const fits = estimateTokens({ ...state, [path]: item.state }) + Math.max(longest, qLongest) <= maxTokens && asked + n <= maxQuestions;
    if (held && !fits) flush();
    state[path] = item.state;
    Object.assign(questions, qs);
    longest = Math.max(longest, qLongest);
    held++;
    asked += n;
  });
  flush();
  return out;
}
