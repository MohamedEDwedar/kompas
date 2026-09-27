import raw from '../../../config/providers.json';
import { LlmError } from './openaiCompatible';

// Provider presets (phone spec §4.2a). config/providers.json keeps the snake_case shape Settings → AI and
// ProviderPicker already read (closeout C); this maps it to the adapter's camelCase Preset.
export interface Preset { id: string; displayName: string; baseUrl: string; keyHint: string; policyUrl: string; modelsEndpoint: boolean; recommended: { text: string[]; vision: string[] } }

export function presets(): Preset[] {
  return raw.map((p) => ({ id: p.id, displayName: p.displayName, baseUrl: p.base_url, keyHint: p.key_hint, policyUrl: p.policy_url, modelsEndpoint: p.models_endpoint, recommended: p.recommended }));
}

// GET {baseUrl}/models with the bearer key → the model ids. 401/403 is a bad key; anything else unreachable.
export async function listModels(baseUrl: string, apiKey: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/models`, { headers: { authorization: `Bearer ${apiKey}` } });
  } catch (e) {
    throw new LlmError('network', String(e));
  }
  if (res.status === 401 || res.status === 403) throw new LlmError('auth');
  if (!res.ok) throw new LlmError('network', String(res.status));
  const j = (await res.json().catch((e: unknown) => { throw new LlmError('network', `non-JSON reply: ${String(e).slice(0, 80)}`); })) as { data?: { id?: unknown }[] };
  return (j.data ?? []).map((m) => String(m.id ?? '')).filter(Boolean);
}

// The first model whose id contains one of the patterns, in pattern order ("chat" before "flash").
export function pickRecommended(models: string[], patterns: string[]): string | null {
  for (const p of patterns) {
    const hit = models.find((m) => m.toLowerCase().includes(p.toLowerCase()));
    if (hit) return hit;
  }
  return null;
}
