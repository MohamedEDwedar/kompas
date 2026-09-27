import { gte } from 'drizzle-orm';
import type { Db } from '../db';
import { llmCalls } from '../schema';

// Every LLM call since `sinceIso` (Diagnose's "AI-aanroepen deze maand"): when, and the tokens it used.
export async function llmCallsSince(db: Db, sinceIso: string): Promise<{ createdAt: string; tokens: number; task: string }[]> {
  const rows = await db.select({ createdAt: llmCalls.createdAt, inputTokens: llmCalls.inputTokens, outputTokens: llmCalls.outputTokens, task: llmCalls.task }).from(llmCalls).where(gte(llmCalls.createdAt, sinceIso));
  return rows.map((r) => ({ createdAt: r.createdAt, tokens: (r.inputTokens ?? 0) + (r.outputTokens ?? 0), task: r.task }));
}
