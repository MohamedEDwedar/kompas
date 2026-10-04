// Neutral price shapes, copied verbatim from Task 6's src/integrations/prices/types.ts (engine may not import
// src/integrations). The merge reconciles: this file can re-export from there once Task 6 lands.
export type PriceKind = 'app' | 'file';
export interface Offer { kind: 'percent' | 'x_for_y' | 'nth_half' | 'n_plus_m' | 'fixed_price' | 'unknown'; percent?: number; x?: number; yCents?: number; n?: number; m?: number; priceCents?: number; validFrom: string | null; validUntil: string | null; text: string }
export interface Quote { store: string; title: string; sizeNorm: number | null; unit: 'kg' | 'l' | 'pc' | null; priceCents: number; unitPriceCents: number | null; offer?: Offer; kind: PriceKind; sourceId: string; fetchedAt: string; url?: string }
