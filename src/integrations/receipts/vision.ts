import { File } from 'expo-file-system';
import type { Db } from '@/data/db';
import type { ChatMessage } from '@/integrations/llm/types';
import { complete } from '@/integrations/llm/openaiCompatible';
import { RECEIPT_VISION_PROMPT } from '@/integrations/llm/prompts/receiptVision';
import { ReceiptSchema, type ParsedReceipt } from './schema';

// Data minimisation (§4.2): the model gets the image(s) and the instruction, nothing else.
export function buildVisionMessages(base64Images: string[], retryHint?: string): ChatMessage[] {
  const text = [
    'Transcribe this receipt.',
    base64Images.length > 1 ? 'These are two overlapping photos of one long receipt; merge and dedupe the overlap.' : '',
    retryHint ?? '',
  ].filter(Boolean).join(' ');
  return [
    { role: 'system', content: RECEIPT_VISION_PROMPT.system },
    { role: 'user', content: [{ type: 'text', text }, ...base64Images.map((b) => ({ type: 'image_url' as const, image_url: { url: `data:image/jpeg;base64,${b}` } }))] },
  ];
}

// One call for one receipt (one or two photos); throws LlmError (not-configured, no-vision, network, schema…).
export async function parseReceiptImages(db: Db, uris: string[], opts: { retryHint?: string; fetchImpl?: typeof fetch } = {}): Promise<ParsedReceipt> {
  const images = await Promise.all(uris.map((u) => new File(u).base64()));
  const r = await complete(db, 'receiptVision', buildVisionMessages(images, opts.retryHint), { json: true, schema: ReceiptSchema, promptVersion: RECEIPT_VISION_PROMPT.version, maxTokens: 4096, fetchImpl: opts.fetchImpl });
  return r.data;
}
