import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react-native';

// Screens whose real-mode hooks use react-query (Settings on real data, closeout B) need a provider in
// tests; AppProviders isn't mounted there. No retries, so a failing query fails the test at once.
// gcTime Infinity schedules no garbage-collection timer (a finished mutation would otherwise keep Jest alive).
export const testQueryClient = () => new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
export function withQueryClient(ui: ReactNode, client: QueryClient = testQueryClient()) {
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

/**
 * Resolves when every query of `client` is idle and the screen has rendered what they returned: the replacement for a
 * fixed `setTimeout` sleep after `render`, which a loaded machine outlasts. An answer renders children whose own
 * queries start (suggestion chips, prices), so it goes round until a pass changes no query.
 */
export async function settleQueries(client: QueryClient) {
  const sig = () => client.getQueryCache().getAll().map((q) => `${q.queryHash}${q.state.status}${q.state.fetchStatus}`).join();
  for (let known = ''; known !== sig();) {
    known = sig();
    await waitFor(() => expect(client.getQueryCache().getAll().every((q) => q.state.fetchStatus === 'idle')).toBe(true));
    // react-query hands an answer to React on a 0 ms timer: ours, queued after it, runs after the re-render (order, not a wait)
    await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
  }
}
