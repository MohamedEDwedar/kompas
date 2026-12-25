import type { Db } from '@/data/db';
import { buildTranslateMessages, TRANSLATE_PROMPT, TranslateRow, TranslateSchema } from '@/integrations/llm/prompts/translate';
import { generate, getTaskConfig, ModelError } from '@/integrations/model';
import { log } from '@/lib/log';
import { settle } from './mask';
import type { Target, TextKind } from './types';

/** `source` and `machine` are masked texts. */
export interface PolishInput { id: number; source: string; machine: string | null; kind: TextKind }
export interface Polished {
  /** Accepted texts by input id. An input that is in neither list had an answer nobody can use. */
  texts: Map<number, string>;
  /** Inputs the answer does not mention: nothing was said about them. */
  missing: number[];
  /** Why there is no answer at all: `unreadable`, the model wrote something that is no JSON; `no-answer`, it could not be asked. */
  failed: 'unreadable' | 'no-answer' | null;
}

const MAX_CHARS = 600;

/**
 * The owner's model that translates now, with the version of its prompt, as one text; null without a model. What one could not
 * answer for is another one's chance (S-25, F7), so it is kept with such a text.
 */
export async function modelInUse(db: Db): Promise<string | null> {
  const c = await getTaskConfig(db, 'translate');
  return c && [TRANSLATE_PROMPT.version, c.providerId, c.model].join('|');
}

/** The model's answer, or null when it is empty, too long, or a placeholder is missing, repeated, changed or made up. */
export function acceptPolished(input: PolishInput, text: string): string | null {
  const t = settle(text, input.source);
  return t && t.length <= MAX_CHARS ? t : null;
}

/** One request to the owner's model; gate.ts keeps it small and limits its time. Nothing without a model. */
export async function polish(db: Db, target: Target, inputs: PolishInput[], opts: { fetchImpl?: typeof fetch } = {}): Promise<Polished> {
  const out: Polished = { texts: new Map(), missing: [], failed: null };
  if (!inputs.length || !(await modelInUse(db))) return out;
  let rows: unknown[];
  try {
    const messages = buildTranslateMessages(target, inputs.map((p) => ({ id: p.id, original: p.source, machine: p.machine, kind: p.kind })));
    const maxTokens = 200 + inputs.reduce((n, p) => n + Math.max(80, p.source.length), 0); // Arabic can take a token per letter or two
    rows = (await generate(db, { task: 'translate', promptVersion: TRANSLATE_PROMPT.version, messages, output: { json: TranslateSchema }, maxTokens }, { fetchImpl: opts.fetchImpl })).data;
  } catch (e) {
    const code = e instanceof ModelError ? e.code : 'error';
    log.warn('translate.polish failed', code); // the code only
    return { ...out, failed: code === 'invalid-output' || code === 'schema' ? 'unreadable' : 'no-answer' };
  }
  const byId = new Map(inputs.map((p) => [p.id, p]));
  const said = new Set<number>();
  for (const raw of rows) {
    const row = TranslateRow.safeParse(raw);
    const input = row.success ? byId.get(row.data.id) : undefined;
    if (!row.success || !input) continue; // a row without a text says nothing either
    said.add(input.id);
    const text = acceptPolished(input, row.data.text);
    if (text && !out.texts.has(input.id)) out.texts.set(input.id, text);
  }
  return { ...out, missing: inputs.map((p) => p.id).filter((id) => !said.has(id)) };
}
