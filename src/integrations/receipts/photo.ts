import type { ReceiptSource } from './source';

// The camera path (Phase 4): always on, nothing to log in to or sync.
export const photoSource: ReceiptSource = {
  id: 'photo', displayName: 'Foto', auth: 'none', merchantAliases: [],
  async login() {}, async logout() {},
  async health() { return { loggedIn: true, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }; },
  async listReceipts() { return []; },
  async getReceipt() { throw new Error('photo source has no remote receipts'); },
};
