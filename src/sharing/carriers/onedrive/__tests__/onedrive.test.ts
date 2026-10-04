import config from '../../../../../config/sharing.json';
import folder from '../../../../../tests/fixtures/sharing/graph/folder.json';
import invite from '../../../../../tests/fixtures/sharing/graph/invite.json';
import createLink from '../../../../../tests/fixtures/sharing/graph/createLink.json';
import shareItem from '../../../../../tests/fixtures/sharing/graph/shareDriveItem.json';
import children from '../../../../../tests/fixtures/sharing/graph/children.json';
import throttled from '../../../../../tests/fixtures/sharing/graph/throttled.json';
import { CarrierAuthRequired, CarrierFolderGone, CarrierUnavailable } from '../../types';
import { createOneDriveCarrier } from '..';

type Call = { method: string; url: string; auth: string; body?: unknown };
const G = 'https://graph.microsoft.com/v1.0';
const json = (o: unknown, status = 200, headers: Record<string, string> = {}) =>
  ({ status, ok: status < 300, headers: { get: (k: string) => headers[k.toLowerCase()] ?? null }, json: async () => o, arrayBuffer: async () => new Uint8Array() }) as unknown as Response;

function setup(route: (c: Call) => Response, base?: string) {
  const calls: Call[] = [];
  const tokens: boolean[] = [];
  const fetch = (async (url: string, init: RequestInit = {}) => {
    const c = { method: init.method ?? 'GET', url, auth: (init.headers as Record<string, string>).Authorization, body: init.body };
    calls.push(c);
    return route(c);
  }) as unknown as typeof globalThis.fetch;
  const token = async (refresh?: boolean) => { tokens.push(!!refresh); return refresh ? 'T2' : 'T1'; };
  return { calls, tokens, carrier: createOneDriveCarrier({ fetch, token, base }) };
}

