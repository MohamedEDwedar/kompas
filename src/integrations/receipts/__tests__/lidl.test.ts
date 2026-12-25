import { makeTestDb } from '@/data/__tests__/testDb';
import { getSourceRow } from '@/data/repos/receiptSources';
import { lidlConfig, listTickets, parseEuro } from '../providers/lidl/client';
import { articleName, normaliseLidl } from '../providers/lidl/normalise';
import { createLidlSource } from '../providers/lidl';
import { NotLoggedIn } from '../source';
import { loginFailureOf } from '../storeAuth';
jest.mock('expo-crypto', () => ({
  getRandomBytes: (n: number) => new Uint8Array(n).fill(7),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  CryptoEncoding: { BASE64: 'base64' },
  digestStringAsync: async (_a: string, s: string) => require('node:crypto').createHash('sha256').update(s).digest('base64'),
}));

// Phase 7 Task 3 (phone spec §9.2): Lidl Plus over its app API, mirrored from Andre0512/lidl-plus and ilidl 0.2.0.
const fx = (n: string) => require(`../../../../tests/fixtures/stores/lidl/${n}`);
type Call = { url: string; init: RequestInit };
function fakeFetch(route: (url: string, init: RequestInit) => { status: number; body: unknown }) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const r = route(url, init);
    return { ok: r.status < 300, status: r.status, json: async () => r.body, text: async () => JSON.stringify(r.body) };
  }) as unknown as typeof fetch;
  return { f, calls };
}
const cfg = lidlConfig({ appVersion: '99.99.9' });
const hdr = (c: Call) => c.init.headers as Record<string, string>;

test('parseEuro reads the amounts the API and the receipt print', () => {
  expect([parseEuro('12,34'), parseEuro('12.34'), parseEuro(14.93), parseEuro('-0.90'), parseEuro('1.234,50')]).toEqual([1234, 1234, 1493, -90, 123450]);
  // Clarity C11: a dot with three digits after it groups thousands ("1.299" was read as € 1,30).
  expect([parseEuro('1.299'), parseEuro('1.299,00'), parseEuro('1,299.00'), parseEuro('€ 1.299'), parseEuro('0')]).toEqual([129900, 129900, 129900, 129900, 0]);
  // "0.999" cannot be a thousand; what it is, is in doubt. An amount that is not there is nothing.
  expect([parseEuro('0.999'), parseEuro('0,290'), parseEuro('-0.999'), parseEuro(''), parseEuro(' ')]).toEqual([NaN, NaN, NaN, 0, 0]);
});

test('listTickets walks the pages until it passes `since`, with the app headers and the bearer', async () => {
  const { f, calls } = fakeFetch((url) => ({ status: 200, body: url.includes('pageNumber=2') ? fx('receipts-list-page2.json') : fx('receipts-list.json') }));
  const out = await listTickets(cfg, 'tok', new Date('2026-08-01'), f);
  expect(out.map((t) => t.id)).toEqual(['lidl-fixture-1', 'lidl-fixture-2']);
  expect(calls[0].url).toBe('https://tickets.lidlplus.com/api/v2/NL/tickets?pageNumber=1&onlyFavorite=false');
  expect(hdr(calls[0])).toMatchObject({ Authorization: 'Bearer tok', 'App-Version': '99.99.9', 'Operating-System': 'iOs', App: 'com.lidl.eci.lidl.plus', 'Accept-Language': 'nl' });
  expect(calls).toHaveLength(2); // page 2 is older than `since`: no page 3
});

test('normaliseLidl turns the printed receipt into the §9.1 shape', () => {
  const r = normaliseLidl(fx('receipt-detail.json'));
  expect(r).toMatchObject({ externalId: 'lidl-fixture-1', merchant: 'Lidl', store: 'Kompasstad', purchased_at: '2026-09-12', currency: 'EUR', total_cents: 1493 });
  expect(r.items.map((i) => [i.name, i.qty, i.unit ?? null, i.unit_price_cents, i.line_total_cents, i.discount_cents])).toEqual([
    ['Halfvolle melk', 1, null, null, 109, 0],
    ['Bananen', 1.234, 'kg', 149, 184, 0],
    ['Volkoren brood', 1, null, null, 179, 0],
    ['Kaas jong belegen', 1, null, null, 449, 90],
    ['Statiegeld', 1, null, null, 25, 0],
    ['Pindakaas', 1, null, null, 219, 0],
    ['Pindakaas', 1, null, null, 219, 0],
    ['Tomaten', 1, null, null, 199, 0],
  ]);
  const sum = r.items.reduce((a, i) => a + i.line_total_cents - i.discount_cents, 0);
  expect(Math.abs(sum - r.total_cents)).toBeLessThanOrEqual(5);
});

