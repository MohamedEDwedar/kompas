import * as SecureStore from 'expo-secure-store';
import { SecretStoreError, type SecretStore } from '../../types';

// No options are passed, exactly as before: the Android keystore alias and the values on existing phones keep reading.
const wrap = async <T>(run: () => Promise<T>): Promise<T> => {
  try { return await run(); } catch (e) { throw new SecretStoreError('failed', e); }
};
export const keystore: SecretStore = {
  get: (k) => wrap(() => SecureStore.getItemAsync(k)),
  set: (k, v) => wrap(() => SecureStore.setItemAsync(k, v)),
  delete: (k) => wrap(() => SecureStore.deleteItemAsync(k)),
};
