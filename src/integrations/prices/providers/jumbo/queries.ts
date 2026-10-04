import cfg from '../../../../../config/jumbo.json';

// The search persisted query (SearchProducts, recorded 4 Oct 2026) goes through the same hidden jumbo.com bridge as the receipts.
const client = cfg.priceQueries.clientName;
export const HEADERS = { 'apollographql-client-name': client, 'apollographql-client-version': cfg.clientVersion, 'x-source': client, 'content-type': 'application/json' };

/** Only the query words and the recorded hash go out (never ids, names or amounts). */
export function searchPath(text: string): string {
  const friendlyUrl = `?searchType=keyword&searchTerms=${text.trim().split(/\s+/).map(encodeURIComponent).join('+')}`;
  const variables = {
    input: { searchType: 'KEYWORD', searchTerms: text, friendlyUrl, offSet: 0, currentUrl: `/producten/${friendlyUrl}`, previousUrl: '', bloomreachCookieId: '' },
    shelfTextInput: { searchType: 'KEYWORD', friendlyUrl },
    withFacetChildren: false,
  };
  return `${cfg.graphql}?operationName=SearchProducts&variables=${encodeURIComponent(JSON.stringify(variables))}`
    + `&extensions=${encodeURIComponent(JSON.stringify({ persistedQuery: { version: 1, sha256Hash: cfg.priceQueries.search } }))}`;
}
