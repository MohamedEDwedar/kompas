// The authorize URL and reading the code out of the app redirect a WebView intercepts (phone spec §9.2, §9.3).
export function buildAuthUrl(base: string, params: Record<string, string>): string {
  return `${base}?${Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`;
}

/** null when `url` is not the redirect; otherwise its code/state/error, when present. */
export function parseRedirect(url: string, redirectPrefix: string): { code?: string; state?: string; error?: string } | null {
  if (!url.startsWith(redirectPrefix)) return null;
  const q = url.includes('?') ? url.slice(url.indexOf('?') + 1).split('#')[0] : '';
  const out: { code?: string; state?: string; error?: string } = {};
  for (const pair of q.split('&')) {
    const [k, v] = pair.split('=');
    if ((k === 'code' || k === 'state' || k === 'error') && v) out[k] = decodeURIComponent(v);
  }
  return out;
}
