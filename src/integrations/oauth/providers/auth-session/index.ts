import * as WebBrowser from 'expo-web-browser';
import { OAuthNetworkError, OAuthRefreshRejected, expiresAtFrom, type OAuthApp, type OAuthProvider, type OAuthTokens } from '../../types';

// The system-browser flow (expo-auth-session): code flow with PKCE S256, no client secret. Never logs a token or a code.
WebBrowser.maybeCompleteAuthSession();
// Required lazily: the web build and the registry's module graph load expo-auth-session only when a consent is asked for.
const sdk = () => require('expo-auth-session') as typeof import('expo-auth-session');

/** The provider said no (an OAuth error body or a 400/401), as opposed to the request not getting through. */
const refused = (e: unknown): boolean => {
  const x = e as { code?: unknown; status?: unknown; message?: unknown } | null;
  return /invalid_grant|invalid_client|invalid_token|unauthorized_client|access_denied/i.test(`${x?.code ?? ''} ${x?.message ?? ''}`) || x?.status === 400 || x?.status === 401;
};
const tokensOf = (t: { accessToken: string; refreshToken?: string | null; expiresIn?: number | null; idToken?: string | null }): OAuthTokens =>
  ({ accessToken: t.accessToken, refreshToken: t.refreshToken ?? null, expiresAt: expiresAtFrom(t.expiresIn), idToken: t.idToken ?? null });

export const authSession: OAuthProvider = {
  id: 'auth-session',
  async authorize(app: OAuthApp) {
    const { AuthRequest, ResponseType, makeRedirectUri, exchangeCodeAsync } = sdk();
    const redirectUri = makeRedirectUri(app.redirect);
    const request = new AuthRequest({
      clientId: app.clientId, scopes: app.scopes, redirectUri, responseType: ResponseType.Code, usePKCE: true,
      extraParams: app.extraAuthParams ?? {},
    });
    const res = await request.promptAsync({ authorizationEndpoint: app.authorizationEndpoint });
    if (res.type !== 'success') return null;
    const tok = await exchangeCodeAsync({ clientId: app.clientId, code: res.params.code, redirectUri, extraParams: { code_verifier: request.codeVerifier ?? '' } }, { tokenEndpoint: app.tokenEndpoint });
    return tokensOf(tok);
  },
  async refresh(app, refreshToken) {
    try {
      return tokensOf(await sdk().refreshAsync({ clientId: app.clientId, refreshToken, scopes: app.scopes }, { tokenEndpoint: app.tokenEndpoint }));
    } catch (e) {
      // Only a refusal means the owner must sign in again; a request that did not get through is a different error.
      throw refused(e) ? new OAuthRefreshRejected(String(e)) : new OAuthNetworkError(String(e));
    }
  },
  async revoke(app, token) {
    if (!app.revocationEndpoint) return;
    await sdk().revokeAsync({ token, clientId: app.clientId }, { revocationEndpoint: app.revocationEndpoint });
  },
};
