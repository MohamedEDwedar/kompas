import type { ModelMessage, ModelTool, ModelToolCall, Usage } from '../types';

// The one interface a provider API implements (docs/model.md). An adapter translates the neutral request to its
// wire format, sends it, and maps the reply and its HTTP failures back (ModelError: auth, network, rate-limit,
// no-vision). Retries, JSON parsing and validation, and llm_calls logging are the layer's, never the adapter's.

export interface ProviderRequest {
  baseUrl: string;
  /** null for a keyless custom endpoint. */
  apiKey: string | null;
  model: string;
  messages: ModelMessage[];
  tools?: ModelTool[];
  /** The caller wants JSON; the layer has already put the instruction in the last message. */
  json: boolean;
  maxTokens: number;
}

export interface ProviderReply { text: string; toolCalls?: ModelToolCall[]; usage?: Usage }

export interface ModelProvider {
  /** The `api` value a preset in config/providers.json names to use this adapter. */
  api: string;
  generate(req: ProviderRequest, fetchImpl: typeof fetch): Promise<ProviderReply>;
  /** The model ids the endpoint offers for this key. */
  listModels(baseUrl: string, apiKey: string, fetchImpl: typeof fetch): Promise<string[]>;
}
