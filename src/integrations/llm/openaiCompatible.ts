import { getApiKey } from './secrets';
import { getTaskConfig } from './settings';
import type { Db } from '@/data/db';
import { llmCalls } from '@/data/schema';
import { log } from '@/lib/log';
import { getClock } from '@/lib/clock';
import type { ChatMessage, CompleteOptions, CompleteResult, LlmTask, ToolCall } from './types';

// One adapter for every OpenAI-compatible provider (phone spec §4.2, build spec §27.1): temperature 0, the
// JSON instruction appended, zod validation, one retry that quotes the validator error, and one llm_calls
// row per request (ok or not) for Diagnostics and the eval script.
export type LlmErrorCode = 'not-configured' | 'auth' | 'network' | 'invalid-json' | 'schema' | 'rate-limit' | 'no-vision';
export class LlmError extends Error {
  constructor(public code: LlmErrorCode, detail?: string) {
    super(`${code}${detail ? `: ${detail}` : ''}`);
  }
}

const JSON_RULE = 'Return only JSON. No prose, no markdown fences.';

// A reply may still wrap its JSON in a fence despite the instruction; take the fenced body when present.
function extractJson(s: string): unknown {
  const m = /```(?:json)?\s*([\s\S]*?)```/.exec(s);
  const body = (m ? m[1] : s).trim();
  try {
    return JSON.parse(body);
  } catch {
    throw new LlmError('invalid-json', body.slice(0, 80));
  }
}

interface Reply { content: string; usage?: { input: number; output: number }; toolCalls?: ToolCall[] }

export async function complete<T = string>(db: Db, task: LlmTask, messages: ChatMessage[], opts: CompleteOptions<T>): Promise<CompleteResult<T>> {
  const cfg = await getTaskConfig(db, task);
  if (!cfg) throw new LlmError('not-configured', task);
  const key = await getApiKey(cfg.providerId);
  // A custom (LAN) endpoint may run without a key; every hosted preset needs one.
  if (!key && cfg.providerId !== 'custom') throw new LlmError('not-configured', 'key');
  const f = opts.fetchImpl ?? fetch;
  const t0 = Date.now();

  const call = async (msgs: ChatMessage[]): Promise<Reply> => {
    const body: Record<string, unknown> = { model: cfg.model, messages: msgs, temperature: 0, top_p: 1, max_tokens: opts.maxTokens ?? 2048 };
    // Accepted by most providers and ignored by the rest; the appended instruction carries the requirement.
    if (opts.json) body.response_format = { type: 'json_object' };
    if (opts.tools) body.tools = opts.tools;
    let res: Response;
    try {
      res = await f(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key ?? ''}` }, body: JSON.stringify(body) });
    } catch (e) {
      throw new LlmError('network', String(e));
    }
    if (res.status === 401 || res.status === 403) throw new LlmError('auth');
    if (res.status === 429) throw new LlmError('rate-limit');
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new LlmError(/image|vision/i.test(t) ? 'no-vision' : 'network', `${res.status} ${t.slice(0, 120)}`);
    }
    // A 200 that is not JSON is a captive portal or a proxy page: the provider was not reached.
    const j = (await res.json().catch((e: unknown) => { throw new LlmError('network', `non-JSON reply: ${String(e).slice(0, 80)}`); })) as { choices?: { message?: { content?: unknown; tool_calls?: { id: string; function?: { name?: string; arguments?: string } }[] } }[]; usage?: { prompt_tokens: number; completion_tokens: number } };
    const msg = j.choices?.[0]?.message;
    // Phase 8 (chat): a reply may call tools instead of answering; their arguments stay a JSON string for the tool's own zod.
    const toolCalls = msg?.tool_calls?.length ? msg.tool_calls.map((c) => ({ id: c.id, name: c.function?.name ?? '', arguments: c.function?.arguments ?? '{}' })) : undefined;
    return { content: String(msg?.content ?? ''), usage: j.usage ? { input: j.usage.prompt_tokens, output: j.usage.completion_tokens } : undefined, toolCalls };
  };

  // Recording never fails the call: a full disk must not turn a good answer into an error.
  const record = (ok: boolean, usage?: { input: number; output: number }, error?: string) =>
    db
      .insert(llmCalls)
      .values({ task, provider: cfg.providerId, model: cfg.model, promptVersion: opts.promptVersion, inputTokens: usage?.input ?? null, outputTokens: usage?.output ?? null, ms: Date.now() - t0, ok: ok ? 1 : 0, error: error ?? null, createdAt: getClock()().toISOString() })
      .catch(() => undefined);

  const last = messages[messages.length - 1];
  // The JSON rule rides on the last message: appended to its text, or as one more text part after images.
  const withRule = (m: ChatMessage): ChatMessage => (Array.isArray(m.content) ? { ...m, content: [...m.content, { type: 'text', text: JSON_RULE }] } : { ...m, content: `${m.content}\n${JSON_RULE}` });
  let msgs: ChatMessage[] = opts.json && last ? [...messages.slice(0, -1), withRule(last)] : messages;
  let retried = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    let r: Reply;
    try {
      r = await call(msgs);
    } catch (e) {
      await record(false, undefined, String(e));
      throw e;
    }
    if (!opts.json) {
      await record(true, r.usage);
      return { data: r.content as unknown as T, raw: r.content, usage: r.usage, ms: Date.now() - t0, retried, toolCalls: r.toolCalls };
    }
    try {
      const parsed = extractJson(r.content);
      const data = opts.schema ? opts.schema.parse(parsed) : (parsed as T);
      await record(true, r.usage);
      return { data, raw: r.content, usage: r.usage, ms: Date.now() - t0, retried };
    } catch (e) {
      const err = e instanceof LlmError ? e : new LlmError('schema', (e as Error).message.slice(0, 200));
      log.warn('llm invalid output', { task, attempt, code: err.code });
      if (attempt === 1) {
        await record(false, r.usage, err.code);
        throw err;
      }
      retried = true;
      msgs = [...msgs, { role: 'assistant', content: r.content }, { role: 'user', content: `Your previous output failed: ${err.message}. Return corrected JSON only.` }];
    }
  }
  throw new LlmError('schema');
}
