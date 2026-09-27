// Accuracy of the categorise prompt for one provider/model, outside the app (build spec §27.6).
// Usage: npx tsx tools/llm-eval.ts --task categorise --provider deepseek --key $KEY --model deepseek-chat [--base-url URL]
// Prints "18/20 correct · 1.8 s" and the misses. Shares the prompt and the scoring with Settings → AI's Test.
import providers from '../config/providers.json';
import fixture from '../tests/fixtures/llm/categorise/merchants.json';
import { CategoriseSchema } from '../src/integrations/llm/prompts/categorise.v1';
import { evalMessages, scoreCategorise, type CategoriseFixture } from '../src/integrations/llm/evalScore';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const task = arg('task') ?? 'categorise';
  if (task !== 'categorise') throw new Error(`only --task categorise exists in Phase 1 (got ${task})`);
  const providerId = arg('provider') ?? 'deepseek';
  const key = arg('key') ?? process.env.LLM_KEY;
  const model = arg('model');
  const baseUrl = arg('base-url') ?? providers.find((p) => p.id === providerId)?.base_url;
  if (!key || !model || !baseUrl) throw new Error('need --key (or LLM_KEY), --model, and --base-url for a custom provider');

  const messages = evalMessages(fixture as CategoriseFixture);
  messages[messages.length - 1] = { ...messages[messages.length - 1], content: `${String(messages[messages.length - 1].content)}\nReturn only JSON. No prose, no markdown fences.` };
  const t0 = Date.now();
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages, temperature: 0, top_p: 1, max_tokens: 60 * fixture.length + 200, response_format: { type: 'json_object' } }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const body = (await res.json()) as { choices: { message: { content: string } }[] };
  const text = body.choices[0].message.content;
  const json = JSON.parse((/```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] ?? text).trim());
  const rows = CategoriseSchema.parse(json);
  const { correct, wrong } = scoreCategorise(rows, fixture as CategoriseFixture);
  console.log(`${correct}/${fixture.length} correct · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  for (const w of wrong) console.log(`  ${w.name}: ${w.got} → expected ${w.expected}`);
}

main().catch((e) => {
  console.error(String(e));
  process.exit(1);
});
