// Provider-neutral price types (AGENTS.md §6): no store name appears here.
export type PriceKind = 'app' | 'file';
export interface Offer { kind: 'percent' | 'x_for_y' | 'nth_half' | 'n_plus_m' | 'fixed_price' | 'unknown'; percent?: number; x?: number; yCents?: number; n?: number; m?: number; priceCents?: number; validFrom: string | null; validUntil: string | null; text: string }
export interface Quote { store: string; title: string; sizeNorm: number | null; unit: 'kg' | 'l' | 'pc' | null; priceCents: number; unitPriceCents: number | null; offer?: Offer; kind: PriceKind; sourceId: string; fetchedAt: string; url?: string }
export interface PriceQuery { text: string; product?: { name: string; unit: 'kg' | 'l' | 'pc' | null; sizeNorm: number | null } }
export interface PriceDeps { fetch: typeof fetch; now: Date }
export interface PriceSource { id: string; kind: PriceKind; stores: string[]; search(q: PriceQuery, store: string, deps: PriceDeps): Promise<Quote[]> }
/** Down, blocked, timeout, 5xx: the source is named as failed. */
export class PriceSourceUnavailable extends Error {}
/** A store app source without a session: no quotes, not an error. */
export class PriceNotLoggedIn extends Error {}
export class PriceRateLimited extends Error { constructor(public retryAfterMs?: number) { super('rate limited'); } }
