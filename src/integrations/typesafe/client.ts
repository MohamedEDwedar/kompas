import { z } from 'zod';
import cfg from '../../../config/typesafe.json';
import type { Db } from '@/data/db';
import { llmCalls } from '@/data/schema';
import { getApiKey } from '@/integrations/llm/secrets';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';

// TypeSafe Jev "System One" client (spec §3, wire shapes in docs/typesafe.md): one POST per mail with all its
// questions, zod-validated answers, and one llm_calls row per call (ok or not).

// Question ids are ours and never reach the model: the whole question goes in `instructions`, which may
// reference state fields by path in backticks (`mail.subject`).
type Instructions = string | object;
type Criterion = string | object | null;
export type Question =
  | { type: 'choice'; instructions: Instructions; criteria: Record<string, Criterion> } // option → description, ≤ 255
  | { type: 'score'; instructions: Instructions; criteria: Criterion[] } // 2–10 levels, low → high
  | { type: 'noul'; instructions: Instructions; criteria?: { true: Criterion; false: Criterion } }; // yes/no, high = yes
export interface SystemOneRequest { state: string | Record<string, unknown> | string[]; questions: Record<string, Question> }
export type Answer =
  | { type: 'choice'; choice: string; probabilities: Record<string, number>; confidence: number }
  // `score` is the expected level (Σ level × p); `level` rounds it for code that needs one outcome.
  | { type: 'score'; score: number; probabilities: Record<string, number>; confidence: number; level: number }
  | { type: 'noul'; noul: number };

export class TypeSafeAuthError extends Error { name = 'TypeSafeAuthError'; }
export class TypeSafeInvalidRequest extends Error { name = 'TypeSafeInvalidRequest'; }
export class TypeSafeRateLimited extends Error { name = 'TypeSafeRateLimited'; }

export const typesafeKey = (): Promise<string | null> => getApiKey('typesafe');

// Key hygiene before storing (Settings → AI): trim a pasted key; refuse empty, internal whitespace, control or
// non-ASCII characters — only printable ASCII survives.
export function normalizeKey(raw: string): string | null {
  const k = raw.trim();
  return k && /^[\x21-\x7e]+$/.test(k) ? k : null;
}

// Floating-point sums can land a hair past a bound (1.0000000000000002, or 3.0000000000000004 on a 4-level score):
// accepted within EPSILON and clamped, so code after this sees values inside [min, max]; a real overshoot still fails.
const EPSILON = 1e-9;
const bounded = (min: number, max: number) =>
  z.number().min(min - EPSILON).max(max + EPSILON).transform((n) => Math.min(max, Math.max(min, n)));
const unit = bounded(0, 1);
const probabilities = z.record(z.string(), unit);
// Built per request, so a Choice answer must name one of our options and a Score stays on our rubric.
// z.object strips unknown answer fields (forward compatibility, docs/typesafe.md).
function answerSchema(q: Question): z.ZodType<Answer> {
  switch (q.type) {
    case 'choice':
      return z.object({ type: z.literal('choice'), choice: z.enum(Object.keys(q.criteria) as [string, ...string[]]), probabilities, confidence: unit });
    case 'score':
      return z
        .object({ type: z.literal('score'), score: bounded(0, q.criteria.length - 1), probabilities, confidence: unit })
        .transform((a) => ({ ...a, level: Math.round(a.score) }));
    case 'noul':
      return z.object({ type: z.literal('noul'), noul: unit });
  }
}
const KNOWN_TYPES = new Set(['choice', 'score', 'noul']);
const Wire = z.object({
  model: z.string().optional(),
  answers: z.record(z.string(), z.unknown()),
  usage: z.object({ input_tokens: z.number(), output_tokens: z.number() }).optional(),
});

export interface SystemOneOptions {
  sleep?: (ms: number) => Promise<void>;
  promptVersion?: string;
  // The caller's task name for llm_calls (Task 4b: Jev classifies categories, items and mail).
  task?: string;
}

const RATE_LIMITED = new Set([429, 529]);
const MAX_RETRY_WAIT_MS = 5000;
// `retry-after` in seconds (docs /models); anything else falls back to 1 s. Capped: one sync must not stall.
const retryWait = (h: string | null) => {
  const s = h === null ? NaN : Number(h);
  return Number.isFinite(s) && s >= 0 ? Math.min(s * 1000, MAX_RETRY_WAIT_MS) : 1000;
};

