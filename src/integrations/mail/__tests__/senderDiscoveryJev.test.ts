import { makeTestDb } from '@/data/__tests__/testDb';
import { listSenders } from '@/data/repos/mail';
import { getSetting, setSetting } from '@/data/repos/settings';
import { llmCalls } from '@/data/schema';
import { CLASSIFIER_TASKS } from '@/integrations/ai/route';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { failingClassifierFetch } from '@/integrations/classifier/testing';
import { discoverSenders } from '../senders';
import type { MailHeader, MailProvider } from '../types';

// M6 (Jev everywhere, spec §3): sender discovery asks Jev, from the headers only, whether an unknown sender's mail is
// transactional (yes/no) and what kind (Choice → kindHint). Only with the mail check on (consent) and a key; the
// keyword rules stay as the fallback. ≥ 0.50 proposed (the owner confirms every sender); kindHint at ≥ 0.80.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : null) }));
beforeEach(() => { mockKey = 'ts-key'; });

const HEADERS: MailHeader[] = [
  { id: '1', from: 'orders@hema.nl', subject: 'Bedankt voor je bestelling 4402', receivedAt: '2026-09-10T10:00:00Z' },
  { id: '2', from: 'nieuws@winkelhuis.nl', subject: 'Nieuw: bestelling vóór 22:00, morgen in huis!', receivedAt: '2026-09-12T08:00:00Z' },
  { id: '3', from: 'nieuws@winkelhuis.nl', subject: 'Je bestelling gratis verzonden deze week', receivedAt: '2026-09-05T08:00:00Z' },
];
const provider = { listHeaders: jest.fn(async () => HEADERS) } as unknown as MailProvider;

async function setup(check = true) {
  const { db } = makeTestDb();
  if (check) await setSetting(db, 'mailTriage', true);
  return db;
}
// Answers per sender by the domain in the state: [transactional, kind, kind confidence].
const answer = (by: Record<string, [number, string, number]>): Pick => (id, _q, state) => {
  const s = state[id.replace(/_kind$/, '')];
  const a = s && by[s.domain];
  if (!a) return undefined;
  return id.endsWith('_kind') ? { choice: a[1], confidence: a[2] } : { yes: a[0] };
};
const proposed = async (db: Awaited<ReturnType<typeof setup>>) => (await listSenders(db, 'proposed')).map((s) => [s.displayName, s.kindHint]);

test('a newsletter with "bestelling" in its subject is not proposed; a real order sender is, with its kindHint', async () => {
  const db = await setup();
  const sent: any[] = [];
  const n = await discoverSenders(db, provider, 'tok', 1, '2026-06-15', 'jan@gmail.com', { classifierFetch: classifierFetch(answer({ 'hema.nl': [0.93, 'purchase', 0.9], 'winkelhuis.nl': [0.1, 'purchase', 0.4] }), sent) });
  expect(n).toBe(1);
  expect(await proposed(db)).toEqual([['Hema', 'purchase']]);
  // Headers only: the sender's domain and name, and redacted subjects; no address and no body.
  expect(sent).toHaveLength(1);
  expect(sent[0].state.s0).toEqual({ domain: 'hema.nl', name: 'Hema', subjects: ['Bedankt voor je bestelling 4402'] });
  expect(JSON.stringify(sent)).not.toMatch(/@/);
  expect((await db.select().from(llmCalls)).map((c) => [c.task, c.promptVersion])).toEqual([['senderDiscovery', 'senderDiscovery.jev@v1']]);
  expect(CLASSIFIER_TASKS).toContain('senderDiscovery');
});

test.each([
  [0.8, true],
  [0.79, true],
  [0.5, true],
  [0.49, false],
] as const)('band edge %s: proposed %s; the kindHint only at ≥ 0.80', async (y, isProposed) => {
  const db = await setup();
  await discoverSenders(db, provider, 'tok', 1, '2026-06-15', undefined, { classifierFetch: classifierFetch(answer({ 'hema.nl': [y, 'invoice', y], 'winkelhuis.nl': [0.1, 'purchase', 0.4] }), []) });
  expect(await proposed(db)).toEqual(isProposed ? [['Hema', y >= 0.8 ? 'invoice' : null]] : []);
});

test('`none` as the kind leaves the kindHint empty', async () => {
  const db = await setup();
  await discoverSenders(db, provider, 'tok', 1, '2026-06-15', undefined, { classifierFetch: classifierFetch(answer({ 'hema.nl': [0.9, 'none', 0.9], 'winkelhuis.nl': [0.9, 'none', 0.9] }), []) });
  expect(await proposed(db)).toEqual([['Hema', null], ['Winkelhuis', null]]);
});

describe('without Jev: the keyword rules, as today', () => {
  const never = (async () => { throw new Error('Jev must not be called'); }) as unknown as typeof fetch;
  test('no key: both keyword senders are proposed, no call', async () => {
    mockKey = null;
    const db = await setup();
    expect(await discoverSenders(db, provider, 'tok', 1, '2026-06-15', undefined, { classifierFetch: never })).toBe(2);
    expect(await proposed(db)).toEqual([['Hema', null], ['Winkelhuis', null]]);
  });

  test('mail check off (no consent): the keyword rules, no call', async () => {
    const db = await setup(false);
    expect(await discoverSenders(db, provider, 'tok', 1, '2026-06-15', undefined, { classifierFetch: never })).toBe(2);
  });

  test.each(['network', 401] as const)('Jev %s: the keyword rules', async (failure) => {
    const db = await setup();
    const f = failingClassifierFetch(failure === 'network' ? 'network' : 'auth');
    expect(await discoverSenders(db, provider, 'tok', 1, '2026-06-15', undefined, { classifierFetch: f })).toBe(2);
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(failure === 401 ? true : null);
  });
});
