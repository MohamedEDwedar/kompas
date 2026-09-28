import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import { insertMessage } from '@/data/repos/mail';
import { llmCalls, mailMessages } from '@/data/schema';
import { fakeClassifierFetch, type FakeFailure, type FakeRequest } from '@/integrations/classifier/testing';
import { maskKey, saveTriageKey, setTriageEnabled, testTriageConnection, TEST_REQUEST } from '../useTriageSettings';

// Task 4 (spec §3.3): Settings → AI's classifier key (TypeSafe Jev; keystore name `typesafe`), the mail check switch
// and the connection test.
const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({
  getApiKey: async (id: string) => mockKeys.get(id) ?? null,
  setApiKey: async (id: string, k: string | null) => { if (k) mockKeys.set(id, k); else mockKeys.delete(id); },
}));
beforeEach(() => mockKeys.clear());

const NOW = new Date('2026-10-12T08:00:00.000Z');
/** The classifier answering yes at 0.98, or failing; each request (neutral) lands in `sent`. */
const classifier = (fail?: FakeFailure, sent: FakeRequest[] = []) => fakeClassifierFetch((req) => { sent.push(req); return fail ? { fail } : { ok: { yes: 0.98 } }; });

test('a pasted key is trimmed and stored, and a new key clears "key refused"', async () => {
  const { db } = makeTestDb();
  await setSetting(db, 'mailTriage.keyRefused', true);
  expect(await saveTriageKey(db, '  ts-live-abcdef123456\n')).toBe(true);
  expect(mockKeys.get('typesafe')).toBe('ts-live-abcdef123456');
  expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(false);
});

test('a pasted text that is not a key is not stored', async () => {
  const { db } = makeTestDb();
  await setSetting(db, 'mailTriage.keyRefused', true);
  expect(await saveTriageKey(db, 'twee woorden')).toBe(false);
  expect(await saveTriageKey(db, '   ')).toBe(false);
  expect(mockKeys.has('typesafe')).toBe(false);
  expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(true);
});

test('forgetting the key removes it and turns the mail check off', async () => {
  const { db } = makeTestDb();
  mockKeys.set('typesafe', 'ts-old');
  await setSetting(db, 'mailTriage', true);
  expect(await saveTriageKey(db, null)).toBe(true);
  expect(mockKeys.has('typesafe')).toBe(false);
  expect(await getSetting(db, 'mailTriage')).toBe(false);
});

test('switching on marks mail older than 14 days as checked; switching off keeps the marks', async () => {
  const { db } = makeTestDb();
  mockKeys.set('typesafe', 'ts-key');
  const msg = (id: string, receivedAt: string) => insertMessage(db, { mailAccountId: 1, messageId: id, sender: 'a@b.nl', subject: 's', receivedAt });
  const old = await msg('old', '2026-09-27T07:59:00.000Z');
  const recent = await msg('recent', '2026-09-28T08:01:00.000Z');
  await setTriageEnabled(db, true, NOW);
  expect(await getSetting(db, 'mailTriage')).toBe(true);
  const rows = await db.select().from(mailMessages);
  expect(rows.find((r) => r.id === old)?.triagedAt).toBe(NOW.toISOString());
  expect(rows.find((r) => r.id === recent)?.triagedAt).toBeNull();
  await setTriageEnabled(db, false, NOW);
  expect(await getSetting(db, 'mailTriage')).toBe(false);
  expect((await db.select().from(mailMessages)).find((r) => r.id === old)?.triagedAt).toBe(NOW.toISOString());
});

test('without a key the mail check stays off', async () => {
  const { db } = makeTestDb();
  await setTriageEnabled(db, true, NOW);
  expect(await getSetting(db, 'mailTriage')).toBeNull();
});

test('the connection test asks one tiny yes/no question and reads the answer as ok', async () => {
  const { db } = makeTestDb();
  const calls: FakeRequest[] = [];
  expect(await testTriageConnection(db, 'ts-key', classifier(undefined, calls))).toBe('ok');
  expect(calls).toHaveLength(1);
  const [sent] = calls;
  expect(sent.state).toEqual({ text: 'test' });
  expect(sent.questions).toEqual(TEST_REQUEST.questions);
  expect(Object.keys(sent.questions)).toEqual(['ok']);
  expect(sent.questions.ok.kind).toBe('yesno');
  expect(await getSetting(db, 'mailTriage.keyRefused')).toBeNull();
  expect((await db.select().from(llmCalls)).map((c) => [c.task, c.promptVersion])).toEqual([['mailTriage', 'test@v1']]);
});

test('a working connection test clears "key refused", so Jev is used again', async () => {
  const { db } = makeTestDb();
  await setSetting(db, 'mailTriage.keyRefused', true);
  expect(await testTriageConnection(db, 'ts-key', classifier())).toBe('ok');
  expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(false);
});

test('a 401 reads as a refused key and is remembered; anything else is no connection', async () => {
  const { db } = makeTestDb();
  expect(await testTriageConnection(db, 'ts-key', classifier('auth'))).toBe('auth');
  expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(true);
  const { db: db2 } = makeTestDb();
  expect(await testTriageConnection(db2, 'ts-key', classifier('unavailable'))).toBe('network');
  const offline = jest.fn(async () => { throw new TypeError('Network request failed'); }) as unknown as typeof fetch;
  expect(await testTriageConnection(db2, 'ts-key', offline)).toBe('network');
  expect(await getSetting(db2, 'mailTriage.keyRefused')).toBeNull();
  expect((await db2.select().from(llmCalls)).every((c) => c.promptVersion === 'test@v1')).toBe(true);
});

test('the masked key shows only its start and last four characters', () => {
  expect(maskKey('ts-live-abcdef123456')).toBe('ts-••••3456');
  expect(maskKey('short')).toBe('••••');
});
