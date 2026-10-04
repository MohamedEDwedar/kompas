import type { ChoiceQuestion, OptionSpec } from '@/integrations/classifier';

// Shopping list (spec 2026-09-27): every classifier question about list words, in one file (the pattern of
// storeQuestions.ts): questions, versions and caps only. The thresholds are config/classifier.json (band('listWord', ...)).
// The state carries what the owner typed and each candidate's name, unit, last store label and last purchase date:
// never an amount, a receipt line or a person's name.

/** llm_calls task (and bands) per question kind. */
export const LIST_WORD_TASK = 'listWord';
export const PRODUCT_EQUIVALENCE_TASK = 'productEquivalence'; // asked in Task 14

/** Logged in llm_calls.prompt_version; bump when the wording changes. */
export const LIST_WORD_VERSION = 'listWord@v1';
export const EQUIVALENCE_VERSION = 'productEquivalence@v1';

export const MAX_CANDIDATES = 8; // candidates sent
export const PICK_SHOWN = 3; // options in the pick sheet
export const RULE_LINK_SIMILARITY = 0.95; // no classifier: one candidate this close is linked

export const LIST_WORD_NONE = 'none';

export interface CandidateFacts { name: string; unit: string | null; lastStore: string | null; lastBought: string | null }

/** Which of the owner's own products is the word they typed? Options c0..cN-1 (facts), and none. */
export function listWordQuestion(id: string, candidates: CandidateFacts[]): ChoiceQuestion {
  const options: Record<string, OptionSpec> = Object.fromEntries(candidates.map((c, i) => [`c${i}`, { facts: { ...c } }]));
  options[LIST_WORD_NONE] = { what: 'None: no option is what was typed. A similar name, a shared word or the same food group is not enough.', examples: ['"melk" and "melkchocolade"', '"kaas" and "kaasschaaf"', '"pasta" and "pastasaus"'] };
  return {
    kind: 'choice',
    prompt: `\`${id}.typed\` is a word one person typed on their shopping list, in Dutch, English or Arabic. The options are products this person has bought before (name, unit, the store it was last bought at and the date). Which option is what they mean by \`${id}.typed\`: the same product or its ordinary Dutch or English name, not a different product that shares a word?`,
    options,
  };
}
