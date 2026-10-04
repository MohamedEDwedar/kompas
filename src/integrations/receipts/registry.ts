import type { ReceiptSource, SourceDescriptor } from './source';
import * as photo from './providers/photo';
import * as lidl from './providers/lidl';
import * as ah from './providers/ah';
import * as jumbo from './providers/jumbo';
import * as mail from './providers/mail';
import config from '../../../config/receipts.json';

// AGENTS.md §6: the one place that knows the adapters. config/receipts.json turns each on or off and orders them; a
// disabled adapter stays known (descriptorOf) so its stored receipts keep their name, but it neither syncs nor shows
// in Settings.
const ADAPTERS: { source: ReceiptSource; descriptor: SourceDescriptor }[] = [photo, lidl, ah, jumbo, mail].map((m) => ({ source: m.source, descriptor: m.descriptor }));
const byId = new Map(ADAPTERS.map((a) => [a.descriptor.id, a]));
for (const e of config.sources) if (!byId.has(e.id)) throw new Error(`config/receipts.json: no adapter for "${e.id}"`);
const enabled = config.sources.filter((e) => (e as { enabled?: boolean }).enabled !== false).map((e) => byId.get(e.id)!);

export const receiptSources = (): ReceiptSource[] => enabled.map((a) => a.source);
export const descriptors = (): SourceDescriptor[] => enabled.map((a) => a.descriptor);
export const descriptorOf = (id: string): SourceDescriptor | undefined => byId.get(id)?.descriptor;
export const sourceById = (id: string): ReceiptSource | undefined => byId.get(id)?.source;
export const isSourceId = (id: string): boolean => byId.has(id);

// What the app root and the sync loop need from the Jumbo adapter, re-exported so nothing outside providers/ imports it.
export { bridgeRegistry as jumboBridgeHost, BridgeUnavailable, HOME_URL as JUMBO_BRIDGE_URL } from './providers/jumbo/bridge';
