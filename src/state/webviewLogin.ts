import { router } from 'expo-router';

// Phase 7: a one-shot bridge between a source's login() and the WebView login screen. login() opens the
// screen and waits; the screen resolves with the intercepted redirect URL, or rejects when it is closed.
export interface WebViewLoginOpts { startUrl: string; redirectPrefix: string; title: string; sourceId: string }
let pending: { opts: WebViewLoginOpts; resolve: (url: string) => void; reject: (e: Error) => void } | null = null;

function settle(f: (p: NonNullable<typeof pending>) => void) {
  const p = pending;
  pending = null;
  if (p) f(p);
}

export const webviewLogin = {
  start(opts: WebViewLoginOpts): Promise<string> {
    settle((p) => p.reject(new Error('cancelled'))); // a login left open is abandoned
    const promise = new Promise<string>((resolve, reject) => { pending = { opts, resolve, reject }; });
    router.push(`/settings/receipts/login/${opts.sourceId}`);
    return promise;
  },
  resolve: (url: string) => settle((p) => p.resolve(url)),
  reject: (e: Error) => settle((p) => p.reject(e)),
  current: (): WebViewLoginOpts | null => pending?.opts ?? null,
};
