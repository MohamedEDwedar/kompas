import type { PriceSource, Quote } from './types';

// Test helper only: never imported by app code.
export const fakeSource = (s: Partial<PriceSource> & { id: string; stores: string[] }): PriceSource => ({ kind: 'app', search: async () => [], ...s });
export const fakeQuote = (store: string, title: string, over: Partial<Quote> = {}): Quote => ({ store, title, sizeNorm: null, unit: null, priceCents: 100, unitPriceCents: null, kind: 'app', sourceId: `s-${store}`, fetchedAt: '2026-10-04T08:00:00.000Z', ...over });
