import fs from 'node:fs';
import { EbError, makeEbClient } from '../client';

const fx = (n: string) => JSON.parse(fs.readFileSync(`tests/fixtures/enablebanking/${n}.json`, 'utf8'));
type Routes = Record<string, { status: number; body: unknown }>;
const fetchMock = (routes: Routes) => jest.fn(async (url: string, init?: RequestInit) => {
  const u = new URL(url);
  const r = routes[`${init?.method ?? 'GET'} ${u.pathname}${u.search}`] ?? { status: 404, body: { message: 'not found' } };
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
});
const client = (routes: Routes) => makeEbClient({ fetch: fetchMock(routes) as unknown as typeof fetch, token: async () => 'jwt' });

test('sends the bearer token and JSON headers, and parses aspsps', async () => {
  const f = fetchMock({ 'GET /aspsps?country=NL&psu_type=personal': { status: 200, body: fx('aspsps') } });
  const list = await makeEbClient({ fetch: f as unknown as typeof fetch, token: async () => 'jwt' }).aspsps('NL', 'personal');
  expect(list.map((a) => a.name)).toEqual(['ABN AMRO', 'ING', 'Rabobank', 'bunq']);
  expect(list[3]).toEqual({ name: 'bunq', country: 'NL', logo: null, psu_types: ['personal'] });
  const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit & { headers: Record<string, string> }];
  expect(url).toBe('https://api.enablebanking.com/aspsps?country=NL&psu_type=personal');
  expect(init.headers).toMatchObject({ Authorization: 'Bearer jwt', Accept: 'application/json' });
});

test('application, auth and session', async () => {
  const f = fetchMock({ 'GET /application': { status: 200, body: fx('application') }, 'POST /auth': { status: 200, body: fx('auth') }, 'POST /sessions': { status: 200, body: fx('sessions') } });
  const c = makeEbClient({ fetch: f as unknown as typeof fetch, token: async () => 'jwt' });
  expect(await c.application()).toMatchObject({ name: 'Kompas', redirect_urls: ['https://mohamedrdwedar.github.io/kompas-bank/callback/'] });
  const a = await c.auth({ aspsp: { name: 'ABN AMRO', country: 'NL' }, redirectUrl: 'https://mohamedrdwedar.github.io/kompas-bank/callback/', validUntil: '2027-03-12T00:00:00Z', state: 's1' });
  expect(a.authorization_id).toBe('73100c65-c54d-46a1-87d1-aa3effde435a');
  expect(JSON.parse(String((f.mock.calls[1] as unknown as [string, RequestInit])[1].body))).toEqual({ access: { valid_until: '2027-03-12T00:00:00Z' }, aspsp: { name: 'ABN AMRO', country: 'NL' }, state: 's1', redirect_url: 'https://mohamedrdwedar.github.io/kompas-bank/callback/', psu_type: 'personal' });
  const s = await c.session('code-1');
  expect(JSON.parse(String((f.mock.calls[2] as unknown as [string, RequestInit])[1].body))).toEqual({ code: 'code-1' });
  expect(s.session_id).toBe('4f0b1f1a-6c2e-4f0e-9d0e-0a1b2c3d4e5f');
  expect(s.access.valid_until).toBe('2027-03-12T00:00:00+00:00');
  expect(s.accounts.map((x) => [x.uid.slice(0, 4), x.iban, x.name, x.cash_account_type])).toEqual([['07cc', 'NL00ABNA0000001234', 'ABN AMRO betaal', 'CACC'], ['5c3f', 'NL00ABNA0000005678', 'ABN AMRO spaar', 'SVGS']]);
});

test('follows continuation keys', async () => {
  const c = client({
    'GET /accounts/u1/transactions?date_from=2026-09-01': { status: 200, body: fx('accounts-transactions-p1') },
    'GET /accounts/u1/transactions?date_from=2026-09-01&continuation_key=abc': { status: 200, body: fx('accounts-transactions-p2') },
  });
  const p1 = await c.transactions('u1', '2026-09-01');
  expect([p1.transactions.length, p1.continuation_key]).toEqual([2, 'abc']);
  const p2 = await c.transactions('u1', '2026-09-01', 'abc');
  expect([p2.transactions.length, p2.continuation_key]).toEqual([2, null]);
});

test('balances; a 429 becomes EbError with its status and body', async () => {
  expect((await client({ 'GET /accounts/u1/balances': { status: 200, body: fx('balances') } }).balances('u1')).map((b) => b.balance_type)).toEqual(['CLBD', 'ITAV']);
  const e = await client({ 'GET /accounts/u1/balances': { status: 429, body: fx('error-429') } }).balances('u1').catch((x) => x);
  expect(e).toBeInstanceOf(EbError);
  expect([e.status, e.body.error]).toEqual([429, 'ASPSP_RATE_LIMIT_EXCEEDED']);
});

test('a network failure is an EbError with status 0', async () => {
  const c = makeEbClient({ fetch: (async () => { throw new Error('offline'); }) as unknown as typeof fetch, token: async () => 'jwt' });
  await expect(c.application()).rejects.toMatchObject({ status: 0 });
});

// A stalled answer used to leave the sync running and Reconnect blocked until the app was restarted.
test.each([
  ['no answer at all', () => new Promise<Response>(() => {})],
  ['headers, then a body that never ends', async () => ({ ok: true, status: 200, text: () => new Promise<string>(() => {}) }) as unknown as Response],
])('%s: the call ends as a 408 and its request is aborted', async (_, answer) => {
  let signal: AbortSignal | undefined;
  const f = (async (_url: string, init: RequestInit) => { signal = init.signal!; return answer(); }) as unknown as typeof fetch;
  await expect(makeEbClient({ fetch: f, token: async () => 'jwt', timeoutMs: 20 }).balances('acc-1')).rejects.toMatchObject({ name: 'EbError', status: 408 });
  expect(signal?.aborted).toBe(true);
});

// The consent code works once: given up too early, the owner has to go through the bank again.
test('a call ends after 30 seconds, the one that spends the consent code after 90', async () => {
  jest.useFakeTimers();
  try {
    const c = makeEbClient({ fetch: (() => new Promise(() => {})) as unknown as typeof fetch, token: async () => 'jwt' });
    const ended: string[] = [];
    c.balances('acc-1').catch((e) => ended.push(`balances ${e.status}`));
    c.session('code-1').catch((e) => ended.push(`session ${e.status}`));
    await jest.advanceTimersByTimeAsync(30_000);
    expect(ended).toEqual(['balances 408']);
    await jest.advanceTimersByTimeAsync(59_000);
    expect(ended).toEqual(['balances 408']);
    await jest.advanceTimersByTimeAsync(1_000);
    expect(ended).toEqual(['balances 408', 'session 408']);
  } finally {
    jest.useRealTimers();
  }
});
