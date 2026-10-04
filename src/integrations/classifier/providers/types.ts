import type { Answer, ClassifyRequest, Question, Questions } from '../types';

// What an adapter implements (docs/classifier.md "Adding a provider"). An adapter is the only code that knows its
// provider's endpoint, wire format, response shape and HTTP errors. It sends one request per call — no retry, no
// logging, no key lookup: the layer (../index.ts) does those the same way for every provider.

export interface ProviderReply {
  /** One neutral answer per question asked, of the question's kind; answers not asked for are left out. */
  answers: Record<string, Answer>;
  /** The model that answered, when the reply names it (logged in llm_calls.model). */
  model?: string;
  usage?: { inputTokens: number; outputTokens: number };
}

export interface ClassifierProvider {
  /** The config value that selects it (config/classifier.json `provider`). */
  id: string;
  /** llm_calls.provider for its calls. */
  logName: string;
  /** The model it asks for; logged when no reply names the answering one. */
  model: string;
  /** Most options one Choice may have. */
  maxOptions: number;
  /** Most tokens for the state plus the longest question of one request. */
  maxStateTokens: number;
  /** What batching fills a request to (a safety margin under the limit; default maxStateTokens). */
  batchTokens?: number;
  /** A conservative token estimate of one question as this provider's wire carries it (batching counts it). */
  questionTokens(q: Question): number;
  /**
   * One attempt. Throws the neutral errors (../types.ts): ClassifierAuthError, ClassifierRateLimited (with the
   * provider's retry hint), ClassifierUnavailable, ClassifierInvalidRequest (ClassifierTooLarge when it names max_tokens_exceeded), ClassifierBadReply.
   */
  classify(key: string, req: ClassifyRequest, fetchImpl?: typeof fetch): Promise<ProviderReply>;
  /** A reply body in the provider's own shape (a live one, or one recorded for the eval harness) → neutral answers. */
  decode(questions: Questions, body: unknown): ProviderReply;
  /** The inverse of decode: neutral answers → the answers of a reply body (recording an eval set from the app's own classifier). */
  encode(answers: Record<string, Answer>): Record<string, unknown>;
}
