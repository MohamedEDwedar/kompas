import { useCallback } from 'react';
import type { Db } from '@/data/db';
import { getDb } from '@/data/db';
import { deleteMailAccount, deleteMailboxMessages, insertMailAccount, listMailAccounts, updateMailAccount } from '@/data/repos/mail';
import { backfillSourceRefs } from '@/data/repos/tasks';
import { secretStore } from '@/integrations/secrets/registry';
import { oauthFlow } from '@/integrations/oauth/registry';
import { needsRefresh as tokenNeedsRefresh, OAuthRefreshRejected, type OAuthApp, type OAuthProvider } from '@/integrations/oauth/types';
import { secretKey } from '@/integrations/secrets/keys';
import { log } from '@/lib/log';
import { deleteSetting, setSetting } from '@/data/repos/settings';
import { mailAdapter as adapterOf } from './registry';
import { MailAuthError, type MailAccountKind } from './types';
import { seedSenders } from './senders';

// Phase 6c Task 3 (phone spec §25.2): read-only mailbox access through OAuth 2 with PKCE (no client secret).
// Tokens live in SecureStore, one key per mailbox; the access token is refreshed a minute before it expires.
oauthFlow('browser'); // loads the flow now: it completes a consent redirect the browser hands back to the app (as this module did at import)

type ProviderId = string;
export type { MailAccountKind };
export type StoredToken = { accessToken: string; refreshToken: string; expiresAt: number };
export const storedTokenKey = (accountId: number) => secretKey.mailToken(accountId);
export const needsRefresh = (t: StoredToken, now = Date.now()) => tokenNeedsRefresh(t, now);
/** "mohamed@gmail.com" → "m•••••@gmail.com" (the Settings row shows no full address). */
export const maskAddress = (address: string) => address.replace(/^(.)([^@]*)@/, (_m, a: string, rest: string) => `${a}${'•'.repeat(Math.min(5, Math.max(1, rest.length)))}@`);
/** The owner has not created the OAuth client yet: config/mail.json has no client id. */
export const mailConfigured = (p: ProviderId) => adapterOf(p).descriptor.configured();

/** Where the consent page returns (the provider's descriptor builds it from config/mail.json). */
export const redirectFor = (provider: ProviderId) => adapterOf(provider).descriptor.oauth.redirect;

/** The settings key holding a Microsoft mailbox's kind; mailboxes connected before it was stored have none. */
export const accountKindKey = (accountId: number) => `mail.accountKind.${accountId}`;

/** At connect: a Microsoft mailbox's kind, when the tokens tell it. */
export async function recordAccountKind(db: Db, accountId: number, provider: ProviderId, t: { idToken?: string | null; accessToken?: string | null }): Promise<void> {
  const kind = adapterOf(provider).descriptor.accountKindOf?.(t) ?? null;
  if (kind) await setSetting(db, accountKindKey(accountId), kind);
}

/** The mail provider's OAuth client as the neutral OAuthApp. */
export const appOf = (provider: ProviderId): OAuthApp => adapterOf(provider).descriptor.oauth;

export type ConnectDeps = {
  provider: ProviderId;
  app: OAuthApp;
  flow: OAuthProvider;
  profile: (accessToken: string) => Promise<{ address: string }>;
  db: Db;
  setSecret: (key: string, value: string) => Promise<void>;
};

/** Opens the provider's consent page; on success stores the mailbox and its tokens. Null when cancelled. */
export async function connectMailbox(d: ConnectDeps): Promise<{ accountId: number } | null> {
  const tok = await d.flow.authorize(d.app);
  if (!tok) return null;
  const stored: StoredToken = { accessToken: tok.accessToken, refreshToken: tok.refreshToken ?? '', expiresAt: tok.expiresAt };
  const { address } = await d.profile(stored.accessToken);
  const accountId = await insertMailAccount(d.db, { provider: d.provider, address, display: maskAddress(address), status: 'connected', secretRef: '', createdAt: new Date().toISOString() });
  await d.setSecret(storedTokenKey(accountId), JSON.stringify(stored));
  await updateMailAccount(d.db, accountId, { secretRef: storedTokenKey(accountId) });
  await recordAccountKind(d.db, accountId, d.provider, { idToken: tok.idToken, accessToken: tok.accessToken });
  await seedSenders(d.db, accountId);
  return { accountId };
}

export function useConnectMailbox(provider: ProviderId) {
  return useCallback(() => connectMailbox({ provider, app: appOf(provider), flow: oauthFlow('browser'), profile: (t) => adapterOf(provider).provider.profile(t), db: getDb(), setSecret: (k, v) => secretStore().set(k, v) }), [provider]);
}

// One refresh at a time per mailbox (review S7): Microsoft rotates refresh tokens, so two overlapping refreshes (a
// foreground and a background sync) would leave the loser's stale token in the keystore.
const inflight = new Map<number, Promise<string>>();
/** A valid access token; refreshes when expiring. Only a refused refresh marks the mailbox expired; no signal is transient. */
export function tokenFor(db: Db, accountId: number): Promise<string> {
  const running = inflight.get(accountId);
  if (running) return running;
  const p = tokenForOnce(db, accountId).finally(() => { inflight.delete(accountId); });
  inflight.set(accountId, p);
  return p;
}

async function tokenForOnce(db: Db, accountId: number): Promise<string> {
  const acct = (await listMailAccounts(db)).find((a) => a.id === accountId);
  const raw = acct ? await secretStore().get(acct.secretRef) : null;
  if (!acct || !raw) throw new MailAuthError(acct?.provider ?? 'unknown');
  const t = JSON.parse(raw) as StoredToken;
  if (!needsRefresh(t)) return t.accessToken;
  try {
    const r = await oauthFlow('browser').refresh(appOf(acct.provider), t.refreshToken);
    const next: StoredToken = { accessToken: r.accessToken, refreshToken: r.refreshToken ?? t.refreshToken, expiresAt: r.expiresAt };
    await secretStore().set(acct.secretRef, JSON.stringify(next));
    return next.accessToken;
  } catch (e) {
    if (!(e instanceof OAuthRefreshRejected)) throw e; // offline or a DNS blip: the mailbox stays connected, the next run retries
    await updateMailAccount(db, accountId, { status: 'expired', lastError: String(e) });
    throw new MailAuthError(acct.provider);
  }
}

/** Revokes (Google has an endpoint; Microsoft has none), deletes the token, the seen messages and the mailbox. */
export async function disconnectMailbox(db: Db, accountId: number): Promise<void> {
  const acct = (await listMailAccounts(db)).find((a) => a.id === accountId);
  if (!acct) return;
  const raw = await secretStore().get(acct.secretRef);
  const app = appOf(acct.provider);
  if (raw && app.revocationEndpoint) {
    try {
      await oauthFlow('browser').revoke?.(app, (JSON.parse(raw) as StoredToken).refreshToken);
    } catch (e) {
      log.warn('mail.revoke failed', String(e));
    }
  }
  await secretStore().delete(acct.secretRef);
  await backfillSourceRefs(db); // the tasks keep their source once the mail rows are gone (review B3)
  await deleteMailboxMessages(db, accountId);
  await deleteSetting(db, accountKindKey(accountId));
  await deleteMailAccount(db, accountId);
}
