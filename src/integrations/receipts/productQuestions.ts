import cfg from '../../../config/typesafe.json';
import type { Question } from '@/integrations/typesafe/client';

// H3 (Jev everywhere, spec §2): the TypeSafe Jev question that says which product a receipt line is, among the
// products already known in the line's grocery subcategory, and every threshold its answers are judged by. Asked
// after the subcategory (classifyQuestions.itemQuestion). Instructions are English (Jev's best language); the lines
// and product names stay Dutch. Question ids are ours (`p0`) and never reach the model; each question points at its
// line by path. Names stay with the model: a line Jev calls `new` (or answers below the check band) goes to the
// owner's model, which names the new product.
//
// State per request: { store, lines, p<n>: { line, price } } — the store, the receipt's printed line names, and per
// line its printed name and price in euros. Nothing else about the owner.

/** Confidence bands (config/typesafe.json): reuse ≥ 0.80; reuse and flag for review ≥ 0.50; below, the model. */
export const BAND_ACT: number = cfg.bands.act;
export const BAND_CHECK: number = cfg.bands.check;

/** Logged in llm_calls.prompt_version; bump when the wording changes. */
export const PRODUCT_JEV_VERSION = 'receiptProduct.jev@v1';

/** The none-option: a product not known yet. A known product literally named so is never offered. */
export const NEW_PRODUCT = 'new';

/** A Choice holds at most 255 options (docs /primitives/choice): the most-bought 254 known products and `new`. */
export const MAX_PRODUCT_OPTIONS = 255;
export const MAX_KNOWN_PRODUCTS = MAX_PRODUCT_OPTIONS - 1;

/** One Choice for the line at `state[path]` over the known products of its subcategory (most-bought first). */
export function productQuestion(path: string, subcategory: string, products: string[]): Question {
  return {
    type: 'choice',
    instructions:
      `\`${path}.line\` is a line on a Dutch supermarket receipt from \`store\`, often abbreviated (HV = halfvolle, BIO = biologisch, ST = stuks), ` +
      `bought for \`${path}.price\` euros; the receipt's lines are at \`lines\`. It is in the grocery subcategory "${subcategory}". ` +
      'Which of these known products is it? The same product in another brand, pack size or organic or store-brand version is the same product; a different kind or variety (whole milk instead of semi-skimmed) is not.',
    criteria: {
      ...Object.fromEntries(products.filter((p) => p !== NEW_PRODUCT).map((p) => [p, null])),
      [NEW_PRODUCT]: 'None of the known products: a product not in the list.',
    },
  };
}
