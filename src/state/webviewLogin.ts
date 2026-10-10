import { router } from 'expo-router';

// Phase 7: a one-shot bridge between a source's login() and the WebView login screen. login() opens the
// screen and waits; the screen resolves with the intercepted redirect URL, or rejects when it is closed.
export interface WebViewLoginOpts { startUrl: string; redirectPrefix: string; title: string; keepSession?: boolean; sourceId: string }
type Opts = WebViewLoginOpts;
let pending: { opts: Opts; resolve: (v: unknown) => void; reject: (e: Error) => void } | null = null;

function settle(f: (p: NonNullable<typeof pending>) => void) {
  const p = pending;
  pending = null;
  if (p) f(p);
}
function open<T>(opts: Opts): Promise<T> {
  settle((p) => p.reject(new Error('cancelled'))); // a login left open is abandoned
  const promise = new Promise<T>((resolve, reject) => { pending = { opts, resolve: resolve as (v: unknown) => void, reject }; });
  router.push(`/settings/sources/shops/login/${opts.sourceId}`);
  return promise;
}

export const webviewLogin = {
  start: (opts: WebViewLoginOpts): Promise<string> => open<string>(opts),
  resolve: (url: string) => settle((p) => p.resolve(url)),
  reject: (e: Error) => settle((p) => p.reject(e)),
  current: (): Opts | null => pending?.opts ?? null,
};
