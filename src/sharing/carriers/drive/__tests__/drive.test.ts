import { makeTestDb } from '@/data/__tests__/testDb';
import { shareHousehold, settings, wishlist } from '@/data/schema';
import { log } from '@/lib/log';
import { createHousehold } from '../../../household';
import { getHousehold } from '../../../repo';
import { runShareSync } from '../../../sync';
import { NOW } from '../../../testHelpers';
import { CarrierAuthRequired, CarrierFolderGone, CarrierUnavailable } from '../../types';
import { createDriveCarrier, driveCarrier } from '..';
import { parsePickerMessage } from '../picker';
import { pickerHtml } from '../pickerPage';
import fx from '../../../../../tests/fixtures/sharing/drive/drive-v3.json';
import config from '../../../../../config/sharing.json';

const mockSecrets = new Map<string, string>();
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({
  get: async (k: string) => mockSecrets.get(k) ?? null,
  set: async (k: string, v: string) => { mockSecrets.set(k, v); },
  delete: async (k: string) => { mockSecrets.delete(k); },
}) }));

type Req = { method: string; url: URL; headers: Record<string, string>; body?: any };
type Plain = { status?: number; json?: unknown; bytes?: Uint8Array; headers?: Record<string, string> };
type Reply = Plain | ((r: Req) => Plain);
const SECRET = 'ya29.SECRET-TOKEN';

/** A fake Drive: routes by "METHOD path" prefix, in order; records every request. */
function fakeDrive(routes: [string, Reply][]) {
  const calls: Req[] = [];
  const fetch = jest.fn(async (input: any, init: any = {}) => {
    const url = new URL(String(input));
    const req: Req = { method: init.method ?? 'GET', url, headers: init.headers ?? {}, body: init.body };
    calls.push(req);
    const route = routes.find(([k]) => `${req.method} ${url.pathname}`.startsWith(k));
    if (!route) throw new Error(`unrouted ${req.method} ${url.pathname}`);
    const r = typeof route[1] === 'function' ? route[1](req) : route[1];
    const status = r.status ?? 200;
    return {
      ok: status < 400, status,
      headers: { get: (k: string) => r.headers?.[k] ?? null },
      json: async () => r.json ?? {},
      arrayBuffer: async () => (r.bytes ?? new Uint8Array()).slice().buffer,
    } as any;
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}
const mem = () => { let id: string | null = null; return { get: async () => id, set: async (v: string) => { id = v; } }; };
const make = (routes: [string, Reply][], extra: Partial<Parameters<typeof createDriveCarrier>[0]> = {}) => {
  const f = fakeDrive(routes);
  const tokens: boolean[] = [];
  const folder = mem();
  const carrier = createDriveCarrier({ fetch: f.fetch, token: async (refresh) => { tokens.push(!!refresh); return refresh ? 'fresh' : SECRET; }, pickFolder: async () => ({ id: 'F1' }), folder, ...extra });
  return { ...f, carrier, tokens, folder };
};
const isArrayBuffer = (b: unknown) => Object.prototype.toString.call(b) === '[object ArrayBuffer]';
const latin1 = (b: any) => (typeof b === 'string' ? b : Buffer.from(b).toString('latin1'));

test('create the folder, share it with an e-mail, and remember the id', async () => {
  const t = make([['POST /drive/v3/files/F1/permissions', { json: fx.permission }], ['POST /drive/v3/files', { json: fx.folderCreated }]]);
  expect(await t.carrier.createFolder('Kompas Home')).toEqual({ id: 'F1' });
  await t.carrier.shareFolder('F1', 'sara@example.com');
  expect(JSON.parse(t.calls[0].body)).toMatchObject({ name: 'Kompas Home', mimeType: 'application/vnd.google-apps.folder' });
  expect(JSON.parse(t.calls[1].body)).toEqual({ type: 'user', role: 'writer', emailAddress: 'sara@example.com' });
  expect(t.calls[0].headers.Authorization).toBe(`Bearer ${SECRET}`);
  expect(await t.folder.get()).toBe('F1');
});

test('put uploads multipart into the folder; get round-trips the bytes; list since a time and prefix', async () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 255]);
  const t = make([
    ['GET /drive/v3/files/F1', { json: fx.folderMeta }],
    ['POST /upload/drive/v3/files', { json: fx.fileCreated }],
    ['GET /drive/v3/files/X1', { bytes }],
    ['GET /drive/v3/files', (r) => {
      const q = r.url.searchParams.get('q')!;
      return q.includes("name = 'b-0001'") ? (t.calls.some((c) => c.method === 'POST') ? { json: { files: [fx.list.files[0]] } } : { json: fx.empty }) : { json: fx.list };
    }],
  ]);
  await t.folder.set('F1');
  await t.carrier.put('b-0001', bytes);
  const up = t.calls.find((c) => c.method === 'POST')!;
  expect(up.url.searchParams.get('uploadType')).toBe('multipart');
  expect(up.headers['Content-Type']).toMatch(/^multipart\/related; boundary=/);
  expect(latin1(up.body)).toContain('"parents":["F1"]');
  expect(await t.carrier.get('b-0001')).toEqual(bytes);
  const since = '2026-10-04T10:30:00.000Z';
  expect(await t.carrier.list('b-', since)).toEqual([{ name: 'b-0002', modified: '2026-10-04T11:00:00.000Z' }]);
  const q = t.calls.filter((c) => c.method === 'GET' && c.url.pathname === '/drive/v3/files').pop()!.url.searchParams.get('q')!;
  expect(q).toContain("'F1' in parents");
  expect(q).toContain('trashed = false');
  expect(q).toContain(`modifiedTime > '${since}'`);
});

