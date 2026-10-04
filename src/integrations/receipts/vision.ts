import { imageStore } from '@/integrations/images/registry';
import type { Db } from '@/data/db';
import { generate } from '@/integrations/model';
import { RECEIPT_VISION_PROMPT, buildVisionMessages } from '@/integrations/llm/prompts/receiptVision';
import { ReceiptSchema, type ParsedReceipt } from './schema';

// The message builder is pure and lives with the prompt (tools/llm-eval.ts runs it in node).
export { buildVisionMessages };

// One call for one receipt (one or two photos); throws ModelError (not-configured, no-vision, network, schema…).
export async function parseReceiptImages(db: Db, uris: string[], opts: { retryHint?: string; fetchImpl?: typeof fetch } = {}): Promise<ParsedReceipt> {
  const images = await Promise.all(uris.map((u) => imageStore().base64(u)));
  const r = await generate(db, { task: 'receiptVision', promptVersion: RECEIPT_VISION_PROMPT.version, messages: buildVisionMessages(images, opts.retryHint), output: { json: ReceiptSchema }, maxTokens: 4096 }, { fetchImpl: opts.fetchImpl });
  return r.data;
}
