import type { ReceiptSource } from './source';
import * as photo from './providers/photo';
import * as lidl from './providers/lidl';
import * as ah from './providers/ah';
import * as jumbo from './providers/jumbo';
import * as mail from './providers/mail';
import { descriptors } from './descriptors';

// AGENTS.md §6: the one place that knows the adapters (descriptors.ts holds their data only; the data layer imports
// that, never this).
export { allDescriptors, descriptorOf, descriptors, isSourceId } from './descriptors';

const SOURCES = new Map<string, ReceiptSource>([photo, lidl, ah, jumbo, mail].map((m) => [m.source.id, m.source]));
export const receiptSources = (): ReceiptSource[] => descriptors().map((d) => SOURCES.get(d.id)!);
export const sourceById = (id: string): ReceiptSource | undefined => SOURCES.get(id);
