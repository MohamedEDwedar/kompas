// The single definition of the neutral price shapes. src/integrations/prices/types.ts re-exports Offer, Quote and
// PriceKind from '@/engine/priceTypes' (integrations may depend on the engine, never the reverse).
/** A shop's app, the public price file, or a line of the owner's own receipts. */
export type PriceKind = 'app' | 'file' | 'receipt';
export interface Offer { kind: 'percent' | 'x_for_y' | 'nth_half' | 'n_plus_m' | 'fixed_price' | 'unknown'; percent?: number; x?: number; yCents?: number; n?: number; m?: number; priceCents?: number; validFrom: string | null; validUntil: string | null; text: string; coupon?: { source: string; activated: boolean } }
export interface Quote { store: string; title: string; sizeNorm: number | null; unit: 'kg' | 'l' | 'pc' | null; priceCents: number; unitPriceCents: number | null; offer?: Offer; kind: PriceKind; sourceId: string; fetchedAt: string; url?: string }
