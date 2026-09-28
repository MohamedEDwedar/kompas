import type { Db } from '@/data/db';
import { llmCalls } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { getTaskConfig } from './config';
import { run } from './core';
import { getModelKey } from './keys';
import { listModels, pickRecommended, presets } from './presets';
import { ModelError, type GenerateRequest, type GenerateResult, type ModelOutput } from './types';

// The one way into the owner's model ("Slimme assistent", docs/model.md). A caller says what it wants in neutral
// terms (task, prompt version, messages, output, tools); this resolves the task's model (`ai.<task>`, else
// `ai.default`), its key, the adapter for the provider's `api`, retries and validates, and logs one llm_calls row
// per request. Provider wire formats live only in providers/.

export * from './types';
export { canReadImages, getTaskConfig, setTaskConfig } from './config';
export { getModelKey, setModelKey } from './keys';
export { apiOf, DEFAULT_API, listModels, pickRecommended, presets, type Preset } from './presets';
export { registerProvider, unregisterProvider } from './providers/registry';
export type { ModelProvider, ProviderReply, ProviderRequest } from './providers/types';

export async function generate<O extends ModelOutput>(db: Db, req: GenerateRequest<O>, opts: { fetchImpl?: typeof fetch } = {}): Promise<GenerateResult<O>> {
  const cfg = await getTaskConfig(db, req.task);
  if (!cfg) throw new ModelError('not-configured', req.task);
  const key = await getModelKey(cfg.providerId);
  // A custom (LAN) endpoint may run without a key; every hosted preset needs one.
  if (!key && cfg.providerId !== 'custom') throw new ModelError('not-configured', 'key');
  const t0 = Date.now();
  return run({ ...cfg, apiKey: key }, req, {
    fetchImpl: opts.fetchImpl,
    t0,
    record: (ok, usage, error) =>
      db.insert(llmCalls).values({ task: req.task, provider: cfg.providerId, model: cfg.model, promptVersion: req.promptVersion, inputTokens: usage?.input ?? null, outputTokens: usage?.output ?? null, ms: Date.now() - t0, ok: ok ? 1 : 0, error: error ?? null, createdAt: getClock()().toISOString() }),
  });
}

/** Whether the owner's model is set up for `task` (its `ai.<task>` override, else `ai.default`). */
export async function modelReady(db: Db, task: string): Promise<boolean> {
  return (await getTaskConfig(db, task)) !== null;
}

const modelsKey = (providerId: string) => `ai.models.${providerId}`;

/** Kept when a key is checked against the provider (ProviderPicker's save), for the vision suggestion. */
export async function rememberModels(db: Db, providerId: string, models: string[]): Promise<void> {
  if (models.length) await setSetting(db, modelsKey(providerId), models);
}

/**
 * Receipt photos need a model that reads images. ok when `ai.receiptVision` is set or the default model reads
 * images; otherwise the suggestion is the default provider's recommended vision model from its model list (the
 * stored list, else one model-list request with the stored key), or null when there is none.
 */
export async function visionReady(db: Db, opts: { fetchImpl?: typeof fetch } = {}): Promise<{ ok: boolean; suggestion: { providerId: string; model: string } | null }> {
  if (await getTaskConfig(db, 'receiptVision')) return { ok: true, suggestion: null };
  const base = await getTaskConfig(db, 'default');
  if (!base) return { ok: false, suggestion: null };
  const preset = presets().find((p) => p.id === base.providerId);
  let models = (await getSetting<string[]>(db, modelsKey(base.providerId))) ?? null;
  if (!models && preset) {
    try {
      const key = await getModelKey(base.providerId);
      if (key || base.providerId === 'custom') {
        models = await listModels(base.providerId, base.baseUrl, key ?? '', opts.fetchImpl);
        await rememberModels(db, base.providerId, models);
      }
    } catch (e) {
      log.info('vision suggestion: no model list', String(e).slice(0, 80));
    }
  }
  const model = pickRecommended(models ?? [], preset?.recommended.vision ?? []);
  return { ok: false, suggestion: model ? { providerId: base.providerId, model } : null };
}
