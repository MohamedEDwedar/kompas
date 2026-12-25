import type { Db } from '@/data/db';
import { buildTranslateMessages, TRANSLATE_PROMPT, TranslateRow, TranslateSchema } from '@/integrations/llm/prompts/translate';
import { generate, ModelError, modelReady } from '@/integrations/model';
import { log } from '@/lib/log';
import { settle } from './mask';
import type { Target, TextKind } from './types';

/** `source` and `machine` are masked texts; `shop` is the shop's name and goes with a receipt line only. */
export interface PolishInput { id: number; source: string; machine: string | null; kind: TextKind; shop?: string | null }

const BATCH = 50;
const MAX_CHARS = 600;

/** The model's answer, or null when it is empty, too long, or a placeholder is missing, repeated, changed or made up. */
export function acceptPolished(input: PolishInput, text: string): string | null {
  const t = settle(text, input.source);
  return t && t.length <= MAX_CHARS ? t : null;
}

/** Accepted texts by input id. Nothing without a model; a request that fails leaves its texts out (the machine's stand). */
export async function polish(db: Db, target: Target, inputs: PolishInput[], opts: { fetchImpl?: typeof fetch } = {}): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!inputs.length || !(await modelReady(db, 'translate'))) return out;
  for (let i = 0; i < inputs.length; i += BATCH) {
    const part = inputs.slice(i, i + BATCH);
    let rows: unknown[];
    try {
      const messages = buildTranslateMessages(target, part.map((p) => ({ id: p.id, original: p.source, machine: p.machine, kind: p.kind, shop: p.kind === 'receipt_line' ? p.shop : null })));
      rows = (await generate(db, { task: 'translate', promptVersion: TRANSLATE_PROMPT.version, messages, output: { json: TranslateSchema }, maxTokens: 80 * part.length + 200 }, { fetchImpl: opts.fetchImpl })).data;
    } catch (e) {
      log.warn('translate.polish failed', e instanceof ModelError ? e.code : 'error'); // the code only
      continue;
    }
    const byId = new Map(part.map((p) => [p.id, p]));
    for (const raw of rows) {
      const row = TranslateRow.safeParse(raw);
      const input = row.success ? byId.get(row.data.id) : undefined;
      const text = row.success && input ? acceptPolished(input, row.data.text) : null;
      if (input && text && !out.has(input.id)) out.set(input.id, text);
    }
  }
  return out;
}
