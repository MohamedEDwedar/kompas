import fixture from '../../../tests/fixtures/llm/categorise/merchants.json';
import type { Db } from '@/data/db';
import { complete } from './openaiCompatible';
import { getTaskConfig } from './settings';
import { CategoriseSchema, PROMPT_VERSION } from './prompts/categorise.v1';
import { scoreCategorise, evalMessages, costPer100, type EvalResult, type CategoriseFixture } from './evalScore';

// Settings → AI's Test (AiTest sheet): the categorise prompt against the 20-merchant fixture, scored against
// its expected categories. Nothing is written but the llm_calls row. The pure scoring lives in evalScore.ts,
// which tools/llm-eval.ts shares (it runs in node, without the app's secure store).
export { scoreCategorise, evalMessages, costPer100, type EvalResult, type CategoriseFixture } from './evalScore';

export async function runEval(db: Db, task: 'categorise', opts: { fetchImpl?: typeof fetch } = {}): Promise<EvalResult> {
  const fx = fixture as CategoriseFixture;
  const cfg = await getTaskConfig(db, task);
  const res = await complete(db, task, evalMessages(fx), { json: true, schema: CategoriseSchema, promptVersion: PROMPT_VERSION, maxTokens: 60 * fx.length + 200, fetchImpl: opts.fetchImpl });
  const { correct, wrong } = scoreCategorise(res.data, fx);
  return { task, total: fx.length, correct, avgMs: res.ms, wrong, costPer100: cfg ? costPer100(cfg.providerId, res.usage, fx.length) : null };
}
