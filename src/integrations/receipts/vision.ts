import { File } from 'expo-file-system';
import type { Db } from '@/data/db';
import { complete } from '@/integrations/llm/openaiCompatible';
import { RECEIPT_VISION_PROMPT, buildVisionMessages } from '@/integrations/llm/prompts/receiptVision';
import { ReceiptSchema, type ParsedReceipt } from './schema';

// The message builder is pure and lives with the prompt (tools/llm-eval.ts runs it in node).
export { buildVisionMessages };

// One call for one receipt (one or two photos); throws LlmError (not-configured, no-vision, network, schema…).
export async function parseReceiptImages(db: Db, uris: string[], opts: { retryHint?: string; fetchImpl?: typeof fetch } = {}): Promise<ParsedReceipt> {
  const images = await Promise.all(uris.map((u) => new File(u).base64()));
  const r = await complete(db, 'receiptVision', buildVisionMessages(images, opts.retryHint), { json: true, schema: ReceiptSchema, promptVersion: RECEIPT_VISION_PROMPT.version, maxTokens: 4096, fetchImpl: opts.fetchImpl });
  return r.data;
}
