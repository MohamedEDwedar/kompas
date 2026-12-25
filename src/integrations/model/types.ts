import type { z, ZodType } from 'zod';

// The model layer's neutral types (docs/model.md). Nothing here knows a provider's wire format: the adapters in
// providers/ translate these to and from their own API.

/** The tasks the app sends to the owner's model; llm_calls and the `ai.<task>` settings keys use these names. */
export type ModelTask = 'categorise' | 'itemKinds' | 'receiptVision' | 'chat' | 'explain' | 'mailClassify' | 'mailExtract' | 'mailTask' | 'storeInsight' | 'translate';
/** A stored model choice (`ai.default`, `ai.<task>`): the provider preset, its endpoint and the model id. */
export interface TaskConfig { providerId: string; baseUrl: string; model: string }

/** An image goes out inline (`dataUrl`, e.g. `data:image/jpeg;base64,…`) or by address (`uri`). */
export type ModelImagePart = { type: 'image'; mime: string; dataUrl: string } | { type: 'image'; mime: string; uri: string };
export type ModelPart = { type: 'text'; text: string } | ModelImagePart;

/** A tool the model asked for. `arguments` stays as the provider sent it (a JSON string or an object). */
export interface ModelToolCall { id: string; name: string; arguments: Record<string, unknown> | string }

/**
 * One message. An assistant message may carry the tool calls it made; a tool message answers one of them
 * (`toolCallId`) and names the tool (`name`) for providers that want it.
 */
export type ModelMessage =
  | { role: 'system' | 'user'; parts: ModelPart[] }
  | { role: 'assistant'; parts: ModelPart[]; toolCalls?: ModelToolCall[] }
  | { role: 'tool'; parts: ModelPart[]; toolCallId: string; name: string };

/** A tool the model may call; `parameters` is a JSON schema. */
export interface ModelTool { name: string; description: string; parameters: Record<string, unknown> }

/**
 * What the caller wants back: plain text (tool calls allowed); JSON validated by a zod schema; or text checked by a
 * string schema (a length limit, say). The JSON and checked-text forms get one retry that quotes the failure.
 */
export type ModelOutput = 'text' | { json: ZodType } | { text: ZodType<string> };

export interface GenerateRequest<O extends ModelOutput = ModelOutput> {
  task: ModelTask | (string & {});
  /** Logged in llm_calls.prompt_version. */
  promptVersion: string;
  messages: ModelMessage[];
  output: O;
  tools?: ModelTool[];
  /** Defaults to 2048. */
  maxTokens?: number;
}

export interface Usage { input: number; output: number }
interface ResultBase { usage?: Usage; ms: number; retried: boolean; provider: string; model: string }
export type GenerateResult<O extends ModelOutput = ModelOutput> = ResultBase &
  (O extends { json: infer S extends ZodType } ? { data: z.output<S> } : { text: string; toolCalls?: ModelToolCall[] });

export type ModelErrorCode = 'not-configured' | 'auth' | 'network' | 'rate-limit' | 'invalid-output' | 'schema' | 'no-vision';
/**
 * Every failure of a model call, from any provider. `message` is the `code` only (review S14): the detail the
 * provider adds (the start of the model's reply, the error body) echoes mail or receipt text, and callers log
 * String(e) and store it in llm_calls, which is backed up. The detail is therefore not kept at all.
 */
export class ModelError extends Error {
  // No own `name`: String(e) stays "Error: <code>", as llm_calls rows and logs have always read.
  constructor(public code: ModelErrorCode, _detail?: string) {
    super(code);
  }
}

// Small builders, so a caller writes a message in one line.
export const text = (t: string): ModelPart => ({ type: 'text', text: t });
export const system = (t: string): ModelMessage => ({ role: 'system', parts: [text(t)] });
export const user = (t: string): ModelMessage => ({ role: 'user', parts: [text(t)] });
export const assistant = (t: string, toolCalls?: ModelToolCall[]): ModelMessage => (toolCalls ? { role: 'assistant', parts: [text(t)], toolCalls } : { role: 'assistant', parts: [text(t)] });
export const toolResult = (toolCallId: string, name: string, content: string): ModelMessage => ({ role: 'tool', parts: [text(content)], toolCallId, name });
/** The text of a message's text parts, joined. */
export const textOf = (m: ModelMessage): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
