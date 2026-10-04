import { CarrierAuthRequired, CarrierFolderGone, CarrierUnavailable } from '../types';

const GRAPH_ORIGIN = 'https://graph.microsoft.com';
export const GRAPH = `${GRAPH_ORIGIN}/v1.0`;

export interface GraphDeps {
  fetch: typeof fetch;
  /** The access token (SecureStore lives behind it); `refresh` forces a refresh-token exchange. Never logged here. */
  token(refresh?: boolean): Promise<string>;
}

/** One Graph call. 401 refreshes the token once; a second 401 needs consent; a 403 is read by its error code; 404 is "gone" for the caller to decide. */
export async function graph(d: GraphDeps, path: string, init: RequestInit = {}, opts: { notFound?: 'gone' | 'null' } = {}): Promise<Response | null> {
  // an absolute path is an @odata.nextLink: only the graph origin may receive the bearer token
  if (path.startsWith('http') && !path.startsWith(`${GRAPH_ORIGIN}/`)) throw new CarrierUnavailable('OneDrive returned a link to another host');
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
  if (r.status === 401) throw new CarrierAuthRequired('OneDrive needs sign-in again');
  if (r.status === 403) { // by the error code: only a refused sign-in needs the user
    const code = String(((await r.json().catch(() => ({}))) as { error?: { code?: string } }).error?.code ?? '');
    if (/^accessDenied$/i.test(code)) throw new CarrierFolderGone('The shared OneDrive folder is no longer shared with you');
    const secs = Number(r.headers.get('retry-after')) || 30;
    throw new CarrierUnavailable(`OneDrive refused (${/throttl|limit/i.test(code) ? 'throttled' : 'forbidden'}); retry in ${secs}s`, /throttl|limit/i.test(code) ? secs * 1000 : undefined);
  }
  if (r.status === 404) {
    if (opts.notFound === 'null') return null;
    throw new CarrierFolderGone('The shared OneDrive folder is gone');
  }
  if (r.status === 429) {
    const secs = Number(r.headers.get('retry-after')) || 30;
    throw new CarrierUnavailable(`OneDrive is throttling requests; retry in ${secs}s`, secs * 1000);
  }
  if (!r.ok) throw new CarrierUnavailable(`OneDrive error ${r.status}`);
  return r;
}
