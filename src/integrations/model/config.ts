import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { presets } from './presets';
import type { ModelTask, TaskConfig } from './types';

// Which model serves a task. Settings key `ai.<task>` holds a TaskConfig as JSON, and `ai.default` fills every
// task that has none of its own (closeout C). Settings → AI edits `ai.default` only ("Slimme assistent", Task 4b);
// older `ai.<task>` entries stay as hidden overrides and still win. The API key lives in the OS keystore (keys.ts).

/**
 * Whether a model reads images: its id matches one of its provider's recommended vision patterns
 * (config/providers.json), the same patterns that pick a vision model from the provider's list.
 */
export function canReadImages(c: Pick<TaskConfig, 'providerId' | 'model'>): boolean {
  const patterns = presets().find((p) => p.id === c.providerId)?.recommended.vision ?? [];
  const m = c.model.toLowerCase();
  return patterns.some((p) => m.includes(p.toLowerCase()));
}

// `task` is a ModelTask or another model task name (`default`, a new task); unknown names fall back to
// `ai.default` too. Vision (`receiptVision`) takes `ai.default` only when that model reads images.
// A preset provider's address comes from config/providers.json, never from the stored row (review S16): a restored
// backup or imported settings must not be able to send the provider's key to another host. Only `custom` keeps its own.
const trusted = (c: TaskConfig | null): TaskConfig | null => {
  const preset = c && c.providerId !== 'custom' ? presets().find((p) => p.id === c.providerId) : undefined;
  return c && preset ? { ...c, baseUrl: preset.baseUrl } : c;
};
export async function getTaskConfig(db: Db, task: ModelTask | (string & {})): Promise<TaskConfig | null> {
  const own = await getSetting<TaskConfig>(db, `ai.${task}`);
  if (own) return trusted(own);
  const fallback = trusted(await getSetting<TaskConfig>(db, 'ai.default'));
  if (task === 'receiptVision') return fallback && canReadImages(fallback) ? fallback : null;
  return fallback;
}

export async function setTaskConfig(db: Db, task: ModelTask | 'default', c: TaskConfig): Promise<void> {
  await setSetting(db, `ai.${task}`, c);
}
