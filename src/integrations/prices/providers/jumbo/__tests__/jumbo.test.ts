import { BridgeUnavailable } from '../../../../receipts/providers/jumbo/bridge';
import { PriceNotLoggedIn, PriceRateLimited, PriceSourceUnavailable } from '../../../types';
import { createJumboPriceSource } from '../index';
import cfg from '../../../../../../config/jumbo.json';
import search from '../../../../../../tests/fixtures/prices/jumbo/search.json';
import promotions from '../../../../../../tests/fixtures/prices/jumbo/promotions.json';

const NOW = new Date('2026-10-05T10:00:00Z');
const SHA = 'a'.repeat(64);
function setup(reply: { status: number; body: string } | Error, sha: string | null = SHA) {
  const calls: { path: string; headers: Record<string, string> }[] = [];
  const bridge = { get: jest.fn(async (path: string, headers: Record<string, string>) => { calls.push({ path, headers }); if (reply instanceof Error) throw reply; return reply; }) };
  const src = createJumboPriceSource({ bridge, sha });
  return { calls, bridge, run: (text = 'melk') => src.search({ text }, 'jumbo', { fetch: jest.fn() as any, now: NOW }) };
}
const ok = (b: unknown) => ({ status: 200, body: JSON.stringify(b) });

test('search rows map to quotes; zero prices and unknown shapes are skipped', async () => {
  const q = await setup(ok(search)).run();
  expect(q).toHaveLength(3);
  expect(q[0]).toMatchObject({ store: 'jumbo', title: 'Jumbo Halfvolle Melk', sizeNorm: 1, unit: 'l', priceCents: 109, unitPriceCents: 109, kind: 'app', sourceId: 'jumbo' });
  expect(q[1]).toMatchObject({ sizeNorm: 0.5, unit: 'kg', priceCents: 449, unitPriceCents: 898 });
  expect(q[2]).toMatchObject({ sizeNorm: 10, unit: 'pc', priceCents: 249 });
});

test('promotions map to offers with their dates', async () => {
  const q = await setup(ok(promotions)).run();
  const v = { validFrom: '2026-10-05', validUntil: '2026-10-11' };
  expect(q.map((x) => x.offer)).toEqual([
    { kind: 'n_plus_m', n: 1, m: 1, text: '1+1 gratis', ...v },
    { kind: 'nth_half', text: '2e halve prijs', ...v },
    { kind: 'x_for_y', x: 2, yCents: 300, text: '2 voor € 3', ...v },
    { kind: 'unknown', text: 'pak maar mee', ...v },
  ]);
});

test('errors map to the price errors', async () => {
  await expect(setup(new BridgeUnavailable('x')).run()).rejects.toEqual(new PriceSourceUnavailable('open the Jumbo sign-in once'));
  await expect(setup({ status: 401, body: '' }).run()).rejects.toBeInstanceOf(PriceNotLoggedIn);
  await expect(setup({ status: 403, body: '' }).run()).rejects.toBeInstanceOf(PriceNotLoggedIn);
  await expect(setup({ status: 200, body: '<html>sign in</html>' }).run()).rejects.toBeInstanceOf(PriceNotLoggedIn);
  await expect(setup({ status: 429, body: '' }).run()).rejects.toBeInstanceOf(PriceRateLimited);
  await expect(setup({ status: 503, body: '' }).run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
  await expect(setup(new Error('timeout')).run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
});

test('the path carries the query words and the hash only; the headers are the config client headers', async () => {
  const s = setup(ok(search));
  await s.run('halfvolle melk');
  const { path, headers } = s.calls[0];
  const url = new URL('https://x' + path);
  expect(url.pathname).toBe(cfg.graphql);
  expect(JSON.parse(url.searchParams.get('variables')!)).toEqual({ query: 'halfvolle melk', size: 10 });
  expect(JSON.parse(url.searchParams.get('extensions')!)).toEqual({ persistedQuery: { version: 1, sha256Hash: SHA } });
  expect(headers).toMatchObject({ 'apollographql-client-name': cfg.clientName, 'apollographql-client-version': cfg.clientVersion });
});

test('a missing hash is unavailable and makes no call', async () => {
  const s = setup(ok(search), null);
  await expect(s.run()).rejects.toEqual(new PriceSourceUnavailable('query not recorded'));
  expect(s.bridge.get).not.toHaveBeenCalled();
});

test('the shipped config has no recorded hash yet', async () => {
  const src = createJumboPriceSource({ bridge: { get: jest.fn() } });
  await expect(src.search({ text: 'x' }, 'jumbo', { fetch: jest.fn() as any, now: NOW })).rejects.toBeInstanceOf(PriceSourceUnavailable);
});
