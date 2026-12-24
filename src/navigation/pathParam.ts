/**
 * A value as one segment of a route. expo-router decodes a path parameter twice (its path parser, then
 * useLocalSearchParams), so a percent sign is encoded once more: "Cola%41" would otherwise reach its page as "ColaA".
 */
export const pathParam = (value: string): string => encodeURIComponent(value.replaceAll('%', '%25'));

/**
 * The address of the screen on show, as a link writes it. usePathname gives it decoded: "/money/product/half/om" opens
 * nothing. `segments` and `params` are the router's own (useSegments, useGlobalSearchParams).
 */
export function encodedPath(pathname: string, segments: readonly string[], params: Record<string, string | string[] | undefined>): string {
  const own = segments.filter((s) => !/^\(.*\)$/.test(s));
  if (!own.some((s) => s.startsWith('['))) return pathname;
  const out: string[] = [];
  for (const s of own) {
    if (!s.startsWith('[')) { out.push(s); continue; }
    const v = params[s.slice(1, -1)];
    if (typeof v !== 'string') return pathname; // a catch-all, or a state the router has not finished
    out.push(pathParam(v));
  }
  return `/${out.join('/')}`;
}
