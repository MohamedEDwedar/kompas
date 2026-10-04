import cfg from '../../../config/oauth.json';
import type { OpenWebView } from './providers/webview-pkce';
import type { OAuthProvider } from './types';

// AGENTS.md §6: the one place that knows the adapters. Required lazily so tests and the web build never load
// expo-auth-session unless that adapter is the configured one.
const FLOWS: Record<string, (host?: { openWebView: OpenWebView }) => OAuthProvider> = {
  'auth-session': () => require('./providers/auth-session').authSession,
  'webview-pkce': (host) => {
    if (!host) throw new Error('the webview flow needs a host: oauthFlow("webview", { openWebView })');
    return (require('./providers/webview-pkce') as typeof import('./providers/webview-pkce')).createWebviewPkce(host);
  },
};

/** The configured flow: 'browser' (the system browser: mail, cloud carriers) or 'webview' (a host-supplied web view). */
export function oauthFlow(kind: 'browser' | 'webview', host?: { openWebView: OpenWebView }): OAuthProvider {
  const id = cfg.flows[kind];
  const make = FLOWS[id];
  if (!make) throw new Error(`unknown OAuth flow: ${id}`);
  return make(host);
}