test('upload bodies are exact ArrayBuffers, also for a subarray view (multipart and replace)', async () => {
  const backing = new Uint8Array([9, 9, 1, 2, 3, 9, 9]);
  const view = backing.subarray(2, 5);
  let exists = false;
  const t = make([
    ['GET /drive/v3/files/F1', { json: fx.folderMeta }],
    ['POST /upload/drive/v3/files', { json: fx.fileCreated }],
    ['PATCH /upload/drive/v3/files/X1', { json: fx.fileCreated }],
    ['GET /drive/v3/files', () => ({ json: exists ? { files: [fx.list.files[0]] } : fx.empty })],
  ]);
  await t.folder.set('F1');
  await t.carrier.put('b-0001', view);
  exists = true;
  await t.carrier.put('b-0001', view);
  const [post, patch] = [t.calls.find((c) => c.method === 'POST')!, t.calls.find((c) => c.method === 'PATCH')!];
  expect(isArrayBuffer(post.body) && isArrayBuffer(patch.body)).toBe(true);
  expect([...new Uint8Array(patch.body)]).toEqual([1, 2, 3]);
  const all = new Uint8Array(post.body);
  const tail = all.slice(all.length - 3 - '\r\n--'.length - 0);
  expect(latin1(post.body)).toContain('\u0001\u0002\u0003\r\n--');
  expect(latin1(post.body)).not.toContain('\t\t');
  expect(tail.length).toBeGreaterThan(0);
});

test('list follows pages; put over an existing name replaces its content; remove deletes', async () => {
  const t = make([
    ['GET /drive/v3/files/F1', { json: fx.folderMeta }],
    ['PATCH /upload/drive/v3/files/X1', { json: fx.fileCreated }],
    ['DELETE /drive/v3/files/X1', { status: 204 }],
    ['GET /drive/v3/files', (r) => {
      const q = r.url.searchParams.get('q')!;
      if (q.includes("name = 'b-0001'")) return { json: { files: [fx.list.files[0]] } };
      return { json: r.url.searchParams.get('pageToken') ? fx.listPage2 : fx.listPage1 };
    }],
  ]);
  await t.folder.set('F1');
  expect((await t.carrier.list('b-')).map((f) => f.name)).toEqual(['b-0001', 'b-0002']);
  await t.carrier.put('b-0001', new Uint8Array([1]));
  expect(t.calls.some((c) => c.method === 'PATCH')).toBe(true);
  await t.carrier.remove!('b-0001');
  expect(t.calls.some((c) => c.method === 'DELETE')).toBe(true);
});

test('a picked folder is stored in share_household.carrierConfig and reused', async () => {
  const { db } = makeTestDb();
  await createHousehold(db, 'Home', 'Sam', NOW);
  const t = make([['GET /drive/v3/files/F1', { json: fx.folderMeta }], ['GET /drive/v3/files', { json: fx.empty }]], { db, folder: undefined });
  await t.carrier.pickAndUse();
  expect(JSON.parse((await getHousehold(db))!.carrierConfig!)).toEqual({ folderId: 'F1' });
  await t.carrier.list('b-');
  expect(t.calls.some((c) => c.url.pathname === '/drive/v3/files/F1')).toBe(true);
});

test('no folder yet: a carrier call says the folder is gone (pick one)', async () => {
  const t = make([]);
  await expect(t.carrier.list('b-')).rejects.toBeInstanceOf(CarrierFolderGone);
});

test('a deleted or trashed folder is CarrierFolderGone, and runShareSync reports folder-gone with local data untouched', async () => {
  for (const reply of [{ status: 404, json: fx.error404 }, { json: fx.folderTrashed }] as Reply[]) {
    const { db } = makeTestDb();
    await createHousehold(db, 'Home', 'Sam', NOW);
    await db.insert(wishlist).values({ label: 'Bike', amountCents: 100, createdAt: 'x', decideAfter: 'x', status: 'parked' });
    const f = fakeDrive([['GET /drive/v3/files/F1', reply]]);
    const c = createDriveCarrier({ fetch: f.fetch, token: async () => 't', pickFolder: async () => ({ id: 'F1' }), folder: { get: async () => 'F1', set: async () => {} } });
    await expect(c.list('b-')).rejects.toBeInstanceOf(CarrierFolderGone);
    expect((await runShareSync(db, c, NOW)).error).toBe('folder-gone');
    expect((await db.select().from(wishlist)).map((w) => w.label)).toEqual(['Bike']);
  }
});

