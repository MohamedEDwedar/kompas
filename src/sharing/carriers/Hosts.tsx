import config from '../../../config/sharing.json';
import { PickerHost } from './drive/PickerHost';

const enabled = (id: string) => config.carriers.some((c: { id: string; enabled?: boolean }) => c.id === id && c.enabled !== false);

/** The carriers' screen hosts, mounted once at the app root (like ReceiptSourceHosts): only those of enabled carriers. */
export function CarrierHosts() {
  return enabled('drive') ? <PickerHost /> : null;
}
