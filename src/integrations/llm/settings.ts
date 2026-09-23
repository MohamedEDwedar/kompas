import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';

// Phase 1 Task 5's task settings, written now so the adapter finds the choice made in ProviderPicker
// (closeout C): settings key `ai.<task>` holds a TaskConfig as JSON, and `ai.default` fills every text
// task that has none of its own. Vision (`receiptVision`) needs its own model. The API key itself lives
// in SecureStore from Phase 1 (`llm.key.<providerId>`); nothing here stores it.
export type LlmTask = 'categorise' | 'itemKinds' | 'receiptVision' | 'chat' | 'explain';
export interface TaskConfig { providerId: string; baseUrl: string; model: string }

export async function getTaskConfig(db: Db, task: LlmTask): Promise<TaskConfig | null> {
  return (await getSetting<TaskConfig>(db, `ai.${task}`)) ?? (task === 'receiptVision' ? null : getSetting<TaskConfig>(db, 'ai.default'));
}

export async function setTaskConfig(db: Db, task: LlmTask | 'default', c: TaskConfig): Promise<void> {
  await setSetting(db, `ai.${task}`, c);
}
