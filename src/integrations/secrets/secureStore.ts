import * as SecureStore from 'expo-secure-store';

// Small secrets in the OS keystore (never in `settings`, logs or backups). Phase 5 keys:
// 'eb.applicationId', 'eb.session.<connectionId>', 'secrets.aesKey'.
export async function getSecret(key: string): Promise<string | null> {
  return SecureStore.getItemAsync(key);
}
export async function setSecret(key: string, value: string): Promise<void> {
  await SecureStore.setItemAsync(key, value);
}
export async function deleteSecret(key: string): Promise<void> {
  await SecureStore.deleteItemAsync(key);
}
