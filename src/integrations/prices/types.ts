// Provider-neutral price types (AGENTS.md §6): no store name appears here. Offer, Quote and PriceKind are defined once,
// in the engine (src/engine/priceTypes.ts); integrations may depend on the engine, not the reverse.
import type { PriceKind, Quote } from '@/engine/priceTypes';
export type { Offer, PriceKind, Quote } from '@/engine/priceTypes';
export interface PriceQuery { text: string; product?: { name: string; unit: 'kg' | 'l' | 'pc' | null; sizeNorm: number | null } }
export interface PriceDeps { fetch: typeof fetch; now: Date }
export interface PriceSource { id: string; kind: PriceKind; stores: string[]; search(q: PriceQuery, store: string, deps: PriceDeps): Promise<Quote[]> }
/** Down, blocked, timeout, 5xx: the source is named as failed. */
export class PriceSourceUnavailable extends Error {}
/** A store app source without a session: no quotes, not an error. */
export class PriceNotLoggedIn extends Error {}
/** The source has prices for this store, but they last changed too long ago to count as today's: no quotes, not an error. */
export class PriceTooOld extends Error { constructor(public days: number) { super('too old'); } }
export class PriceRateLimited extends Error { constructor(public retryAfterMs?: number) { super('rate limited'); } }
