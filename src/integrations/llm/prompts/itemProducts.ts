import { z } from 'zod';
import type { ChatMessage } from '../types';

// Build spec §27.4, verbatim.
export const ITEM_PRODUCTS_PROMPT = {
  version: 'itemProducts@v1',
  system: `You map Dutch receipt item names to canonical products and subcategories for grocery analysis.
- canonical product names are Dutch, lowercase, singular, brand‑free, size‑free: "banaan", "ei", "halfvolle melk", "paprika chips", "cola", "volkoren brood".
- REUSE an existing product from KNOWN_PRODUCTS when the item is the same thing; only create a new name when none fits.
- Subcategory must be one of SUBCATEGORIES. Chips, chocolate, koek, snoep, ijs → "Snacks & zoet". Frisdrank, sap, koffie, thee → "Frisdrank & koffie". Bier, wijn, sterke drank → "Alcohol". Maaltijdsalade, pizza, kant‑en‑klaar → "Kant‑en‑klaar".
- Use the store and the other items on the same receipt as context (e.g. "BIO HV MELK" at AH is "halfvolle melk").
- Abbreviations: HV = halfvolle, VV = volle, MV = magere, BIO = biologisch, VRS = vers, KG = kilogram, ST = stuks, ZK = zak, FL = fles, PK = pak.
- Extract quantity/unit when present in the name ("1KG", "6ST", "1,5L").
- Discount and deposit lines → subcategory "Statiegeld & korting", product null.
- If unsure, return subcategory "Onbekend" and confidence ≤ 0.6.
Return only JSON matching the schema.`,
} as const;

const SCHEMA = '[{"name_norm":string,"product_canonical":string|null,"subcategory":string,"unit":"kg"|"l"|"pc"|null,"quantity":number|null,"confidence":number}]';

export const ItemMapSchema = z.array(z.object({
  name_norm: z.string(),
  product_canonical: z.string().nullable(),
  subcategory: z.string(),
  unit: z.enum(['kg', 'l', 'pc']).nullable().optional(),
  quantity: z.number().nullable().optional(),
  confidence: z.number(),
}));
export type ItemMapRow = z.infer<typeof ItemMapSchema>[number];

// Data minimisation (§4.2): item names, prices and the store — nothing about the owner. `name_norm` is the
// key the answer comes back under.
export function buildItemMessages(i: { store: string | null; items: { name_norm: string; name: string; price_cents: number }[]; subcategories: string[]; knownProducts: Record<string, string[]> }): ChatMessage[] {
  return [
    { role: 'system', content: ITEM_PRODUCTS_PROMPT.system },
    { role: 'user', content: JSON.stringify({ store: i.store, items: i.items, SUBCATEGORIES: i.subcategories, KNOWN_PRODUCTS: i.knownProducts, SCHEMA }) },
  ];
}
