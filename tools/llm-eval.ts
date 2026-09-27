// Accuracy of the LLM prompts for one provider/model, outside the app (build spec §27.6, §27.8).
// Usage: npx tsx tools/llm-eval.ts --task categorise|receipt|items|chat|narration|all --provider deepseek --key $KEY --model deepseek-chat [--base-url URL] [--corrupt]
//   categorise  "18/20 correct · 1.8 s" and the misses (the same prompt and scoring as Settings → AI's Test)
//   receipt     every tests/fixtures/receipts/NN-*/image.jpg against its expected.json: total, item count ±1,
//               ladder status, and "N of M totals match, K auto-linkable" (needs a vision model)
//   items       tests/fixtures/llm/items-eval.json through the item prompt: subcategory + product accuracy
//   chat        tests/fixtures/llm/chat/eval.json through the app's tool loop on the demo database:
//               "tool chosen correctly n/10, amount cited n/10" (Phase 8)
//   narration   "Waar ging het geld heen?" for the last three demo cycles: "validated n/3"; --corrupt feeds an
//               invented amount and expects 0/3 (the check must reject it)
// chat and narration need the app's SQLite migrations, which only load under jest, so they run the opt-in suite
// src/integrations/llm/__tests__/chat.eval.test.ts with the provider in the environment.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import providers from '../config/providers.json';
import fixture from '../tests/fixtures/llm/categorise/merchants.json';
import itemsFixture from '../tests/fixtures/llm/items-eval.json';
import { CategoriseSchema } from '../src/integrations/llm/prompts/categorise.v1';
import { ItemMapSchema } from '../src/integrations/llm/prompts/itemProducts';
import { buildVisionMessages } from '../src/integrations/llm/prompts/receiptVision';
import { ReceiptSchema } from '../src/integrations/receipts/schema';
import { evalMessages, itemEvalMessages, scoreCategorise, scoreItems, scoreReceipt, type CategoriseFixture, type ItemEvalFixture } from '../src/integrations/llm/evalScore';
import type { ChatMessage } from '../src/integrations/llm/types';

const JSON_RULE = 'Return only JSON. No prose, no markdown fences.';
const RECEIPTS = path.join(process.cwd(), 'tests/fixtures/receipts');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

