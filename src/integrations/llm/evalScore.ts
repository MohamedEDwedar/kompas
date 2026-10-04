import { CATEGORY_KEY } from '@/lib/categoryKeys';
import raw from '../../../config/providers.json';
import fixture from '../../../tests/fixtures/llm/categorise/merchants.json';
import { buildCategoriseMessages, CATEGORIES, EXAMPLES, type CategoriseRow } from './prompts/categorise.v1';
import type { ModelMessage } from '@/integrations/model/types';
import { buildItemMessages } from './prompts/itemProducts';
import { nameNorm, levenshtein } from '@/normalise/item';
import { SUBCATEGORIES } from '@/data/seed/subcategories';
import { validateReceipt } from '@/match/receiptValidate';
import type { ParsedReceipt } from '@/integrations/receipts/schema';

// Pure scoring for the categorise eval, shared by runEval (the app) and tools/llm-eval.ts (node).
export interface EvalResult { task: 'categorise'; total: number; correct: number; avgMs: number; wrong: { name: string; got: string; expected: string }[]; costPer100: number | null }
export type CategoriseFixture = { merchant_key: string; samples: string[]; typical_amount_cents: number; count: number; expected: { category: string; display_name: string } }[];

export function scoreCategorise(rows: CategoriseRow[], fx: CategoriseFixture): { correct: number; wrong: EvalResult['wrong'] } {
  const got = new Map(rows.map((r) => [r.merchant_key, r.category]));
  const wrong = fx.filter((f) => got.get(f.merchant_key) !== f.expected.category).map((f) => ({ name: f.expected.display_name, got: got.get(f.merchant_key) ?? '—', expected: f.expected.category }));
  return { correct: fx.length - wrong.length, wrong };
}

export function evalMessages(fx: CategoriseFixture = fixture) {
  return buildCategoriseMessages({ categories: CATEGORIES, merchants: fx.map(({ expected: _e, ...m }) => m), examples: EXAMPLES });
}

// € per 100 categorised merchants from the call's token usage and the preset's price per million tokens
// (config/providers.json `price_per_m_tokens`, null until known — then the sheet shows "—").
export function costPer100(providerId: string, usage: { input: number; output: number } | undefined, merchants: number): number | null {
  const price = raw.find((p) => p.id === providerId)?.price_per_m_tokens as { input: number; output: number } | null | undefined;
  if (!price || !usage || !merchants) return null;
  return ((usage.input * price.input + usage.output * price.output) / 1e6) * (100 / merchants);
}


// ---- Phase 4: receipts and items (tools/llm-eval.ts --task receipt|items) ----

export type ItemEvalFixture = { name: string; store: string; price_cents: number; expected: { subcategory: string; product: string | null } }[];
const plainHyphen = (s: string) => s.replace(/[‐-―]/g, '-').trim();

/** The real item prompt over the fixture's names (one store hint per call is the app's; here the first). */
export function itemEvalMessages(fx: ItemEvalFixture): ModelMessage[] {
  return buildItemMessages({
    store: fx[0]?.store ?? null,
    items: fx.map((f) => ({ name_norm: nameNorm(f.name), name: f.name, price_cents: f.price_cents })),
    subcategories: SUBCATEGORIES.filter((s) => s.category === CATEGORY_KEY.groceries).map((s) => s.name),
    knownProducts: {},
  });
}

/** Right = the subcategory matches and the product is the expected one or within two edits (null ↔ null). */
export function scoreItems(rows: { product_canonical: string | null; subcategory: string }[], fx: ItemEvalFixture): { correct: number; wrong: { name: string; got: string; expected: string }[] } {
  const wrong: { name: string; got: string; expected: string }[] = [];
  fx.forEach((f, i) => {
    const r = rows[i];
    const sub = r ? plainHyphen(r.subcategory) === f.expected.subcategory : false;
    const want = f.expected.product;
    const got = r?.product_canonical ?? null;
    const product = want == null ? got == null : got != null && (got === want || levenshtein(nameNorm(got), nameNorm(want)) <= 2);
    if (!sub || !product) wrong.push({ name: f.name, got: `${r?.subcategory ?? '—'} / ${got ?? '—'}`, expected: `${f.expected.subcategory} / ${want ?? '—'}` });
  });
  return { correct: fx.length - wrong.length, wrong };
}

/** One receipt against its expected.json: the total exact, the item count ±1, the ladder's verdict, and
 *  whether the matcher could link it without help (a date and a clean parse). */
export function scoreReceipt(parsed: ParsedReceipt, expected: { total_cents: number; item_count: number }, now: Date): { totalOk: boolean; countOk: boolean; status: 'parsed' | 'needs_review'; autoLinkable: boolean } {
  const v = validateReceipt(parsed, now, 2);
  const status = v.status === 'parsed' ? 'parsed' : 'needs_review';
  const totalOk = parsed.total_cents === expected.total_cents;
  return { totalOk, countOk: Math.abs(parsed.items.length - expected.item_count) <= 1, status, autoLinkable: totalOk && parsed.purchased_at != null && status === 'parsed' };
}
