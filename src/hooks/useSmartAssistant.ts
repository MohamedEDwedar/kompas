import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { visionReady } from '@/integrations/ai/route';
import { presets } from '@/integrations/llm/providers';
import { getTaskConfig, setTaskConfig, type TaskConfig } from '@/integrations/llm/settings';
import { useSession, type Lang } from '@/state/session';
import { t } from '@/i18n';
import { invalidate, qk } from './queryKeys';

// Task 4b: Settings → AI's "Slimme assistent" — the one model choice (`ai.default`, edited in ProviderPicker) and
// whether it reads receipt photos. When it does not, the provider's recommended vision model is offered and one
// tap stores it as `ai.receiptVision` (a hidden per-task override, the only one the screen writes).
export interface SmartAssistant {
  /** "Google Gemini · gemini-2.5-flash", or "Nog niets"; '' while loading. */
  value: string;
  /** Shown only for a stored model that cannot read images; `model` null when there is nothing to suggest. */
  visionNote: { model: string | null } | null;
  applySuggestion(): Promise<boolean>;
}

const QUERY_KEY = [qk.smartAssistant];
const providerName = (id: string) => presets().find((p) => p.id === id)?.displayName ?? id;

async function load(db: Db): Promise<{ config: TaskConfig | null; vision: Awaited<ReturnType<typeof visionReady>> }> {
  const [config, vision] = await Promise.all([getTaskConfig(db, 'default'), visionReady(db)]);
  return { config, vision };
}

/** Stores the suggested vision model as `ai.receiptVision` on the default provider; false when there is none. */
export async function applyVisionSuggestion(db: Db): Promise<boolean> {
  const [config, vision] = [await getTaskConfig(db, 'default'), await visionReady(db)];
  if (!config || vision.ok || !vision.suggestion) return false;
  await setTaskConfig(db, 'receiptVision', { providerId: vision.suggestion.providerId, baseUrl: config.baseUrl, model: vision.suggestion.model });
  return true;
}

export function smartAssistantValue(config: TaskConfig | null, lang: Lang): string {
  return config ? `${providerName(config.providerId)} · ${config.model}` : t('nothing-yet', lang);
}

// The demo shows the prototype's DeepSeek · deepseek-chat and no vision note (it is real-data-only).
export function useSmartAssistant(): SmartAssistant {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const client = useQueryClient();
  const q = useQuery({ queryKey: QUERY_KEY, enabled: !demo, queryFn: () => load(getDb()) });
  if (demo) return { value: 'DeepSeek · deepseek-chat', visionNote: null, applySuggestion: async () => false };
  const d = q.data;
  return {
    value: d ? smartAssistantValue(d.config, lang) : '',
    visionNote: d?.config && !d.vision.ok ? { model: d.vision.suggestion?.model ?? null } : null,
    applySuggestion: async () => {
      const ok = await applyVisionSuggestion(getDb());
      await invalidate(client, 'aiSettings');
      return ok;
    },
  };
}
