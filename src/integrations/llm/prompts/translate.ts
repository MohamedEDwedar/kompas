import { z } from 'zod';
import { system, user, type ModelMessage } from '@/integrations/model/types';

// Incoming texts in the app language: the owner's own model improves a machine translation that was doubted, or translates
// itself when there is none (`machine` null). Bump `version` when the wording changes.
export const TRANSLATE_PROMPT = {
  version: 'translate@v1',
  system: `You translate short texts from Dutch bank lines, receipts, order e-mails and agendas into the TARGET language for a money app.
- Input: ITEMS, each an id, the ORIGINAL text, a MACHINE translation (or null) and a KIND.
- Return one clear, natural, short text in the TARGET language for each item: a product name, a payment description, an appointment title. Not a word-by-word rendering.
- A token like ⟦1⟧ stands for a name, a number or a date that is kept private. Keep every token exactly as given, once each, in a sensible place. Never invent or change a token, a number, an amount or a date.
- Keep brand and product-line names exactly as printed (Coca-Cola, Milka, Lidl, AH, Jumbo, Hak); translate only the generic words.
- If the MACHINE translation is already clear and natural, return it unchanged.
- One answer per input, the same "id" number. Return only JSON matching SCHEMA.`,
} as const;
const SCHEMA = '[{"id":number,"text":string}]';
// The reply array is checked loosely; each row is checked alone, so one bad row never costs the batch.
export const TranslateSchema = z.array(z.unknown());
/** A small model often writes the number of a row as text. */
const RowId = z.union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)]);
export const TranslateRow = z.object({ id: RowId, text: z.string().min(1) });

const LANGUAGE = { en: 'English', nl: 'Dutch', ar: 'Modern Standard Arabic' } as const;
export interface TranslateAsk { id: number; original: string; machine: string | null; kind: string }

// Data minimisation: the masked text, its machine translation and the kind. No shop, and no names of the
// household, also not as names to keep: they are behind the placeholders.
export const buildTranslateMessages = (target: keyof typeof LANGUAGE, items: TranslateAsk[]): ModelMessage[] => [
  system(TRANSLATE_PROMPT.system),
  user(JSON.stringify({ TARGET: LANGUAGE[target], ITEMS: items.map((i) => ({ id: i.id, ORIGINAL: i.original, MACHINE: i.machine, KIND: i.kind })), SCHEMA })),
];
