import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { currentThreadId, listMessages } from '@/data/repos/chat';
import { wishlist } from '@/data/schema';
import { DEMO_NOW } from '@/lib/clock';
import script from '../../../../tests/fixtures/llm/chat/snacks.json';
import { lookedUp, runChat, type ChatEvent, type ChatLlm } from '../chat';
import { systemPrompt } from '../prompts/chat';
import type { ToolCtx } from '../tools';

// Phase 8 Task 4 (phone spec §13.3–13.4, build spec §27.7): the tool loop over a scripted model.
let db: ReturnType<typeof makeTestDb>['db'];
let ctx: ToolCtx;
beforeEach(async () => {
  db = makeTestDb().db;
  await seedDemo(db, null);
  ctx = { db, now: DEMO_NOW, payday: 24, lang: 'nl' };
});
const scripted = (steps: Awaited<ReturnType<ChatLlm>>[]): ChatLlm & { seen: Parameters<ChatLlm>[] } => {
  const seen: Parameters<ChatLlm>[] = [];
  let i = 0;
  return Object.assign(async (...a: Parameters<ChatLlm>) => { seen.push(a); return steps[Math.min(i++, steps.length - 1)]; }, { seen });
};

test('answers via get_grocery_breakdown in one tool round and persists four rows', async () => {
  const events: ChatEvent[] = [];
  const llm = scripted(script as never);
  const text = await runChat(db, 'hoeveel gaf ik vorige maand uit aan snacks?', { ctx, onEvent: (e) => events.push(e), llm });
  expect(text).toMatch(/snacks/);
  expect(events.map((e) => e.type)).toEqual(['tool_call', 'text']);
  expect(events[0]).toEqual({ type: 'tool_call', name: 'get_grocery_breakdown', label: 'bonnen deze periode' });
  expect((await listMessages(db, await currentThreadId(db, DEMO_NOW))).map((m) => m.role)).toEqual(['user', 'tool_call', 'tool_result', 'assistant']);
  // The second request carries the tool call and its result; the first offered every tool in OpenAI form.
  const [first, second] = llm.seen;
  expect(first[1]).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'function', function: expect.objectContaining({ name: 'get_cycle_summary' }) })]));
  expect(second[0].at(-2)).toEqual(expect.objectContaining({ role: 'assistant', tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'get_grocery_breakdown', arguments: '{"cycles":2}' } }] }));
  expect(second[0].at(-1)).toEqual(expect.objectContaining({ role: 'tool', tool_call_id: 'call_1' }));
  expect(JSON.parse(second[0].at(-1)!.content as string)).toEqual(expect.objectContaining({ cycles: expect.any(Array), as_of: DEMO_NOW.toISOString() }));
});

test('the system prompt carries the accuracy rules and the owner\'s language; earlier turns of today ride along', async () => {
  expect(systemPrompt('nl')).toMatch(/If a question needs a number, call a tool\. If no tool returns it, say you cannot compute it\./);
  expect(systemPrompt('nl')).toMatch(/Quote amounts exactly as returned/);
  expect(systemPrompt('ar')).toMatch(/Arabic/);
  await runChat(db, 'eerste vraag', { ctx, onEvent: () => {}, llm: scripted([{ content: 'eerste antwoord' }]) });
  const llm = scripted([{ content: 'tweede antwoord' }]);
  await runChat(db, 'tweede vraag', { ctx, onEvent: () => {}, llm });
  expect(llm.seen[0][0].map((m) => [m.role, m.content])).toEqual([['system', systemPrompt('nl')], ['user', 'eerste vraag'], ['assistant', 'eerste antwoord'], ['user', 'tweede vraag']]);
});

test('a failed tool goes back to the model as an error, not a crash', async () => {
  const llm = scripted([{ content: null, toolCalls: [{ id: 'a', name: 'query_transactions', arguments: '{"from":"x"}' }] }, { content: 'Dat kon ik niet opzoeken.' }]);
  await runChat(db, 'q', { ctx, onEvent: () => {}, llm });
  expect(JSON.parse(llm.seen[1][0].at(-1)!.content as string)).toEqual({ ok: false, error: expect.stringContaining('invalid arguments') });
});

