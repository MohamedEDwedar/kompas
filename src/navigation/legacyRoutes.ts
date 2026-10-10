import table from './legacyTable.json';

// Clarity C3: every route that moved or was removed (the table in docs/superpowers/plans/2026-10-05-clarity-C3-app-structure.md).
// Each row has a stub in app/(legacy)/ (tools/clarity/gen-legacy-stubs.mjs) that redirects, so a notification payload, a stored
// alert route, a deep link or a share link written before the five-area structure still opens the right screen.
export interface LegacyRoute { from: string; to: string }
export const LEGACY: readonly LegacyRoute[] = table;

const enc = (s: string): string => { try { return encodeURIComponent(decodeURIComponent(s)); } catch { return encodeURIComponent(s); } };
const compiled = LEGACY.map((r) => ({
  r,
  names: [...r.from.matchAll(/:([a-z]+)/g)].map((m) => m[1]),
  re: new RegExp('^' + r.from.replace(/:[a-z]+/g, '([^/]+)') + '$'),
}));

export function matchLegacy(pathname: string): { to: string; names: string[] } | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  for (const { r, names, re } of compiled) {
    const m = re.exec(p);
    if (!m) continue;
    let i = 0;
    return { to: r.to.replace(/:[a-z]+/g, () => enc(m[++i])), names };
  }
  return null;
}

/** The target's own query wins; the incoming one is appended for the keys the target does not set. */
export function withSearch(to: string, search: string): string {
  if (!search) return to;
  const [path, own = ''] = to.split('?');
  const q = new URLSearchParams(own);
  for (const [k, v] of new URLSearchParams(search)) if (!q.has(k)) q.append(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

/** An href as an old build wrote it (path and optional query) to its new href; unchanged when it is not an old route. */
export function resolveLegacy(href: string): string {
  const [pathname, search = ''] = href.split('?');
  const hit = matchLegacy(pathname);
  return hit ? withSearch(hit.to, search) : href;
}
