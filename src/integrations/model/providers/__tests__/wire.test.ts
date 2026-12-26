import fs from 'node:fs';
import path from 'node:path';
import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { seedDemo } from '@/data/demo/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { receiptItems, receipts, llmCalls } from '@/data/schema';
import { DEMO_NOW } from '@/lib/clock';
import { setTaskConfig } from '@/integrations/model';
import { categoriseWithModel } from '@/integrations/llm/tasks/categorise';
import { classifyItems } from '@/integrations/receipts/classify';
import { parseReceiptImages } from '@/integrations/receipts/vision';
import { runChat } from '@/integrations/llm/chat';
import { explainPlan } from '@/integrations/llm/explainPlan';
import { explainWhereMoneyWent, type NarrationInput } from '@/integrations/llm/narration';
import { classify } from '@/integrations/mail/classify';
import { extract } from '@/integrations/mail/extract';
import { extractTask } from '@/integrations/mail/extractTask';
import { runEval } from '@/integrations/llm/eval';
import { storeInsight } from '@/services/stores/insight';
import { CYCLE, TODAY, storeDb } from '@/test-utils/storeFixture';
import { listModels } from '@/integrations/model';
import { createMemoryImageStore } from '@/integrations/images/providers/memory';
import { __setImageStoreForTests } from '@/integrations/images/registry';
import fixture from '../../../../../tests/fixtures/llm/categorise/merchants.json';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk-wire') }));
beforeAll(() => __setImageStoreForTests({ ...createMemoryImageStore(), base64: async (uri: string) => Buffer.from(uri).toString('base64') }));
afterAll(() => __setImageStoreForTests());

// Byte-identity proof for the model layer: every task's exact HTTP request (URL, method, headers and the body as
// the string sent) and the llm_calls row it logs, recorded from the adapter before the refactor. The adapter must
// keep producing them byte for byte. chat, explain, narration (the v3 prompts, chat's store_spend tool), categorise
// (a transfer payee's name withheld) and storeInsight were re-recorded from the pre-layer adapter on the Jev
// everywhere tree when it merged; narration was recorded again for its v4 prompt (Clarity C5), chat has the new descriptions of get_cycle_summary and get_upcoming (Clarity C6), the line about codes (known problems, K-1) and what loose_match means (K-22), and categorise names the payee of a direct debit, which is a company (known problems, K-6). `UPDATE_WIRE=1 npx jest wire` rewrites the fixtures; never do that to make a
// refactor pass.
const DIR = path.join(__dirname, 'fixtures', 'wire');
const CFG = { providerId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' };

type Sent = { url: string; method?: string; headers?: unknown; body?: string };
type Reply = string | { toolCalls: { id: string; name: string; arguments: string }[] };

/** A fetch answering each call with the next reply (the last repeats), keeping every request as sent. */
function wire(...replies: Reply[]) {
  const sent: Sent[] = [];
  const f = (async (url: string, init: { method?: string; headers?: unknown; body?: string } = {}) => {
    sent.push({ url, method: init.method, headers: init.headers, body: init.body });
    const r = replies[Math.min(sent.length - 1, replies.length - 1)];
    const message = typeof r === 'string' ? { role: 'assistant', content: r } : { role: 'assistant', content: null, tool_calls: r.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })) };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message }], usage: { prompt_tokens: 100 + sent.length, completion_tokens: 10 + sent.length } }) };
  }) as unknown as typeof fetch;
  return { f, sent };
}

async function logged(db: ReturnType<typeof makeTestDb>['db']) {
  const rows = await db.select().from(llmCalls);
  return rows.map(({ id: _i, ms: _m, createdAt: _c, ...r }) => r);
}

