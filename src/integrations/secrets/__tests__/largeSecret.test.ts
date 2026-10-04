import { randomBytes } from 'crypto';
import { decryptGcm, encryptGcm } from '../providers/encrypted-file';
import { largeSecretStore, secretStore } from '../registry';

const putLargeSecret = (n: string, v: string) => largeSecretStore().put(n, v);
const getLargeSecret = (n: string) => largeSecretStore().get(n);
const deleteLargeSecret = (n: string) => largeSecretStore().delete(n);
const setSecret = (k: string, v: string) => secretStore().set(k, v);
const getSecret = (k: string) => secretStore().get(k);
const deleteSecret = (k: string) => secretStore().delete(k);

// In-memory keystore and documents folder.
const mockStore = new Map<string, string>();
const mockFiles = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { mockStore.set(k, v); },
  deleteItemAsync: async (k: string) => { mockStore.delete(k); },
}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/').replace(/\/+/g, '/'); }
    get exists() { return mockFiles.has(this.uri); }
    write(s: string) { mockFiles.set(this.uri, s); }
    text() { return Promise.resolve(mockFiles.get(this.uri)!); }
    delete() { mockFiles.delete(this.uri); }
  }
  class Directory { uri: string; constructor(...parts: (string | { uri: string })[]) { this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/'); } get exists() { return true; } create() {} }
  return { File, Directory, Paths: { document: { uri: 'docs' } } };
});

beforeEach(() => { mockStore.clear(); mockFiles.clear(); });

test('round trip and tamper detection', () => {
  const key = new Uint8Array(randomBytes(32));
  const pem = '-----BEGIN PRIVATE KEY-----\nMIIEv…\n-----END PRIVATE KEY-----';
  const enc = encryptGcm(key, pem);
  expect(decryptGcm(key, enc)).toBe(pem);
  const bad = JSON.parse(enc);
  bad.content = bad.content.slice(0, -2) + (bad.content.endsWith('AA') ? 'BA' : 'AA');
  expect(() => decryptGcm(key, JSON.stringify(bad))).toThrow();
  expect(() => decryptGcm(new Uint8Array(randomBytes(32)), enc)).toThrow();
  expect(JSON.parse(enc).iv).not.toBe(JSON.parse(encryptGcm(key, pem)).iv); // a fresh nonce every time
});

test('a large secret is stored encrypted under documents/secrets with a keystore AES key', async () => {
  await putLargeSecret('eb.key', 'PEM');
  expect(mockStore.get('secrets.aesKey')).toHaveLength(44); // 32 bytes, base64
  const [path, body] = [...mockFiles][0];
  expect(path).toBe('docs/secrets/eb.key.enc');
  expect(body).not.toContain('PEM');
  expect(await getLargeSecret('eb.key')).toBe('PEM');
  await deleteLargeSecret('eb.key');
  expect(await getLargeSecret('eb.key')).toBeNull();
});

test('the keystore wrapper sets, reads and forgets', async () => {
  await setSecret('eb.applicationId', 'app-1');
  expect(await getSecret('eb.applicationId')).toBe('app-1');
  await deleteSecret('eb.applicationId');
  expect(await getSecret('eb.applicationId')).toBeNull();
});
