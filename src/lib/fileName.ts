// The file name at the end of a file:// or SAF content:// URI. SAF encodes the document path into one
// segment ("primary%3ADownload%2FKompas%2Fx.enc"), so escapes are decoded first (runs that do not decode are
// kept as they are), then the last "/" or ":" part is the name.
export function fileNameOf(uri: string): string {
  const decoded = uri.replace(/(%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
  return decoded.split(/[/:]/).filter(Boolean).pop() ?? uri;
}
