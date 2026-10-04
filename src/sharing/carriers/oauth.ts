import { secretStore } from '@/integrations/secrets/registry';
import { oauthFlow } from '@/integrations/oauth/registry';
import { needsRefresh, OAuthRefreshRejected, type OAuthApp, type OAuthTokens } from '@/integrations/oauth/types';
import { tokenKey } from './tokens';
export { tokenKey };
import config from '../../../config/sharing.json';
import { CarrierAuthRequired, CarrierUnavailable } from './types';

// The cloud carriers' (Drive, OneDrive) token store on the neutral OAuthProvider (src/integrations/oauth): no client secret. The token
// lives in SecureStore under `share.token.<provider>`; the access token is refreshed a minute before it expires. Provider settings come
// from config/sharing.json (the carrier entry with that id). Never logs a token or a code.
oauthFlow('browser'); // loads the flow now: it completes a consent redirect the browser hands back to the app (as this module did at import)

export type OAuthConfig = { clientId: string; authorizationEndpoint: string; tokenEndpoint: string; redirectUri: string; scopes: string[]; extraParams?: Record<string, string> };
type Stored = { accessToken: string; refreshToken: string; expiresAt: number };

export function providerConfig(provider: string): OAuthConfig {
  const c = (config.carriers as { id: string }[]).find((x) => x.id === provider) as (Partial<OAuthConfig> & { id: string }) | undefined;
  if (!c?.clientId) throw new CarrierAuthRequired(`no OAuth client for ${provider}`);
  return c as OAuthConfig;
}

/** The carrier's config entry as an OAuthApp. `native` is the one literal the consent screen is registered with: standalone and
 *  dev-client builds use it as is. Expo Go and the web build derive their own URL there, which the consent refuses; the carriers
 *  are disabled in those builds. */
function appOf(c: OAuthConfig): OAuthApp {
  const i = c.redirectUri.indexOf(':');
  return {
    clientId: c.clientId, authorizationEndpoint: c.authorizationEndpoint, tokenEndpoint: c.tokenEndpoint, scopes: c.scopes,
    redirect: { scheme: c.redirectUri.slice(0, i), path: c.redirectUri.slice(i + 1).replace(/^\/+/, ''), native: c.redirectUri },
    extraAuthParams: c.extraParams ?? {},
  };
}

const toStored = (t: OAuthTokens, keep = ''): Stored => ({ accessToken: t.accessToken, refreshToken: t.refreshToken ?? keep, expiresAt: t.expiresAt });

/** Opens the consent page; stores the token. False when the user cancelled. */
export async function authorize(provider: string): Promise<boolean> {
  const tok = await oauthFlow('browser').authorize(appOf(providerConfig(provider)));
  if (!tok) return false;
  await secretStore().set(tokenKey(provider), JSON.stringify(toStored(tok)));
  return true;
}

// One refresh in flight per provider: Microsoft rotates the refresh token, so a second exchange would spend a dead one.
const refreshing = new Map<string, Promise<string>>();

async function refreshNow(provider: string, t: Stored): Promise<string> {
  const c = providerConfig(provider);
  try {
    const next = toStored(await oauthFlow('browser').refresh(appOf(c), t.refreshToken), t.refreshToken);
    await secretStore().set(tokenKey(provider), JSON.stringify(next));
    return next.accessToken;
  } catch (e) {
    // Only a refused grant needs the owner; offline (or a storage fault) is not "sign in again".
    throw e instanceof OAuthRefreshRejected ? new CarrierAuthRequired('refresh refused') : new CarrierUnavailable('token refresh failed');
  }
}

/** A valid access token (`refresh` forces a refresh: the API said 401). No token or a refused refresh: CarrierAuthRequired. */
export async function token(provider: string, refresh = false): Promise<string> {
  const pending = refreshing.get(provider);
  if (pending) return pending;
  const raw = await secretStore().get(tokenKey(provider));
  if (!raw) throw new CarrierAuthRequired('not signed in');
  const t = JSON.parse(raw) as Stored;
  if (!refresh && !needsRefresh(t)) return t.accessToken;
  const again = refreshing.get(provider); // another caller started one while the secret was read
  if (again) return again;
  const p = refreshNow(provider, t).finally(() => refreshing.delete(provider));
  refreshing.set(provider, p);
  return p;
}

export const forget = (provider: string): Promise<void> => secretStore().delete(tokenKey(provider));
