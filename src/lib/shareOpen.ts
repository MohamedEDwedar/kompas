// The file the system asked Kompas to open (app/+native-intent.tsx parks it, app/share-open.tsx reads it). It never travels
// in a URL, so a deep link such as `kompas://share-open?uri=…` cannot make the app parse a file of its choosing.
let pending: string | null = null;
export const parkShareUri = (uri: string): void => { pending = uri; };
export const pendingShareUri = (): string | null => pending;
export const clearPendingShareUri = (): void => { pending = null; };
