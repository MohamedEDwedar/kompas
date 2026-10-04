import { CarrierAuthRequired, CarrierFolderGone, CarrierUnavailable } from '../types';

export const GRAPH = 'https://graph.microsoft.com/v1.0';

/** Graph throttling (429): unavailable, with the server's Retry-After so the sync can back off. */
export class Throttled extends CarrierUnavailable {
  constructor(public retryAfterSeconds: number) {
    super(`OneDrive is throttling requests; retry in ${retryAfterSeconds}s`);
  }
}

export interface GraphDeps {
  fetch: typeof fetch;
  /** The access token (SecureStore lives behind it); `refresh` forces a refresh-token exchange. Never logged here. */
  token(refresh?: boolean): Promise<string>;
}

/** One Graph call. 401 refreshes the token once; a second 401 or a 403 needs consent; 404 is "gone" for the caller to decide. */
export async function graph(d: GraphDeps, path: string, init: RequestInit = {}, opts: { notFound?: 'gone' | 'null' } = {}): Promise<Response | null> {
  const url = path.startsWith('http') ? path : GRAPH + path;
  let res: Response | undefined;
  for (const refresh of [false, true]) {
    try {
      res = await d.fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${await d.token(refresh)}` } });
    } catch (e) {
      if (e instanceof CarrierAuthRequired) throw e;
      throw new CarrierUnavailable('OneDrive is unreachable');
    }
    if (res.status !== 401) break;
  }
  const r = res as Response;
  if (r.status === 401 || r.status === 403) throw new CarrierAuthRequired('OneDrive needs sign-in again');
  if (r.status === 404) {
    if (opts.notFound === 'null') return null;
    throw new CarrierFolderGone('The shared OneDrive folder is gone');
  }
  if (r.status === 429) throw new Throttled(Number(r.headers.get('retry-after')) || 30);
  if (!r.ok) throw new CarrierUnavailable(`OneDrive error ${r.status}`);
  return r;
}