type Call = (messages: ChatMessage[], maxTokens: number) => Promise<unknown>;
function caller(): Call {
  const providerId = arg('provider') ?? 'deepseek';
  const key = arg('key') ?? process.env.LLM_KEY;
  const model = arg('model');
  const baseUrl = arg('base-url') ?? providers.find((p) => p.id === providerId)?.base_url;
  if (!key || !model || !baseUrl) throw new Error('need --key (or LLM_KEY), --model, and --base-url for a custom provider');
  return async (messages, maxTokens) => {
    // The JSON rule goes last, as the app's adapter adds it (a text part for image content).
    const last = messages[messages.length - 1];
    const content = typeof last.content === 'string' ? `${last.content}\n${JSON_RULE}` : [...last.content, { type: 'text' as const, text: JSON_RULE }];
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [...messages.slice(0, -1), { ...last, content }], temperature: 0, top_p: 1, max_tokens: maxTokens, response_format: { type: 'json_object' } }),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const text = ((await res.json()) as { choices: { message: { content: string } }[] }).choices[0].message.content;
    return JSON.parse((/```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] ?? text).trim());
  };
}

async function categorise(call: Call) {
  const t0 = Date.now();
  const rows = CategoriseSchema.parse(await call(evalMessages(fixture as CategoriseFixture), 60 * fixture.length + 200));
  const { correct, wrong } = scoreCategorise(rows, fixture as CategoriseFixture);
  console.log(`categorise: ${correct}/${fixture.length} correct · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  for (const w of wrong) console.log(`  ${w.name}: ${w.got} → expected ${w.expected}`);
}

async function items(call: Call) {
  const fx = itemsFixture as ItemEvalFixture;
  const t0 = Date.now();
  const rows = ItemMapSchema.parse(await call(itemEvalMessages(fx), 80 * fx.length + 200));
  // The answer is keyed by name_norm; put it back in fixture order.
  const [, user] = itemEvalMessages(fx);
  const order = (JSON.parse(String(user.content)) as { items: { name_norm: string }[] }).items.map((i) => i.name_norm);
  const byNorm = new Map(rows.map((r) => [r.name_norm, r]));
  const { correct, wrong } = scoreItems(order.map((n) => byNorm.get(n) ?? { product_canonical: null, subcategory: '—' }), fx);
  console.log(`items: ${correct}/${fx.length} correct · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  for (const w of wrong) console.log(`  ${w.name}: ${w.got} → expected ${w.expected}`);
}

async function receipts(call: Call) {
  const dirs = fs.readdirSync(RECEIPTS).filter((d) => fs.existsSync(path.join(RECEIPTS, d, 'image.jpg'))).sort();
  if (!dirs.length) {
    console.log('receipt: no tests/fixtures/receipts/NN-*/image.jpg yet — photograph the ten receipts first (see the README there).');
    return;
  }
  let totals = 0;
  let linkable = 0;
  for (const d of dirs) {
    const expected = JSON.parse(fs.readFileSync(path.join(RECEIPTS, d, 'expected.json'), 'utf8'));
    const image = fs.readFileSync(path.join(RECEIPTS, d, 'image.jpg')).toString('base64');
    try {
      const parsed = ReceiptSchema.parse(await call(buildVisionMessages([image]), 4096));
      const s = scoreReceipt(parsed, expected, new Date(`${expected.purchased_at ?? '2026-01-01'}T12:00:00`));
      totals += Number(s.totalOk);
      linkable += Number(s.autoLinkable);
      console.log(`  ${d}: total ${s.totalOk ? 'ok' : `${parsed.total_cents} ≠ ${expected.total_cents}`} · items ${s.countOk ? 'ok' : `${parsed.items.length} vs ${expected.item_count}`} · ${s.status}`);
    } catch (e) {
      console.log(`  ${d}: failed — ${String(e).slice(0, 120)}`);
    }
  }
  console.log(`receipt: ${totals} of ${dirs.length} totals match, ${linkable} auto-linkable`);
}

function inJest(which: 'chat' | 'narration') {
  const providerId = arg('provider') ?? 'deepseek';
  const baseUrl = arg('base-url') ?? providers.find((p) => p.id === providerId)?.base_url;
  const key = arg('key') ?? process.env.LLM_KEY;
  const model = arg('model');
  if (!key || !model || !baseUrl) throw new Error('need --key (or LLM_KEY), --model, and --base-url for a custom provider');
  const env = { ...process.env, KOMPAS_LLM_EVAL: '1', LLM_PROVIDER: providerId, LLM_BASE_URL: baseUrl, LLM_KEY: key, LLM_MODEL: model, LLM_CORRUPT: process.argv.includes('--corrupt') ? '1' : '0' };
  const r = spawnSync('npx', ['jest', 'src/integrations/llm/__tests__/chat.eval.test.ts', '-t', which === 'chat' ? 'chat:' : 'narration:', '--runInBand'], { env, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) throw new Error(`${which} eval failed`);
}

async function main() {
  const task = arg('task') ?? 'categorise';
  const tasks: Record<string, (c: Call) => Promise<void>> = { categorise, items, receipt: receipts };
  const jestTasks = ['chat', 'narration'] as const;
  const run = task === 'all' ? [...Object.keys(tasks), ...jestTasks] : [task];
  if (run.some((t) => !tasks[t] && !(jestTasks as readonly string[]).includes(t))) throw new Error(`--task must be categorise, receipt, items, chat, narration or all (got ${task})`);
  const call = caller();
  for (const t of run) {
    if (tasks[t]) await tasks[t](call);
    else inJest(t as (typeof jestTasks)[number]);
  }
}

main().catch((e) => {
  console.error(String(e));
  process.exit(1);
});
