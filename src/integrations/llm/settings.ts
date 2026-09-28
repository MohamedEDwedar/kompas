import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import providers from '../../../config/providers.json';

// Phase 1 Task 5's task settings, written now so the adapter finds the choice made in ProviderPicker
// (closeout C): settings key `ai.<task>` holds a TaskConfig as JSON, and `ai.default` fills every text
// task that has none of its own. The API key itself lives in SecureStore from Phase 1 (`llm.key.<providerId>`);
// nothing here stores it. Task 4b: Settings → AI edits `ai.default` only ("Slimme assistent"); older `ai.<task>`
// entries stay as hidden overrides and still win.
import type { LlmTask, TaskConfig } from './types';
export type { LlmTask, TaskConfig } from './types';

/**
 * Whether a model reads images: its id matches one of its provider's recommended vision patterns
 * (config/providers.json), the same patterns that pick a vision model from the provider's list.
 */
export function canReadImages(c: Pick<TaskConfig, 'providerId' | 'model'>): boolean {
  const patterns = providers.find((p) => p.id === c.providerId)?.recommended.vision ?? [];
  const m = c.model.toLowerCase();
  return patterns.some((p) => m.includes(p.toLowerCase()));
}

// `task` is an LlmTask or another model task name (`narration`); unknown names fall back to `ai.default` too.
// Vision (`receiptVision`) takes `ai.default` only when that model reads images.
export async function getTaskConfig(db: Db, task: LlmTask | (string & {})): Promise<TaskConfig | null> {
  const own = await getSetting<TaskConfig>(db, `ai.${task}`);
  if (own) return own;
  const fallback = await getSetting<TaskConfig>(db, 'ai.default');
  if (task === 'receiptVision') return fallback && canReadImages(fallback) ? fallback : null;
  return fallback;
}

export async function setTaskConfig(db: Db, task: LlmTask | 'default', c: TaskConfig): Promise<void> {
  await setSetting(db, `ai.${task}`, c);
}
