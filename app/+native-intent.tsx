import { parkShareUri } from '@/lib/shareOpen';
import { resolveLegacy } from '@/navigation/legacyRoutes';

// A `.kompas` file opened with Kompas arrives as a content:// or file:// URL: park it and send the share-open screen to read it.
// Any other link is an app path, either bare ('/todo?x=1') or a full 'kompas://todo?x=1': an old route is rewritten to its new
// address here, so a cold old link is exactly a cold new link and no (legacy) stub mounts under the redirect.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (/^(content|file):\/\//i.test(path)) {
    parkShareUri(path);
    return '/share-open';
  }
  const m = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)(.*)$/i.exec(path);
  if (!m) return resolveLegacy(path);
  // kompas://todo has host 'todo'; kompas:///todo and http(s)://host/todo have the path after the host.
  const bare = (/^https?:/i.test(m[1]) ? m[3] : '/' + m[2] + m[3]).replace(/^\/\//, '/');
  const next = resolveLegacy(bare);
  return next === bare ? path : next;
}
