import type { SourceDescriptor } from './source';
import { descriptor as photo } from './providers/photo/descriptor';
import { descriptor as lidl } from './providers/lidl/descriptor';
import { descriptor as ah } from './providers/ah/descriptor';
import { descriptor as jumbo } from './providers/jumbo/descriptor';
import { descriptor as mail } from './providers/mail/descriptor';
import config from '../../../config/receipts.json';

// AGENTS.md §6: the adapters' descriptors as pure data (no React, no storage, no repos), safe for the data layer to
// import. config/receipts.json turns each on or off and orders them; a disabled adapter stays known (descriptorOf)
// so its stored receipts keep their name and chain, but it neither syncs nor shows in Settings.
const ALL: SourceDescriptor[] = [photo, lidl, ah, jumbo, mail];
const byId = new Map(ALL.map((d) => [d.id, d]));
const seen = new Set<string>();
for (const e of config.sources) {
  if (!byId.has(e.id)) throw new Error(`config/receipts.json: no adapter for "${e.id}"`);
  if (seen.has(e.id)) throw new Error(`config/receipts.json: duplicate source "${e.id}"`);
  seen.add(e.id);
}
const enabled = config.sources.filter((e) => (e as { enabled?: boolean }).enabled !== false).map((e) => byId.get(e.id)!);
const enabledIds = new Set(enabled.map((d) => d.id));

export const descriptors = (): SourceDescriptor[] => enabled;
export const allDescriptors = (): SourceDescriptor[] => ALL;
/** ANY known adapter, enabled or not. */
export const descriptorOf = (id: string): SourceDescriptor | undefined => byId.get(id);
/** An enabled source id. */
export const isSourceId = (id: string): boolean => enabledIds.has(id);
