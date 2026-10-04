import { parkShareUri } from '@/lib/shareOpen';

// A `.kompas` file opened with Kompas arrives as a content:// or file:// URL: park it and send the share-open screen to read it.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (!/^(content|file):\/\//i.test(path)) return path;
  parkShareUri(path);
  return '/share-open';
}
