import { llmCalls } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { makeTestDb } from '@/data/__tests__/testDb';
import { log } from '@/lib/log';
import fixture from '../__fixtures__/systemone-response.json';
import {
  ClassifierAuthError,
  ClassifierBadReply,
  ClassifierInvalidRequest,
  ClassifierRateLimited,
  ClassifierUnavailable,
  classify,
  type ClassifyRequest,
  type ChoiceQuestion,
  type ScoreQuestion,
  type YesNoQuestion,
} from '@/integrations/classifier';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async (id: string) => (id === 'typesafe' ? 'ts-key' : null)) }));

// The TypeSafe Jev adapter through the layer (spec §3 / docs/typesafe.md): one Choice, one Score (4 levels), one yes/no
// (a Noul on the wire) — the fixture answers these ids.
const REQ: ClassifyRequest<{ payment: ChoiceQuestion; urgency: ScoreQuestion; needs_action: YesNoQuestion }> = {
  task: 'mailTriage',
  promptVersion: 'triage@v1',
  state: { mail: { from: 'noreply@energie.nl', subject: 'Uw factuur', text: 'Betaal € 84,20 voor 12 oktober.' } },
  questions: {
    payment: { kind: 'choice', prompt: 'Does `mail` ask for a payment?', options: { invoice: 'An invoice to pay', reminder: 'A payment reminder', none: null } },
    urgency: { kind: 'score', prompt: 'How soon must the recipient act on `mail`?', levels: ['Nothing to do', 'Can wait', 'This week', 'Today'] },
    needs_action: { kind: 'yesno', prompt: 'Does `mail` ask the recipient to do something themselves?' },
  },
};

const reply = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  ({ ok: status >= 200 && status < 300, status, headers: { get: (h: string) => headers[h.toLowerCase()] ?? null }, json: async () => body, text: async () => JSON.stringify(body) }) as unknown as Response;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const noSleep = async () => undefined;
const answering = (body: unknown) => (async () => reply(200, body)) as unknown as typeof fetch;

test('sends Bearer key, model and the questions in Jev’s wire form to the endpoint; maps choice, score and noul answers', async () => {
  const { db } = makeTestDb();
  const calls: { url: string; init: RequestInit & { headers: Record<string, string> } }[] = [];
  const f = (async (url: string, init: any) => { calls.push({ url, init }); return reply(200, fixture); }) as unknown as typeof fetch;
  const answers = await classify(db, REQ, { key: 'k', fetch: f });
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe('https://api.typesafe.ai/v1/systemone');
  expect(calls[0].init.method).toBe('POST');
  expect(calls[0].init.redirect).toBe('error'); // a redirect could carry the request, and a text in it, to another host
  expect(calls[0].init.headers.Authorization).toBe('Bearer k');
  expect(calls[0].init.headers['Content-Type']).toBe('application/json');
  expect(JSON.parse(String(calls[0].init.body))).toEqual({
    state: REQ.state,
    model: 'jev-latest',
    questions: {
      payment: { type: 'choice', instructions: 'Does `mail` ask for a payment?', criteria: { invoice: 'An invoice to pay', reminder: 'A payment reminder', none: null } },
      urgency: { type: 'score', instructions: 'How soon must the recipient act on `mail`?', criteria: ['Nothing to do', 'Can wait', 'This week', 'Today'] },
      needs_action: { type: 'noul', instructions: 'Does `mail` ask the recipient to do something themselves?' },
    },
  });
  expect(answers).toEqual({
    payment: { kind: 'choice', choice: 'invoice', probabilities: { invoice: 0.94, reminder: 0.04, none: 0.02 }, confidence: 0.91 },
    urgency: { kind: 'score', score: 2.6, probabilities: { '0': 0.02, '1': 0.08, '2': 0.18, '3': 0.72 }, confidence: 0.7, level: 3 },
    needs_action: { kind: 'yesno', yes: 0.83, confidence: Math.abs(2 * 0.83 - 1) },
  });
});

