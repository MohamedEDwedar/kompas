import { ModelError } from '../types';
import { openaiCompatible } from './openaiCompatible';
import type { ModelProvider } from './types';

// The adapters by `api` kind (config/providers.json). A new provider API is one adapter file plus one line here.
const builtIn: ModelProvider[] = [openaiCompatible];
const adapters = new Map<string, ModelProvider>(builtIn.map((a) => [a.api, a]));

/** Registers (or replaces) the adapter for its `api` kind. */
export function registerProvider(p: ModelProvider): void {
  adapters.set(p.api, p);
}

/** Removes an adapter registered at runtime (tests); the built-in ones stay. */
export function unregisterProvider(api: string): void {
  if (!builtIn.some((a) => a.api === api)) adapters.delete(api);
}

export function adapterFor(api: string): ModelProvider {
  const a = adapters.get(api);
  if (!a) throw new ModelError('not-configured', `no adapter for api ${api}`);
  return a;
}
