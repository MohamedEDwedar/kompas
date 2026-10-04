// The receipt stores' flow helpers: the login runs in a host-supplied WebView that intercepts the app redirect; the token call
// is a form POST. The stores keep their own endpoints, client ids and headers. Never logs a token or a code.

const encode = (form: Record<string, string>) => Object.entries(form).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');

/** The token-endpoint form for a code exchange (RFC 6749 4.1.3 + RFC 7636), fields in this order. */
export const codeForm = (o: { code: string; redirectUri: string; verifier: string; clientId?: string }): Record<string, string> =>
  ({ grant_type: 'authorization_code', code: o.code, redirect_uri: o.redirectUri, code_verifier: o.verifier, ...(o.clientId ? { client_id: o.clientId } : {}) });
export const refreshForm = (o: { refreshToken: string; clientId?: string }): Record<string, string> =>
  ({ grant_type: 'refresh_token', refresh_token: o.refreshToken, ...(o.clientId ? { client_id: o.clientId } : {}) });

/** POSTs a form-encoded body to a token endpoint; the caller reads the status and the JSON. */
export const postForm = (url: string, form: Record<string, string>, headers: Record<string, string>, f: typeof fetch = fetch): Promise<Response> =>
  f(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: encode(form) });
