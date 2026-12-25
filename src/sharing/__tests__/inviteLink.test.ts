import { makeTestDb } from '@/data/__tests__/testDb';
import { createHousehold, inviteCode } from '../household';
import { inviteFrom, inviteLink, parseInviteLink } from '../inviteLink';
import { NOW } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async () => null, set: async () => undefined, delete: async () => undefined }) }));

const b64 = (n: number, of = 7) => Buffer.from(new Uint8Array(n).fill(of)).toString('base64');
const invite = { householdId: 'ab'.repeat(16), inviterPublicKey: b64(32, 251), nonce: b64(16, 255), expiresAt: '2026-10-05T12:10:00.000Z' };
const payload = JSON.stringify(invite);
const linkOf = (o: unknown) => `kompas://join?p=${Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url')}`;

test('a link carries the pairing payload and gives it back unchanged', () => {
  const link = inviteLink(payload);
  expect(link).toMatch(/^kompas:\/\/join\?p=[A-Za-z0-9_-]+$/); // base64url: a messenger and a QR leave it as it is
  expect(link).toBe(linkOf(payload));
  expect(parseInviteLink(link)).toBe(payload);
});

test('the invite the household makes fits it', async () => {
  const { db } = makeTestDb();
  await createHousehold(db, 'Thuis', 'Sam', NOW);
  const { qrPayload } = await inviteCode(db, NOW);
  expect(parseInviteLink(inviteLink(qrPayload))).toBe(qrPayload);
});

test.each<[string, string]>([
  ['another scheme', linkOf(payload).replace('kompas:', 'https:')],
  ['another page', linkOf(payload).replace('join', 'settings')],
  ['a path behind it', linkOf(payload).replace('join?', 'join/extra?')],
  ['something after it', `${linkOf(payload)}&uri=x`],
  ['no payload', 'kompas://join?p='],
  ['no base64url', 'kompas://join?p=%7B%7D'],
  ['no JSON', linkOf('not json')],
  ['too long', `kompas://join?p=${'A'.repeat(4000)}`],
  ['a list', linkOf([invite])],
  ['nothing in it', linkOf('null')],
  ['a field that is missing', linkOf({ ...invite, nonce: undefined })],
  ['a household id that is none', linkOf({ ...invite, householdId: '../../x' })],
  ['a key of another length', linkOf({ ...invite, inviterPublicKey: b64(31) })],
  ['a nonce of another length', linkOf({ ...invite, nonce: b64(15) })],
  ['a time that is none', linkOf({ ...invite, expiresAt: 'soon' })],
  ['a time in another notation', linkOf({ ...invite, expiresAt: '5 Oct 2026 12:10' })],
  ['a time without its milliseconds', linkOf({ ...invite, expiresAt: '2026-10-05T12:10:00Z' })],
  ['text behind the time', linkOf({ ...invite, expiresAt: '2026-10-05T12:10:00.000Z (or later)' })],
])('%s is no invite link', (_what, url) => {
  expect(parseInviteLink(url)).toBeNull();
  expect(inviteFrom(url)).toBeNull();
});

test('what the four fields do not name is dropped', () => {
  expect(parseInviteLink(linkOf({ ...invite, name: 'x', uri: 'file:///x' }))).toBe(payload);
});

test('the scanner takes both forms: the link, and the bare payload that an older version shows', () => {
  expect(inviteFrom(inviteLink(payload))).toBe(payload);
  expect(inviteFrom(payload)).toBe(payload);
  expect(inviteFrom('https://example.com')).toBeNull();
  expect(inviteFrom('')).toBeNull();
});

test('a payload of any length reads back: the decoder gets its padding, which an engine may insist on', () => {
  const real = globalThis.atob;
  const strict = jest.spyOn(globalThis, 'atob').mockImplementation((s: string) => { if (s.length % 4) throw new Error('InvalidCharacterError'); return real(s); });
  try {
    for (const pad of ['', ' ', '  ']) { // 0, 1 and 2 bytes over a multiple of three
      const link = linkOf(payload.replace('{', `{${pad}`));
      expect(parseInviteLink(link)).toBe(payload);
    }
  } finally { strict.mockRestore(); }
});
