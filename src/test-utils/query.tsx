import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Screens whose real-mode hooks use react-query (Settings on real data, closeout B) need a provider in
// tests; AppProviders isn't mounted there. No retries, so a failing query fails the test at once.
// gcTime Infinity schedules no garbage-collection timer (a finished mutation would otherwise keep Jest alive).
export function withQueryClient(ui: ReactNode) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } })}>{ui}</QueryClientProvider>;
}
