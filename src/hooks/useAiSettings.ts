import { readSecretOrNull } from '@/integrations/secrets/readOrNull';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Db } from '@/data/db';
import { getDb } from '@/data/db';
import { getModelKey, listModels, ModelError, pickRecommended, presets, rememberModels, setModelKey, setTaskConfig, type ModelTask, type Preset } from '@/integrations/model';
import { listUncategorised } from '@/data/repos/transactions';
import { postProcessNew } from '@/services/sync/postProcess';
import { log } from '@/lib/log';
import { invalidate, qk } from './queryKeys';

export type SaveProviderInput = { task: ModelTask | 'default'; providerId: string; baseUrl: string; model: string; apiKey?: string };
export type SaveProviderResult = { models: string[] } | { error: ModelError['code'] };

// ProviderPicker's Opslaan (Phase 1 Task 9). A newly typed key is first checked against the provider's model list —
// a rejected key stores nothing — then kept in SecureStore; an empty model field takes the preset's
// recommended model from that list. The task config goes to settings (`ai.<task>`).
export async function saveProviderChoice(db: Db, i: SaveProviderInput): Promise<SaveProviderResult> {
  let models: string[] = [];
  let model = i.model.trim();
  if (i.apiKey?.trim()) {
    try {
      models = await listModels(i.providerId, i.baseUrl, i.apiKey.trim());
    } catch (e) {
      return { error: e instanceof ModelError ? e.code : 'network' };
    }
    await setModelKey(i.providerId, i.apiKey.trim());
    await rememberModels(db, i.providerId, models);
    if (!model) model = pickRecommended(models, presets().find((p) => p.id === i.providerId)?.recommended.text ?? []) ?? models[0] ?? '';
  }
  await setTaskConfig(db, i.task, { providerId: i.providerId, baseUrl: i.baseUrl, model });
  return { models };
}

// After a working key lands, the rows an earlier import left uncategorised get their turn (the prototype has
// no "Categoriseer opnieuw" button; plan Task 9 Step 4).
export async function recategoriseOpenRows(db: Db): Promise<void> {
  const open = await listUncategorised(db);
  if (open.length) await postProcessNew(db, open.map((r) => r.id));
}

// "sk-••••4f2a": the stored key's own prefix and last four characters, never the key itself.
const mask = (k: string) => `${k.slice(0, 3)}••••${k.slice(-4)}`;

export function useAiSettings(): { presets: Preset[]; maskedKey(providerId: string): string | null; saveProvider(i: SaveProviderInput): Promise<SaveProviderResult> } {
  const client = useQueryClient();
  const all = presets();
  const { data: keys } = useQuery({
    queryKey: [qk.aiKeys],
    queryFn: async () => Object.fromEntries(await Promise.all(all.map(async (p) => [p.id, await readSecretOrNull('model key', () => getModelKey(p.id))] as const))),
  });
  return {
    presets: all,
    maskedKey: (id) => (keys?.[id] ? mask(keys[id]!) : null),
    saveProvider: async (i) => {
      const db = getDb();
      const r = await saveProviderChoice(db, i);
      await invalidate(client, 'aiSettings');
      if ('models' in r && i.apiKey) recategoriseOpenRows(db).then(() => invalidate(client, 'recategorise')).catch((e) => log.warn('recategorise failed', String(e)));
      return r;
    },
  };
}