test('neutral → wire: a structured option spells notFor as not_for in its own key order; facts go as they are; yes/no describe true/false', async () => {
  const { db } = makeTestDb();
  let body: any;
  const f = (async (_u: string, init: any) => { body = JSON.parse(init.body); return reply(500, {}); }) as unknown as typeof fetch;
  await classify(db, {
    task: 't',
    promptVersion: 'v',
    state: 'x',
    questions: {
      c: { kind: 'choice', prompt: 'p', options: { a: { what: 'A', notFor: 'B (b)', examples: ['e'] }, b: { examples: ['x'], what: 'B' }, p1: { facts: { merchant: 'bol.com', total: 1.5, items: [] } }, none: 'None' } },
      y: { kind: 'yesno', prompt: 'q', yes: 'Yes side', no: 'No side' },
    },
  }, { key: 'k', fetch: f }).catch(() => undefined);
  expect(JSON.stringify(body.questions)).toBe(JSON.stringify({
    c: { type: 'choice', instructions: 'p', criteria: { a: { what: 'A', not_for: 'B (b)', examples: ['e'] }, b: { examples: ['x'], what: 'B' }, p1: { merchant: 'bol.com', total: 1.5, items: [] }, none: 'None' } },
    y: { type: 'noul', instructions: 'q', criteria: { true: 'Yes side', false: 'No side' } },
  }));
});

test('error mapping: 401 → ClassifierAuthError (and the key is remembered as refused), 422 → ClassifierInvalidRequest naming the field, 5xx → ClassifierUnavailable', async () => {
  const { db } = makeTestDb();
  const with_ = (status: number, body: unknown = { error: 'x' }) => (async () => reply(status, body)) as unknown as typeof fetch;
  await expect(classify(db, REQ, { key: 'k', fetch: with_(401) })).rejects.toBeInstanceOf(ClassifierAuthError);
  expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(true);
  const invalid = classify(db, REQ, { key: 'k', fetch: with_(422, { error: { message: 'Score needs 2 to 10 levels', field: 'questions.urgency.criteria' } }) });
  await expect(invalid).rejects.toBeInstanceOf(ClassifierInvalidRequest);
  await expect(classify(db, REQ, { key: 'k', fetch: with_(422, { error: { message: 'bad', field: 'questions.urgency.criteria' } }) })).rejects.toThrow(/questions\.urgency\.criteria/);
  await expect(classify(db, REQ, { key: 'k', fetch: with_(500) })).rejects.toThrow(new ClassifierUnavailable('typesafe 500'));
  await expect(classify(db, REQ, { key: 'k', fetch: with_(503) })).rejects.toBeInstanceOf(ClassifierUnavailable);
  const offline = (async () => { throw new TypeError('Network request failed'); }) as unknown as typeof fetch;
  await expect(classify(db, REQ, { key: 'k', fetch: offline })).rejects.toThrow(/^typesafe network: TypeError: Network request failed/);
  await expect(classify(db, REQ, { key: 'k', fetch: offline })).rejects.toBeInstanceOf(ClassifierUnavailable);
  await expect(classify(db, REQ, { key: 'k', fetch: (async () => ({ ...reply(200, null), json: async () => { throw new SyntaxError('x'); } })) as unknown as typeof fetch })).rejects.toBeInstanceOf(ClassifierBadReply);
});

test('400 → ClassifierInvalidRequest with the body own detail (nested error, top-level detail or error string), or bare when there is none; 160 chars at most', async () => {
  const { db } = makeTestDb();
  const with_ = (body: unknown) => (async () => reply(400, body)) as unknown as typeof fetch;
  const err = (body: unknown) => classify(db, REQ, { key: 'k', fetch: with_(body) });
  await expect(err({ error: { message: 'bad criteria', field: 'questions.u' } })).rejects.toThrow(new ClassifierInvalidRequest('typesafe 400: questions.u: bad criteria'));
  await expect(err({ error: { message: 'nested only' } })).rejects.toThrow(new ClassifierInvalidRequest('typesafe 400: nested only'));
  await expect(err({ detail: 'no such model' })).rejects.toThrow(new ClassifierInvalidRequest('typesafe 400: no such model'));
  await expect(err({ error: 'plain' })).rejects.toThrow(new ClassifierInvalidRequest('typesafe 400: plain'));
  await expect(err(undefined)).rejects.toThrow(new ClassifierInvalidRequest('typesafe 400'));
  await expect(err({ detail: 'x'.repeat(500) })).rejects.toThrow(new ClassifierInvalidRequest('typesafe 400: ' + 'x'.repeat(160)));
});

