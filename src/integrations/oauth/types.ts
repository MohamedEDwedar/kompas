export interface OAuthApp {
  clientId: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  revocationEndpoint?: string;
  scopes: string[];
  redirect: { scheme: string; path: string; native?: string };
  extraAuthParams?: Record<string, string>;
}
export interface OAuthTokens { accessToken: string; refreshToken: string | null; expiresAt: number; idToken: string | null }
export interface OAuthProvider {
  id: string;
  /** Opens the consent UI and returns tokens; null when the owner cancelled. */
  authorize(app: OAuthApp): Promise<OAuthTokens | null>;
  /** Throws OAuthRefreshRejected when the provider refused the grant, OAuthNetworkError when the request did not get through. */
  refresh(app: OAuthApp, refreshToken: string): Promise<OAuthTokens>;
  revoke?(app: OAuthApp, token: string): Promise<void>;
}
export class OAuthRefreshRejected extends Error { name = 'OAuthRefreshRejected'; constructor(public detail: string) { super('oauth: refresh rejected'); } }
export class OAuthDenied extends Error { name = 'OAuthDenied'; constructor(public detail: string) { super('oauth: denied'); } }
export class OAuthNetworkError extends Error { name = 'OAuthNetworkError'; }

/** Refresh a minute before the access token expires. */
export const needsRefresh = (t: { expiresAt: number }, now = Date.now()): boolean => t.expiresAt - now < 60_000;
/** The tokens' expiry from an `expires_in` (seconds; one hour when the provider says none). */
export const expiresAtFrom = (expiresIn?: number | null, now = Date.now()): number => now + (expiresIn ?? 3600) * 1000;
