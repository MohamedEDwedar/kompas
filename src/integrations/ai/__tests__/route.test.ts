import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import { getTaskConfig, setTaskConfig } from '@/integrations/model';
import { engineFor, CLASSIFIER_TASKS } from '../route';
import { visionReady } from '@/integrations/model';

// Task 4b: two AI choices. Classification tasks go to the classifier (TypeSafe Jev) when its key is set; everything else (and a
// classification task without a key, when it has a model prompt) goes to the owner's model; else rules.
const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null }));

const DEEPSEEK = { providerId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' };
const GEMINI = { providerId: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'gemini-2.5-flash' };
const WITH_PROMPT = ['mailClassify', 'categorise', 'itemKinds'];

beforeEach(() => mockKeys.clear());

test('every CLASSIFIER_TASKS entry goes to the classifier with its key (keystore name typesafe)', async () => {
  const { db } = makeTestDb();
  mockKeys.set('typesafe', 'ts-key');
  await setTaskConfig(db, 'default', DEEPSEEK);
  for (const task of CLASSIFIER_TASKS) expect([task, await engineFor(db, task)]).toEqual([task, 'classifier']);
});

test('without a key: model when configured and the task has a model prompt, else rules', async () => {
  const { db } = makeTestDb();
  for (const task of CLASSIFIER_TASKS) expect([task, await engineFor(db, task)]).toEqual([task, 'rules']);
  await setTaskConfig(db, 'default', DEEPSEEK);
  for (const task of CLASSIFIER_TASKS) expect([task, await engineFor(db, task)]).toEqual([task, WITH_PROMPT.includes(task) ? 'model' : 'rules']);
});

test('a key the classifier refused counts as no key', async () => {
  const { db } = makeTestDb();
  mockKeys.set('typesafe', 'ts-key');
  await setSetting(db, 'mailTriage.keyRefused', true);
  expect(await engineFor(db, 'categorise')).toBe('rules');
  await setTaskConfig(db, 'default', DEEPSEEK);
  expect(await engineFor(db, 'categorise')).toBe('model');
});

test('chat, explain, receiptVision, narration and mailExtract go to the model, even with a Jev key', async () => {
  const { db } = makeTestDb();
  mockKeys.set('typesafe', 'ts-key');
  for (const task of ['chat', 'explain', 'narration', 'mailExtract', 'receiptVision']) expect(await engineFor(db, task)).toBe('rules');
  await setTaskConfig(db, 'default', GEMINI); // a model that reads images serves vision too
  for (const task of ['chat', 'explain', 'narration', 'mailExtract', 'receiptVision']) expect([task, await engineFor(db, task)]).toEqual([task, 'model']);
});

test('an ai.<task> override still wins for model tasks; a text-only default does not serve vision', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'chat', { providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' });
  expect(await engineFor(db, 'chat')).toBe('model');
  expect(await engineFor(db, 'explain')).toBe('rules');
  await setTaskConfig(db, 'default', DEEPSEEK);
  expect((await getTaskConfig(db, 'chat'))?.model).toBe('gpt-4o-mini');
  expect(await engineFor(db, 'receiptVision')).toBe('rules');
  await setTaskConfig(db, 'receiptVision', GEMINI);
  expect(await engineFor(db, 'receiptVision')).toBe('model');
  expect((await getTaskConfig(db, 'receiptVision'))?.model).toBe('gemini-2.5-flash');
});

describe('visionReady', () => {
  test('no model: not ready, nothing to suggest', async () => {
    const { db } = makeTestDb();
    expect(await visionReady(db)).toEqual({ ok: false, suggestion: null });
  });

  test('a default model that reads images is ready', async () => {
    const { db } = makeTestDb();
    await setTaskConfig(db, 'default', GEMINI);
    expect(await visionReady(db)).toEqual({ ok: true, suggestion: null });
  });

  test('a text-only default: the provider\'s recommended vision model from its model list', async () => {
    const { db } = makeTestDb();
    await setTaskConfig(db, 'default', { providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'o3-mini' });
    await setSetting(db, 'ai.models.openai', ['o3-mini', 'gpt-4o', 'gpt-4.1']);
    expect(await visionReady(db)).toEqual({ ok: false, suggestion: { providerId: 'openai', model: 'gpt-4o' } });
  });

  test('without a stored model list it asks the provider once, with the stored key, and keeps the list', async () => {
    const { db } = makeTestDb();
    mockKeys.set('openai', 'sk-o');
    await setTaskConfig(db, 'default', { providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'o3-mini' });
    const urls: string[] = [];
    const f = (async (u: string) => { urls.push(u); return { ok: true, status: 200, json: async () => ({ data: [{ id: 'o3-mini' }, { id: 'gpt-4o-mini' }] }) }; }) as unknown as typeof fetch;
    expect(await visionReady(db, { fetchImpl: f })).toEqual({ ok: false, suggestion: { providerId: 'openai', model: 'gpt-4o-mini' } });
    expect(urls).toEqual(['https://api.openai.com/v1/models']);
    expect(await getSetting(db, 'ai.models.openai')).toEqual(['o3-mini', 'gpt-4o-mini']);
    const offline = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    expect(await visionReady(db, { fetchImpl: offline })).toEqual({ ok: false, suggestion: { providerId: 'openai', model: 'gpt-4o-mini' } });
  });

  test('an explicit ai.receiptVision is ready; an unreachable provider gives no suggestion', async () => {
    const { db } = makeTestDb();
    await setTaskConfig(db, 'default', DEEPSEEK);
    const offline = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    mockKeys.set('deepseek', 'sk-d');
    expect(await visionReady(db, { fetchImpl: offline })).toEqual({ ok: false, suggestion: null });
    await setTaskConfig(db, 'receiptVision', GEMINI);
    expect(await visionReady(db)).toEqual({ ok: true, suggestion: null });
  });
});

test('incoming texts: the check of a translation is the classifier’s alone, the better wording the model’s', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', DEEPSEEK);
  expect([await engineFor(db, 'translateCheck'), await engineFor(db, 'translate')]).toEqual(['rules', 'model']);
  mockKeys.set('typesafe', 'ts-key');
  expect([await engineFor(db, 'translateCheck'), await engineFor(db, 'translate')]).toEqual(['classifier', 'model']);
});
