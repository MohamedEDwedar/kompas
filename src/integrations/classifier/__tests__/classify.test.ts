import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting } from '@/data/repos/settings';
import { llmCalls } from '@/data/schema';
import {
  buildBatch,
  classifierKey,
  classifierLimits,
  classifierName,
  classifierProviderId,
  classify,
  ClassifierAuthError,
  ClassifierBadReply,
  ClassifierRateLimited,
  ClassifierUnavailable,
  registerProvider,
  type Answer,
  type ChoiceQuestion,
  type ClassifyRequest,
  type Question,
  type YesNoQuestion,
} from '@/integrations/classifier';
import type { ClassifierProvider } from '../providers';
import { fakeClassifierFetch } from '../testing';

// The layer around any adapter: the provider comes from one config value, the key from the keystore under that
// provider's keyName, one retry on a rate limit, llm_calls logging with the answering model, answers checked against
// the questions, and every failure a neutral error. A fake second provider stands in for "the next classifier".

let mockProvider = 'typesafe-jev';
jest.mock('../../../../config/classifier.json', () => {
  const actual = jest.requireActual('../../../../config/classifier.json');
  // Getters defined after the spread (a spread would read them once, at load).
  const config = { ...actual, providers: { ...actual.providers, 'fake-echo': { keyName: 'echo' } } };
  Object.defineProperty(config, 'provider', { get: () => mockProvider });
  Object.defineProperty(config, 'displayName', { get: () => (mockProvider === 'fake-echo' ? 'Fake Echo' : actual.displayName) });
  return config;
});
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async (id: string) => ({ typesafe: 'ts-key', echo: 'echo-key' } as Record<string, string>)[id] ?? null) }));

/** A second classifier: answers every Choice with its first option and every yes/no with yes, and records its calls. */
function echoProvider(behave: (n: number) => 'ok' | 'limited' | 'down' | 'bug' | 'wrongKind' = () => 'ok') {
  const calls: { key: string; task: string; questions: string[] }[] = [];
  const answerTo = (q: Question): Answer =>
    q.kind === 'choice'
      ? { kind: 'choice', choice: Object.keys(q.options)[0], confidence: 0.95, probabilities: {} }
      : q.kind === 'score'
        ? { kind: 'score', score: 1, level: 1, confidence: 0.9, probabilities: {} }
        : { kind: 'yesno', yes: 0.9, confidence: 0.8 };
  const provider: ClassifierProvider = {
    id: 'fake-echo',
    logName: 'echo',
    model: 'echo-1',
    maxOptions: 10,
    maxStateTokens: 70,
    questionTokens: (q) => Math.ceil(JSON.stringify(q).length / 3),
    async classify(key, req) {
      calls.push({ key, task: req.task, questions: Object.keys(req.questions) });
      const how = behave(calls.length);
      if (how === 'limited') throw new ClassifierRateLimited('echo busy', 2500);
      if (how === 'down') throw new ClassifierUnavailable('echo down');
      if (how === 'bug') throw new TypeError('echo exploded');
      const answers = Object.fromEntries(Object.entries(req.questions).map(([id, q]) => [id, how === 'wrongKind' ? { kind: 'yesno', yes: 1, confidence: 1 } : answerTo(q)])) as Record<string, Answer>;
      return { answers: { ...answers, extra: { kind: 'yesno', yes: 1, confidence: 1 } }, model: 'echo-1.2' };
    },
    decode: () => { throw new Error('no recordings'); },
    encode: () => { throw new Error('no recordings'); },
  };
  return { provider, calls };
}

const QUESTIONS = {
  store: { kind: 'choice', prompt: 'Which store is `receipt`?', options: { lidl: 'Lidl', ah: 'Albert Heijn', none: 'Another store' } } satisfies ChoiceQuestion,
  known: { kind: 'yesno', prompt: 'Is `receipt` from a known store?' } satisfies YesNoQuestion,
};
const REQ: ClassifyRequest<typeof QUESTIONS> = { task: 'storeMatch', promptVersion: 'storeMatch@v1', state: { receipt: 'LIDL 1234' }, questions: QUESTIONS };

afterEach(() => { mockProvider = 'typesafe-jev'; });

describe('one config value picks the provider', () => {
  test('provider "fake-echo": classify, the key, the name and the limits all come from the registered adapter', async () => {
    const { db } = makeTestDb();
    const echo = echoProvider();
    registerProvider(echo.provider);
    mockProvider = 'fake-echo';
    const typesafeServer = jest.fn();
    const a = await classify(db, REQ, { fetch: typesafeServer as unknown as typeof fetch });
    expect(a).toEqual({ store: { kind: 'choice', choice: 'lidl', confidence: 0.95, probabilities: {} }, known: { kind: 'yesno', yes: 0.9, confidence: 0.8 } });
    expect(echo.calls).toEqual([{ key: 'echo-key', task: 'storeMatch', questions: ['store', 'known'] }]);
    expect(typesafeServer).not.toHaveBeenCalled();
    expect(await classifierKey()).toBe('echo-key');
    expect(classifierProviderId()).toBe('fake-echo');
    expect(classifierName()).toBe('Fake Echo');
    expect(classifierLimits()).toMatchObject({ maxOptions: 10, maxStateTokens: 70, maxMailsPerSync: 200 });
    expect((await db.select().from(llmCalls)).map((c) => [c.task, c.provider, c.model, c.promptVersion, c.ok])).toEqual([['storeMatch', 'echo', 'echo-1.2', 'storeMatch@v1', 1]]);
  });

  test('provider "typesafe-jev" (as shipped): the same request goes to the Jev adapter', async () => {
    const { db } = makeTestDb();
    const echo = echoProvider();
    registerProvider(echo.provider);
    const urls: string[] = [];
    const server = fakeClassifierFetch((req) => { urls.push(req.url); return { store: { choice: 'ah', confidence: 0.9 }, known: { yes: 0.2 } }; });
    const a = await classify(db, REQ, { fetch: server });
    expect(a.store.choice).toBe('ah');
    expect(a.known.yes).toBe(0.2);
    expect(echo.calls).toEqual([]);
    expect(urls).toHaveLength(1);
    expect(await classifierKey()).toBe('ts-key');
    expect(classifierName()).toBe('TypeSafe Jev');
    expect(classifierLimits()).toMatchObject({ maxOptions: 255, maxStateTokens: 32_000 });
    expect((await db.select().from(llmCalls)).map((c) => [c.task, c.provider])).toEqual([['storeMatch', 'typesafe']]);
  });

  test('a provider id nobody registered is a clear error', async () => {
    mockProvider = 'nobody';
    await expect(classify(makeTestDb().db, REQ)).rejects.toThrow(/no provider "nobody"/);
  });
});

