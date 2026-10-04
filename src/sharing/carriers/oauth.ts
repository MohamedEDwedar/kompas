import * as WebBrowser from 'expo-web-browser';
import { deleteSecret, getSecret, setSecret } from '@/integrations/secrets/secureStore';
import config from '../../../config/sharing.json';
import { CarrierAuthRequired, CarrierUnavailable } from './types';

// A minimal OAuth 2 + PKCE flow for the cloud carriers (Drive, OneDrive): no client secret. The token lives in SecureStore under
// `share.token.<provider>`; the access token is refreshed a minute before it expires. Provider settings come from config/sharing.json
// (the carrier entry with that id). Never logs a token or a code. ponytail: the neutral OAuthProvider (STATUS "Not started" 1) absorbs this.
WebBrowser.maybeCompleteAuthSession();

export type OAuthConfig = { clientId: string; authorizationEndpoint: string; tokenEndpoint: string; redirectUri: string; scopes: string[]; extraParams?: Record<string, string> };
// ponytail: until every carrier entry in config/sharing.json has `extraParams`, Drive keeps the offline-access pair it always asked for; drop this when the config has it.
const LEGACY_EXTRA: Record<string, Record<string, string>> = { drive: { access_type: 'offline', prompt: 'consent' } };
type Stored = { accessToken: string; refreshToken: string; expiresAt: number };

export const tokenKey = (provider: string) => `share.token.${provider}`;
const needsRefresh = (t: Stored, now = Date.now()) => t.expiresAt - now < 60_000;
const authSession = () => require('expo-auth-session') as typeof import('expo-auth-session');

export function providerConfig(provider: string): OAuthConfig {
  const c = (config.carriers as { id: string }[]).find((x) => x.id === provider) as (Partial<OAuthConfig> & { id: string }) | undefined;
  if (!c?.clientId) throw new CarrierAuthRequired(`no OAuth client for ${provider}`);
  return c as OAuthConfig;
}

const toStored = (t: { accessToken: string; refreshToken?: string | null; expiresIn?: number | null }, keep = ''): Stored =>
  ({ accessToken: t.accessToken, refreshToken: t.refreshToken ?? keep, expiresAt: Date.now() + (t.expiresIn ?? 3600) * 1000 });

/** Opens the consent page; stores the token. False when the user cancelled. */
export async function authorize(provider: string): Promise<boolean> {
  const c = providerConfig(provider);
  const { AuthRequest, ResponseType, exchangeCodeAsync } = authSession();
  const request = new AuthRequest({
    clientId: c.clientId, scopes: c.scopes, redirectUri: c.redirectUri, responseType: ResponseType.Code, usePKCE: true,
    extraParams: c.extraParams ?? LEGACY_EXTRA[provider] ?? {},
  });
  const res = await request.promptAsync({ authorizationEndpoint: c.authorizationEndpoint });
  if (res.type !== 'success') return false;
  const tok = await exchangeCodeAsync(
    { clientId: c.clientId, code: res.params.code, redirectUri: c.redirectUri, extraParams: { code_verifier: request.codeVerifier ?? '' } },
    { tokenEndpoint: c.tokenEndpoint },
  );
  await setSecret(tokenKey(provider), JSON.stringify(toStored(tok)));
  return true;
}

// One refresh in flight per provider: Microsoft rotates the refresh token, so a second exchange would spend a dead one.
const refreshing = new Map<string, Promise<string>>();

/** The provider said no (an OAuth error body or a 400/401), as opposed to the request not getting through. */
const refused = (e: unknown): boolean => {
  const x = e as { code?: unknown; status?: unknown; message?: unknown } | null;
  return /invalid_grant|invalid_client|invalid_token|unauthorized_client|access_denied/i.test(`${x?.code ?? ''} ${x?.message ?? ''}`) || x?.status === 400 || x?.status === 401;
};

async function refreshNow(provider: string, t: Stored): Promise<string> {
  const c = providerConfig(provider);
  try {
    const r = await authSession().refreshAsync({ clientId: c.clientId, refreshToken: t.refreshToken, scopes: c.scopes }, { tokenEndpoint: c.tokenEndpoint });
    const next = toStored(r, t.refreshToken);
    await setSecret(tokenKey(provider), JSON.stringify(next));
    return next.accessToken;
  } catch (e) {
    throw refused(e) ? new CarrierAuthRequired('refresh refused') : new CarrierUnavailable('token refresh failed'); // offline is not "sign in again"
  }
}

/** A valid access token (`refresh` forces a refresh: the API said 401). No token or a refused refresh: CarrierAuthRequired. */
export async function token(provider: string, refresh = false): Promise<string> {
  const pending = refreshing.get(provider);
  if (pending) return pending;
  const raw = await getSecret(tokenKey(provider));
  if (!raw) throw new CarrierAuthRequired('not signed in');
  const t = JSON.parse(raw) as Stored;
  if (!refresh && !needsRefresh(t)) return t.accessToken;
  const again = refreshing.get(provider); // another caller started one while the secret was read
  if (again) return again;
  const p = refreshNow(provider, t).finally(() => refreshing.delete(provider));
  refreshing.set(provider, p);
  return p;
}

export const forget = (provider: string): Promise<void> => deleteSecret(tokenKey(provider));
