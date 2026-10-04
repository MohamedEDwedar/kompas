import cfg from '../../../../../config/jumbo.json';

// The search persisted query goes through the same hidden jumbo.com bridge as the receipts. Unverified until Task 18.
export const HEADERS = { 'apollographql-client-name': cfg.clientName, 'apollographql-client-version': cfg.clientVersion, 'x-source': cfg.clientName, 'content-type': 'application/json' };

/** Only the query words and the recorded hash go out (never ids, names or amounts). */
export const searchPath = (text: string, sha: string) =>
  `${cfg.graphql}?operationName=searchProducts&variables=${encodeURIComponent(JSON.stringify({ query: text, size: 10 }))}`
  + `&extensions=${encodeURIComponent(JSON.stringify({ persistedQuery: { version: 1, sha256Hash: sha } }))}`;

export const SEARCH_SHA: string | null = cfg.priceQueries.search;
