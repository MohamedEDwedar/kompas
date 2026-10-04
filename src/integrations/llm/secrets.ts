import { secretKey } from '@/integrations/secrets/keys';
import { secretStore } from '@/integrations/secrets/registry';

// API keys live only in the OS keystore (behind SecretStore), never in `settings`, logs or backups.
export async function getApiKey(providerId: string): Promise<string | null> {
  return secretStore().get(secretKey.llm(providerId));
}

// `null` (or an empty string) forgets the key.
export async function setApiKey(providerId: string, key: string | null): Promise<void> {
  if (key) await secretStore().set(secretKey.llm(providerId), key);
  else await secretStore().delete(secretKey.llm(providerId));
}