async function check(name: string, sent: Sent[], db: ReturnType<typeof makeTestDb>['db']) {
  const got = { requests: sent, llmCalls: await logged(db) };
  const file = path.join(DIR, `${name}.json`);
  if (process.env.UPDATE_WIRE === '1' || !fs.existsSync(file)) {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(got, null, 2)}\n`);
  }
  const want = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(got.requests.length).toBe(want.requests.length);
  // The body string itself, byte for byte (not its parsed JSON): key order and escaping count.
  got.requests.forEach((r, i) => expect(r.body).toBe(want.requests[i].body));
  expect(got).toEqual(want);
}

const realFetch = global.fetch;
afterEach(() => { global.fetch = realFetch; });

test('categorise', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  await setTaskConfig(db, 'categorise', CFG);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const rows = [
    { key: 'name:ALBERT HEIJN', desc: 'BEA, Betaalpas Albert Heijn 1234,PAS123 NR:X, 01.09.26/12:00 VEGHEL', cents: -2345 },
    { key: 'name:FITNESS VIJF', desc: 'SEPA Incasso algemeen doorlopend Naam: Fitness Vijf', cents: -2999 },
    { key: 'iban:NL91ABNA0417164300', desc: 'SEPA Overboeking IBAN: NL91ABNA0417164300 Naam: J de Vries Omschrijving: etentje', cents: -1500 },
  ];
  await insertTransactions(db, rows.map((r, i) => ({ accountId: acc, bookingDate: `2026-09-0${i + 1}`, amountCents: r.cents, currency: 'EUR', descriptionRaw: r.desc, merchantKey: r.key, source: 'camt', dedupeHash: r.key, needsReview: 0, createdAt: 't' })));
  const { f, sent } = wire(JSON.stringify([{ merchant_key: 'name:ALBERT HEIJN', display_name: 'Albert Heijn', category: 'Groceries', subcategory: null, confidence: 0.95 }]));
  await categoriseWithModel(db, rows.map((r) => r.key), { fetchImpl: f });
  await check('categorise', sent, db);
});

test('itemKinds', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  await setTaskConfig(db, 'itemKinds', CFG);
  const [r] = await db.insert(receipts).values({ source: 'photo', merchant: 'Albert Heijn', purchasedAt: '2026-09-12', totalCents: 747, status: 'parsed', createdAt: 't' }).returning({ id: receipts.id });
  const names = ['AH HV MELK 1L', 'Doritos nacho', 'Bananen 1kg'];
  const ids = await db.insert(receiptItems).values(names.map((name) => ({ receiptId: r.id, name, lineTotalCents: 100 }))).returning({ id: receiptItems.id });
  const { f, sent } = wire(JSON.stringify([{ name_norm: 'ah hv melk', product_canonical: 'halfvolle melk', subcategory: 'Zuivel & eieren', unit: 'l', quantity: 1, confidence: 0.9 }]));
  await classifyItems(db, names.map((name, i) => ({ receiptItemId: ids[i].id, name, store: 'Albert Heijn', priceCents: 100 + i })), { fetchImpl: f });
  await check('itemKinds', sent, db);
});

test('receiptVision with an image', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'receiptVision', { providerId: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'gemini-2.5-flash' });
  const receipt = { merchant: 'Albert Heijn', store: null, purchased_at: '12-09-2026', total_cents: 229, currency: 'EUR', items: [{ name: 'HV MELK', qty: 1, unit: null, unit_price_cents: 229, line_total_cents: 229, discount_cents: 0 }], confidence: 0.9 };
  const { f, sent } = wire(JSON.stringify(receipt));
  await parseReceiptImages(db, ['file:///a.jpg', 'file:///b.jpg'], { fetchImpl: f, retryHint: 'Check the total.' }).catch(() => undefined);
  await check('receiptVision', sent, db);
});

test('chat with tools and a tool result', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  await setTaskConfig(db, 'chat', CFG);
  const { f, sent } = wire({ toolCalls: [{ id: 'call_1', name: 'get_goals', arguments: '{}' }, { id: 'call_2', name: 'get_grocery_breakdown', arguments: '{"cycles":2}' }] }, 'Je gaf € 41,20 uit aan snacks.');
  global.fetch = f;
  await runChat(db, 'hoeveel gaf ik uit aan snacks?', { ctx: { db, now: DEMO_NOW, payday: 24, lang: 'nl' }, onEvent: () => {} });
  await check('chat', sent, db);
});

test('explain', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'explain', CFG);
  const { f, sent } = wire('Je medianen liggen € 46 boven je ruimte.');
  global.fetch = f;
  await explainPlan(db, { gapCents: 4600, keptAtMedian: ['boodschappen'], cut: [{ key: 'uiteten', deltaCents: -1400 }, { key: 'kleding', deltaCents: -1600 }], remainingGapCents: 0, bufferOnTrack: true }, { boodschappen: 'Boodschappen', uiteten: 'Uit eten', kleding: 'Kleding' }, 'nl');
  await check('explain', sent, db);
});

test('narration', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', CFG);
  const input: NarrationInput = {
    cycle_start: '2026-08-24', cycle_end: '2026-09-23', compared_with: 'the previous period', variable_cents: 123456, previous_variable_cents: 100000, delta_cents: 23456,
    categories: [{ category: 'Boodschappen', cents: 45000, previous_cents: 40000, delta_cents: 5000 }],
    movers_up: [{ label: 'Snacks', total_cents: 4120, delta_cents: 1200 }], movers_down: [],
  };
  const { f, sent } = wire('Je gaf € 1.234,56 uit.');
  global.fetch = f;
  await explainWhereMoneyWent(db, input, 'en');
  await check('narration', sent, db);
});

test('mailClassify, with the one retry after invalid output', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', CFG);
  const { f, sent } = wire('{"class": "nope"}', '{"class": "purchase"}');
  await classify(db, { from: 'info@shop.example', subject: 'Uw aankoop', kindHint: null }, 'Bedankt voor uw aankoop van € 12,50. Groet, Jan', { fetchImpl: f });
  await check('mailClassify', sent, db);
});

test('mailExtract, with the one retry after unparsable output', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', CFG);
  const { f, sent } = wire('not json at all', '[]');
  await extract(db, { id: 'm1', from: 'orders@bol.example', subject: 'Je bestelling 123', receivedAt: '2026-09-12T10:00:00.000Z', text: 'Je bestelling: 1x koptelefoon € 49,99. Totaal € 49,99.', html: null, attachments: [] }, 'purchase', { fetchImpl: f }).catch(() => undefined);
  await check('mailExtract', sent, db);
});

test('mailTask', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', CFG);
  const { f, sent } = wire(JSON.stringify({ title: 'Tandarts', summary: null, startsAt: '2026-09-30T14:30', endsAt: null, previousStartsAt: null, dueAt: null, place: null, action: null, cancelled: false }));
  await extractTask(db, { from: 'Tandarts <afspraken@tandarts.example>', subject: 'Uw afspraak', receivedAt: '2026-09-28T08:15:00.000Z' }, 'Uw controle is woensdag 30 september om 14:30.', { fetchImpl: f });
  await check('mailTask', sent, db);
});

test('storeInsight', async () => {
  const s = await storeDb();
  await setTaskConfig(s.db, 'default', CFG);
  await s.rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  await s.bank('name:ALBERT HEIJN', '2026-09-12', -6742);
  const tx = await s.bank('name:ALBERT HEIJN', '2026-09-15', -1200);
  const rid = await s.receipt('Albert Heijn', '2026-09-15', 1200, { source: 'ah', tx });
  await s.db.insert(receiptItems).values([{ receiptId: rid, name: 'Doritos nacho cheese', lineTotalCents: 900, itemKind: 'snack' }, { receiptId: rid, name: 'Halfvolle melk', lineTotalCents: 300, itemKind: 'fresh' }]);
  const line = 'Je gaf deze periode € 79,42 uit bij Albert Heijn, vooral aan snacks.';
  const { f, sent } = wire(line);
  global.fetch = f;
  expect(await storeInsight(s.db, 'name:ALBERT HEIJN', 'nl', { cycle: CYCLE, today: TODAY })).toBe(line);
  await check('storeInsight', sent, s.db);
});

test('eval', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'categorise', CFG);
  const answer = fixture.map((x) => ({ merchant_key: x.merchant_key, display_name: x.expected.display_name, category: x.expected.category, subcategory: null, confidence: 0.9 }));
  const { f, sent } = wire(JSON.stringify(answer));
  await runEval(db, 'categorise', { fetchImpl: f });
  await check('eval', sent, db);
});

test('the model list', async () => {
  const { db } = makeTestDb();
  const sent: Sent[] = [];
  const f = (async (url: string, init: { method?: string; headers?: unknown; body?: string } = {}) => {
    sent.push({ url, method: init.method, headers: init.headers, body: init.body });
    return { ok: true, status: 200, json: async () => ({ data: [{ id: 'deepseek-chat' }] }) };
  }) as unknown as typeof fetch;
  expect(await listModels('deepseek', 'https://api.deepseek.com/v1/', 'sk-wire', f)).toEqual(['deepseek-chat']);
  await check('models', sent, db);
});
