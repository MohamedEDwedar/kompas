import { makeTestDb } from '@/data/__tests__/testDb';
import { llmCalls } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { log } from '@/lib/log';
import { newCalls, translateFetch } from '@/test-utils/translateFetch';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => 'sk' }));
import { prepare } from '../mask';
import { acceptPolished, polish, type PolishInput } from '../polish';

const input = (over: Partial<PolishInput> = {}): PolishInput => ({ id: 1, source: 'Huur van september ⟦1⟧', machine: 'Rent of September ⟦1⟧', kind: 'tx_text', ...over });
const MODEL = { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' };
async function withModel() {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', MODEL);
  return db;
}

describe('acceptPolished', () => {
  test('every placeholder exactly once, in any order', () => {
    expect(acceptPolished(input(), 'Rent for September ⟦1⟧')).toBe('Rent for September ⟦1⟧');
    expect(acceptPolished(input(), ' ⟦ 1 ⟧:  rent for September ')).toBe('⟦1⟧: rent for September');
    expect(acceptPolished(input({ source: 'Huur ⟦1⟧ tot ⟦2⟧' }), 'Until ⟦2⟧, from ⟦1⟧: rent')).toBe('Until ⟦2⟧, from ⟦1⟧: rent');
    for (const bad of ['Rent for September', 'Rent ⟦1⟧ ⟦1⟧', 'Rent ⟦2⟧', 'Rent ⟦1⟧ ⟦2⟧', 'Rent [1]']) expect([bad, acceptPolished(input(), bad)]).toEqual([bad, null]);
  });
  test('an empty answer or one over 600 characters is refused', () => {
    const plain = input({ source: 'Huur', machine: null });
    expect(acceptPolished(plain, '   ')).toBeNull();
    expect(acceptPolished(plain, 'x'.repeat(601))).toBeNull();
    expect(acceptPolished(plain, 'x'.repeat(600))).toBe('x'.repeat(600));
  });
});

test('one request for the batch: the masked text, the machine result and the kind, and nothing else', async () => {
  const db = await withModel();
  const calls = newCalls();
  const f = translateFetch({ model: (items) => items.map((i) => ({ id: i.id, text: i.ORIGINAL.replace('Huur van september', 'Rent for September').replace('Melk', 'Milk') })) }, calls);
  const out = await polish(db, 'en', [input(), input({ id: 2, source: 'Melk 2L', machine: 'Milk 2L', kind: 'receipt_line' }), input({ id: 3, source: 'Melk ⟦1⟧', machine: null })], { fetchImpl: f });
  expect([...out]).toEqual([[1, 'Rent for September ⟦1⟧'], [2, 'Milk 2L'], [3, 'Milk ⟦1⟧']]);
  expect(calls.model).toHaveLength(1);
  expect(calls.model[0].TARGET).toBe('English');
  expect(calls.model[0].ITEMS).toEqual([
    { id: 1, ORIGINAL: 'Huur van september ⟦1⟧', MACHINE: 'Rent of September ⟦1⟧', KIND: 'tx_text' },
    { id: 2, ORIGINAL: 'Melk 2L', MACHINE: 'Milk 2L', KIND: 'receipt_line' },
    { id: 3, ORIGINAL: 'Melk ⟦1⟧', MACHINE: null, KIND: 'tx_text' },
  ]);
  expect((await db.select().from(llmCalls)).map((r) => [r.task, r.promptVersion, r.ok])).toEqual([['translate', 'translate@v1', 1]]);
});

test('the shop’s name goes to nobody, even when a caller hands it over', async () => {
  const db = await withModel();
  const calls = newCalls();
  await polish(db, 'en', [input({ kind: 'receipt_line', shop: 'Dorpswinkel' } as never)], { fetchImpl: translateFetch({}, calls) });
  expect(calls.model).toHaveLength(1);
  expect(JSON.stringify(calls)).not.toMatch(/Dorpswinkel|SHOP/);
});

test('no name, number or list of names is in the request', async () => {
  const db = await withModel();
  let body = '';
  const f = (async (_u: string, init: { body: string }) => { body = init.body; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '[]' } }] }) }; }) as unknown as typeof fetch;
  const known = ['Sara', 'Noah'];
  const p = prepare('tx_text', 'Cadeau voor sara en Lisa € 12,50 op 12-09-2026', known);
  await polish(db, 'ar', [input({ source: p.source, machine: null })], { fetchImpl: f });
  const sent = JSON.parse(body).messages[1].content;
  expect(sent).toContain('Cadeau voor ⟦1⟧ en ⟦2⟧');
  expect(sent).toContain('Modern Standard Arabic');
  expect(body).not.toMatch(/sara|noah|lisa|12,50|12-09|KEEP/); // KEEP: the plan's list of all household names
  expect(sent).not.toMatch(/sara|noah|lisa/i);
});

test('a row that breaks the rules is dropped and never costs the batch; of two answers for one text the first counts', async () => {
  const db = await withModel();
  const rows = [{ id: 1, text: 'Rent' }, { id: 2, text: 'Milk ⟦1⟧' }, { id: 2, text: 'Milky ⟦1⟧' }, { id: 3 }, 'junk', { id: 9, text: 'x' }];
  const out = await polish(db, 'en', [input(), input({ id: 2, source: 'Melk ⟦1⟧', machine: null }), input({ id: 3, source: 'Kaas', machine: null })], { fetchImpl: translateFetch({ model: () => rows as never }) });
  expect([...out]).toEqual([[2, 'Milk ⟦1⟧']]);
});

test('fifty texts per request; one request that fails leaves the others', async () => {
  const db = await withModel();
  const sizes: number[] = [];
  const f = translateFetch({ model: (items) => { sizes.push(items.length); return items[0].id === 0 ? 'garbage' : items.map((i) => ({ id: i.id, text: 'Rent' })); } });
  const out = await polish(db, 'en', Array.from({ length: 60 }, (_, id) => input({ id, source: 'Huur', machine: null })), { fetchImpl: f });
  expect(sizes).toEqual([50, 50, 10]); // the first batch is asked once more by the model layer
  expect(out.size).toBe(10);
});

test('no model: no request. A model that fails: an empty map, and the log holds a code only', async () => {
  const { db } = makeTestDb();
  const none = jest.fn() as unknown as typeof fetch;
  expect((await polish(db, 'en', [input()], { fetchImpl: none })).size).toBe(0);
  expect(none).not.toHaveBeenCalled();
  await setTaskConfig(db, 'default', MODEL);
  expect((await polish(db, 'en', [], { fetchImpl: none })).size).toBe(0);
  expect(none).not.toHaveBeenCalled();
  log.clear();
  const boom = (async () => { throw new TypeError('offline while sending Huur van september'); }) as unknown as typeof fetch;
  expect((await polish(db, 'en', [input()], { fetchImpl: boom })).size).toBe(0);
  const lines = log.entries().filter((e) => e.msg.startsWith('translate.'));
  expect(lines.map((e) => [e.msg, e.data])).toEqual([['translate.polish failed', 'network']]);
});
