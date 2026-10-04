import type { ComponentType } from 'react';
import type { Db } from '@/data/db';
import config from '../../../config/sharing.json';
import { getHousehold } from '../repo';
import { driveCarrier } from './drive';
import { fileCarrier } from './file';
import { PickerHost } from './drive/PickerHost';
import { oneDriveCarrier } from './onedrive';
import type { Carrier } from './types';

// The only module feature code imports carriers through. A carrier in config without an implementation here is hidden.
const IMPLEMENTED: Record<string, () => Carrier> = { file: () => fileCarrier(), drive: () => driveCarrier(), onedrive: () => oneDriveCarrier() };

const carriers = (): Carrier[] =>
  config.carriers.flatMap((c: { id: string; enabled?: boolean }) => (c.enabled !== false && IMPLEMENTED[c.id] ? [IMPLEMENTED[c.id]()] : []));

// A carrier that needs a screen mounted at the app root (a picker) names it here; Hosts.tsx mounts those of enabled carriers.
const HOSTS: Record<string, ComponentType> = { drive: PickerHost };

/** The one carrier lookup: the enabled carrier with this id, the first enabled one when there is none to ask for. */
const defaultCarrier = (): Carrier | null => carriers()[0] ?? null;

export const registry = {
  carriers,
  carrierById: (id: string): Carrier | undefined => carriers().find((c) => c.id === id),
  defaultCarrier,
  hosts: (): ComponentType[] => carriers().flatMap((c) => (HOSTS[c.id] ? [HOSTS[c.id]] : [])),
};

/** How a carrier looks in Settings and its sheet: from config/sharing.json (the demo's Wi-Fi row is a design preview, not a carrier). */
export interface CarrierInfo { id: string; label: string; icon: string; hue: string; rowHue: string; sub: string; chip?: string }
const PREVIEW: CarrierInfo = { id: 'wifi', label: 'Same Wi-Fi', icon: 'wifi', hue: 'abonnementen', rowHue: 'vers', sub: 'Sync directly when both phones are on the same network.' };
export const carrierInfo = (id: string): CarrierInfo | undefined =>
  id === PREVIEW.id ? PREVIEW : (config.carriers as Array<Partial<CarrierInfo> & { id: string }>).find((c) => c.id === id && c.label) as CarrierInfo | undefined;

/** The household's chosen carrier, or the first enabled one (the file) before a choice is stored. */
export async function householdCarrier(db: Db): Promise<Carrier | null> {
  const h = await getHousehold(db);
  return h ? (registry.carrierById(h.carrier ?? '') ?? defaultCarrier()) : null;
}

// The file carrier's user actions, for the screens that drive them (Send changes, the invite as a file, open-with).
export { exportChanges, exportInvite, importFile, openIncoming, previewFile } from './file';
export type { Incoming } from './file';
