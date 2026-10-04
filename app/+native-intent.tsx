// A `.kompas` file opened with Kompas arrives as a content:// or file:// URL; hand it to the share-open screen.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return /^(content|file):\/\//i.test(path) ? `/share-open?uri=${encodeURIComponent(path)}` : path;
}
