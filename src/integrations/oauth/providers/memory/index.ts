import { OAuthNetworkError, type OAuthApp, type OAuthProvider, type OAuthTokens } from '../../types';

/** A scripted fake: each call takes the next entry; an Error entry is thrown, a null authorize is a cancel. */
export function createMemoryOAuth(script: { authorize?: (OAuthTokens | null | Error)[]; refresh?: (OAuthTokens | Error)[]; revoke?: (Error | undefined)[] } = {}): OAuthProvider & { calls: { authorize: OAuthApp[]; refresh: string[]; revoke: string[] } } {
  const calls = { authorize: [] as OAuthApp[], refresh: [] as string[], revoke: [] as string[] };
  const next = <T>(q: (T | Error)[] | undefined, what: string): T => {
    if (!q?.length) throw new OAuthNetworkError(`memory oauth: no scripted ${what}`);
    const v = q.shift() as T | Error;
    if (v instanceof Error) throw v;
    return v;
  };
  return {
    id: 'memory', calls,
    async authorize(app) { calls.authorize.push(app); return next(script.authorize, 'authorize'); },
    async refresh(_app, rt) { calls.refresh.push(rt); return next(script.refresh, 'refresh'); },
    async revoke(_app, token) { calls.revoke.push(token); if (script.revoke?.length) next<void>(script.revoke, 'revoke'); },
  };
}
