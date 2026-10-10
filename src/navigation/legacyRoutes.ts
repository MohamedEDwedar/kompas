import table from './legacyTable.json';

// Clarity C3: every route that moved or was removed (the table in docs/superpowers/plans/2026-10-05-clarity-C3-app-structure.md).
// A cold link (browser URL in src/navigation/rewriteLegacyUrl.ts, run from index.js; native deep link in app/+native-intent.tsx) is rewritten with resolveLegacy before
// expo-router reads it. Each row also has a stub in app/(legacy)/ (tools/clarity/gen-legacy-stubs.mjs) that redirects, for in-app
// pushes of an old route (a notification payload or a stored alert route written before the five-area structure).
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
  const h = href.indexOf('#');
  const frag = h < 0 ? '' : href.slice(h);
  const [pathname, search = ''] = (h < 0 ? href : href.slice(0, h)).split('?');
  const hit = matchLegacy(pathname);
  return hit ? withSearch(hit.to, search) + frag : href;
}
