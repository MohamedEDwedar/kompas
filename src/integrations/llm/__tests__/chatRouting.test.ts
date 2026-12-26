import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { currentThreadId, listMessages } from '@/data/repos/chat';
import { getSetting } from '@/data/repos/settings';
import { goals, llmCalls, wishlist } from '@/data/schema';
import { DEMO_NOW } from '@/lib/clock';
import { CLASSIFIER_TASKS } from '@/integrations/ai/route';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { failingClassifierFetch } from '@/integrations/classifier/testing';
import { runChat, type ChatEvent, type ChatLlm } from '../chat';
import { INTENT_TOOLS, INTENTS } from '../chatQuestions';
import { routeChat } from '../chatRouting';
import type { ToolCtx } from '../tools';
import { textOf } from '@/integrations/model';

// M9 (Jev everywhere, spec §3): Jev routes a chat question (intent Choice + "wants a change" yes/no). At ≥ 0.80 the
// matching read tool runs first and its result rides into the first model call; a write is never prefetched and still
// asks the owner. No key, or Jev failing: the tool loop as today.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : null) }));

let db: ReturnType<typeof makeTestDb>['db'];
let ctx: ToolCtx;
beforeEach(async () => {
  mockKey = 'ts-key';
  db = makeTestDb().db;
  await seedDemo(db, null);
  ctx = { db, now: DEMO_NOW, payday: 24, lang: 'nl' };
});
const scripted = (steps: Awaited<ReturnType<ChatLlm>>[]): ChatLlm & { seen: Parameters<ChatLlm>[] } => {
  const seen: Parameters<ChatLlm>[] = [];
  let i = 0;
  return Object.assign(async (...a: Parameters<ChatLlm>) => { seen.push(structuredClone(a)); return steps[Math.min(i++, steps.length - 1)]; }, { seen });
};
const route = (intent: string, confidence: number, change = 0.05): Pick => (id) => (id === 'intent' ? { choice: intent, confidence } : id === 'wants_change' ? { yes: change } : undefined);
const FITS = 'Past een aankoop van € 249 nog deze maand? Mail me op jan@example.com';

test('"fits a € 249 purchase?" → the purchase check is prefetched into the first model call at ≥ 0.80', async () => {
  const llm = scripted([{ content: 'Ja, dat past.' }]);
  const events: ChatEvent[] = [];
  const sent: any[] = [];
  expect(await runChat(db, FITS, { ctx, onEvent: (e) => events.push(e), llm, classifierFetch: classifierFetch(route('fits_purchase', 0.9), sent) })).toBe('Ja, dat past.');
  const [first] = llm.seen;
  const call = first[0].find((m) => m.role === 'assistant' && m.toolCalls);
  expect(call).toEqual(expect.objectContaining({ toolCalls: [{ id: 'prefetch_1', name: 'check_purchase', arguments: JSON.stringify({ amount_cents: 24900 }) }] }));
  const result = first[0].find((m) => m.role === 'tool');
  expect(JSON.parse(textOf(result!))).toEqual(expect.objectContaining({ as_of: DEMO_NOW.toISOString() }));
  // The owner sees the source line as for any tool; the thread keeps the call and its result.
  expect(events.map((e) => e.type)).toEqual(['tool_call', 'text']);
  expect((await listMessages(db, await currentThreadId(db, DEMO_NOW))).map((m) => m.role)).toEqual(['user', 'tool_call', 'tool_result', 'assistant']);
  // Jev sees the redacted question only.
  expect(sent[0].state).toEqual({ question: 'Past een aankoop van € 249 nog deze maand? Mail me op [email]' });
  expect((await db.select().from(llmCalls)).map((c) => [c.task, c.promptVersion])).toEqual([['chatRouting', 'chatRouting.jev@v1']]);
  expect(CLASSIFIER_TASKS).toContain('chatRouting');
});

test.each([
  [0.8, true],
  [0.79, false],
  [0.5, false],
] as const)('band edge %s: prefetched %s', async (confidence, prefetched) => {
  const llm = scripted([{ content: 'ok' }]);
  await runChat(db, FITS, { ctx, onEvent: () => {}, llm, classifierFetch: classifierFetch(route('fits_purchase', confidence), []) });
  expect(llm.seen[0][0].some((m) => m.role === 'tool')).toBe(prefetched);
});

// Clarity C7: the amount alone would be answered for today, once and in full. With a day, somebody to share with, a number of things or a price that comes back,
// the model calls the tool itself, or says that it cannot answer.
test.each(['Kan ik € 350 uitgeven in maart?', 'Can I afford € 350 next Saturday?', 'هل أقدر على ٣٥٠ يورو الشهر القادم؟', 'Past € 350 als ik het deel met Sara, samen dus?',
  'Can I afford a lease of € 350 a month?', 'Can I afford two tickets of € 80?', 'Can I afford a holiday of € 2k?'])('no answer for now is prefetched for: %s', async (question) => {
  const llm = scripted([{ content: 'ok' }]);
  await runChat(db, question, { ctx, onEvent: () => {}, llm, classifierFetch: classifierFetch(route('fits_purchase', 0.95), []) });
  expect(llm.seen[0][0].some((m) => m.role === 'tool')).toBe(false);
});

