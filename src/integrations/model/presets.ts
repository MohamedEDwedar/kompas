import raw from '../../../config/providers.json';
import { adapterFor } from './providers/registry';

// Provider presets (phone spec §4.2a). config/providers.json keeps the snake_case shape Settings → AI and
// ProviderPicker read (closeout C); this maps it to camelCase. `api` names the adapter that speaks to the preset
// (providers/registry.ts); a stored choice whose provider is not a preset uses the OpenAI-compatible one.
export interface Preset { id: string; displayName: string; api: string; baseUrl: string; keyHint: string; policyUrl: string; modelsEndpoint: boolean; recommended: { text: string[]; vision: string[] } }

export const DEFAULT_API = 'openai-compatible';

export function presets(): Preset[] {
  return raw.map((p) => ({ id: p.id, displayName: p.displayName, api: (p as { api?: string }).api ?? DEFAULT_API, baseUrl: p.base_url, keyHint: p.key_hint, policyUrl: p.policy_url, modelsEndpoint: p.models_endpoint, recommended: p.recommended }));
}

/** The adapter kind for a provider id. */
export function apiOf(providerId: string): string {
  return presets().find((p) => p.id === providerId)?.api ?? DEFAULT_API;
}

/** The model ids the provider's endpoint offers for this key (ModelError auth or network when it cannot tell). */
export async function listModels(providerId: string, baseUrl: string, apiKey: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  return adapterFor(apiOf(providerId)).listModels(baseUrl, apiKey, fetchImpl);
}

// The first model whose id contains one of the patterns, in pattern order ("chat" before "flash").
export function pickRecommended(models: string[], patterns: string[]): string | null {
  for (const p of patterns) {
    const hit = models.find((m) => m.toLowerCase().includes(p.toLowerCase()));
    if (hit) return hit;
  }
  return null;
}
