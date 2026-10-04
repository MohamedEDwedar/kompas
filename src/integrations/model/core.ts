import { log } from '@/lib/log';
import { apiOf } from './presets';
import { adapterFor } from './providers/registry';
import type { ProviderReply } from './providers/types';
import { assistant, ModelError, user, type GenerateRequest, type GenerateResult, type ModelMessage, type ModelOutput, type ModelPart, type TaskConfig, type Usage } from './types';

// The provider-neutral half of a model call (phone spec §4.2, build spec §27.1): the JSON instruction on the last
// message, JSON parsing (a fenced reply is unwrapped), zod validation, and one retry that quotes the failure. The
// adapter for the provider's `api` sends it. No database and no keystore here, so tools/llm-eval.ts can run it in
// node; index.ts adds the task's config, the key and the llm_calls row.

const JSON_RULE = 'Return only JSON. No prose, no markdown fences.';
const DEFAULT_MAX_TOKENS = 2048;

export type Target = TaskConfig & { apiKey: string | null };
export type Recorder = (ok: boolean, usage?: Usage, error?: string) => Promise<unknown>;

// A reply may still wrap its JSON in a fence despite the instruction; take the fenced body when present.
function readJson(s: string): { ok: true; value: unknown } | { ok: false; body: string } {
  const m = /```(?:json)?\s*([\s\S]*?)```/.exec(s);
  const body = (m ? m[1] : s).trim();
  try {
    return { ok: true, value: JSON.parse(body) };
  } catch {
    return { ok: false, body: body.slice(0, 80) };
  }
}

// The JSON rule rides on the last message: appended to its only text, or as one more text part after images.
function withJsonRule(m: ModelMessage): ModelMessage {
  const only = m.parts.length === 0 ? '' : m.parts.length === 1 && m.parts[0].type === 'text' ? m.parts[0].text : null;
  const parts: ModelPart[] = only !== null ? [{ type: 'text', text: `${only}\n${JSON_RULE}` }] : [...m.parts, { type: 'text', text: JSON_RULE }];
  return { ...m, parts } as ModelMessage;
}

/**
 * The output check: the value to return, or the failure. `note` is what the retry quotes back to the model; its
 * wording predates the neutral error codes and stays as it was, so a retry request is byte-identical to before.
 */
type Checked = { ok: true; value: unknown } | { ok: false; code: 'invalid-output' | 'schema'; detail: string; note: string };
function check(output: Exclude<ModelOutput, 'text'>, reply: string): Checked {
  let value: unknown = reply;
  if ('json' in output) {
    const j = readJson(reply);
    if (!j.ok) return { ok: false, code: 'invalid-output', detail: j.body, note: `invalid-json: ${j.body}` };
    value = j.value;
  }
  const schema = 'json' in output ? output.json : output.text;
  try {
    // Anything the schema throws (a refine, a transform) is a schema failure.
    return { ok: true, value: schema.parse(value) };
  } catch (e) {
    // json_object mode always returns an object, so an array answer arrives wrapped (`{"items":[...]}`): unwrap a lone array.
    if ('json' in output && value && typeof value === 'object' && !Array.isArray(value)) {
      const vs = Object.values(value);
      if (vs.length === 1 && Array.isArray(vs[0])) {
        const u = schema.safeParse(vs[0]);
        if (u.success) return { ok: true, value: u.data };
      }
    }
    const detail = (e as Error).message.slice(0, 200);
    return { ok: false, code: 'schema', detail, note: `schema: ${detail}` };
  }
}

export async function run<O extends ModelOutput>(t: Target, req: GenerateRequest<O>, opts: { fetchImpl?: typeof fetch; record?: Recorder; t0?: number } = {}): Promise<GenerateResult<O>> {
  const adapter = adapterFor(apiOf(t.providerId));
  const f = opts.fetchImpl ?? fetch;
  const t0 = opts.t0 ?? Date.now();
  // Recording never fails the call: a full disk must not turn a good answer into an error.
  const record: Recorder = (...a) => (opts.record ? opts.record(...a).catch(() => undefined) : Promise.resolve());
  const output = req.output as ModelOutput;
  const checked = output === 'text' ? null : output;
  const json = checked !== null && 'json' in checked;
  const done = (r: ProviderReply, value: Partial<{ data: unknown; text: string }>, retried: boolean) =>
    ({ ...value, usage: r.usage, ms: Date.now() - t0, retried, provider: t.providerId, model: t.model }) as unknown as GenerateResult<O>;

  const last = req.messages[req.messages.length - 1];
  let msgs: ModelMessage[] = json && last ? [...req.messages.slice(0, -1), withJsonRule(last)] : req.messages;
  let retried = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    let r: ProviderReply;
    try {
      r = await adapter.generate({ baseUrl: t.baseUrl, apiKey: t.apiKey, model: t.model, messages: msgs, tools: req.tools, json, maxTokens: req.maxTokens ?? DEFAULT_MAX_TOKENS }, f);
    } catch (e) {
      await record(false, undefined, String(e));
      throw e;
    }
    if (!checked) {
      await record(true, r.usage);
      return done(r, { text: r.text, ...(r.toolCalls ? { toolCalls: r.toolCalls } : {}) }, retried);
    }
    const c = check(checked, r.text);
    if (c.ok) {
      await record(true, r.usage);
      return done(r, json ? { data: c.value } : { text: c.value as string }, retried);
    }
    log.warn('llm invalid output', { task: req.task, attempt, code: c.code });
    if (attempt === 1) {
      await record(false, r.usage, c.code);
      throw new ModelError(c.code, c.detail);
    }
    retried = true;
    msgs = [...msgs, assistant(r.text), user(`Your previous output failed: ${c.note}. Return corrected ${json ? 'JSON' : 'text'} only.`)];
  }
  throw new ModelError('schema');
}
