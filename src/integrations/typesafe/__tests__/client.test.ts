import { llmCalls } from '@/data/schema';
import { makeTestDb } from '@/data/__tests__/testDb';
import { log } from '@/lib/log';
import fixture from '../__fixtures__/systemone-response.json';
import { normalizeKey, systemOne, typesafeKey, TypeSafeAuthError, TypeSafeInvalidRequest, TypeSafeRateLimited, type SystemOneRequest } from '../client';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async (id: string) => (id === 'typesafe' ? 'ts-key' : null)) }));

// Spec §3 / docs/typesafe.md: one Choice, one Score (4 levels), one Noul — the fixture answers these ids.
const REQ: SystemOneRequest = {
  state: { mail: { from: 'noreply@energie.nl', subject: 'Uw factuur', text: 'Betaal € 84,20 voor 12 oktober.' } },
  questions: {
    payment: { type: 'choice', instructions: 'Does `mail` ask for a payment?', criteria: { invoice: 'An invoice to pay', reminder: 'A payment reminder', none: null } },
    urgency: { type: 'score', instructions: 'How soon must the recipient act on `mail`?', criteria: ['Nothing to do', 'Can wait', 'This week', 'Today'] },
    needs_action: { type: 'noul', instructions: 'Does `mail` ask the recipient to do something themselves?' },
  },
};

const reply = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  ({ ok: status >= 200 && status < 300, status, headers: { get: (h: string) => headers[h.toLowerCase()] ?? null }, json: async () => body, text: async () => JSON.stringify(body) }) as unknown as Response;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const noSleep = async () => undefined;

test('sends Bearer key, model and questions to the endpoint; maps choice, score and noul answers', async () => {
  const { db } = makeTestDb();
  const calls: { url: string; init: RequestInit & { headers: Record<string, string> } }[] = [];
  const f = (async (url: string, init: any) => { calls.push({ url, init }); return reply(200, fixture); }) as unknown as typeof fetch;
  const answers = await systemOne(db, 'k', REQ, f);
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe('https://api.typesafe.ai/v1/systemone');
  expect(calls[0].init.method).toBe('POST');
  expect(calls[0].init.headers.Authorization).toBe('Bearer k');
  expect(calls[0].init.headers['Content-Type']).toBe('application/json');
  expect(JSON.parse(String(calls[0].init.body))).toEqual({ state: REQ.state, model: 'jev-latest', questions: REQ.questions });
  expect(answers).toEqual({
    payment: { type: 'choice', choice: 'invoice', probabilities: { invoice: 0.94, reminder: 0.04, none: 0.02 }, confidence: 0.91 },
    urgency: { type: 'score', score: 2.6, probabilities: { '0': 0.02, '1': 0.08, '2': 0.18, '3': 0.72 }, confidence: 0.7, level: 3 },
    needs_action: { type: 'noul', noul: 0.83 },
  });
});

test('401 → TypeSafeAuthError, 422 → TypeSafeInvalidRequest naming the field, 500 → Error("typesafe 500")', async () => {
  const { db } = makeTestDb();
  const with_ = (status: number, body: unknown = { error: 'x' }) => (async () => reply(status, body)) as unknown as typeof fetch;
  await expect(systemOne(db, 'k', REQ, with_(401))).rejects.toBeInstanceOf(TypeSafeAuthError);
  const invalid = systemOne(db, 'k', REQ, with_(422, { error: { message: 'Score needs 2 to 10 levels', field: 'questions.urgency.criteria' } }));
  await expect(invalid).rejects.toBeInstanceOf(TypeSafeInvalidRequest);
  await expect(systemOne(db, 'k', REQ, with_(422, { error: { message: 'bad', field: 'questions.urgency.criteria' } }))).rejects.toThrow(/questions\.urgency\.criteria/);
  await expect(systemOne(db, 'k', REQ, with_(500))).rejects.toThrow(new Error('typesafe 500'));
});

