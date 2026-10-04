import type { ReceiptSource, SourceDescriptor } from '../../source';

export const descriptor: SourceDescriptor = { id: 'photo', name: 'Photo', shortName: 'Photo', kind: 'photo', auth: 'none', merchantAliases: [] };

// The camera path (Phase 4): always on, nothing to log in to or sync.
export const photoSource: ReceiptSource = {
  id: descriptor.id, displayName: 'Foto', auth: descriptor.auth, merchantAliases: descriptor.merchantAliases,
  async login() {}, async logout() {},
  async health() { return { loggedIn: true, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }; },
  async listReceipts() { return []; },
  async getReceipt() { throw new Error('photo source has no remote receipts'); },
};
export const source = photoSource;
