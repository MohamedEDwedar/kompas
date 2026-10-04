import { secretStore } from './registry';

// Thin callers of the configured SecretStore (registry.ts); kept so importers change by nothing until the plain `secretStore()` replaces them.
export const getSecret = (key: string): Promise<string | null> => secretStore().get(key);
export const setSecret = (key: string, value: string): Promise<void> => secretStore().set(key, value);
export const deleteSecret = (key: string): Promise<void> => secretStore().delete(key);
