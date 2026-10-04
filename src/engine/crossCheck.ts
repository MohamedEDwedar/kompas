import type { Quote } from './priceTypes';

export type CheckState = 'confirmed' | 'differs' | 'single';

// app before file, then the newest fetch
const rank = (a: Quote, b: Quote) => (a.kind === b.kind ? (a.fetchedAt < b.fetchedAt ? 1 : a.fetchedAt > b.fetchedAt ? -1 : 0) : a.kind === 'app' ? -1 : 1);

export function crossCheck(quotes: Quote[]): { chosen: Quote; state: CheckState } | null {
  if (!quotes.length) return null;
  const sorted = [...quotes].sort(rank);
  if (new Set(quotes.map((x) => x.sourceId)).size < 2) return { chosen: sorted[0], state: 'single' };
  // confirmed: two different sources within 1 cent; the best-ranked quote of such a pair is shown
  for (const a of sorted) {
    if (sorted.some((b) => b.sourceId !== a.sourceId && Math.abs(a.priceCents - b.priceCents) <= 1)) return { chosen: a, state: 'confirmed' };
  }
  return { chosen: sorted[0], state: 'differs' };
}
