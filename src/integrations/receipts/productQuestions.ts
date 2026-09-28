import { classifierLimits, type ChoiceQuestion } from '@/integrations/classifier';

// H3 (Jev everywhere, spec §2): the classifier question that says which product a receipt line is, among the
// products already known in the line's grocery subcategory. Asked after the subcategory
// (classifyQuestions.itemQuestion). The prompt is English (the classifier's best language); the lines and product
// names stay Dutch. Question ids are ours (`p0`) and never reach the model; each question points at its line by path.
// Names stay with the model: a line classified `new` (or answered below the ask band) goes to the owner's model,
// which names the new product. Bands (band('receiptProduct', ...), config/classifier.json): reuse at act (>= 0.80);
// reuse and flag for review at ask (>= 0.50); below, the model.
//
// State per request: { store, lines, p<n>: { line, price } } — the store, the receipt's printed line names, and per
// line its printed name and price in euros. Nothing else about the owner.

/** Logged in llm_calls.prompt_version; bump when the wording changes. */
export const PRODUCT_JEV_VERSION = 'receiptProduct.jev@v1';

/** The none-option: a product not known yet. A known product literally named so is never offered. */
export const NEW_PRODUCT = 'new';

/** A Choice holds at most the provider's maxOptions: the most-bought known products and `new`. */
export const MAX_PRODUCT_OPTIONS = classifierLimits().maxOptions;
export const MAX_KNOWN_PRODUCTS = MAX_PRODUCT_OPTIONS - 1;

/** One Choice for the line at `state[path]` over the known products of its subcategory (most-bought first). */
export function productQuestion(path: string, subcategory: string, products: string[]): ChoiceQuestion {
  return {
    kind: 'choice',
    prompt:
      `\`${path}.line\` is a line on a Dutch supermarket receipt from \`store\`, often abbreviated (HV = halfvolle, BIO = biologisch, ST = stuks), ` +
      `bought for \`${path}.price\` euros; the receipt's lines are at \`lines\`. It is in the grocery subcategory "${subcategory}". ` +
      'Which of these known products is it? The same product in another brand, pack size or organic or store-brand version is the same product; a different kind or variety (whole milk instead of semi-skimmed) is not.',
    options: {
      ...Object.fromEntries(products.filter((p) => p !== NEW_PRODUCT).map((p) => [p, null])),
      [NEW_PRODUCT]: 'None of the known products: a product not in the list.',
    },
  };
}