function memSecrets(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); }, m };
}

test('login: PKCE authorize URL in the WebView, the code is exchanged, the refresh token kept and the source marked ok', async () => {
  const { db } = makeTestDb();
  const secrets = memSecrets();
  const { f, calls } = fakeFetch(() => ({ status: 200, body: fx('token.json') }));
  const src = createLidlSource({ fetch: f, secrets, db: () => db, appVersion: async () => '99.99.9' });
  let opened = '';
  await src.login({ openWebView: async (o) => { opened = o.startUrl; expect(o.redirectPrefix).toBe('com.lidlplus.app://callback'); return 'com.lidlplus.app://callback?code=ABC123'; } });
  const u = new URL(opened);
  expect(u.origin + u.pathname).toBe('https://accounts.lidl.com/connect/authorize');
  expect(Object.fromEntries(u.searchParams)).toMatchObject({ client_id: 'LidlPlusNativeClient', response_type: 'code', scope: 'openid profile offline_access lpprofile lpapis', redirect_uri: 'com.lidlplus.app://callback', code_challenge_method: 'S256', Country: 'NL', language: 'nl-NL' });
  expect(calls[0].url).toBe('https://accounts.lidl.com/connect/token');
  expect(hdr(calls[0]).Authorization).toBe(`Basic ${btoa('LidlPlusNativeClient:secret')}`);
  expect(String(calls[0].init.body)).toContain('grant_type=authorization_code');
  expect(String(calls[0].init.body)).toContain('code=ABC123');
  expect(String(calls[0].init.body)).toContain('code_verifier=');
  expect(secrets.m.get('lidl.refreshToken')).toBe('fixture-refresh-2');
  expect(await getSourceRow(db, 'lidl')).toMatchObject({ status: 'ok', consecutiveFailures: 0 });
  expect((await src.health(db)).loggedIn).toBe(true);
});

test('login: error=access_denied is a credentials failure; a 400 at the token endpoint too, a 500 is a changed flow', async () => {
  const { db } = makeTestDb();
  const mk = (status: number) => createLidlSource({ fetch: fakeFetch(() => ({ status, body: {} })).f, secrets: memSecrets(), db: () => db, appVersion: async () => '1' });
  const ok = { openWebView: async () => 'com.lidlplus.app://callback?code=C' };
  expect(loginFailureOf(await mk(200).login({ openWebView: async () => 'com.lidlplus.app://callback?error=access_denied' }).catch((x) => x))).toBe('credentials');
  expect(loginFailureOf(await mk(400).login(ok).catch((x) => x))).toBe('credentials');
  expect(loginFailureOf(await mk(500).login(ok).catch((x) => x))).toBe('changed');
});

test('getReceipt attaches the printed HTML as raw; a ticket without it is refused, not stored empty', async () => {
  const { db } = makeTestDb();
  const html = require('fs').readFileSync(require('path').join(__dirname, '../../../../tests/fixtures/lidl/lidl-5095.html'), 'utf8');
  const route = (body: unknown) => createLidlSource({ fetch: fakeFetch((url) => ({ status: 200, body: url.endsWith('/connect/token') ? fx('token.json') : body })).f, secrets: memSecrets({ 'lidl.refreshToken': 'r1' }), db: () => db, appVersion: async () => '1' });
  const r = (await route({ id: 't', date: '2026-10-03T10:00:00Z', totalAmount: 50.95, htmlPrintedReceipt: html }).getReceipt('t')) as { raw?: string };
  expect(r.raw).toBe(html);
  await expect(route({ id: 't', date: '2026-10-03T10:00:00Z', totalAmount: 1, htmlPrintedReceipt: null }).getReceipt('t')).rejects.toThrow('no articles');
});

