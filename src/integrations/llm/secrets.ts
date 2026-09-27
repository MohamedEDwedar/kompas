import * as SecureStore from 'expo-secure-store';

// API keys live only in the OS keystore (expo-secure-store), never in `settings`, logs or backups.
const keyFor = (providerId: string) => `llm.key.${providerId}`;

export async function getApiKey(providerId: string): Promise<string | null> {
  return SecureStore.getItemAsync(keyFor(providerId));
}

// `null` (or an empty string) forgets the key.
export async function setApiKey(providerId: string, key: string | null): Promise<void> {
  if (key) await SecureStore.setItemAsync(keyFor(providerId), key);
  else await SecureStore.deleteItemAsync(keyFor(providerId));
}
