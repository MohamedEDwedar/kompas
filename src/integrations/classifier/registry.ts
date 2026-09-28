import { classifierConfig } from './config';
import { PROVIDERS, type ClassifierProvider } from './providers';

// Which adapter answers: config/classifier.json `provider`, looked up among the shipped adapters (providers/index.ts)
// and any registered at run time (a test's fake). Internal to the layer: call sites go through index.ts.

const registry = new Map<string, ClassifierProvider>(PROVIDERS.map((p) => [p.id, p]));

/** Adds (or replaces) an adapter under its id; `provider` in config/classifier.json still decides which one answers. */
export function registerProvider(p: ClassifierProvider): void {
  registry.set(p.id, p);
}

export function providerById(id: string): ClassifierProvider {
  const p = registry.get(id);
  if (!p) throw new Error(`classifier: no provider "${id}" (config/classifier.json); known: ${[...registry.keys()].join(', ')}`);
  return p;
}

export const activeProvider = (): ClassifierProvider => providerById(classifierConfig().provider);
