import { translateConfig } from './config';
import { google } from './providers/google';
import type { Engine } from './types';

// Which adapter translates: config/translate.json `provider`, among the shipped adapters and any registered at run time (a
// test's fake). Only keys.ts and flow.ts call `engine().translate` (boundary.test.ts): every other way out is a mistake.
const registry = new Map<string, Engine>([[google.id, google]]);

export function registerEngine(e: Engine): void {
  registry.set(e.id, e);
}

export function engine(): Engine {
  const id = translateConfig().provider;
  const e = registry.get(id);
  if (!e) throw new Error(`translate: no provider "${id}" (config/translate.json); known: ${[...registry.keys()].join(', ')}`);
  return e;
}
