import type { LargeSecretStore, SecretStore } from '../../types';

export function createMemory(seed: Record<string, string> = {}): SecretStore & LargeSecretStore {
  const m = new Map(Object.entries(seed));
  return {
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => { m.set(k, v); },
    put: async (k, v) => { m.set(k, v); },
    delete: async (k) => { m.delete(k); },
  };
}
export const memory = createMemory();
