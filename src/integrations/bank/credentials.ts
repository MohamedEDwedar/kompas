import { secretStore, largeSecretStore } from '@/integrations/secrets/registry';
import { LARGE, secretKey } from '@/integrations/secrets/keys';
import { defaultAggregator } from './registry';
import type { BankAggregator } from './types';

// The owner's application at the aggregator (DECISIONS #2): its id in the keystore, its RSA key encrypted in
// documents/secrets. Neither is ever logged, synced or backed up.
export const EB_APP_ID = secretKey.bankApplicationId;
export const EB_KEY = LARGE.bankKey;

/** The stored id and key, each null when missing (a failed read counts as missing). */
export async function storedParts(): Promise<{ id: string | null; key: string | null }> {
  const [id, key] = await Promise.all([secretStore().get(EB_APP_ID).catch(() => null), largeSecretStore().get(EB_KEY).catch(() => null)]);
  return { id, key };
}

/** The aggregator for the stored application, or null when it is not set up on this phone (the bank step skips). */
export async function aggregatorFromStore(deps: { fetch: typeof fetch; now: () => Date }): Promise<BankAggregator | null> {
  const { id, key } = await storedParts();
  return id && key ? defaultAggregator({ ...deps, credentials: async () => ({ applicationId: id, privateKeyPem: key }) }) : null;
}