test('a 401 triggers one refresh and one retry; a second 401 means logged out', async () => {
  const { db } = makeTestDb();
  const secrets = memSecrets({ 'lidl.refreshToken': 'r1' });
  let tickets = 0;
  const { f } = fakeFetch((url) => {
    if (url.endsWith('/connect/token')) return { status: 200, body: fx('token.json') };
    if (url.includes('pageNumber=2')) return { status: 200, body: fx('receipts-list-page2.json') };
    tickets++;
    return tickets === 2 ? { status: 401, body: {} } : { status: 200, body: fx('receipts-list.json') };
  });
  const src = createLidlSource({ fetch: f, secrets, db: () => db, appVersion: async () => '99.99.9' });
  expect((await src.listReceipts(new Date('2026-08-01'))).map((s) => [s.externalId, s.purchasedAt, s.totalCents])).toEqual([['lidl-fixture-1', '2026-09-12', 1493], ['lidl-fixture-2', '2026-09-05', 847]]);
  expect((await src.listReceipts(new Date('2026-08-01'))).length).toBe(2); // 401 → refresh → retry
  const dead = createLidlSource({ fetch: fakeFetch((url) => (url.endsWith('/connect/token') ? { status: 200, body: fx('token.json') } : { status: 401, body: {} })).f, secrets, db: () => db, appVersion: async () => '1' });
  await expect(dead.listReceipts(new Date('2026-08-01'))).rejects.toBeInstanceOf(NotLoggedIn);
  expect(await getSourceRow(db, 'lidl')).toMatchObject({ status: 'not_logged_in' });
});

test('logout forgets the token', async () => {
  const { db } = makeTestDb();
  const secrets = memSecrets({ 'lidl.refreshToken': 'r1' });
  const src = createLidlSource({ fetch: fakeFetch(() => ({ status: 200, body: {} })).f, secrets, db: () => db, appVersion: async () => '1' });
  await src.logout();
  expect(secrets.m.has('lidl.refreshToken')).toBe(false);
  expect((await src.health(db)).loggedIn).toBe(false);
});

// Shops repair Task 5: real till prints (Lidl Veghel, owner's account, card/terminal data removed). Each printed
// line is one id split over several spans; it must give one item, not one per span.
const real = (n: string, totalAmount: number, date: string) => normaliseLidl({
  id: `real-${n}`, date, totalAmount, htmlPrintedReceipt: require('fs').readFileSync(require('path').join(__dirname, `../../../../tests/fixtures/lidl/lidl-${n}.html`), 'utf8'),
});
const brief = (r: ReturnType<typeof normaliseLidl>) => r.items.map((i) => ({ name: i.name, qty: i.qty, unit: i.unit, unit_price_cents: i.unit_price_cents, line_total_cents: i.line_total_cents, discount_cents: i.discount_cents }));

test.each([['4993', 49.93, '2026-10-03'], ['8683', 86.83, '2026-09-06'], ['9653', 96.53, '2026-08-22'], ['5095', 50.95, '2026-10-03']] as const)(
  'real receipt %s: its lines minus discounts equal its total, no item without a name', (n, total, date) => {
    const r = real(n, total, date);
    expect(r.items.reduce((s, i) => s + i.line_total_cents - i.discount_cents, 0)).toBe(r.total_cents);
    expect(r.items.every((i) => i.name.trim() !== '')).toBe(true);
  });

test('real receipt 4993: seven printed lines, seven items', () => {
  const r = real('4993', 49.93, '2026-10-03');
  expect(r.items.map((i) => [i.name, i.line_total_cents])).toEqual([
    ['Kinder jurk', 699], ['Kinder jurk', 699], ['Kinder joggingbroek', 499], ['Kinder pyjama', 699],
    ['Kinder pyjama', 699], ['Kinder denimjogger', 499], ['Heren jeans', 1199],
  ]);
});

test('real receipt 8683: discounts, multi-buy, weighed and repeated lines', () => {
  const items = brief(real('8683', 86.83, '2026-09-06'));
  const by = (name: string) => items.filter((i) => i.name === name);
  expect(by('Vijgen vers')[0]).toMatchObject({ line_total_cents: 399, discount_cents: 100 });
  expect(by('Verse 35% slagroom')[0]).toMatchObject({ line_total_cents: 175, discount_cents: 6 });
  expect(by('Cactusvijgen')).toEqual([{ name: 'Cactusvijgen', qty: 2, unit: null, unit_price_cents: 179, line_total_cents: 358, discount_cents: 0 }]);
  expect(by('Bananen')).toEqual([{ name: 'Bananen', qty: 1.542, unit: 'kg', unit_price_cents: 139, line_total_cents: 214, discount_cents: 0 }]);
  expect(by('Heren cargobroek').map((i) => i.line_total_cents)).toEqual([999, 999]);
  expect(by('Heren bomberjack')[0]).toMatchObject({ line_total_cents: 1499, discount_cents: 200 });
});

