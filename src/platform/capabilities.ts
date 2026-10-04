import cfg from '../../config/platform.json';
import { runtime } from './runtime';

export { runtime };
export interface Capabilities { backup: boolean; camera: boolean; webViewLogin: boolean; backgroundSync: boolean; batteryExemption: boolean; localNotifications: boolean; share: boolean }

const native = !runtime.isWeb;
const base: Capabilities = {
  backup: native, camera: native, webViewLogin: native, backgroundSync: native,
  batteryExemption: runtime.os === 'android', localNotifications: native, share: native,
};
// config/platform.json can only switch a capability OFF (a kill switch): `true` never enables what the platform lacks.
const overlay: Partial<Capabilities> = cfg.capabilities;
export const capabilities: Capabilities = Object.fromEntries(
  (Object.keys(base) as (keyof Capabilities)[]).map((k) => [k, base[k] && (overlay[k] ?? true)]),
) as unknown as Capabilities;
