export interface SecretStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  /** A missing key is not an error. */
  delete(key: string): Promise<void>;
}
/** Secrets larger than the keystore's per-value limit (the bank RSA key). Same contract, any size. */
export interface LargeSecretStore {
  get(name: string): Promise<string | null>;
  put(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}
export class SecretStoreError extends Error {
  name = 'SecretStoreError';
  constructor(public kind: 'unavailable' | 'locked' | 'failed', public cause?: unknown) { super(`secrets: ${kind}`); }
}