test('stops after maxRounds with an error event', async () => {
  const events: ChatEvent[] = [];
  const text = await runChat(db, 'q', { ctx, onEvent: (e) => events.push(e), llm: scripted([{ content: null, toolCalls: [{ id: 'x', name: 'get_goals', arguments: '{}' }] }]), maxRounds: 2 });
  expect(text).toBe('');
  expect(events.at(-1)).toEqual({ type: 'error', message: 'Te veel stappen nodig. Stel de vraag kleiner.' });
});

test('write tools wait for the owner: declined writes nothing, allowed writes once', async () => {
  const call = { content: null, toolCalls: [{ id: '1', name: 'add_to_wishlist', arguments: '{"label":"Koptelefoon","amount_cents":24900}' }] };
  const before = (await db.select().from(wishlist)).length;
  const events: ChatEvent[] = [];
  await runChat(db, 'zet de koptelefoon op mijn lijst', { ctx, onEvent: (e) => { events.push(e); if (e.type === 'confirm') e.resolve(false); }, llm: scripted([call, { content: 'Niet toegevoegd.' }]) });
  expect(events.find((e) => e.type === 'confirm')).toEqual(expect.objectContaining({ name: 'add_to_wishlist', args: { label: 'Koptelefoon', amount_cents: 24900 } }));
  expect((await db.select().from(wishlist)).length).toBe(before);
  expect((await listMessages(db, await currentThreadId(db, DEMO_NOW))).some((m) => m.role === 'tool_result' && m.content.includes('declined'))).toBe(true);
  const wrote: string[] = [];
  await runChat(db, 'toch wel', { ctx, onEvent: (e) => { if (e.type === 'confirm') e.resolve(true); if (e.type === 'wrote') wrote.push(e.name); }, llm: scripted([call, { content: 'Toegevoegd.' }]) });
  expect((await db.select().from(wishlist)).length).toBe(before + 1);
  expect(wrote).toEqual(['add_to_wishlist']);
});

test('an unknown tool and a model error end cleanly', async () => {
  const llm = scripted([{ content: null, toolCalls: [{ id: 'u', name: 'drop_table', arguments: '{}' }] }, { content: 'Dat kan ik niet.' }]);
  expect(await runChat(db, 'q', { ctx, onEvent: () => {}, llm })).toBe('Dat kan ik niet.');
  expect(JSON.parse(llm.seen[1][0].at(-1)!.content as string)).toEqual({ ok: false, error: 'unknown tool drop_table' });
  const events: ChatEvent[] = [];
  await expect(runChat(db, 'q', { ctx, onEvent: (e) => events.push(e), llm: async () => { throw new Error('network: down'); } })).rejects.toThrow('network');
});

test('one thread per Amsterdam day', async () => {
  expect(await currentThreadId(db, new Date('2026-09-13T21:30:00Z'))).toBe('2026-09-13');
  expect(await currentThreadId(db, new Date('2026-09-13T22:30:00Z'))).toBe('2026-09-14');
});

test('the source line joins the tools looked up, in all three languages', () => {
  expect(lookedUp(['get_cycle_summary', 'get_movers', 'get_patterns', 'get_movers'], 'nl')).toBe('opgezocht: periodeoverzicht, stijgers, patronen');
  expect(lookedUp(['get_cycle_summary', 'query_transactions', 'get_reference_budgets'], 'en')).toBe('looked up: period overview, transactions, Nibud reference');
  expect(lookedUp(['get_grocery_breakdown', 'get_leaks'], 'ar')).toBe('تم البحث: إيصالات هذه الفترة، التسريبات');
  expect(lookedUp([], 'nl')).toBe('');
});

test('a question that never got an answer (provider down) is not replayed to the model', async () => {
  await expect(runChat(db, 'mislukte vraag', { ctx, onEvent: () => {}, llm: async () => { throw new Error('network: down'); } })).rejects.toThrow();
  const llm = scripted([{ content: 'antwoord' }]);
  await runChat(db, 'nieuwe vraag', { ctx, onEvent: () => {}, llm });
  expect(llm.seen[0][0].map((m) => m.content)).toEqual([systemPrompt('nl'), 'nieuwe vraag']);
});
