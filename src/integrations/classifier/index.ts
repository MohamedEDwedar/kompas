import type { Db } from '@/data/db';
import { llmCalls } from '@/data/schema';
import { getClock } from '@/lib/clock';
import { buildBatch, type Batch, type BatchItem, type BatchOptions } from './batch';
import { log } from '@/lib/log';
import { classifierConfig, type ClassifierLimitsConfig } from './config';
import { classifierKey, setClassifierKeyRefused } from './keys';
import { activeProvider } from './registry';
import type { ProviderReply } from './providers/types';
import {
  ClassifierAuthError,
  ClassifierBadReply,
  ClassifierError,
  ClassifierRateLimited,
  ClassifierTooLarge,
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
export { batchBudget, buildBatch, estimateTokens, questionTokens, type Batch, type BatchItem, type BatchOptions } from './batch';
export { classifierKey, classifierKeyOrNull, classifierKeyRefused, classifierReady, forgetClassifierKey, KEY_REFUSED, normalizeKey, saveClassifierKey, setClassifierKeyRefused, usableClassifierKey } from './keys';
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

// A sync run that finds the classifier unreachable (network, timeout, 5xx) stops asking for AWAY_MS: every consumer (categorise,
// recurring kinds, stores, receipts, mail, wishes) used to try for itself and wait out its own timeout (10 s each in
// config/classifier.json), and the next open did it all again. A pull-to-refresh forgets it. Only calls made inside a sync
// run are held back; Settings' connection test and the like always go out.
// ponytail: one process-wide flag, not per task; a per-task breaker if one task's outage must not hold back the others.
const AWAY_MS = 5 * 60_000;
let awayUntil = 0;
let runs = 0; // runs in flight: a counter, so one ending never lifts the pause for another still running
/** The orchestrator brackets a run with these; `force` (a pull-to-refresh) clears the pause. */
export function beginSyncRun(force: boolean): void { runs++; if (force) awayUntil = 0; }
export function endSyncRun(): void { runs = Math.max(0, runs - 1); }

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
  if (runs > 0 && Date.now() < awayUntil) throw new ClassifierUnavailable('classifier: unreachable on an earlier call, paused'); // not recorded: no call was made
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
    if (err instanceof ClassifierUnavailable && runs > 0) awayUntil = Date.now() + AWAY_MS;
    if (err instanceof ClassifierAuthError) await setClassifierKeyRefused(db, true).catch(() => undefined);
    await record(false, err);
    throw err;
  }
}

/** Requests classifyBatched keeps in flight. */
const CONCURRENT = 3;

/**
 * The one way to ask many items: packs them with buildBatch (within the provider's batch budget), sends each request,
 * and when the provider still refuses one as too big (ClassifierTooLarge) halves it and sends each half, recursively
 * down to one item. An item that is too big alone is skipped (logged without its content) and has no answers; any
 * other failure throws as classify() does. Answers come back keyed by question id.
 */
export async function classifyBatched<Q extends Question, T extends BatchItem<Q>>(
  db: Db,
  task: { task: string; promptVersion: string },
  items: readonly T[],
  pathOf: (item: T, index: number) => string,
  opts: ClassifyOptions & BatchOptions & { maxTokens?: number } = {},
): Promise<Record<string, Answer>> {
  const out: Record<string, Answer> = {};
  const shared = opts.shared ?? {};
  const paths = items.map(pathOf);
  const byPath = new Map(items.map((it, i) => [paths[i], { state: it.state, questions: it.questions(paths[i]) }] as const));
  const send = async (batch: Batch<Q>): Promise<void> => {
    try {
      Object.assign(out, await classify(db, { ...task, ...batch }, opts));
    } catch (e) {
      if (!(e instanceof ClassifierTooLarge)) throw e;
      const mine = Object.keys(batch.state).filter((k) => byPath.has(k) && !(k in shared));
      if (mine.length <= 1) {
        log.warn(`classifier ${task.task}: one item is too large for the provider, skipped`, { questions: Object.keys(batch.questions).length });
        return;
      }
      for (const half of [mine.slice(0, mine.length >> 1), mine.slice(mine.length >> 1)]) {
        await send({
          state: { ...shared, ...Object.fromEntries(half.map((k) => [k, byPath.get(k)!.state])) } as Batch<Q>['state'],
          questions: Object.assign({}, ...half.map((k) => byPath.get(k)!.questions)) as Record<string, Q>,
        });
      }
    }
  };
  // A small pool: CONCURRENT requests in flight; the first failure stops new sends, in-flight ones finish, it is thrown carrying the answers already received (partialAnswers).
  const queue = buildBatch<Q, T>(items, (_, i) => paths[i], opts.maxTokens, opts);
  let failure: { e: unknown } | undefined;
  const worker = async () => {
    for (let b = queue.shift(); b && !failure; b = queue.shift()) {
      try { await send(b); } catch (e) { failure ??= { e }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENT, queue.length) }, worker));
  if (failure) throw Object.assign(failure.e instanceof Error ? failure.e : new Error(String(failure.e)), { answers: out });
  return out;
}

/** The answers classifyBatched had already received when one request failed (each was billed and logged); {} for any other error. */
export function partialAnswers(e: unknown): Record<string, Answer> {
  return (e as { answers?: Record<string, Answer> } | null)?.answers ?? {};
}
