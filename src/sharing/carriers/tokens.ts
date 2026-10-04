/** Where a cloud carrier's OAuth token lives in the keystore. A light module: the repo needs the key, not the browser flow. */
export const tokenKey = (id: string): string => `share.token.${id}`;