test('real receipt 5095: a returned deposit is its own negative item, not a discount', () => {
  const items = brief(real('5095', 50.95, '2026-10-03'));
  const i = items.findIndex((x) => x.name === 'Emballage');
  expect(items[i]).toEqual({ name: 'Emballage', qty: 1, unit: null, unit_price_cents: null, line_total_cents: -70, discount_cents: 0 });
  expect(items[i - 1].discount_cents).toBe(0);
});

test("articleName strips the line's own article number but never a pack size or another number", () => {
  expect(articleName('Kinder jurk-0521900', '0521900')).toBe('Kinder jurk');
  expect(articleName('Kinder jurk-0521900', '0999999')).toBe('Kinder jurk-0521900');
  expect(articleName('Kinder jurk-0521900')).toBe('Kinder jurk-0521900');
  expect(articleName('Halfvolle melk 1,5L', '1500000')).toBe('Halfvolle melk 1,5L');
});

const oneLine = (desc: string, id = '0000001') => normaliseLidl({
  id: 'x', date: '2026-10-01', totalAmount: 1,
  htmlPrintedReceipt: `<div class="purchase_list"><span id="purchase_list_line_1" class="article" data-art-id="${id}" data-unit-price="1,00" data-art-description="${desc}">${desc}</span><span id="purchase_list_line_1">1,00</span></div><div class="purchase_summary">`,
});

test('decode reads hex and decimal entities; a name ending in a non-article number keeps it', () => {
  expect(oneLine('Lay&#x27;s chips &amp; dip').items[0].name).toBe("Lay's chips & dip");
  expect(oneLine('Rock&#39;n roll').items[0].name).toBe("Rock'n roll");
  expect(oneLine('Kaarsen-1234567').items[0].name).toBe('Kaarsen-1234567');
  expect(oneLine('Kaarsen-1234567', '1234567').items[0].name).toBe('Kaarsen');
});

// Clarity C11: of a printed "1.299,00" only the last "9,00" was read.
test('a printed line of a thousand euros or more is read whole, as its unit price and the total are', () => {
  const r = normaliseLidl({
    id: 'x', date: '2026-10-01', totalAmount: '1.249,00',
    htmlPrintedReceipt: '<div class="purchase_list"><span id="purchase_list_line_1" class="article" data-art-id="1" data-art-quantity="1" data-unit-price="1.299,00" data-art-description="E-bike">E-bike </span><span id="purchase_list_line_1">1.299,00</span><span id="purchase_list_line_2" class="discount">Korting -50,00</span></div><div class="purchase_summary">',
  });
  expect(brief(r)).toEqual([{ name: 'E-bike', qty: 1, unit: null, unit_price_cents: 129900, line_total_cents: 129900, discount_cents: 5000 }]);
  expect(r.total_cents).toBe(124900);
});
test('a unit price in doubt is left out; the printed amount of the line counts', () => {
  const r = normaliseLidl({
    id: 'x', date: '2026-10-01', totalAmount: '0,58',
    htmlPrintedReceipt: '<div class="purchase_list"><span id="purchase_list_line_1" class="article" data-art-id="1" data-art-quantity="2" data-unit-price="0.290" data-art-description="Broodje">Broodje </span><span id="purchase_list_line_1">0,58</span></div><div class="purchase_summary">',
  });
  expect(brief(r)).toEqual([{ name: 'Broodje', qty: 2, unit: null, unit_price_cents: null, line_total_cents: 58, discount_cents: 0 }]);
});

test('S13: a server that ignores pageNumber and omits size ends after the repeated page', async () => {
  const { f, calls } = fakeFetch(() => ({ status: 200, body: { totalCount: 99, tickets: [{ id: 'same', date: '2026-09-12', totalAmount: 1 }] } }));
  const out = await listTickets(cfg, 'tok', new Date('2026-08-01'), f);
  expect(out.map((t) => t.id)).toEqual(['same']);
  expect(calls).toHaveLength(2);
});

test('S13: an endless list of new tickets stops at the page cap', async () => {
  let n = 0;
  const { f, calls } = fakeFetch(() => ({ status: 200, body: { totalCount: 1e9, tickets: [{ id: `t${n++}`, date: '2026-09-12', totalAmount: 1 }] } }));
  await listTickets(cfg, 'tok', new Date('2026-08-01'), f);
  expect(calls).toHaveLength(50);
});