test('live bodies (4 Oct 2026): 401 and 403 → ClassifierAuthError and the key is remembered; 400 reads the object detail', async () => {
  const { db } = makeTestDb();
  const with_ = (status: number, body: unknown) => (async () => reply(status, body)) as unknown as typeof fetch;
  const msg401 = 'Cannot authenticate with the server. Please check your API key and try again.';
  const msg403 = 'Must supply an API key! Check your request and try again.';
  await expect(classify(db, REQ, { key: 'k', fetch: with_(401, { detail: { error_type: 'authentication_error', message: msg401 } }) })).rejects.toThrow(new ClassifierAuthError('typesafe 401'));
  await setSetting(db, 'mailTriage.keyRefused', false);
  await expect(classify(db, REQ, { key: 'k', fetch: with_(403, { detail: { error_type: 'authentication_error', message: msg403 } }) })).rejects.toThrow(new ClassifierAuthError('typesafe 403'));
  expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(true);
  await expect(classify(db, REQ, { key: 'k', fetch: with_(400, { detail: { error_type: 'invalid_request_error', message: 'Bad thing' } }) })).rejects.toThrow(new ClassifierInvalidRequest('typesafe 400: invalid_request_error: Bad thing'));
  await expect(classify(db, REQ, { key: 'k', fetch: with_(400, { detail: { error_type: 'invalid_request_error', message: 'Bad', param: 'questions.u' } }) })).rejects.toThrow(new ClassifierInvalidRequest('typesafe 400: questions.u: invalid_request_error: Bad'));
});

test('429 and 529 retry once after retry-after (capped at 5 s) or 1 s, then ClassifierRateLimited', async () => {
  const { db } = makeTestDb();
  const waits: number[] = [];
  const sleep = async (ms: number) => { waits.push(ms); };
  // retry-after 2 → wait 2000 ms, second attempt succeeds.
  let n = 0;
  const once = (async () => (++n === 1 ? reply(429, { error: 'rate' }, { 'retry-after': '2' }) : reply(200, fixture))) as unknown as typeof fetch;
  expect((await classify(db, REQ, { key: 'k', fetch: once, sleep })).payment).toMatchObject({ choice: 'invoice' });
  expect(n).toBe(2);
  // 529 without retry-after → 1000 ms; retry-after 60 is capped at 5000 ms; still limited → ClassifierRateLimited.
  let m = 0;
  const always = (async () => (++m === 1 ? reply(529, { error: 'overloaded' }) : reply(429, { error: 'rate' }, { 'retry-after': '60' }))) as unknown as typeof fetch;
  await expect(classify(db, REQ, { key: 'k', fetch: always, sleep })).rejects.toBeInstanceOf(ClassifierRateLimited);
  expect(m).toBe(2);
  let k = 0;
  const capped = (async () => { k++; return reply(429, { error: 'rate' }, { 'retry-after': '60' }); }) as unknown as typeof fetch;
  await expect(classify(db, REQ, { key: 'k', fetch: capped, sleep })).rejects.toBeInstanceOf(ClassifierRateLimited);
  expect(k).toBe(2);
  expect(waits).toEqual([2000, 1000, 5000]);
});

test('a malformed answer is rejected (ClassifierBadReply), not half-used', async () => {
  const { db } = makeTestDb();
  const bad = clone(fixture) as any;
  bad.answers.urgency.confidence = 'high';
  await expect(classify(db, REQ, { key: 'k', fetch: answering(bad) })).rejects.toBeInstanceOf(ClassifierBadReply);
  const notAnOption = clone(fixture) as any;
  notAnOption.answers.payment.choice = 'refund';
  await expect(classify(db, REQ, { key: 'k', fetch: answering(notAnOption) })).rejects.toThrow(/payment\.choice/);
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
  const answers = await classify(db, REQ, { key: 'k', fetch: answering(fuzzy) });
  expect(answers.payment).toMatchObject({ confidence: 1, probabilities: { invoice: 1 } });
  expect(answers.urgency).toMatchObject({ score: 3, level: 3, confidence: 0 });
  expect(answers.needs_action).toEqual({ kind: 'yesno', yes: 1, confidence: 1 });
  const tooHigh = clone(fixture) as any;
  tooHigh.answers.needs_action.noul = 1.001;
  await expect(classify(db, REQ, { key: 'k', fetch: answering(tooHigh) })).rejects.toBeInstanceOf(ClassifierBadReply);
});

