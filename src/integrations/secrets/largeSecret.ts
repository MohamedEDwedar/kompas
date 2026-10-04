import { largeSecretStore } from './registry';

export { decryptGcm, encryptGcm } from './providers/encrypted-file';
export const putLargeSecret = (name: string, value: string): Promise<void> => largeSecretStore().put(name, value);
export const getLargeSecret = (name: string): Promise<string | null> => largeSecretStore().get(name);
export const deleteLargeSecret = (name: string): Promise<void> => largeSecretStore().delete(name);
