import { z } from 'zod';
import { log } from '@/lib/log';
import { providerSettings } from '../config';
import {
  ClassifierAuthError,
  ClassifierBadReply,
  ClassifierInvalidRequest,
  ClassifierRateLimited,
  ClassifierTooLarge,
  ClassifierUnavailable,
  type Answer,
  type ClassifyRequest,
  type OptionSpec,
  type Question,
  type Questions,
} from '../types';
import type { ClassifierProvider, ProviderReply } from './types';

// The TypeSafe Jev adapter ("System One", docs/typesafe.md): the only code that knows Jev's endpoint, its wire format
// (`instructions`, `criteria`, the Noul yes/no primitive), its response shape and its HTTP errors. One POST per call
// with all its questions; the reply is zod-validated against the questions asked.

const ID = 'typesafe-jev';
const settings = z.object({ endpoint: z.string().url(), model: z.string(), timeoutMs: z.number().positive() }).parse(providerSettings(ID));

// ─── Neutral → wire ───
// The question goes in `instructions`; a Choice's options become the `criteria` map (a structured description keeps
// its keys and order, `notFor` spelled `not_for`; facts go as they are), a Score's levels the `criteria` array, and a
// yes/no question is a Noul whose optional criteria describe `true` and `false`.

type Criterion = string | object | null;
type WireQuestion =
  | { type: 'choice'; instructions: string; criteria: Record<string, Criterion> }
  | { type: 'score'; instructions: string; criteria: Criterion[] }
  | { type: 'noul'; instructions: string; criteria?: { true: Criterion; false: Criterion } };

function criterion(o: OptionSpec): Criterion {
  if (o === null || typeof o === 'string') return o;
  if ('facts' in o) return o.facts;
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k === 'notFor' ? 'not_for' : k, v]));
}

export function toWire(q: Question): WireQuestion {
  switch (q.kind) {
    case 'choice':
      return { type: 'choice', instructions: q.prompt, criteria: Object.fromEntries(Object.entries(q.options).map(([id, o]) => [id, criterion(o)])) };
    case 'score':
      return { type: 'score', instructions: q.prompt, criteria: [...q.levels] };
    case 'yesno':
      return q.yes === undefined && q.no === undefined
        ? { type: 'noul', instructions: q.prompt }
        : { type: 'noul', instructions: q.prompt, criteria: { true: criterion(q.yes ?? null), false: criterion(q.no ?? null) } };
  }
}

/** The request body Jev receives, byte for byte. */
export const requestBody = (req: Pick<ClassifyRequest, 'state' | 'questions'>): string =>
  JSON.stringify({ state: req.state, model: settings.model, questions: Object.fromEntries(Object.entries(req.questions).map(([id, q]) => [id, toWire(q)])) });

// ─── Wire → neutral ───
// Floating-point sums can land a hair past a bound (1.0000000000000002, or 3.0000000000000004 on a 4-level score):
// accepted within EPSILON and clamped, so code after this sees values inside [min, max]; a real overshoot still fails.
const EPSILON = 1e-9;
const bounded = (min: number, max: number) =>
  z.number().min(min - EPSILON).max(max + EPSILON).transform((n) => Math.min(max, Math.max(min, n)));
const unit = bounded(0, 1);
const probabilities = z.record(z.string(), unit);
// Built per request, so a Choice answer must name one of our options and a Score stays on our rubric. z.object strips
// unknown answer fields (forward compatibility, docs/typesafe.md).
function answerSchema(q: Question): z.ZodType<Answer> {
  switch (q.kind) {
    case 'choice':
      return z
        .object({ type: z.literal('choice'), choice: z.enum(Object.keys(q.options) as [string, ...string[]]), probabilities, confidence: unit })
        .transform((a) => ({ kind: 'choice' as const, choice: a.choice, confidence: a.confidence, probabilities: a.probabilities }));
    case 'score':
      return z
        .object({ type: z.literal('score'), score: bounded(0, q.levels.length - 1), probabilities, confidence: unit })
        .transform((a) => ({ kind: 'score' as const, score: a.score, level: Math.round(a.score), confidence: a.confidence, probabilities: a.probabilities }));
    case 'yesno':
      // A Noul has no confidence of its own: how far its value is from a coin toss.
      return z.object({ type: z.literal('noul'), noul: unit }).transform((a) => ({ kind: 'yesno' as const, yes: a.noul, confidence: Math.abs(2 * a.noul - 1) }));
  }
}
const KNOWN_TYPES = new Set(['choice', 'score', 'noul']);
const Wire = z.object({
  model: z.string().optional(),
  answers: z.record(z.string(), z.unknown()),
  usage: z.object({ input_tokens: z.number(), output_tokens: z.number() }).optional(),
});

const issues = (e: z.ZodError) => e.issues.map((i) => `${i.path.join('.') || '(reply)'}: ${i.message}`).join('; ').slice(0, 300);

/**
 * A reply body → one neutral answer per question asked. Every question needs an answer of its own type; answers we
 * did not ask for are dropped, and one of an unknown type is skipped with a warning.
 */