test('an answer to one of our questions that is missing or of the wrong type fails the call', async () => {
  const { db } = makeTestDb();
  const missing = clone(fixture) as any;
  delete missing.answers.needs_action;
  await expect(classify(db, REQ, { key: 'k', fetch: answering(missing) })).rejects.toThrow(/needs_action/);
  const wrongType = clone(fixture) as any;
  wrongType.answers.needs_action = { type: 'choice', choice: 'yes', confidence: 1, probabilities: { yes: 1 } };
  await expect(classify(db, REQ, { key: 'k', fetch: answering(wrongType) })).rejects.toBeInstanceOf(ClassifierBadReply);
});

test('forward compatibility: unknown fields are ignored, answers of an unknown type are skipped with a warning', async () => {
  const { db } = makeTestDb();
  const warn = jest.spyOn(log, 'warn').mockImplementation(() => undefined);
  const extra = clone(fixture) as any;
  extra.request_id = 'req_1';
  extra.answers.payment.rationale = 'mentions an amount and a due date';
  extra.answers.speculative = { type: 'extract', value: '12 oktober' };
  const answers = await classify(db, REQ, { key: 'k', fetch: answering(extra) });
  expect(answers.payment).toEqual({ kind: 'choice', choice: 'invoice', probabilities: { invoice: 0.94, reminder: 0.04, none: 0.02 }, confidence: 0.91 });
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
    const p = classify(db, REQ, { key: 'k', fetch: hang, sleep: noSleep });
    const settled = expect(p).rejects.toThrow(/timeout/);
    await jest.advanceTimersByTimeAsync(9_999);
    expect(signal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    await settled;
    await expect(p).rejects.toBeInstanceOf(ClassifierUnavailable);
  } finally {
    jest.useRealTimers();
  }
});

test('every call is logged in llm_calls: its task, provider typesafe, the answering model, tokens, ok 1/0, error class', async () => {
  const { db } = makeTestDb();
  await classify(db, REQ, { key: 'secret-key', fetch: answering(fixture) });
  await expect(classify(db, REQ, { key: 'secret-key', fetch: (async () => reply(401, { error: 'invalid key' })) as unknown as typeof fetch })).rejects.toBeInstanceOf(ClassifierAuthError);
  // A retried 429 is still one call, one row.
  await expect(classify(db, REQ, { key: 'secret-key', fetch: (async () => reply(429, { error: 'rate' }, { 'retry-after': '3' })) as unknown as typeof fetch, sleep: noSleep })).rejects.toBeInstanceOf(ClassifierRateLimited);
  // A reply that does not fit still names its model and tokens.
  const off = clone(fixture) as any;
  off.answers.payment.choice = 'refund';
  await expect(classify(db, REQ, { key: 'secret-key', fetch: answering(off) })).rejects.toBeInstanceOf(ClassifierBadReply);
  const rows = await db.select().from(llmCalls);
  expect(rows).toHaveLength(4);
  expect(rows[0]).toMatchObject({ task: 'mailTriage', provider: 'typesafe', model: 'jev-1.13.0', promptVersion: 'triage@v1', inputTokens: 212, outputTokens: 0, ok: 1, error: null });
  expect(rows[1]).toMatchObject({ task: 'mailTriage', provider: 'typesafe', model: 'jev-latest', ok: 0, inputTokens: null, outputTokens: null });
  expect(rows[1].error).toMatch(/^ClassifierAuthError: typesafe 401/);
  expect(rows[2].error).toMatch(/^ClassifierRateLimited.*retry-after 3/);
  expect(rows[3]).toMatchObject({ model: 'jev-1.13.0', inputTokens: 212, ok: 0 });
  expect(rows[3].error).toMatch(/^ClassifierBadReply/);
  for (const r of rows) expect(JSON.stringify(r)).not.toContain('secret-key');
});

test('the request names the caller in llm_calls', async () => {
  const { db } = makeTestDb();
  await classify(db, { ...REQ, task: 'categorise', promptVersion: 'categorise.jev@v1' }, { key: 'k', fetch: answering(fixture) });
  const [row] = await db.select().from(llmCalls);
  expect(row).toMatchObject({ task: 'categorise', provider: 'typesafe', promptVersion: 'categorise.jev@v1' });
});

test('without a key passed, classify uses the stored one (keystore name typesafe)', async () => {
  const { db } = makeTestDb();
  let auth: string | undefined;
  const f = (async (_u: string, init: any) => { auth = init.headers.Authorization; return reply(200, fixture); }) as unknown as typeof fetch;
  await classify(db, REQ, { fetch: f });
  expect(auth).toBe('Bearer ts-key');
});
