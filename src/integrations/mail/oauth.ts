import { useCallback } from 'react';
import * as WebBrowser from 'expo-web-browser';
import type { Db } from '@/data/db';
import { getDb } from '@/data/db';
import { deleteMailAccount, deleteMailboxMessages, insertMailAccount, listMailAccounts, updateMailAccount } from '@/data/repos/mail';
import { backfillSourceRefs } from '@/data/repos/tasks';
import { deleteSecret, getSecret, setSecret } from '@/integrations/secrets/secureStore';
import { secretKey } from '@/integrations/secrets/keys';
import { log } from '@/lib/log';
import { deleteSetting, setSetting } from '@/data/repos/settings';
import { base64ToText } from './base64';
import cfg from '../../../config/mail.json';
import { providers } from './index';
import { MailAuthError, type MailProvider } from './types';
import { seedSenders } from './senders';

// Phase 6c Task 3 (phone spec §25.2): read-only mailbox access through OAuth 2 with PKCE (no client secret).
// Tokens live in SecureStore, one key per mailbox; the access token is refreshed a minute before it expires.
WebBrowser.maybeCompleteAuthSession();

type ProviderId = MailProvider['id'];
export type StoredToken = { accessToken: string; refreshToken: string; expiresAt: number };
export const storedTokenKey = (accountId: number) => secretKey.mailToken(accountId);
export const needsRefresh = (t: StoredToken, now = Date.now()) => t.expiresAt - now < 60_000;
/** "mohamed@gmail.com" → "m•••••@gmail.com" (the Settings row shows no full address). */
export const maskAddress = (address: string) => address.replace(/^(.)([^@]*)@/, (_m, a: string, rest: string) => `${a}${'•'.repeat(Math.min(5, Math.max(1, rest.length)))}@`);
/** The owner has not created the OAuth client yet: config/mail.json has no client id. */
export const mailConfigured = (p: ProviderId) => !!cfg[p].clientId;

/**
 * Where the consent page returns. Google's Android OAuth clients take only a redirect whose scheme is the app's
 * package name, in the one-slash form ("nl.kompas.app:/auth/mail-callback"); Microsoft takes the app's own
 * "kompas" scheme. app.json registers both, and both paths land on app/auth/mail-callback.tsx.
 */
export function redirectFor(provider: ProviderId): { native?: string; scheme: string; path: string } {
  const scheme = cfg[provider].redirectScheme;
  const path = 'auth/mail-callback';
  return provider === 'gmail_api' ? { native: `${scheme}:/${path}`, scheme, path } : { scheme, path };
}

// Personal or work/school Microsoft account (review B8 follow-up): "Open e-mail" needs outlook.live.com for the one
// and Outlook on the web (outlook.office.com) for the other. The sign-in says which: the tokens' `tid` (tenant) claim
// is this fixed id for personal accounts. Only the payload is decoded — a display choice, nothing is trusted on it.
export const MS_CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';
export type MailAccountKind = 'consumer' | 'work';
/** The settings key holding a Microsoft mailbox's kind; mailboxes connected before it was stored have none. */
export const accountKindKey = (accountId: number) => `mail.accountKind.${accountId}`;

function jwtTenant(token: string | null | undefined): string | null {
  const part = token?.split('.')[1];
  if (!part) return null;
  try {
    const tid = (JSON.parse(base64ToText(part)) as { tid?: unknown }).tid;
    return typeof tid === 'string' && tid ? tid : null;
  } catch {
    return null;
  }
}

/** From the id token (openid), else the access token (a personal account's is often opaque); null when neither says. */
export function graphAccountKind(t: { idToken?: string | null; accessToken?: string | null }): MailAccountKind | null {
  const tid = jwtTenant(t.idToken) ?? jwtTenant(t.accessToken);
  return tid === null ? null : tid === MS_CONSUMER_TENANT ? 'consumer' : 'work';
}

/** At connect: a Microsoft mailbox's kind, when the tokens tell it. */
export async function recordAccountKind(db: Db, accountId: number, provider: ProviderId, t: { idToken?: string | null; accessToken?: string | null }): Promise<void> {
  const kind = provider === 'graph' ? graphAccountKind(t) : null;
  if (kind) await setSetting(db, accountKindKey(accountId), kind);
}