describe('what the layer does for every provider', () => {
  beforeEach(() => { mockProvider = 'fake-echo'; });

  test('a rate limit is retried once after the provider’s hint (capped at 5 s); a second one is thrown', async () => {
    const { db } = makeTestDb();
    const waits: number[] = [];
    const sleep = async (ms: number) => { waits.push(ms); };
    const once = echoProvider((n) => (n === 1 ? 'limited' : 'ok'));
    registerProvider(once.provider);
    expect((await classify(db, REQ, { sleep })).store.choice).toBe('lidl');
    expect(once.calls).toHaveLength(2);
    const twice = echoProvider(() => 'limited');
    registerProvider(twice.provider);
    await expect(classify(db, REQ, { sleep })).rejects.toBeInstanceOf(ClassifierRateLimited);
    expect(twice.calls).toHaveLength(2);
    expect(waits).toEqual([2500, 2500]);
    // One row per call, the retry included.
    expect((await db.select().from(llmCalls)).map((c) => c.ok)).toEqual([1, 0]);
  });

  test('an outage is not retried; an adapter bug reaches the caller as ClassifierUnavailable', async () => {
    const { db } = makeTestDb();
    const down = echoProvider(() => 'down');
    registerProvider(down.provider);
    await expect(classify(db, REQ)).rejects.toThrow(new ClassifierUnavailable('echo down'));
    expect(down.calls).toHaveLength(1);
    registerProvider(echoProvider(() => 'bug').provider);
    const e = await classify(db, REQ).catch((x) => x);
    expect(e).toBeInstanceOf(ClassifierUnavailable);
    expect(e.message).toBe('fake-echo: echo exploded');
    const rows = await db.select().from(llmCalls);
    expect(rows.map((r) => r.error)).toEqual(['ClassifierUnavailable: echo down', 'ClassifierUnavailable: fake-echo: echo exploded']);
    expect(rows.every((r) => r.model === 'echo-1')).toBe(true);
  });

  test('answers of the wrong kind are refused; answers nobody asked for are dropped', async () => {
    const { db } = makeTestDb();
    registerProvider(echoProvider(() => 'wrongKind').provider);
    await expect(classify(db, REQ)).rejects.toThrow(new ClassifierBadReply('classifier: answer store is a yesno, not a choice'));
    registerProvider(echoProvider().provider);
    expect(Object.keys(await classify(db, REQ))).toEqual(['store', 'known']);
  });

  test('a 401 from any provider is remembered as a refused key; no stored key means no call', async () => {
    const { db } = makeTestDb();
    const refusing: ClassifierProvider = { ...echoProvider().provider, classify: async () => { throw new ClassifierAuthError('echo 401'); } };
    registerProvider(refusing);
    await expect(classify(db, REQ)).rejects.toBeInstanceOf(ClassifierAuthError);
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(true);
    const { db: db2 } = makeTestDb();
    const echo = echoProvider();
    registerProvider(echo.provider);
    const secrets = jest.requireMock('@/integrations/llm/secrets');
    secrets.getApiKey.mockResolvedValueOnce(null);
    await expect(classify(db2, REQ)).rejects.toThrow(/no key/);
    expect(echo.calls).toEqual([]);
    expect(await getSetting(db2, 'mailTriage.keyRefused')).toBeNull();
    expect(await db2.select().from(llmCalls)).toEqual([]);
  });

  test('the stores pattern: per-kind tasks and batching over the provider’s own caps', async () => {
    const { db } = makeTestDb();
    const echo = echoProvider();
    registerProvider(echo.provider);
    const kinds = { lidl: 'Lidl', ah: 'Albert Heijn', none: 'Neither' };
    const items = ['LIDL 1', 'AH 2', 'LIDL 3', 'JUMBO 4'].map((line) => ({
      state: { line },
      questions: (p: string) => ({ [p]: { kind: 'choice', prompt: `Which store printed \`${p}.line\`?`, options: kinds } as ChoiceQuestion, [`${p}_known`]: { kind: 'yesno', prompt: `Is \`${p}\` known?` } as YesNoQuestion }),
    }));
    const batches = buildBatch(items, (_, i) => `s${i}`);
    expect(batches.length).toBeGreaterThan(1); // the fake's cap is 70 tokens
    for (const b of batches) await classify(db, { task: 'storeName', promptVersion: 'storeName@v1', ...b });
    expect(echo.calls.every((c) => c.task === 'storeName')).toBe(true);
    expect(echo.calls.flatMap((c) => c.questions).filter((q) => !q.endsWith('_known'))).toEqual(['s0', 's1', 's2', 's3']);
  });
});
