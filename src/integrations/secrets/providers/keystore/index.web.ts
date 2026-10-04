import { SecretStoreError, type SecretStore } from '../../types';

// The web build (the demo) has no keystore: a write fails loud instead of pretending to keep a secret, a read finds nothing.
export const keystore: SecretStore = {
  get: async () => null,
  set: async () => { throw new SecretStoreError('unavailable'); },
  delete: async () => {},
};
