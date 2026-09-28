import type { Db } from '@/data/db';
import { llmCalls } from '@/data/schema';
import { getClock } from '@/lib/clock';
import { classifierConfig, type ClassifierLimitsConfig } from './config';
import { classifierKey, setClassifierKeyRefused } from './keys';
import { activeProvider } from './registry';
import type { ProviderReply } from './providers/types';
import {
  ClassifierAuthError,
  ClassifierBadReply,
  ClassifierError,
  ClassifierRateLimited,
  ClassifierUnavailable,
  type Answer,
  type Answers,
  type ClassifyRequest,
  type Question,
  type Questions,
} from './types';

// The classifier layer (docs/classifier.md): the one entry point for every classification task. Call sites build
// provider-neutral questions (types.ts), band the answers with band() (bands.ts) and never see a provider: the active
// one is config/classifier.json `provider`, and its adapter (providers/) is the only code that knows its wire.

export * from './types';
export { band, bandsFor, type Band } from './bands';
export { buildBatch, estimateTokens, questionTokens, type Batch, type BatchItem, type BatchOptions } from './batch';
export { classifierKey, classifierKeyRefused, classifierReady, forgetClassifierKey, KEY_REFUSED, normalizeKey, saveClassifierKey, setClassifierKeyRefused, usableClassifierKey } from './keys';
export { registerProvider } from './registry';

/** How Settings → AI names the classifier ("TypeSafe Jev"). */
export const classifierName = (): string => classifierConfig().displayName;
/** The id of the provider that answers (config/classifier.json `provider`). */
export const classifierProviderId = (): string => classifierConfig().provider;

export interface ClassifierLimits extends ClassifierLimitsConfig {
  /** Most options one Choice may have (the provider's). */
  maxOptions: number;
  /** Most tokens for the state plus the longest question of one request (the provider's). */
  maxStateTokens: number;
}
export function classifierLimits(): ClassifierLimits {
  const p = activeProvider();
  return { ...classifierConfig().limits, maxOptions: p.maxOptions, maxStateTokens: p.maxStateTokens };
}

export interface ClassifyOptions {
  /** The key to use; default the stored one (classifierKey). The connection test passes the key it tests. */
  key?: string;
  /** The HTTP client the adapter uses (tests pass a fake). */
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const MAX_RETRY_WAIT_MS = 5000;
// The provider's retry hint, else 1 s. Capped: one sync must not stall.
const retryWait = (hintMs: number | undefined) => Math.min(hintMs ?? 1000, MAX_RETRY_WAIT_MS);

/** Every question asked needs an answer of its own kind (a Choice one of its options); answers not asked for go. */
function checked<Q extends Questions>(questions: Q, got: Record<string, Answer>): Answers<Q> {
  const out: Record<string, Answer> = {};
  for (const [id, q] of Object.entries(questions) as [string, Question][]) {
    const a = got[id];
    const bad = (why: string) => new ClassifierBadReply(`classifier: answer ${id} ${why}`);
    if (!a) throw bad('is missing');
    if (a.kind !== q.kind) throw bad(`is a ${a.kind}, not a ${q.kind}`);
    if (a.kind === 'choice' && q.kind === 'choice' && !(a.choice in q.options)) throw bad(`names an unknown option ${a.choice}`);
    if (a.kind === 'score' && q.kind === 'score' && !(a.level >= 0 && a.level < q.levels.length)) throw bad(`is off the scale (${a.score})`);
    out[id] = a;
  }
  return out as Answers<Q>;
}

/**
 * Asks every question of `req` in one call to the active provider. One retry when it is rate-limited (after its hint,
 * at most 5 s, else 1 s); a refused key (401) is remembered (KEY_REFUSED), so routing leaves the classifier until the
 * key changes. One llm_calls row per call, ok or not, with the answering model's id. Throws only the neutral errors.
 */
export async function classify<Q extends Questions>(db: Db, req: ClassifyRequest<Q>, opts: ClassifyOptions = {}): Promise<Answers<Q>> {
  const provider = activeProvider();
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const key = opts.key ?? (await classifierKey());
  if (!key) throw new ClassifierAuthError('classifier: no key stored');
  const t0 = Date.now();
  let about: Pick<ProviderReply, 'model' | 'usage'> = {};

  // Recording never fails the call: a full disk must not turn a good answer into an error.
  const record = (ok: boolean, error?: ClassifierError) =>
    db
      .insert(llmCalls)
      .values({
        task: req.task,
        provider: provider.logName,
        model: about.model ?? provider.model,
        promptVersion: req.promptVersion,
        inputTokens: about.usage?.inputTokens ?? null,
        outputTokens: about.usage?.outputTokens ?? null,
        ms: Date.now() - t0,
        ok: ok ? 1 : 0,
        error: error === undefined ? null : `${error.name}: ${error.message}`.slice(0, 200),
        createdAt: getClock()().toISOString(),
      })
      .catch(() => undefined);

  try {
    const once = () => provider.classify(key, req, opts.fetch);
    let reply: ProviderReply;
    try {
      reply = await once();
    } catch (e) {
      if (!(e instanceof ClassifierRateLimited)) throw e;
      await sleep(retryWait(e.retryAfterMs));
      reply = await once();
    }
    about = { model: reply.model, usage: reply.usage };
    const answers = checked(req.questions, reply.answers);
    await record(true);
    return answers;
  } catch (e) {
    // An adapter throws the neutral errors; anything else is its bug, and to the caller the classifier is away.
    const err = e instanceof ClassifierError ? e : new ClassifierUnavailable(`${provider.id}: ${e instanceof Error ? e.message : String(e)}`);
    if (err instanceof ClassifierBadReply && err.reply) about = { ...about, ...err.reply };
    if (err instanceof ClassifierAuthError) await setClassifierKeyRefused(db, true).catch(() => undefined);
    await record(false, err);
    throw err;
  }
}
