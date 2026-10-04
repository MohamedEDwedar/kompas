import { pkce } from '../../pkce';
import { buildAuthUrl, parseRedirect } from '../../redirect';
import { OAuthDenied, OAuthNetworkError, OAuthRefreshRejected, expiresAtFrom, type OAuthApp, type OAuthProvider, type OAuthTokens } from '../../types';

// The receipt stores' flow: the login runs in a host-supplied WebView that intercepts the app redirect; the token call is a
// form POST. The stores keep their own endpoints, client ids and headers and use the helpers below; createWebviewPkce is the
// standards-shaped OAuthProvider on the same pieces. Never logs a token or a code.
export type OpenWebView = (o: { startUrl: string; redirectPrefix: string; title: string }) => Promise<string>;

const encode = (form: Record<string, string>) => Object.entries(form).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');

/** The token-endpoint form for a code exchange (RFC 6749 4.1.3 + RFC 7636), fields in this order. */
export const codeForm = (o: { code: string; redirectUri: string; verifier: string; clientId?: string }): Record<string, string> =>
  ({ grant_type: 'authorization_code', code: o.code, redirect_uri: o.redirectUri, code_verifier: o.verifier, ...(o.clientId ? { client_id: o.clientId } : {}) });
export const refreshForm = (o: { refreshToken: string; clientId?: string }): Record<string, string> =>
  ({ grant_type: 'refresh_token', refresh_token: o.refreshToken, ...(o.clientId ? { client_id: o.clientId } : {}) });

/** POSTs a form-encoded body to a token endpoint; the caller reads the status and the JSON. */
export const postForm = (url: string, form: Record<string, string>, headers: Record<string, string>, f: typeof fetch = fetch): Promise<Response> =>
  f(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: encode(form) });

const redirectUriOf = (app: OAuthApp) => app.redirect.native ?? `${app.redirect.scheme}://${app.redirect.path}`;

async function tokenRequest(app: OAuthApp, form: Record<string, string>, f: typeof fetch, rejected: (status: number) => Error): Promise<OAuthTokens> {
  let r: Response;
  try {
    r = await postForm(app.tokenEndpoint, form, {}, f);
  } catch (e) {
    throw new OAuthNetworkError(String(e).slice(0, 80));
  }
  if (!r.ok) throw r.status === 400 || r.status === 401 ? rejected(r.status) : new OAuthNetworkError(`HTTP ${r.status}`);
  const j = (await r.json()) as { access_token: string; refresh_token?: string; expires_in?: number; id_token?: string };
  return { accessToken: j.access_token, refreshToken: j.refresh_token ?? null, expiresAt: expiresAtFrom(j.expires_in), idToken: j.id_token ?? null };
}

export function createWebviewPkce(host: { openWebView: OpenWebView; fetch?: typeof fetch }): OAuthProvider {
  const f: typeof fetch = (...a) => (host.fetch ?? fetch)(...a);
  return {
    id: 'webview-pkce',
    async authorize(app) {
      const redirectUri = redirectUriOf(app);
      const { verifier, challenge } = await pkce();
      const startUrl = buildAuthUrl(app.authorizationEndpoint, {
        client_id: app.clientId, response_type: 'code', scope: app.scopes.join(' '), redirect_uri: redirectUri,
        code_challenge: challenge, code_challenge_method: 'S256', ...app.extraAuthParams,
      });
      const parsed = parseRedirect(await host.openWebView({ startUrl, redirectPrefix: redirectUri, title: app.clientId }), redirectUri);
      if (parsed?.error === 'access_denied') return null;
      if (!parsed?.code) throw new OAuthDenied(parsed?.error?.slice(0, 40) ?? 'no code');
      return tokenRequest(app, codeForm({ code: parsed.code, redirectUri, verifier, clientId: app.clientId }), f, (s) => new OAuthDenied(`HTTP ${s}`));
    },
    refresh: (app, refreshToken) => tokenRequest(app, refreshForm({ refreshToken, clientId: app.clientId }), f, (s) => new OAuthRefreshRejected(`HTTP ${s}`)),
  };
}
