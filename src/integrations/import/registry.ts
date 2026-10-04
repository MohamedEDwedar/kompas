import type { IStatementImporter } from './types';
import { importer as camt053 } from './providers/camt053';
import { importer as mt940 } from './providers/mt940';
import { importer as csv } from './providers/csv';
import config from '../../../config/import.json';

// AGENTS.md §6: the one place that picks statement importers. config/import.json orders them; the first whose sniff
// accepts the head of the content reads it, so the order is the precedence.
const byId = new Map([camt053, mt940, csv].map((i) => [i.id, i]));
const seen = new Set<string>();
for (const e of config.importers) {
  if (!byId.has(e.id)) throw new Error(`config/import.json: no importer for "${e.id}"`);
  if (seen.has(e.id)) throw new Error(`config/import.json: duplicate importer "${e.id}"`);
  seen.add(e.id);
}
const ordered = config.importers.map((e) => byId.get(e.id)!);

export const importers = (): IStatementImporter[] => ordered;
export const importerOf = (id: string): IStatementImporter | null => byId.get(id) ?? null;
export function importerFor(content: string, forced?: string): IStatementImporter | null {
  if (forced) return ordered.find((i) => i.id === forced) ?? null;
  const head = content.slice(0, 4096);
  return ordered.find((i) => i.sniff(head)) ?? null;
}
