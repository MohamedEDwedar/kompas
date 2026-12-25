import { TranslateError } from '../../types';
import { google } from '../google';

const KEY = 'AIza-made-up-key_1234';
const reply = (status: number, body: unknown) => (async () => ({ ok: status >= 200 && status < 300, status, json: async () => body })) as unknown as typeof fetch;
const refused = (status: number, error: object) => reply(status, { error: { code: status, ...error } });
const caught = (f: typeof fetch, texts = ['x']) => google.translate(texts, 'en', KEY, f).then(() => null, (e: unknown) => e as TranslateError);
const none = () => jest.fn() as unknown as typeof fetch;

test('one POST carries the batch as JSON html; the answers come back in order with the detected language', async () => {
  const calls: { url: string; init: any }[] = [];
  const f = (async (url: string, init: any) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ data: { translations: [{ translatedText: 'Rent', detectedSourceLanguage: 'nl' }, { translatedText: 'Milk' }] } }) };
  }) as unknown as typeof fetch;
  expect(await google.translate(['Huur', 'Melk'], 'ar', KEY, f)).toEqual([{ text: 'Rent', detected: 'nl' }, { text: 'Milk', detected: null }]);
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe('https://translation.googleapis.com/language/translate/v2');
  expect(calls[0].init.method).toBe('POST');
  expect(JSON.parse(calls[0].init.body)).toEqual({ q: ['Huur', 'Melk'], target: 'ar', format: 'html' });
  expect(calls[0].init.headers).toEqual({ 'Content-Type': 'application/json', 'x-goog-api-key': KEY });
});

test('the key is in the header only: not in the address, the body or an error', async () => {
  let sent = '';
  const f = (async (url: string, init: any) => { sent = url + init.body; throw new TypeError(`Network request failed ${url} ${JSON.stringify(init.headers)}`); }) as unknown as typeof fetch;
  const e = await caught(f, ['Huur september']);
  expect(sent).not.toContain(KEY);
  expect(sent).not.toMatch(/key=/);
  expect(e).toBeInstanceOf(TranslateError);
  expect([e!.code, e!.message, String(e), JSON.stringify(e)].join(' ')).not.toMatch(/AIza|Huur|googleapis/);
  expect([e!.code, e!.message]).toEqual(['network', 'network']);
});

describe('what a refusal means', () => {
  test.each<[number, string, string]>([
    [401, '', 'auth'],
    [403, 'API key not valid. Please pass a valid API key.', 'auth'],
    [403, 'Requests to this API translate method are blocked.', 'auth'],
    [403, 'Cloud Translation API has not been used in project 1 before or it is disabled.', 'auth'],
    [403, 'This API method requires billing to be enabled. Please enable billing on project 1.', 'auth'],
    [403, '', 'auth'],
    [403, 'Daily Limit Exceeded', 'rate-limit'],
    [403, 'User Rate Limit Exceeded', 'rate-limit'],
    [403, "Quota exceeded for quota metric 'v2 and v3 general model characters'", 'rate-limit'],
    [429, '', 'rate-limit'],
    [400, 'API key not valid. Please pass a valid API key.', 'auth'],
    [400, 'API key expired. Please renew the API key.', 'auth'],
    [400, 'Invalid Value', 'bad-reply'],
    [413, 'Request payload size exceeds the limit', 'bad-reply'],
    [500, '', 'network'],
    [503, '', 'network'],
  ])('%s "%s" is %s', async (status, message, code) => {
    const e = await caught(refused(status, { message }));
    expect([e?.code, e?.message]).toEqual([code, code]); // the vendor's words stay in the adapter
  });
  test('the reason counts when the message says nothing', async () => {
    expect((await caught(refused(403, { message: 'Forbidden', errors: [{ reason: 'dailyLimitExceeded' }] })))?.code).toBe('rate-limit');
    expect((await caught(refused(403, { message: 'Forbidden', status: 'RESOURCE_EXHAUSTED' })))?.code).toBe('rate-limit');
    expect((await caught(refused(403, { message: 'Forbidden', errors: [{ reason: 'accountDisabled' }] })))?.code).toBe('auth');
  });
  test('a refusal without a readable body', async () => {
    const f = (async () => ({ ok: false, status: 403, json: async () => { throw new Error('html'); } })) as unknown as typeof fetch;
    expect((await caught(f))?.code).toBe('auth');
  });
});

test('an answer of the wrong shape counts as no answer: the texts are not to blame', async () => {
  const bodies = [{}, null, { data: {} }, { data: { translations: [{ translatedText: 'one' }] } }, { data: { translations: [{ translatedText: 'one' }, {}] } }, { data: { translations: [{ translatedText: 'one' }, { translatedText: 2 }] } }];
  for (const body of bodies) expect([body, (await caught(reply(200, body), ['a', 'b']))?.code]).toEqual([body, 'network']);
});

test('a request over the limits is refused here and never sent', async () => {
  const f = none();
  expect((await caught(f, Array.from({ length: google.maxPerRequest + 1 }, () => 'x')))?.code).toBe('bad-reply');
  expect((await caught(f, ['x'.repeat(google.maxCharsPerRequest + 1)]))?.code).toBe('bad-reply');
  expect(f).not.toHaveBeenCalled();
  expect([google.maxPerRequest, google.maxCharsPerRequest]).toEqual([100, 5000]);
});

test('without a key there is no request (49 of the privacy review)', async () => {
  const f = none();
  await expect(google.translate(['x'], 'en', '', f)).rejects.toMatchObject({ code: 'auth' });
  expect(f).not.toHaveBeenCalled();
});

test('the key never follows a redirect, and no cookie goes along', async () => {
  let sent: RequestInit = {};
  const f = (async (_u: string, init: RequestInit) => { sent = init; return { ok: true, status: 200, json: async () => ({ data: { translations: [{ translatedText: 'a' }] } }) }; }) as unknown as typeof fetch;
  await google.translate(['x'], 'en', KEY, f);
  expect([sent.redirect, sent.credentials]).toEqual(['error', 'omit']);
});

test('an empty batch asks nothing', async () => {
  const f = none();
  expect(await google.translate([], 'en', KEY, f)).toEqual([]);
  expect(f).not.toHaveBeenCalled();
});

test('a call over 10 s is stopped', async () => {
  jest.useFakeTimers();
  try {
    let signal: AbortSignal | undefined;
    const hang = ((_u: string, init: RequestInit) => new Promise((_res, rej) => {
      signal = init.signal ?? undefined;
      signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    })) as unknown as typeof fetch;
    const p = caught(hang);
    await jest.advanceTimersByTimeAsync(9_999);
    expect(signal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    expect((await p)?.code).toBe('network');
  } finally {
    jest.useRealTimers();
  }
});