test('429 and 529 retry once after retry-after (capped at 5 s) or 1 s, then TypeSafeRateLimited', async () => {
  const { db } = makeTestDb();
  const waits: number[] = [];
  const sleep = async (ms: number) => { waits.push(ms); };
  // retry-after 2 → wait 2000 ms, second attempt succeeds.
  let n = 0;
  const once = (async () => (++n === 1 ? reply(429, { error: 'rate' }, { 'retry-after': '2' }) : reply(200, fixture))) as unknown as typeof fetch;
  expect((await systemOne(db, 'k', REQ, once, { sleep })).payment).toMatchObject({ choice: 'invoice' });
  expect(n).toBe(2);
  // 529 without retry-after → 1000 ms; retry-after 60 is capped at 5000 ms; still limited → TypeSafeRateLimited.
  let m = 0;
  const always = (async () => (++m === 1 ? reply(529, { error: 'overloaded' }) : reply(429, { error: 'rate' }, { 'retry-after': '60' }))) as unknown as typeof fetch;
  await expect(systemOne(db, 'k', REQ, always, { sleep })).rejects.toBeInstanceOf(TypeSafeRateLimited);
  expect(m).toBe(2);
  let k = 0;
  const capped = (async () => { k++; return reply(429, { error: 'rate' }, { 'retry-after': '60' }); }) as unknown as typeof fetch;
  await expect(systemOne(db, 'k', REQ, capped, { sleep })).rejects.toBeInstanceOf(TypeSafeRateLimited);
  expect(k).toBe(2);
  expect(waits).toEqual([2000, 1000, 5000]);
});

test('a malformed answer is rejected (zod), not half-used', async () => {
  const { db } = makeTestDb();
  const bad = clone(fixture) as any;
  bad.answers.urgency.confidence = 'high';
  await expect(systemOne(db, 'k', REQ, (async () => reply(200, bad)) as unknown as typeof fetch)).rejects.toMatchObject({ name: 'ZodError' });
  const notAnOption = clone(fixture) as any;
  notAnOption.answers.payment.choice = 'refund';
  await expect(systemOne(db, 'k', REQ, (async () => reply(200, notAnOption)) as unknown as typeof fetch)).rejects.toMatchObject({ name: 'ZodError' });
});

// Review A3: probabilities that sum in floating point can land a hair over 1 (or the top level); that is not malformed.
test('a value over its bound by floating-point error (1.0000000000000002) is accepted and clamped; a real overshoot is not', async () => {
  const { db } = makeTestDb();
  const over = 1.0000000000000002;
  const fuzzy = clone(fixture) as any;
  fuzzy.answers.payment.confidence = over;
  fuzzy.answers.payment.probabilities.invoice = over;
  fuzzy.answers.urgency.score = 3 * over; // 3.0000000000000004 on a 4-level score
  fuzzy.answers.urgency.confidence = -1e-12;
  fuzzy.answers.needs_action.noul = over;
  const answers = await systemOne(db, 'k', REQ, (async () => reply(200, fuzzy)) as unknown as typeof fetch);
  expect(answers.payment).toMatchObject({ confidence: 1, probabilities: { invoice: 1 } });
  expect(answers.urgency).toMatchObject({ score: 3, level: 3, confidence: 0 });
  expect(answers.needs_action).toEqual({ type: 'noul', noul: 1 });
  const tooHigh = clone(fixture) as any;
  tooHigh.answers.needs_action.noul = 1.001;
  await expect(systemOne(db, 'k', REQ, (async () => reply(200, tooHigh)) as unknown as typeof fetch)).rejects.toMatchObject({ name: 'ZodError' });
});

test('an answer to one of our questions that is missing or of the wrong type fails the call', async () => {
  const { db } = makeTestDb();
  const missing = clone(fixture) as any;
  delete missing.answers.needs_action;
  await expect(systemOne(db, 'k', REQ, (async () => reply(200, missing)) as unknown as typeof fetch)).rejects.toMatchObject({ name: 'ZodError' });
  const wrongType = clone(fixture) as any;
  wrongType.answers.needs_action = { type: 'choice', choice: 'yes', confidence: 1, probabilities: { yes: 1 } };
  await expect(systemOne(db, 'k', REQ, (async () => reply(200, wrongType)) as unknown as typeof fetch)).rejects.toMatchObject({ name: 'ZodError' });
});