// The 422 body names the offending field (docs /api); only the field and message are kept — never the echoed input.
function invalidDetail(body: unknown): string {
  const b = (body ?? {}) as Record<string, any>;
  const e = typeof b.error === 'object' && b.error ? b.error : b;
  const d = Array.isArray(b.detail) ? b.detail[0] : undefined;
  const field = e.field ?? e.param ?? (Array.isArray(d?.loc) ? d.loc.join('.') : undefined);
  const msg = e.message ?? d?.msg;
  return [field, msg].filter((x) => typeof x === 'string' && x).join(': ');
}

export async function systemOne(db: Db, key: string, req: SystemOneRequest, f: typeof fetch = fetch, opts: SystemOneOptions = {}): Promise<Record<string, Answer>> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const t0 = Date.now();
  let model: string = cfg.model;
  let usage: { input_tokens: number; output_tokens: number } | undefined;

  // One attempt: POST with the 10 s timeout covering the reply body too.
  const attempt = async (): Promise<{ res: Response; body: unknown }> => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), cfg.timeoutMs);
    try {
      const res = await f(cfg.endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: req.state, model: cfg.model, questions: req.questions }),
        signal: ctl.signal,
      });
      const body: unknown = await res.json().catch(() => undefined);
      return { res, body };
    } catch (e) {
      if (ctl.signal.aborted) throw new Error(`typesafe timeout after ${cfg.timeoutMs} ms`);
      throw new Error(`typesafe network: ${String(e).slice(0, 120)}`);
    } finally {
      clearTimeout(timer);
    }
  };

  const run = async (): Promise<Record<string, Answer>> => {
    let { res, body } = await attempt();
    // Spec §6 + docs /api: 429/529 retry once after `retry-after`, then the mail step stops triage for this sync.
    if (RATE_LIMITED.has(res.status)) {
      await sleep(retryWait(res.headers.get('retry-after')));
      ({ res, body } = await attempt());
    }
    if (res.status === 401) throw new TypeSafeAuthError('typesafe 401');
    if (res.status === 422) {
      const detail = invalidDetail(body);
      throw new TypeSafeInvalidRequest(`typesafe 422${detail ? `: ${detail}` : ''}`);
    }
    if (RATE_LIMITED.has(res.status)) {
      const ra = res.headers.get('retry-after');
      throw new TypeSafeRateLimited(`typesafe ${res.status}${ra ? `, retry-after ${ra}` : ''}`);
    }
    if (!res.ok) throw new Error(`typesafe ${res.status}`);
    if (body === undefined) throw new Error('typesafe: reply is not JSON');

    const wire = Wire.parse(body);
    if (wire.model) model = wire.model;
    usage = wire.usage;
    for (const [id, a] of Object.entries(wire.answers)) {
      const type = (a as { type?: unknown } | null)?.type;
      if (!(id in req.questions) && !KNOWN_TYPES.has(String(type))) log.warn('typesafe unknown answer type skipped', { id, type });
    }
    // Every question we asked needs an answer of its own type; answers we did not ask for are dropped.
    const shape = Object.fromEntries(Object.entries(req.questions).map(([id, q]) => [id, answerSchema(q)]));
    return z.object(shape).parse(wire.answers) as Record<string, Answer>;
  };

  // Recording never fails the call: a full disk must not turn a good answer into an error.
  const record = (ok: boolean, error?: unknown) =>
    db
      .insert(llmCalls)
      .values({
        task: opts.task ?? 'mailTriage',
        provider: 'typesafe',
        model,
        promptVersion: opts.promptVersion ?? 'triage@v1',
        inputTokens: usage?.input_tokens ?? null,
        outputTokens: usage?.output_tokens ?? null,
        ms: Date.now() - t0,
        ok: ok ? 1 : 0,
        error: error === undefined ? null : `${(error as Error).name ?? 'Error'}: ${(error as Error).message ?? String(error)}`.slice(0, 200),
        createdAt: getClock()().toISOString(),
      })
      .catch(() => undefined);

  try {
    const answers = await run();
    await record(true);
    return answers;
  } catch (e) {
    await record(false, e);
    throw e;
  }
}