describe('onedrive carrier', () => {
  it('asks for Files.ReadWrite, never the AppFolder scope', () => {
    const od = config.carriers.find((c) => c.id === 'onedrive') as { scopes: string[]; enabled: boolean };
    expect(od.scopes).toContain('Files.ReadWrite');
    expect(od.scopes).not.toContain('Files.ReadWrite.AppFolder');
    expect(config.carriers.find((c) => c.id === 'onedrive')?.enabled).toBe(false);
  });

  it('creates the folder, invites the member and returns the sharing link', async () => {
    const { carrier, calls } = setup((c) => (c.url.endsWith('/children') ? json(folder, 201) : c.url.endsWith('/invite') ? json(invite) : json(createLink)));
    expect(await carrier.createFolder()).toBe('01KOMPASFOLDER');
    const link = await carrier.shareFolder('sara@example.com');
    expect(link).toBe('https://1drv.ms/f/s!KompasShareLink');
    expect(calls[1].url).toBe(`${G}/me/drive/items/01KOMPASFOLDER/invite`);
    expect(JSON.parse(calls[1].body as string).recipients).toEqual([{ email: 'sara@example.com' }]);
  });

  it('joiner opens the shared link, then put / list since / get work under the share', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const { carrier, calls } = setup((c) => {
      if (c.method === 'PUT') return json({});
      if (c.url.includes('/children')) return json(children);
      if (c.url.includes('/content')) return { ...json({}), arrayBuffer: async () => bytes.buffer } as unknown as Response;
      return json(shareItem);
    });
    await carrier.openShared('https://1drv.ms/f/s!KompasShareLink');
    expect(calls[0].url).toMatch(`${G}/shares/u!`);
    await carrier.put('members/m1/100-a.kch', bytes);
    expect(calls[1].method).toBe('PUT');
    expect(calls[1].url).toContain(':/members/m1/100-a.kch:/content');
    const all = await carrier.list('members/m1/');
    expect(all.map((f) => f.name)).toEqual(['members/m1/100-a.kch', 'members/m1/200-b.kch']);
    expect(await carrier.list('members/m1/', '2026-10-04T10:00:00Z')).toEqual([{ name: 'members/m1/200-b.kch', modified: '2026-10-04T11:00:00Z' }]);
    expect(await carrier.list('members/m1/200')).toHaveLength(1);
    expect([...(await carrier.get('members/m1/100-a.kch'))]).toEqual([1, 2, 3]);
  });

  it('S20: a nextLink on another origin is never followed, so the bearer token is not sent there', async () => {
    const { carrier, calls } = setup((c) => (c.url.includes('/children') ? json({ value: [], '@odata.nextLink': 'https://evil.example/steal' }) : json(shareItem)));
    await carrier.openShared('https://1drv.ms/f/s!KompasShareLink');
    await expect(carrier.list('members/m1/')).rejects.toBeInstanceOf(CarrierUnavailable);
    expect(calls.some((c) => c.url.startsWith('https://evil.example'))).toBe(false);
  });

  it('a nextLink on the graph origin is followed', async () => {
    let page = 0;
    const { carrier, calls } = setup((c) => (c.url.includes('/children') || c.url.includes('skiptoken')
      ? json(page++ === 0 ? { value: [], '@odata.nextLink': `${G}/me/drive/items/x/children?skiptoken=2` } : { value: [] })
      : json(shareItem)));
    await carrier.openShared('https://1drv.ms/f/s!KompasShareLink');
    await carrier.list('members/m1/');
    expect(calls.some((c) => c.url.includes('skiptoken=2'))).toBe(true);
  });

  it('put sends exactly the view bytes, not the whole underlying buffer', async () => {
    const { carrier, calls } = setup(() => json({}), '/me/drive/items/F');
    await carrier.put('a.kch', new Uint8Array([9, 9, 1, 2, 3, 9]).subarray(2, 5));
    const body = calls[0].body as ArrayBuffer;
    expect(body).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(body)]).toEqual([1, 2, 3]);
  });

  it('maps a deleted folder to CarrierFolderGone', async () => {
    const { carrier } = setup(() => json({ error: {} }, 404), '/me/drive/items/F');
    await expect(carrier.list('members/m1/')).rejects.toBeInstanceOf(CarrierFolderGone);
    await expect(carrier.put('a', new Uint8Array())).rejects.toBeInstanceOf(CarrierFolderGone);
  });

  it('401 refreshes the token once, then CarrierAuthRequired', async () => {
    let n = 0;
    const ok = setup((c) => (c.auth === 'Bearer T2' && ++n ? json(folder) : json({}, 401)));
    expect(await ok.carrier.createFolder()).toBe('01KOMPASFOLDER');
    expect(ok.tokens).toEqual([false, true]);
    const bad = setup(() => json({}, 401));
    await expect(bad.carrier.createFolder()).rejects.toBeInstanceOf(CarrierAuthRequired);
    expect(bad.tokens).toEqual([false, true]);
  });

  it('429 is unavailable and carries Retry-After', async () => {
    const { carrier } = setup(() => json(throttled, 429, { 'retry-after': '17' }));
    const e = await carrier.createFolder().catch((x) => x);
    expect(e).toBeInstanceOf(CarrierUnavailable);
    expect(e.retryAfterMs).toBe(17000);
  });

  it('403 is classified by its error code: throttled waits, accessDenied means the share was revoked, anything else is not auth', async () => {
    const run = async (code: string, headers: Record<string, string> = {}) => {
      const { carrier } = setup(() => json({ error: { code } }, 403, headers));
      return carrier.createFolder().catch((x) => x);
    };
    const limited = await run('activityLimitReached', { 'retry-after': '9' });
    expect(limited).toBeInstanceOf(CarrierUnavailable);
    expect(limited.retryAfterMs).toBe(9000);
    expect(await run('throttledRequest')).toBeInstanceOf(CarrierUnavailable);
    expect(await run('accessDenied')).toBeInstanceOf(CarrierFolderGone);
    const other = await run('quotaLimitReached');
    expect(other).toBeInstanceOf(CarrierUnavailable);
    expect(other).not.toBeInstanceOf(CarrierAuthRequired);
    const { carrier } = setup(() => ({ ...json({}, 403), json: async () => { throw new Error('not json'); } }) as unknown as Response);
    expect(await carrier.createFolder().catch((x) => x)).toBeInstanceOf(CarrierUnavailable);
  });

  it('5xx and network failures are unavailable, and no token or name reaches the logs', async () => {
    const spies = (['log', 'warn', 'error', 'info'] as const).map((k) => jest.spyOn(console, k).mockImplementation(() => undefined));
    const s500 = setup(() => json({}, 503));
    await expect(s500.carrier.createFolder()).rejects.toBeInstanceOf(CarrierUnavailable);
    const down = createOneDriveCarrier({ fetch: (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch, token: async () => 'SECRET' });
    await expect(down.createFolder()).rejects.toBeInstanceOf(CarrierUnavailable);
    spies.forEach((s) => { expect(s).not.toHaveBeenCalled(); s.mockRestore(); });
  });
});