test('a thing the owner is saving for, named in the question: the check gets the name of its plan, and nothing else of the question (C7, C-72)', async () => {
  const { db: own } = makeTestDb();
  await own.insert(goals).values([{ label: 'Reis naar Rome', targetCents: 200000, monthlyContributionCents: 33400, startsOn: '2026-10-24', deadline: '2027-03-24' }, { label: 'Buffer', targetCents: 200000, monthlyContributionCents: 0, isBuffer: 1 }]);
  const asked = async (question: string) => (await routeChat(own, question, { classifierFetch: classifierFetch(route('fits_purchase', 0.95), []) })).map((p) => JSON.parse(p.arguments));
  expect(await asked('Past onze reis naar Rome van € 2.000?')).toEqual([{ amount_cents: 200000, label: 'Reis naar Rome' }]);
  for (const question of ['Past een bank van € 2.000?', 'Past een buffer van € 2.000?']) expect(await asked(question)).toEqual([{ amount_cents: 200000 }]);
});

test('a question that wants a change prefetches nothing; the write still asks the owner', async () => {
  const add = { content: null, toolCalls: [{ id: 'w1', name: 'add_to_wishlist', arguments: JSON.stringify({ label: 'Koptelefoon', amount_cents: 24900 }) }] };
  const llm = scripted([add, { content: 'Niet toegevoegd.' }]);
  const events: ChatEvent[] = [];
  const before = (await db.select().from(wishlist)).length;
  await runChat(db, 'zet een koptelefoon van € 249 op mijn lijst', { ctx, onEvent: (e) => { events.push(e); if (e.type === 'confirm') e.resolve(false); }, llm, classifierFetch: classifierFetch(route('fits_purchase', 0.95, 0.9), []) });
  expect(llm.seen[0][0].some((m) => m.role === 'tool')).toBe(false);
  expect(events.map((e) => e.type)).toContain('confirm');
  expect(await db.select().from(wishlist)).toHaveLength(before); // declined: nothing written
});

test('every intent maps to read tools only (writes are never prefetched)', () => {
  const { registry } = require('../tools') as typeof import('../tools');
  require('../tools/read');
  require('../tools/write');
  for (const intent of INTENTS) for (const name of INTENT_TOOLS[intent] ?? []) expect(registry.get(name)?.write).toBeFalsy();
});

test('an intent without a read tool (app help, out of scope) prefetches nothing', async () => {
  const llm = scripted([{ content: 'ok' }]);
  await runChat(db, 'hoe zet ik de donkere modus aan?', { ctx, onEvent: () => {}, llm, classifierFetch: classifierFetch(route('app_help', 0.95), []) });
  expect(llm.seen[0][0].some((m) => m.role === 'tool')).toBe(false);
});

describe('without Jev: the tool loop as today', () => {
  const never = (async () => { throw new Error('Jev must not be called'); }) as unknown as typeof fetch;
  test('no key: no prefetch, nothing sent', async () => {
    mockKey = null;
    const llm = scripted([{ content: 'ok' }]);
    await runChat(db, FITS, { ctx, onEvent: () => {}, llm, classifierFetch: never });
    expect(llm.seen[0][0].some((m) => m.role === 'tool')).toBe(false);
    expect(await db.select().from(llmCalls)).toEqual([]);
  });

  test.each(['network', 401] as const)('Jev %s: no prefetch', async (failure) => {
    const f = failingClassifierFetch(failure === 'network' ? 'network' : 'auth');
    const llm = scripted([{ content: 'ok' }]);
    expect(await runChat(db, FITS, { ctx, onEvent: () => {}, llm, classifierFetch: f })).toBe('ok');
    expect(llm.seen[0][0].some((m) => m.role === 'tool')).toBe(false);
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(failure === 401 ? true : null);
  });
});

test('amountCents reads English and Dutch notation, and refuses two amounts', () => {
  const { amountCents } = jest.requireActual('../chatRouting');
  expect(amountCents('can I buy it for €12.50')).toBe(1250);
  expect(amountCents('is €1,249.50 ok')).toBe(124950);
  expect(amountCents('12.50 euro')).toBe(1250);
  expect(amountCents('€ 1.249,50')).toBe(124950);
  expect(amountCents('249 euro')).toBe(24900);
  expect(amountCents('€10 or €20?')).toBeNull();
  expect(amountCents('no amount')).toBeNull();
});
