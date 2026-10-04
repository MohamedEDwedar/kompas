import { CarrierAuthRequired, CarrierFolderGone, CarrierUnavailable } from '../types';

// Google Drive v3 REST, only what the carrier needs. Every request goes through `call`: a 401 refreshes the token once and retries,
// a second 401 needs the user; 5xx, rate limits and network errors are CarrierUnavailable. A 404 is returned to the caller (what
// it means depends on what was asked). Never logs a token or a file name.
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

export type DriveFile = { id: string; name: string; modifiedTime: string };
export type DriveDeps = { fetch: typeof fetch; token(refresh?: boolean): Promise<string> };

const retryAfter = (v: string | null): number | undefined => {
  if (!v) return undefined;
  const s = Number(v);
  if (Number.isFinite(s)) return Math.max(0, s) * 1000;
  const at = Date.parse(v);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
};

async function failFor(res: Response): Promise<Error> {
  if (res.status === 429 || res.status >= 500) return new CarrierUnavailable(`drive ${res.status}`, retryAfter(res.headers.get('Retry-After')));
  if (res.status === 403) {
    const body = (await res.json().catch(() => ({}))) as { error?: { errors?: { reason?: string }[] } };
    const reasons = (body.error?.errors ?? []).map((e) => e.reason ?? '');
    // by reason: a limit or a full quota waits (changes stay queued), consent problems need the user, anything else is a plain failure
    if (reasons.some((r) => /rateLimit|quota|limit/i.test(r))) return new CarrierUnavailable('drive rate limit', retryAfter(res.headers.get('Retry-After')));
    return reasons.some((r) => /^(forbidden|authError|insufficient|appNotAuthorized)/i.test(r)) ? new CarrierAuthRequired('drive 403') : new Error('drive 403');
  }
  return new Error(`drive ${res.status}`);
}

export function driveApi({ fetch: doFetch, token }: DriveDeps) {
  async function once(url: string, init: RequestInit & { headers?: Record<string, string> }, refresh: boolean): Promise<Response> {
    const bearer = await token(refresh);
    try {
      return await doFetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${bearer}` } });
    } catch {
      throw new CarrierUnavailable('network');
    }
  }
  /** Ok responses and 404 come back; everything else throws. */
  async function call(url: string, init: RequestInit & { headers?: Record<string, string> } = {}): Promise<Response> {
    let res = await once(url, init, false);
    if (res.status === 401) {
      res = await once(url, init, true);
      if (res.status === 401) throw new CarrierAuthRequired('drive 401');
    }
    if (res.ok || res.status === 404) return res;
    throw await failFor(res);
  }
  const json = (body: unknown) => ({ body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

  return {
    async createFolder(name: string): Promise<string> {
      const res = await call(`${API}/files?fields=id`, { method: 'POST', ...json({ name, mimeType: FOLDER_MIME }) });
      if (res.status === 404) throw new CarrierUnavailable('drive 404');
      return ((await res.json()) as { id: string }).id;
    },
    async share(id: string, email: string): Promise<void> {
      const res = await call(`${API}/files/${encodeURIComponent(id)}/permissions?sendNotificationEmail=false`, { method: 'POST', ...json({ type: 'user', role: 'writer', emailAddress: email }) });
      if (res.status === 404) throw new CarrierFolderGone('drive folder');
    },
    /** A deleted or trashed folder throws CarrierFolderGone. */
    async checkFolder(id: string): Promise<void> {
      const res = await call(`${API}/files/${encodeURIComponent(id)}?fields=trashed`);
      if (res.status === 404 || ((await res.json()) as { trashed?: boolean }).trashed) throw new CarrierFolderGone('drive folder');
    },
    /** The folder's live children whose name starts with `prefix`, modified after `since`. */
    async children(folder: string, prefix: string, since?: string): Promise<DriveFile[]> {
      const out: DriveFile[] = [];
      let page: string | undefined;
      const query = [`${q(folder)} in parents`, 'trashed = false', ...(prefix ? [`name contains ${q(prefix)}`] : []), ...(since ? [`modifiedTime > ${q(since)}`] : [])].join(' and ');
      do {
        const params = new URLSearchParams({ q: query, fields: 'nextPageToken,files(id,name,modifiedTime)', pageSize: '1000', ...(page ? { pageToken: page } : {}) });
        const res = await call(`${API}/files?${params}`);
        if (res.status === 404) throw new CarrierFolderGone('drive folder');
        const body = (await res.json()) as { files?: DriveFile[]; nextPageToken?: string };
        out.push(...(body.files ?? []));
        page = body.nextPageToken;
      } while (page);
      return out.filter((f) => f.name.startsWith(prefix) && (!since || f.modifiedTime > since));
    },
    async idOf(folder: string, name: string): Promise<string | null> {
      const params = new URLSearchParams({ q: `${q(folder)} in parents and trashed = false and name = ${q(name)}`, fields: 'files(id)', pageSize: '1' });
      const res = await call(`${API}/files?${params}`);
      if (res.status === 404) throw new CarrierFolderGone('drive folder');
      return ((await res.json()) as { files?: { id: string }[] }).files?.[0]?.id ?? null;
    },
    /** Creates the file in the folder (multipart), or replaces the content of `existing`. */
    async upload(folder: string, name: string, bytes: Uint8Array, existing: string | null): Promise<void> {
      // `bytes` may be a view into a bigger buffer: copy exactly its range, and send an exact ArrayBuffer (never the view).
      const data = bytes.slice();
      const res = existing
        ? await call(`${UPLOAD}/files/${encodeURIComponent(existing)}?uploadType=media`, { method: 'PATCH', body: data.buffer as ArrayBuffer, headers: { 'Content-Type': 'application/octet-stream' } })
        : await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, multipart({ name, parents: [folder] }, data));
      if (res.status === 404) throw new CarrierFolderGone('drive folder');
    },
    async download(id: string): Promise<Uint8Array> {
      const res = await call(`${API}/files/${encodeURIComponent(id)}?alt=media`);
      if (res.status === 404) throw new Error('drive file missing');
      return new Uint8Array(await res.arrayBuffer());
    },
    async remove(id: string): Promise<void> {
      await call(`${API}/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
  };
}

/** multipart/related: the JSON metadata part, then the bytes; an exact ArrayBuffer body. */
function multipart(meta: object, data: Uint8Array): RequestInit & { headers: Record<string, string> } {
  const boundary = `kompas${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const enc = new TextEncoder();
  const head = enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`);
  const tail = enc.encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + data.length + tail.length);
  body.set(head, 0);
  body.set(data, head.length);
  body.set(tail, head.length + data.length);
  return { method: 'POST', body: body.buffer as ArrayBuffer, headers: { 'Content-Type': `multipart/related; boundary=${boundary}` } };
}