export function decode(questions: Questions, body: unknown): ProviderReply {
  const parsed = Wire.safeParse(body);
  if (!parsed.success) throw new ClassifierBadReply(`typesafe: reply is not a reply: ${issues(parsed.error)}`);
  const wire = parsed.data;
  for (const [id, a] of Object.entries(wire.answers)) {
    const type = (a as { type?: unknown } | null)?.type;
    if (!(id in questions) && !KNOWN_TYPES.has(String(type))) log.warn('typesafe unknown answer type skipped', { id, type });
  }
  const about = { model: wire.model, usage: wire.usage && { inputTokens: wire.usage.input_tokens, outputTokens: wire.usage.output_tokens } };
  const shape = Object.fromEntries(Object.entries(questions).map(([id, q]) => [id, answerSchema(q)]));
  const answers = z.object(shape).safeParse(wire.answers);
  if (!answers.success) throw new ClassifierBadReply(`typesafe: answers do not fit the questions: ${issues(answers.error)}`, about);
  return { answers: answers.data as Record<string, Answer>, ...about };
}

// ─── HTTP ───

const RATE_LIMITED = new Set([429, 529]);
// `retry-after` in seconds (docs /models); anything else is no hint (the layer waits 1 s).
const retryAfterMs = (h: string | null) => {
  const s = h === null ? NaN : Number(h);
  return Number.isFinite(s) && s >= 0 ? s * 1000 : undefined;
};

// The 400/422 body names the offending field (docs /api). The API's own message is kept, capped at 160 characters, and
// goes to the local log only (never to a server or the UI); it may quote part of the request, so keep it out of the UI.
function invalidDetail(body: unknown): string {
  const b = (body ?? {}) as Record<string, any>;
  // Live shape (4 Oct 2026): {"detail":{"error_type","message"}}; FastAPI 422 sends detail as an array.
  const obj = typeof b.detail === 'object' && b.detail && !Array.isArray(b.detail) ? b.detail : undefined;
  const e = obj ?? (typeof b.error === 'object' && b.error ? b.error : b);
  const d = Array.isArray(b.detail) ? b.detail[0] : undefined;
  const field = e.field ?? e.param ?? (Array.isArray(e.loc ?? d?.loc) ? (e.loc ?? d.loc).join('.') : undefined);
  const msg = e.message ?? d?.msg ?? (typeof b.error === 'string' ? b.error : undefined) ?? (typeof b.detail === 'string' ? b.detail : undefined);
  return [field, obj?.error_type, msg].filter((x) => typeof x === 'string' && x).join(': ').slice(0, 160);
}

async function classify(key: string, req: ClassifyRequest, f: typeof fetch = fetch): Promise<ProviderReply> {
  // One attempt: POST with the timeout covering the reply body too.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), settings.timeoutMs);
  let res: Response;
  let body: unknown;
  try {
    res = await f(settings.endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: requestBody(req),
      signal: ctl.signal,
      redirect: 'error', // a redirect could carry the request, and a text in it, to another host
    });
    body = await res.json().catch(() => undefined);
  } catch (e) {
    if (ctl.signal.aborted) throw new ClassifierUnavailable(`typesafe timeout after ${settings.timeoutMs} ms`);
    throw new ClassifierUnavailable(`typesafe network: ${String(e).slice(0, 120)}`);
  } finally {
    clearTimeout(timer);
  }
  // 403 = no Authorization header, 401 = key refused (both verified live, 4 Oct 2026): either way the key is unusable.
  if (res.status === 401 || res.status === 403) throw new ClassifierAuthError(`typesafe ${res.status}`);
  if (res.status === 400 || res.status === 422) {
    const detail = invalidDetail(body);
    const Err = /max_tokens_exceeded/.test(detail) ? ClassifierTooLarge : ClassifierInvalidRequest;
    throw new Err(`typesafe ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  // 529 (overloaded) is handled as 429: retried once by the layer, then the run stops for this sync (spec §6).
  if (RATE_LIMITED.has(res.status)) {
    const ra = res.headers.get('retry-after');
    throw new ClassifierRateLimited(`typesafe ${res.status}${ra ? `, retry-after ${ra}` : ''}`, retryAfterMs(ra));
  }
  if (!res.ok) throw new ClassifierUnavailable(`typesafe ${res.status}`);
  if (body === undefined) throw new ClassifierBadReply('typesafe: reply is not JSON');
  return decode(req.questions, body);
}

export const jev: ClassifierProvider = {
  id: ID,
  logName: 'typesafe',
  model: settings.model,
  // docs /primitives/choice: at most 255 options.
  maxOptions: 255,
  // docs /models: 32k tokens for the state plus the longest question (the context is 64k per request).
  maxStateTokens: 32_000,
  // Live (4 Oct 2026) a 60-pair store match (about 25k by the estimate below, almost all of it questions) and 200 find
  // questions of 250 options each were refused max_tokens_exceeded: the limit counts the whole request, so batching
  // fills a request to 75% of the documented limit, counting every question, and the layer splits on a refusal.
  batchTokens: 24_000,
  // One token per three characters of the JSON sent (the layer's estimate for the state, too).
  questionTokens: (q) => Math.ceil(JSON.stringify(toWire(q)).length / 3),
  classify,
  decode,
  encode: (answers) =>
    Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, a.kind === 'yesno' ? { type: 'noul', noul: a.yes } : a.kind === 'score' ? { type: 'score', score: a.score, confidence: a.confidence, probabilities: a.probabilities } : { type: 'choice', choice: a.choice, confidence: a.confidence, probabilities: a.probabilities }])),
};
