import { makeTestDb } from '@/data/__tests__/testDb';
import { insertMailAccount, insertMessage, listMailAccounts } from '@/data/repos/mail';
import { mailMessages, tasks } from '@/data/schema';
import { insertTask, taskSourceRef } from '@/data/repos/tasks';
import { accountKindKey, disconnectMailbox, maskAddress, mailConfigured, needsRefresh, recordAccountKind, redirectFor, storedTokenKey, tokenFor } from '../oauth';
import { graphAccountKind } from '../providers/graph';
import { getSetting } from '@/data/repos/settings';
import mailCfg from '../../../../config/mail.json';
import appJson from '../../../../app.json';
import { MailAuthError } from '../types';

// Phase 6c Task 3: tokens live in SecureStore per mailbox; refresh a minute before expiry; disconnect wipes.
const mockSecrets = new Map<string, string>();
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({
  get: async (k: string) => mockSecrets.get(k) ?? null,
  set: async (k: string, v: string) => { mockSecrets.set(k, v); },
  delete: async (k: string) => { mockSecrets.delete(k); },
}) }));
const mockRefresh = jest.fn();
const mockRevoke = jest.fn(async () => true);
jest.mock('expo-auth-session', () => ({ refreshAsync: (...a: unknown[]) => mockRefresh(...a), revokeAsync: (...a: unknown[]) => mockRevoke(...(a as [])) }));
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: () => {} }));

beforeEach(() => { mockSecrets.clear(); jest.clearAllMocks(); });

test('refresh when expiring within 60 s; one secret key per mailbox; masked address', () => {
  expect(needsRefresh({ accessToken: 'a', refreshToken: 'r', expiresAt: 1_000_030_000 }, 1_000_000_000)).toBe(true);
  expect(needsRefresh({ accessToken: 'a', refreshToken: 'r', expiresAt: 1_000_600_000 }, 1_000_000_000)).toBe(false);
  expect(storedTokenKey(3)).toBe('mail.token.3');
  expect(maskAddress('mohamed@gmail.com')).toBe('m•••••@gmail.com');
});

// The ids are set here, not read from config/mail.json: the owner's real ids live there.
test('without a client id the provider is not configured (Settings says so)', () => {
  const saved = [mailCfg.gmail_api.clientId, mailCfg.graph.clientId];
  try {
    mailCfg.gmail_api.clientId = '';
    mailCfg.graph.clientId = '';
    expect(mailConfigured('gmail_api')).toBe(false);
    expect(mailConfigured('graph')).toBe(false);
    mailCfg.gmail_api.clientId = 'id.apps.googleusercontent.com';
    expect(mailConfigured('gmail_api')).toBe(true);
  } finally {
    [mailCfg.gmail_api.clientId, mailCfg.graph.clientId] = saved;
  }
});

async function account() {
  const { db } = makeTestDb();
  const id = await insertMailAccount(db, { provider: 'gmail_api', address: 'mo@gmail.com', display: 'm•@gmail.com', status: 'connected', secretRef: 'mail.token.1', createdAt: '' });
  return { db, id };
}

test('a fresh token is used as is; an expiring one is refreshed and stored', async () => {
  const { db, id } = await account();
  mockSecrets.set('mail.token.1', JSON.stringify({ accessToken: 'fresh', refreshToken: 'r1', expiresAt: Date.now() + 600_000 }));
  expect(await tokenFor(db, id)).toBe('fresh');
  mockSecrets.set('mail.token.1', JSON.stringify({ accessToken: 'old', refreshToken: 'r1', expiresAt: Date.now() + 10_000 }));
  mockRefresh.mockResolvedValueOnce({ accessToken: 'new', expiresIn: 3600 });
  expect(await tokenFor(db, id)).toBe('new');
  expect(JSON.parse(mockSecrets.get('mail.token.1')!)).toMatchObject({ accessToken: 'new', refreshToken: 'r1' });
});

test('a refused refresh marks the mailbox expired and raises an auth error', async () => {
  const { db, id } = await account();
  mockSecrets.set('mail.token.1', JSON.stringify({ accessToken: 'old', refreshToken: 'r1', expiresAt: 0 }));
  mockRefresh.mockRejectedValueOnce(new Error('invalid_grant'));
  await expect(tokenFor(db, id)).rejects.toBeInstanceOf(MailAuthError);
  expect((await listMailAccounts(db))[0].status).toBe('expired');
});

test('S7: a refresh that did not get through (offline) leaves the mailbox connected', async () => {
  const { db, id } = await account();
  mockSecrets.set('mail.token.1', JSON.stringify({ accessToken: 'old', refreshToken: 'r1', expiresAt: 0 }));
  mockRefresh.mockRejectedValueOnce(new Error('Network request failed'));
  const err = await tokenFor(db, id).catch((e: unknown) => e);
  expect(err).not.toBeInstanceOf(MailAuthError);
  expect((await listMailAccounts(db))[0].status).toBe('connected');
});

