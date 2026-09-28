import { ModelError, type ModelMessage, type ModelPart, type ModelTool, type ModelToolCall } from '../types';
import type { ModelProvider, ProviderReply, ProviderRequest } from './types';

// The adapter for every OpenAI-compatible endpoint (phone spec §4.2, build spec §27.1): DeepSeek, Gemini's OpenAI
// endpoint, OpenAI and a custom (LAN) server. The only code that knows `/chat/completions`, its message and tool
// shapes, `response_format` and `/models`. Requests are byte-identical to the pre-layer adapter
// (providers/__tests__/wire.test.ts): temperature 0, top_p 1, the keys in this order.

type WirePart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
type WireToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
type WireMessage =
  | { role: 'system' | 'user'; content: string | WirePart[] }
  | { role: 'assistant'; content: string | WirePart[]; tool_calls?: WireToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string | WirePart[] };

const wirePart = (p: ModelPart): WirePart => (p.type === 'text' ? { type: 'text', text: p.text } : { type: 'image_url', image_url: { url: 'dataUrl' in p ? p.dataUrl : p.uri } });

// One text part is sent as a plain string, none as '', anything else (text with images) as the parts array.
function content(parts: ModelPart[]): string | WirePart[] {
  if (!parts.length) return '';
  if (parts.length === 1 && parts[0].type === 'text') return parts[0].text;
  return parts.map(wirePart);
}

const wireCall = (c: ModelToolCall): WireToolCall => ({ id: c.id, type: 'function', function: { name: c.name, arguments: typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.arguments) } });

function wireMessage(m: ModelMessage): WireMessage {
  if (m.role === 'tool') return { role: 'tool', tool_call_id: m.toolCallId, content: content(m.parts) }; // the tool name is not sent
  if (m.role === 'assistant' && m.toolCalls?.length) return { role: 'assistant', content: content(m.parts), tool_calls: m.toolCalls.map(wireCall) };
  return { role: m.role, content: content(m.parts) };
}

const wireTool = (t: ModelTool) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } });

type WireReply = { choices?: { message?: { content?: unknown; tool_calls?: { id: string; function?: { name?: string; arguments?: string } }[] } }[]; usage?: { prompt_tokens: number; completion_tokens: number } };

async function generate(req: ProviderRequest, f: typeof fetch): Promise<ProviderReply> {
  const body: Record<string, unknown> = { model: req.model, messages: req.messages.map(wireMessage), temperature: 0, top_p: 1, max_tokens: req.maxTokens };
  // Accepted by most providers and ignored by the rest; the instruction in the last message carries the requirement.
  if (req.json) body.response_format = { type: 'json_object' };
  if (req.tools) body.tools = req.tools.map(wireTool);
  let res: Response;
  try {
    res = await f(`${req.baseUrl.replace(/\/$/, '')}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${req.apiKey ?? ''}` }, body: JSON.stringify(body) });
  } catch (e) {
    throw new ModelError('network', String(e));
  }
  if (res.status === 401 || res.status === 403) throw new ModelError('auth');
  if (res.status === 429) throw new ModelError('rate-limit');
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new ModelError(/image|vision/i.test(t) ? 'no-vision' : 'network', `${res.status} ${t.slice(0, 120)}`);
  }
  // A 200 that is not JSON is a captive portal or a proxy page: the provider was not reached.
  const j = (await res.json().catch((e: unknown) => { throw new ModelError('network', `non-JSON reply: ${String(e).slice(0, 80)}`); })) as WireReply;
  const msg = j.choices?.[0]?.message;
  // A reply may call tools instead of answering; their arguments stay the JSON string sent, for the tool's own zod.
  const toolCalls = msg?.tool_calls?.length ? msg.tool_calls.map((c) => ({ id: c.id, name: c.function?.name ?? '', arguments: c.function?.arguments ?? '{}' })) : undefined;
  return { text: String(msg?.content ?? ''), usage: j.usage ? { input: j.usage.prompt_tokens, output: j.usage.completion_tokens } : undefined, toolCalls };
}

// GET {baseUrl}/models with the bearer key → the model ids. 401/403 is a bad key; anything else unreachable.
async function listModels(baseUrl: string, apiKey: string, f: typeof fetch): Promise<string[]> {
  let res: Response;
  try {
    res = await f(`${baseUrl.replace(/\/$/, '')}/models`, { headers: { authorization: `Bearer ${apiKey}` } });
  } catch (e) {
    throw new ModelError('network', String(e));
  }
  if (res.status === 401 || res.status === 403) throw new ModelError('auth');
  if (!res.ok) throw new ModelError('network', String(res.status));
  const j = (await res.json().catch((e: unknown) => { throw new ModelError('network', `non-JSON reply: ${String(e).slice(0, 80)}`); })) as { data?: { id?: unknown }[] };
  return (j.data ?? []).map((m) => String(m.id ?? '')).filter(Boolean);
}

export const openaiCompatible: ModelProvider = { api: 'openai-compatible', generate, listModels };