test('401: one forced refresh and a retry; a second 401 is CarrierAuthRequired', async () => {
  let n = 0;
  const ok = make([['GET /drive/v3/files/F1', () => (++n === 1 ? { status: 401, json: fx.error401 } : { json: fx.folderMeta })], ['GET /drive/v3/files', { json: fx.empty }]]);
  await ok.folder.set('F1');
  await ok.carrier.list('b-');
  expect(ok.tokens).toEqual([false, true, false]);
  const bad = make([['GET /drive/v3/files/F1', { status: 401, json: fx.error401 }]]);
  await bad.folder.set('F1');
  await expect(bad.carrier.list('b-')).rejects.toBeInstanceOf(CarrierAuthRequired);
  expect(bad.calls).toHaveLength(2);
});

test('5xx, a rate-limit 403, 429 and a network failure are CarrierUnavailable (with Retry-After); a plain 403 needs auth', async () => {
  const run = async (reply: Reply | 'throw') => {
    const t = make([['GET /drive/v3/files/F1', reply === 'throw' ? () => { throw new TypeError('Network request failed'); } : reply]]);
    await t.folder.set('F1');
    return t.carrier.list('b-').catch((e) => e);
  };
  expect(await run({ status: 503, json: fx.error503 })).toBeInstanceOf(CarrierUnavailable);
  expect(await run({ status: 403, json: fx.error403Rate })).toBeInstanceOf(CarrierUnavailable);
  const limited = await run({ status: 429, headers: { 'Retry-After': '12' } });
  expect(limited).toBeInstanceOf(CarrierUnavailable);
  expect(limited.retryAfterMs).toBe(12_000);
  expect((await run({ status: 503 })).retryAfterMs).toBeUndefined();
  expect(await run('throw')).toBeInstanceOf(CarrierUnavailable);
  expect(await run({ status: 403, json: { error: { code: 403, errors: [{ reason: 'forbidden' }] } } })).toBeInstanceOf(CarrierAuthRequired);
  // S16: a 403 that is not about consent is not "sign in again"
  const quota = await run({ status: 403, json: { error: { code: 403, errors: [{ reason: 'storageQuotaExceeded' }] } } });
  expect(quota).toBeInstanceOf(CarrierUnavailable);
  expect(await run({ status: 403, json: { error: { code: 403, errors: [{ reason: 'somethingNew' }] } } })).not.toBeInstanceOf(CarrierAuthRequired);
});

test('no token reaches a log line or the database', async () => {
  const { db } = makeTestDb();
  await createHousehold(db, 'Home', 'Sam', NOW);
  const t = make([['GET /drive/v3/files/F1', { status: 401, json: fx.error401 }]], { db, folder: undefined });
  await t.carrier.pickAndUse().catch(() => undefined);
  await runShareSync(db, t.carrier, NOW);
  const dump = JSON.stringify([log.lines(), await db.select().from(shareHousehold), await db.select().from(settings)]);
  expect(dump).not.toContain(SECRET);
  expect(dump).not.toContain('fresh');
});

test('the carrier asks for drive.file only', () => {
  expect((config.carriers as any[]).find((c) => c.id === 'drive').scopes).toEqual(['https://www.googleapis.com/auth/drive.file']);
});

describe('picker', () => {
  test('the page loads the Picker for folders with the token, key and app id, and escapes them', () => {
    const html = pickerHtml({ token: 'tok</script>', apiKey: 'K', appId: 'A' });
    expect(html).toContain('https://apis.google.com/js/api.js');
    expect(html).toContain('FOLDERS');
    expect(html).toContain('setSelectFolderEnabled(true)');
    expect(html).toContain('ReactNativeWebView.postMessage');
    expect(html).not.toContain('tok</script>');
  });
  test('parsePickerMessage takes a picked folder and a cancel, and ignores anything else', () => {
    expect(parsePickerMessage(JSON.stringify({ action: 'picked', id: 'F9' }))).toEqual({ id: 'F9' });
    expect(parsePickerMessage(JSON.stringify({ action: 'cancel' }))).toBeNull();
    expect(parsePickerMessage('nonsense')).toBeUndefined();
    expect(parsePickerMessage(JSON.stringify({ action: 'picked' }))).toBeUndefined();
  });
});

test('driveCarrier is the carrier the registry builds', () => {
  expect(driveCarrier().id).toBe('drive');
});