const authSession = () => require('expo-auth-session') as typeof import('expo-auth-session');

/** Opens the provider's consent page; on success stores the mailbox and its tokens. Null when cancelled. */
export function useConnectMailbox(provider: ProviderId) {
  return useCallback(async (): Promise<{ accountId: number } | null> => {
    const c = cfg[provider];
    const { AuthRequest, ResponseType, makeRedirectUri, exchangeCodeAsync } = authSession();
    const redirectUri = makeRedirectUri(redirectFor(provider));
    const request = new AuthRequest({
      clientId: c.clientId, scopes: c.scopes, redirectUri, responseType: ResponseType.Code, usePKCE: true,
      extraParams: provider === 'gmail_api' ? { access_type: 'offline', prompt: 'consent' } : {},
    });
    const res = await request.promptAsync({ authorizationEndpoint: c.authorizationEndpoint });
    if (res.type !== 'success') return null;
    const tok = await exchangeCodeAsync({ clientId: c.clientId, code: res.params.code, redirectUri, extraParams: { code_verifier: request.codeVerifier ?? '' } }, { tokenEndpoint: c.tokenEndpoint });
    const stored: StoredToken = { accessToken: tok.accessToken, refreshToken: tok.refreshToken ?? '', expiresAt: Date.now() + (tok.expiresIn ?? 3600) * 1000 };
    const { address } = await providers[provider].profile(stored.accessToken);
    const db = getDb();
    const accountId = await insertMailAccount(db, { provider, address, display: maskAddress(address), status: 'connected', secretRef: '', createdAt: new Date().toISOString() });
    await setSecret(storedTokenKey(accountId), JSON.stringify(stored));
    await updateMailAccount(db, accountId, { secretRef: storedTokenKey(accountId) });
    await recordAccountKind(db, accountId, provider, { idToken: tok.idToken, accessToken: tok.accessToken });
    await seedSenders(db, accountId);
    return { accountId };
  }, [provider]);
}

/** A valid access token; refreshes when expiring; a refused refresh marks the mailbox expired. */
export async function tokenFor(db: Db, accountId: number): Promise<string> {
  const acct = (await listMailAccounts(db)).find((a) => a.id === accountId);
  const raw = acct ? await getSecret(acct.secretRef) : null;
  if (!acct || !raw) throw new MailAuthError(acct?.provider ?? 'gmail_api');
  const t = JSON.parse(raw) as StoredToken;
  if (!needsRefresh(t)) return t.accessToken;
  const c = cfg[acct.provider];
  try {
    const r = await authSession().refreshAsync({ clientId: c.clientId, refreshToken: t.refreshToken, scopes: c.scopes }, { tokenEndpoint: c.tokenEndpoint });
    const next: StoredToken = { accessToken: r.accessToken, refreshToken: r.refreshToken ?? t.refreshToken, expiresAt: Date.now() + (r.expiresIn ?? 3600) * 1000 };
    await setSecret(acct.secretRef, JSON.stringify(next));
    return next.accessToken;
  } catch (e) {
    await updateMailAccount(db, accountId, { status: 'expired', lastError: String(e) });
    throw new MailAuthError(acct.provider);
  }
}

/** Revokes (Google has an endpoint; Microsoft has none), deletes the token, the seen messages and the mailbox. */
export async function disconnectMailbox(db: Db, accountId: number): Promise<void> {
  const acct = (await listMailAccounts(db)).find((a) => a.id === accountId);
  if (!acct) return;
  const raw = await getSecret(acct.secretRef);
  if (raw && acct.provider === 'gmail_api') {
    try {
      await authSession().revokeAsync({ token: (JSON.parse(raw) as StoredToken).refreshToken, clientId: cfg.gmail_api.clientId }, { revocationEndpoint: cfg.gmail_api.revocationEndpoint });
    } catch (e) {
      log.warn('mail.revoke failed', String(e));
    }
  }
  await deleteSecret(acct.secretRef);
  await backfillSourceRefs(db); // the tasks keep their source once the mail rows are gone (review B3)
  await deleteMailboxMessages(db, accountId);
  await deleteSetting(db, accountKindKey(accountId));
  await deleteMailAccount(db, accountId);
}
