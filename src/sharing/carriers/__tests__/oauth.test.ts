import { authorize, forget, token, tokenKey } from '../oauth';
import { CarrierAuthRequired, CarrierUnavailable } from '../types';
import config from '../../../../config/sharing.json';

const mockStore = new Map<string, string>();
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({
  get: async (k: string) => mockStore.get(k) ?? null,
  set: async (k: string, v: string) => { mockStore.set(k, v); },
  delete: async (k: string) => { mockStore.delete(k); },
}) }));
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: jest.fn() }));
const mockRequests: any[] = [];
const mockRefresh = jest.fn();
let mockPrompt: any = { type: 'success', params: { code: 'CODE' } };
jest.mock('expo-auth-session', () => ({
  ResponseType: { Code: 'code' },
  makeRedirectUri: (o: any) => o.native ?? 'kompas://x', // standalone builds return `native` as given
  AuthRequest: class { codeVerifier = 'VER'; constructor(o: any) { mockRequests.push(o); } promptAsync = async () => mockPrompt; },
  exchangeCodeAsync: async () => ({ accessToken: 'A1', refreshToken: 'R1', expiresIn: 3600 }),
  refreshAsync: (...a: any[]) => mockRefresh(...a),
}));

const drive = (config.carriers as any[]).find((c) => c.id === 'drive');
const realClient = drive.clientId;
beforeAll(() => { drive.clientId = 'test-client'; });
afterAll(() => { drive.clientId = realClient; });
beforeEach(() => { mockStore.clear(); mockRequests.length = 0; mockRefresh.mockReset(); mockPrompt = { type: 'success', params: { code: 'CODE' } }; });

test('authorize asks for the drive.file scope only and stores the token under share.token.drive', async () => {
  expect(await authorize('drive')).toBe(true);
  expect(mockRequests[0].scopes).toEqual(['https://www.googleapis.com/auth/drive.file']);
  expect(mockRequests[0].usePKCE).toBe(true);
  expect(tokenKey('drive')).toBe('share.token.drive');
  expect(JSON.parse(mockStore.get('share.token.drive')!).refreshToken).toBe('R1');
});

test('a cancelled consent stores nothing', async () => {
  mockPrompt = { type: 'cancel' };
  expect(await authorize('drive')).toBe(false);
  expect(mockStore.size).toBe(0);
});

test('token: fresh one as is; forced refresh keeps the refresh token; a refused refresh needs auth', async () => {
  await expect(token('drive')).rejects.toBeInstanceOf(CarrierAuthRequired);
  await authorize('drive');
  expect(await token('drive')).toBe('A1');
  expect(mockRefresh).not.toHaveBeenCalled();
  mockRefresh.mockResolvedValue({ accessToken: 'A2', expiresIn: 3600 });
  expect(await token('drive', true)).toBe('A2');
  expect(JSON.parse(mockStore.get('share.token.drive')!).refreshToken).toBe('R1');
  mockRefresh.mockRejectedValue(new Error('invalid_grant'));
  await expect(token('drive', true)).rejects.toBeInstanceOf(CarrierAuthRequired);
});

test('forget deletes the token; an unconfigured provider needs auth', async () => {
  await authorize('drive');
  await forget('drive');
  expect(mockStore.size).toBe(0);
  await expect(token('nope')).rejects.toBeInstanceOf(CarrierAuthRequired);
});

test('two refreshes at once make one exchange (Microsoft rotates refresh tokens: a second one would use a dead token)', async () => {
  mockStore.set(tokenKey('drive'), JSON.stringify({ accessToken: 'OLD', refreshToken: 'R1', expiresAt: 0 }));
  let release: (v: unknown) => void = () => {};
  mockRefresh.mockImplementation(() => new Promise((r) => { release = r; }));
  const a = token('drive', true);
  const b = token('drive', true);
  await new Promise((r) => setTimeout(r, 0));
  release({ accessToken: 'NEW', refreshToken: 'R2', expiresIn: 3600 });
  expect(await Promise.all([a, b])).toEqual(['NEW', 'NEW']);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

test('a refresh that fails for the network is CarrierUnavailable; only a refused grant needs the user', async () => {
  mockStore.set(tokenKey('drive'), JSON.stringify({ accessToken: 'OLD', refreshToken: 'R1', expiresAt: 0 }));
  mockRefresh.mockRejectedValue(new TypeError('Network request failed'));
  await expect(token('drive', true)).rejects.toBeInstanceOf(CarrierUnavailable);
  mockRefresh.mockRejectedValue(Object.assign(new Error('Token refused'), { code: 'invalid_grant' }));
  await expect(token('drive', true)).rejects.toBeInstanceOf(CarrierAuthRequired);
  mockRefresh.mockRejectedValue(Object.assign(new Error('x'), { status: 401 }));
  await expect(token('drive', true)).rejects.toBeInstanceOf(CarrierAuthRequired);
});

test('the consent request takes its extra parameters from the carrier config entry, none when it has none', async () => {
  drive.extraParams = { access_type: 'offline', prompt: 'consent' };
  await authorize('drive');
  expect(mockRequests[0].extraParams).toEqual({ access_type: 'offline', prompt: 'consent' });
  drive.extraParams = {};
  await authorize('drive');
  expect(mockRequests[1].extraParams).toEqual({});
  delete drive.extraParams; // no entry value: none
  await authorize('drive');
  expect(mockRequests[2].extraParams).toEqual({});
});
