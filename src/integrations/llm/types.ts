import type { ZodType } from 'zod';

// The LLM layer's shared types (phone spec §4.2, build spec §27.1).
export type LlmTask = 'categorise' | 'itemKinds' | 'receiptVision' | 'chat' | 'explain' | 'mailClassify' | 'mailExtract' | 'mailTask' | 'storeInsight';
export interface TaskConfig { providerId: string; baseUrl: string; model: string }
export interface ToolCall { id: string; name: string; arguments: string }
export interface WireToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
export interface ChatMessage { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | { type: 'text' | 'image_url'; text?: string; image_url?: { url: string } }[]; tool_call_id?: string; name?: string; tool_calls?: WireToolCall[] }
export interface CompleteOptions<T> { json?: boolean; schema?: ZodType<T>; tools?: unknown[]; maxTokens?: number; promptVersion: string; fetchImpl?: typeof fetch }
export interface CompleteResult<T> { data: T; raw: string; usage?: { input: number; output: number }; ms: number; retried: boolean; toolCalls?: ToolCall[] }