test('S7: two overlapping calls share one refresh', async () => {
  const { db, id } = await account();
  mockSecrets.set('mail.token.1', JSON.stringify({ accessToken: 'old', refreshToken: 'r1', expiresAt: 0 }));
  mockRefresh.mockClear();
  mockRefresh.mockResolvedValueOnce({ accessToken: 'new', refreshToken: 'r2', expiresIn: 3600 });
  expect(await Promise.all([tokenFor(db, id), tokenFor(db, id)])).toEqual(['new', 'new']);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

test('disconnect revokes (Google), deletes the token, the seen messages and the mailbox', async () => {
  const { db, id } = await account();
  mockSecrets.set('mail.token.1', JSON.stringify({ accessToken: 'a', refreshToken: 'r1', expiresAt: 0 }));
  await insertMessage(db, { mailAccountId: id, messageId: 'x', sender: 's', subject: 's', receivedAt: '' });
  await disconnectMailbox(db, id);
  expect(mockRevoke).toHaveBeenCalled();
  expect(mockSecrets.has('mail.token.1')).toBe(false);
  expect(await db.select().from(mailMessages)).toEqual([]);
  expect(await listMailAccounts(db)).toEqual([]);
});

// Review B9: native runs with foreign keys off, so ON DELETE SET NULL does not fire there; the mailbox's tasks lose
// their mail link explicitly (and keep their source reference), while other mailboxes' tasks keep theirs.
test('disconnect with foreign keys off: the mailbox\'s tasks stay, without their mail link; another mailbox\'s keep it', async () => {
  const { raw, db } = makeTestDb();
  raw.pragma('foreign_keys = OFF');
  const id = await insertMailAccount(db, { provider: 'gmail_api', address: 'mo@gmail.com', display: 'm', status: 'connected', secretRef: 'mail.token.1', createdAt: '' });
  const other = await insertMailAccount(db, { provider: 'graph', address: 'mo@outlook.com', display: 'm', status: 'connected', secretRef: 'mail.token.2', createdAt: '' });
  const mine = await insertMessage(db, { mailAccountId: id, messageId: 'x', sender: 's', subject: 's', receivedAt: '' });
  const theirs = await insertMessage(db, { mailAccountId: other, messageId: 'y', sender: 's', subject: 's', receivedAt: '' });
  const base = { source: 'mail' as const, kind: 'action' as const, title: 't', sender: 's', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: '' };
  const a = (await insertTask(db, { ...base, mailMessageId: mine }))!;
  const b = (await insertTask(db, { ...base, mailMessageId: theirs }))!;
  await disconnectMailbox(db, id);
  const rows = new Map((await db.select().from(tasks)).map((t) => [t.id, t]));
  expect(rows.get(a)).toMatchObject({ mailMessageId: null, sourceRef: taskSourceRef('gmail_api', 'x') });
  expect(rows.get(b)).toMatchObject({ mailMessageId: theirs });
  expect((await db.select().from(mailMessages)).map((m) => m.id)).toEqual([theirs]);
});

// Follow-up to B8: whether a Microsoft mailbox is a personal account or a work or school one comes from the sign-in:
// the tokens' `tid` claim is 9188040d-… for personal accounts. Only the payload is read (a display choice, no trust).
const jwt = (payload: object) => `eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;
const CONSUMER = '9188040d-6c67-4c5b-b112-36a304b66dad';

test('graphAccountKind: the tid of the id token (else the access token); an unreadable token says nothing', () => {
  expect(graphAccountKind({ idToken: jwt({ tid: CONSUMER }), accessToken: 'EwB-opaque' })).toBe('consumer');
  expect(graphAccountKind({ idToken: jwt({ tid: '72f988bf-86f1-41af-91ab-2d7cd011db47' }) })).toBe('work');
  expect(graphAccountKind({ accessToken: jwt({ tid: CONSUMER, aud: 'https://graph.microsoft.com' }) })).toBe('consumer');
  expect(graphAccountKind({ idToken: 'not-a-jwt', accessToken: 'EwB-opaque' })).toBeNull();
  expect(graphAccountKind({ idToken: jwt({ sub: 'x' }) })).toBeNull();
  expect(graphAccountKind({})).toBeNull();
});

test('the Microsoft sign-in asks for an id token (openid), so the account kind is known at connect', () => {
  expect(mailCfg.graph.scopes).toContain('openid');
});

test('recordAccountKind stores a Microsoft mailbox\'s kind per mailbox (not for Gmail); disconnect removes it', async () => {
  const { db } = makeTestDb();
  const id = await insertMailAccount(db, { provider: 'graph', address: 'j@bedrijf.nl', display: 'j', status: 'connected', secretRef: 'mail.token.1', createdAt: '' });
  await recordAccountKind(db, id, 'graph', { idToken: jwt({ tid: 'another-tenant' }) });
  expect(await getSetting(db, accountKindKey(id))).toBe('work');
  await recordAccountKind(db, 99, 'gmail_api', { idToken: jwt({ tid: CONSUMER }) });
  expect(await getSetting(db, accountKindKey(99))).toBeNull();
  await recordAccountKind(db, 98, 'graph', { accessToken: 'EwB-opaque' });
  expect(await getSetting(db, accountKindKey(98))).toBeNull();
  await disconnectMailbox(db, id);
  expect(await getSetting(db, accountKindKey(id))).toBeNull();
});

// Google's Android OAuth clients only take a redirect whose scheme is the app's package name
// ("nl.kompas.app:/…"); Microsoft keeps the app's own "kompas" scheme. Both schemes open the app.
test('Gmail returns on the package-name scheme, Outlook on kompas://; the app registers both', () => {
  expect(redirectFor('gmail_api')).toEqual({ native: 'nl.kompas.app:/auth/mail-callback', scheme: 'nl.kompas.app', path: 'auth/mail-callback' });
  expect(redirectFor('graph')).toEqual({ scheme: 'kompas', path: 'auth/mail-callback' });
  expect(appJson.expo.scheme).toEqual(expect.arrayContaining(['kompas', appJson.expo.android.package]));
});
