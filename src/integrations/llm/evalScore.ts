import raw from '../../../config/providers.json';
import fixture from '../../../tests/fixtures/llm/categorise/merchants.json';
import { buildCategoriseMessages, CATEGORIES, EXAMPLES, type CategoriseRow } from './prompts/categorise.v1';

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

