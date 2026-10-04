import { listMailAccounts } from '@/data/repos/mail';
import type { ReceiptSource, SourceDescriptor } from '../../source';

// Phase 7: mail in the receipt-source registry, so Settings → Bonnen lists it with the stores. Its purchases
// arrive through Phase 6c's own mail step (phone spec §7 step 3b); connecting lives in Settings → E-mail.
export const descriptor: SourceDescriptor = { id: 'mail', name: 'E-mail', shortName: 'E-mail', kind: 'mail', auth: 'email_api', merchantAliases: [] };

export const mailSource: ReceiptSource = {
  id: descriptor.id, displayName: descriptor.name, auth: descriptor.auth, merchantAliases: descriptor.merchantAliases,
  async login() {}, async logout() {},
  async health(db) {
    const connected = (await listMailAccounts(db)).filter((a) => a.status === 'connected');
    const last = connected.map((a) => a.lastSync).filter((s): s is string => !!s).sort().pop() ?? null;
    return { loggedIn: connected.length > 0, lastSyncAt: last, lastError: null, consecutiveFailures: 0 };
  },
  async listReceipts() { return []; },
  async getReceipt() { throw new Error('mail purchases arrive through the mail step'); },
};
export const source = mailSource;
