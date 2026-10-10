import { t } from '@/i18n';
import { AI_TASKS, type AiTask } from '../useSettingsData';
import { type Lang } from '@/state/session';
import providersJson from '../../../config/providers.json';

// ---------------------------------------------------------------------------------------------
// AI (prototype/parts/4-insights-settings.html:203-221, Screen/SettingsAI) + config/providers.json
// ---------------------------------------------------------------------------------------------
export interface Provider {
  // `short` is the Segmented control's single-line label (ProviderPicker.tsx, controller ruling U,
  // task-6 fix round 2) for the three brand presets; the "Anders" custom preset has none — its segment
  // label is the translated `anders` string id instead, since it's copy, not a brand name.
  id: string; displayName: string; short?: string; base_url: string; key_hint: string; policy_url: string;
  models_endpoint: boolean; recommended: { text: string[]; vision: string[] };
}
const PROVIDERS = providersJson as Provider[];
export const providerName = (id: string) => PROVIDERS.find((p) => p.id === id)?.displayName ?? id;

export interface AiSettingsModel {
  tasks: { key: AiTask; label: string; value: string }[];
  keyLabel: string;
  keyMasked: string;
  // Shown in the key field when no key is readable (real mode: "Nog niets").
  keyPlaceholder?: string;
  providers: Provider[];
}
const AI_TASK_LABEL: Record<AiTask, string> = { categorise: 'categorise', receiptVision: 'read-receipts', itemKinds: 'classify-items', explain: 'explanations', chat: 'assistant' };
export function aiSettingsModel(lang: Lang): AiSettingsModel {
  const values: Record<AiTask, string> = { categorise: 'DeepSeek · deepseek-chat', receiptVision: 'OpenRouter · gemini-flash', itemKinds: 'DeepSeek', explain: 'DeepSeek', chat: 'Ollama (LAN)' };
  return {
    tasks: AI_TASKS.map((key) => ({ key, label: t(AI_TASK_LABEL[key], lang), value: values[key] })),
    keyLabel: t('deepseek-api-key', lang),
    keyMasked: 'sk-••••••••••••••••4f2a',
    providers: PROVIDERS,
  };
}
// Task 4b: Settings → AI shows the model choice from useSmartAssistant; this model keeps the task labels and the
// provider presets ProviderPicker reads.
