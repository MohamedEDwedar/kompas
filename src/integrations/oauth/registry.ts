import cfg from '../../../config/oauth.json';
import type { OAuthProvider } from './types';

// AGENTS.md §6: the one place that knows the adapters. Required lazily so tests and the web build never load
// expo-auth-session unless that adapter is the configured one.
const FLOWS: Record<string, () => OAuthProvider> = {
  'auth-session': () => require('./providers/auth-session').authSession,
};

/** The configured flow: 'browser' (the system browser: mail, cloud carriers). */
export function oauthFlow(kind: 'browser'): OAuthProvider {
  const id = cfg.flows[kind];
  const make = FLOWS[id];
  if (!make) throw new Error(`unknown OAuth flow: ${id}`);
  return make();
}
