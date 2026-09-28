import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { getApiKey } from '@/integrations/llm/secrets';
import { getTaskConfig } from '@/integrations/llm/settings';
import { listModels, pickRecommended, presets } from '@/integrations/llm/providers';
import { classifierReady } from '@/integrations/classifier';
import { log } from '@/lib/log';

// Task 4b: two AI choices across the app. "Snel sorteren" (the classifier, src/integrations/classifier) answers every
// classification task; "Slimme assistent" (the owner's model, `ai.default` plus hidden `ai.<task>` overrides) does
// everything else. Every call site asks engineFor which of the two — or neither ('rules': nothing is sent) — does its task.
export type Engine = 'classifier' | 'model' | 'rules';
export const CLASSIFIER_TASKS = ['mailClassify', 'categorise', 'itemKinds', 'mailTriage', 'storeMatch', 'payeeType', 'storeName', 'storeLabel', 'listWord', 'productEquivalence', 'recurringKind', 'receiptProduct', 'paymentMethod', 'refundMatch', 'wishMatch', 'senderDiscovery', 'toneGuard', 'chatRouting'] as const;
export type ClassifierTask = (typeof CLASSIFIER_TASKS)[number];

// The classification tasks that also have a model prompt, so the model can stand in for the classifier without a key.
const MODEL_PROMPT: ReadonlySet<string> = new Set<ClassifierTask>(['mailClassify', 'categorise', 'itemKinds']);
const isClassifierTask = (task: string): task is ClassifierTask => (CLASSIFIER_TASKS as readonly string[]).includes(task);

/** Whether the owner's model is set up for `task` (its `ai.<task>` override, else `ai.default`). */
export async function modelReady(db: Db, task: string): Promise<boolean> {
  return (await getTaskConfig(db, task)) !== null;
}

export async function engineFor(db: Db, task: string): Promise<Engine> {
  if (isClassifierTask(task)) {
    // A key stored and not refused (a 401 is remembered until the key changes).
    if (await classifierReady(db)) return 'classifier';
    return MODEL_PROMPT.has(task) && (await modelReady(db, task)) ? 'model' : 'rules';
  }
  return (await modelReady(db, task)) ? 'model' : 'rules';
}

const modelsKey = (providerId: string) => `ai.models.${providerId}`;

/** Kept when a key is checked against the provider (ProviderPicker's save), for the vision suggestion. */
export async function rememberModels(db: Db, providerId: string, models: string[]): Promise<void> {
  if (models.length) await setSetting(db, modelsKey(providerId), models);
}

/**
 * Receipt photos need a model that reads images. ok when `ai.receiptVision` is set or the default model reads
 * images; otherwise the suggestion is the default provider's recommended vision model from its model list (the
 * stored list, else one GET /models with the stored key), or null when there is none.
 */
export async function visionReady(db: Db, opts: { fetchImpl?: typeof fetch } = {}): Promise<{ ok: boolean; suggestion: { providerId: string; model: string } | null }> {
  if (await getTaskConfig(db, 'receiptVision')) return { ok: true, suggestion: null };
  const base = await getTaskConfig(db, 'default');
  if (!base) return { ok: false, suggestion: null };
  const preset = presets().find((p) => p.id === base.providerId);
  let models = (await getSetting<string[]>(db, modelsKey(base.providerId))) ?? null;
  if (!models && preset) {
    try {
      const key = await getApiKey(base.providerId);
      if (key || base.providerId === 'custom') {
        models = await listModels(base.baseUrl, key ?? '', opts.fetchImpl);
        await rememberModels(db, base.providerId, models);
      }
    } catch (e) {
      log.info('vision suggestion: no model list', String(e).slice(0, 80));
    }
  }
  const model = pickRecommended(models ?? [], preset?.recommended.vision ?? []);
  return { ok: false, suggestion: model ? { providerId: base.providerId, model } : null };
}
