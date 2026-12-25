import { makeTestDb } from '@/data/__tests__/testDb';
import { llmCalls } from '@/data/schema';
import type { ChoiceAnswer } from '@/integrations/classifier';
import { failingClassifierFetch, fakeClassifierFetch, type FakeRequest, type Respond } from '@/integrations/classifier/testing';

let mockTypesafe: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockTypesafe : null) }));
import { agree, checkMeaning } from '../meaning';

const ans = (choice: string, confidence: number): ChoiceAnswer => ({ kind: 'choice', choice, confidence, probabilities: { [choice]: confidence } });

describe('agree', () => {
  test('same topic, both confident: the meaning survived', () => expect(agree(ans('housing', 0.95), ans('housing', 0.9))).toBe(true));
  test('different topics: doubted', () => expect(agree(ans('housing', 0.95), ans('food', 0.95))).toBe(false));
  test('either side below the act band: doubted', () => {
    expect(agree(ans('housing', 0.95), ans('housing', 0.6))).toBe(false);
    expect(agree(ans('housing', 0.4), ans('housing', 0.95))).toBe(false);
  });
  test('both "other" proves nothing: doubted', () => expect(agree(ans('other', 0.99), ans('other', 0.99))).toBe(false));
});

const topicOf = (s: string) => (/huur|rent/i.test(s) ? 'housing' : /melk|milk/i.test(s) ? 'food' : 'other');
const sent: FakeRequest[] = [];
const bySide: Respond = (req) => {
  sent.push(req);
  const state = req.state as Record<string, { original: string; translated: string }>;
  return Object.fromEntries(Object.keys(req.questions).map((id) => [id, { choice: topicOf(state[id.slice(0, -1)][id.endsWith('o') ? 'original' : 'translated']), confidence: 0.95 }]));
};

beforeEach(() => { mockTypesafe = 'ts-key'; sent.length = 0; });

test('one answer per pair, in order, from the topic of each side', async () => {
  const { db } = makeTestDb();
  const out = await checkMeaning(db, [
    { original: 'Huur september', translated: 'Rent September' },
    { original: 'Melk', translated: 'Rent' },
    { original: 'Hmm', translated: 'Hmm' },
  ], { fetch: fakeClassifierFetch(bySide) });
  expect(out).toEqual([true, false, false]);
  expect((await db.select().from(llmCalls)).map((r) => [r.task, r.promptVersion, r.ok])).toEqual([['translateCheck', 'translateCheck.jev@v1', 1]]);
});
test('it gets the two texts with the placeholders cut out, and nothing else', async () => {
  const { db } = makeTestDb();
  await checkMeaning(db, [{ original: 'Huur van ⟦1⟧ tot ⟦12⟧', translated: 'Rent from ⟦1⟧ to ⟦12⟧' }], { fetch: fakeClassifierFetch(bySide) });
  expect(sent.map((r) => r.state)).toEqual([{ t0: { original: 'Huur van tot', translated: 'Rent from to' } }]);
});
test('no key for the classifier: null and no request', async () => {
  mockTypesafe = null;
  const { db } = makeTestDb();
  const f = jest.fn() as unknown as typeof fetch;
  expect(await checkMeaning(db, [{ original: 'a', translated: 'b' }], { fetch: f })).toBeNull();
  expect(f).not.toHaveBeenCalled();
});
test('the classifier away or refusing: null, never a throw', async () => {
  const { db } = makeTestDb();
  for (const outcome of ['unavailable', 'network', 'invalid', 'badReply', 'auth'] as const) expect([outcome, await checkMeaning(db, [{ original: 'Huur', translated: 'Rent' }], { fetch: failingClassifierFetch(outcome) })]).toEqual([outcome, null]);
});
test('an empty list has an answer without a classifier too', async () => {
  mockTypesafe = null;
  const { db } = makeTestDb();
  expect(await checkMeaning(db, [])).toEqual([]);
});