test('forward compatibility: unknown fields are ignored, answers of an unknown type are skipped with a warning', async () => {
  const { db } = makeTestDb();
  const warn = jest.spyOn(log, 'warn').mockImplementation(() => undefined);
  const extra = clone(fixture) as any;
  extra.request_id = 'req_1';
  extra.answers.payment.rationale = 'mentions an amount and a due date';
  extra.answers.speculative = { type: 'extract', value: '12 oktober' };
  const answers = await systemOne(db, 'k', REQ, (async () => reply(200, extra)) as unknown as typeof fetch);
  expect(answers.payment).toEqual({ type: 'choice', choice: 'invoice', probabilities: { invoice: 0.94, reminder: 0.04, none: 0.02 }, confidence: 0.91 });
  expect(Object.keys(answers).sort()).toEqual(['needs_action', 'payment', 'urgency']);
  expect(warn).toHaveBeenCalledWith(expect.stringMatching(/typesafe/), expect.objectContaining({ id: 'speculative', type: 'extract' }));
  warn.mockRestore();
});

test('a call over 10 s aborts', async () => {
  jest.useFakeTimers();
  try {
    const { db } = makeTestDb();
    let signal: AbortSignal | undefined;
    const hang = ((_u: string, init: RequestInit) => new Promise((_res, rej) => {
      signal = init.signal ?? undefined;
      signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    })) as unknown as typeof fetch;
    const p = systemOne(db, 'k', REQ, hang, { sleep: noSleep });
    const settled = expect(p).rejects.toThrow(/timeout/);
    await jest.advanceTimersByTimeAsync(9_999);
    expect(signal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    await settled;
  } finally {
    jest.useRealTimers();
  }
});

test('every call is logged in llm_calls: task mailTriage, provider typesafe, the answering model, tokens, ok 1/0, error class', async () => {
  const { db } = makeTestDb();
  await systemOne(db, 'secret-key', REQ, (async () => reply(200, fixture)) as unknown as typeof fetch);
  await expect(systemOne(db, 'secret-key', REQ, (async () => reply(401, { error: 'invalid key' })) as unknown as typeof fetch)).rejects.toBeInstanceOf(TypeSafeAuthError);
  // A retried 429 is still one call, one row.
  await expect(systemOne(db, 'secret-key', REQ, (async () => reply(429, { error: 'rate' }, { 'retry-after': '3' })) as unknown as typeof fetch, { sleep: noSleep })).rejects.toBeInstanceOf(TypeSafeRateLimited);
  const rows = await db.select().from(llmCalls);
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatchObject({ task: 'mailTriage', provider: 'typesafe', model: 'jev-1.13.0', promptVersion: 'triage@v1', inputTokens: 212, outputTokens: 0, ok: 1, error: null });
  expect(rows[1]).toMatchObject({ task: 'mailTriage', provider: 'typesafe', model: 'jev-latest', ok: 0, inputTokens: null, outputTokens: null });
  expect(rows[1].error).toMatch(/^TypeSafeAuthError/);
  expect(rows[2].error).toMatch(/^TypeSafeRateLimited.*retry-after 3/);
  for (const r of rows) expect(JSON.stringify(r)).not.toContain('secret-key');
});

test('opts.task names the caller in llm_calls (default mailTriage)', async () => {
  const { db } = makeTestDb();
  await systemOne(db, 'k', REQ, (async () => reply(200, fixture)) as unknown as typeof fetch, { task: 'categorise', promptVersion: 'categorise.jev@v1' });
  const [row] = await db.select().from(llmCalls);
  expect(row).toMatchObject({ task: 'categorise', provider: 'typesafe', promptVersion: 'categorise.jev@v1' });
});

test('typesafeKey reads the key stored for provider typesafe', async () => {
  expect(await typesafeKey()).toBe('ts-key');
});

test('normalizeKey trims surrounding whitespace and refuses empty, internal whitespace, control or non-ASCII keys', () => {
  expect(normalizeKey('  ts_live_abc123\n')).toBe('ts_live_abc123');
  expect(normalizeKey('\t\r\n ')).toBeNull();
  expect(normalizeKey('')).toBeNull();
  expect(normalizeKey('ts_live abc')).toBeNull();
  expect(normalizeKey('ts_live\u0007abc')).toBeNull();
  expect(normalizeKey('ts_live_abé')).toBeNull();
  expect(normalizeKey('ts_live_​abc')).toBeNull();
});
