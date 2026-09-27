import type { ReceiptSource } from './source';
import { photoSource } from './photo';
import { lidlSource } from './lidl';

// Phase 7: the receipt sources, in Settings → Bonnen order after Foto. Lidl, AH and mail replace their stubs in
// the tasks that build them.
const stub = (id: ReceiptSource['id'], displayName: string, merchantAliases: string[]): ReceiptSource => ({
  id, displayName, auth: 'webview_oauth', merchantAliases,
  async login() { throw new Error('not implemented'); }, async logout() {},
  async health() { return { loggedIn: false, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }; },
  async listReceipts() { throw new Error('not implemented'); },
  async getReceipt() { throw new Error('not implemented'); },
});

export const receiptSources: ReceiptSource[] = [photoSource, lidlSource, stub('ah', 'Albert Heijn', ['albert heijn', 'ah']), { ...stub('mail', 'E-mail', []), auth: 'email_api' }];
export const sourceById = (id: string) => receiptSources.find((s) => s.id === id);
