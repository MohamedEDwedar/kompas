import { router } from 'expo-router';

// Phase 7: a one-shot bridge between a source's login() and the WebView login screen. login() opens the
// screen and waits; the screen resolves with the intercepted redirect URL, or rejects when it is closed.
// Phase 9: a store without a login page (Jumbo) uses the same screen's form instead and resolves with what the
// owner typed (`credentials: true`); the password only passes through to the store.
export interface WebViewLoginOpts { startUrl: string; redirectPrefix: string; title: string; keepSession?: boolean; sourceId: string; credentials?: false }
export interface CredentialsLoginOpts { title: string; sourceId: string; credentials: true }
export interface Credentials { username: string; password: string }
type Opts = WebViewLoginOpts | CredentialsLoginOpts;
let pending: { opts: Opts; resolve: (v: unknown) => void; reject: (e: Error) => void } | null = null;

function settle(f: (p: NonNullable<typeof pending>) => void) {
  const p = pending;
  pending = null;
  if (p) f(p);
}
function open<T>(opts: Opts): Promise<T> {
  settle((p) => p.reject(new Error('cancelled'))); // a login left open is abandoned
  const promise = new Promise<T>((resolve, reject) => { pending = { opts, resolve: resolve as (v: unknown) => void, reject }; });
  router.push(`/settings/receipts/login/${opts.sourceId}`);
  return promise;
}

export const webviewLogin = {
  start: (opts: Omit<WebViewLoginOpts, 'credentials'>): Promise<string> => open<string>({ ...opts, credentials: false }),
  startCredentials: (opts: Omit<CredentialsLoginOpts, 'credentials'>): Promise<Credentials> => open<Credentials>({ ...opts, credentials: true }),
  resolve: (url: string) => settle((p) => p.resolve(url)),
  resolveCredentials: (c: Credentials) => settle((p) => p.resolve(c)),
  reject: (e: Error) => settle((p) => p.reject(e)),
  current: (): Opts | null => pending?.opts ?? null,
};
