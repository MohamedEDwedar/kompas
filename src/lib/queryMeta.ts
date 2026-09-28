import type { QueryClient } from '@tanstack/react-query';

// What a query's model holds, for the digits choice (Settings → Language & theme; review M2, AGENTS.md §7). A query whose
// model carries text formatted for the owner — amounts, counts, days and times in the owner's digits — declares FORMATTED;
// a query whose answer is worded by a model (narration, the plan explanation) declares MODEL_PROSE. A new digits choice
// refreshes exactly the FORMATTED ones and never asks a model again. src/lib/__tests__/queryMeta.test.ts fails when a query
// keyed by the language declares neither.
export const FORMATTED = { formatted: true } as const;
export const MODEL_PROSE = { modelProse: true } as const;

export function refreshFormatted(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ predicate: (q) => q.meta?.formatted === true });
}
