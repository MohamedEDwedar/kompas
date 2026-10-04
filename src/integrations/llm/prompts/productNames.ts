import { z } from 'zod';
import { system, user, type ModelMessage } from '@/integrations/model/types';

// Shops repair Part 5: a grocery product's name in English and Arabic, for the receipt screens in those languages.
export const PRODUCT_NAMES_PROMPT = {
  version: 'productNames@v2',
  system: `You translate Dutch grocery product names into English and Arabic for a shopping app.
- Input: PRODUCTS, each an id, a Dutch canonical product name and one line as the receipt printed it.
- name_en: short natural English, sentence case ("Fresh figs", "Semi-skimmed milk", "Children's dress").
- name_ar: short natural Modern Standard Arabic.
- Keep brand and product-line names exactly as printed (Coca-Cola, Milka, Lidl, AH, Jumbo, Hak); translate only the generic words.
- One answer per input, the same "id" number. Return only JSON matching SCHEMA.`,
} as const;
const SCHEMA = '[{"id":number,"name_en":string,"name_ar":string}]';
// The reply array is checked loosely; each row is checked alone, so one bad row never costs the batch.
export const ProductNamesSchema = z.array(z.unknown());
export const ProductNameRow = z.object({ id: z.number(), name_en: z.string().min(1), name_ar: z.string().min(1) });
// Data minimisation (§4.2): product names and one printed line each — nothing about the owner.
export const buildProductNameMessages = (items: { id: number; canonical: string; printed: string }[]): ModelMessage[] => [
  system(PRODUCT_NAMES_PROMPT.system), user(JSON.stringify({ PRODUCTS: items, SCHEMA })),
];
