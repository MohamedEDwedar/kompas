import { Redirect, useGlobalSearchParams, usePathname, type Href } from 'expo-router';
import { matchLegacy, withSearch } from './legacyRoutes';

// What every app/(legacy) stub renders: the old route's new address, with the query string the old link carried.
export function LegacyRedirect() {
  const pathname = usePathname();
  const params = useGlobalSearchParams<Record<string, string | string[]>>();
  const hit = matchLegacy(pathname);
  if (!hit) return null;
  const own = new Set(hit.names);
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (!own.has(k)) for (const x of Array.isArray(v) ? v : [v]) search.append(k, String(x));
  return <Redirect href={withSearch(hit.to, search.toString()) as Href} />;
}
