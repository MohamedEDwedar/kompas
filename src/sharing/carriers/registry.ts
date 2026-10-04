import type { Db } from '@/data/db';
import config from '../../../config/sharing.json';
import { getHousehold } from '../repo';
import { driveCarrier } from './drive';
import { fileCarrier } from './file';
import { oneDriveCarrier } from './onedrive';
import type { Carrier } from './types';

// The only module feature code imports carriers through. A carrier in config without an implementation here is hidden.
const IMPLEMENTED: Record<string, () => Carrier> = { file: () => fileCarrier(), drive: () => driveCarrier(), onedrive: () => oneDriveCarrier() };

const carriers = (): Carrier[] =>
  config.carriers.flatMap((c: { id: string; enabled?: boolean }) => (c.enabled !== false && IMPLEMENTED[c.id] ? [IMPLEMENTED[c.id]()] : []));

export const registry = { carriers, carrierById: (id: string): Carrier | undefined => carriers().find((c) => c.id === id) };

/** The household's chosen carrier, or the first enabled one (the file) before a choice is stored. */
export async function householdCarrier(db: Db): Promise<Carrier | null> {
  const h = await getHousehold(db);
  return h ? (registry.carrierById(h.carrier ?? '') ?? registry.carriers()[0] ?? null) : null;
}

// The file carrier's user actions, for the screens that drive them (Send changes, the invite as a file, open-with).
export { exportChanges, exportInvite, importFile, openIncoming, previewFile } from './file';
export type { Incoming } from './file';
export { CarrierHosts } from './Hosts';
