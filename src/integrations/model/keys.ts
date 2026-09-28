import { getApiKey, setApiKey } from '@/integrations/llm/secrets';

// A provider's API key, in the OS keystore under its old name (`llm.key.<providerId>`, llm/secrets.ts, which also
// keeps the TypeSafe key). Never in settings, logs or backups.
export const getModelKey = (providerId: string): Promise<string | null> => getApiKey(providerId);
/** `null` (or '') forgets the key. */
export const setModelKey = (providerId: string, key: string | null): Promise<void> => setApiKey(providerId, key);
