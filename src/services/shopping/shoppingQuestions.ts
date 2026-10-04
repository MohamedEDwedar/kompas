import type { ChoiceQuestion, OptionSpec, YesNoQuestion } from '@/integrations/classifier';

// Shopping list (spec 2026-09-27): every classifier question about list words, in one file (the pattern of
// storeQuestions.ts): questions, versions and caps only. The thresholds are config/classifier.json (band('listWord', ...)).
// The state carries what the owner typed and each candidate's name, unit, last store label and last purchase date:
// never an amount, a receipt line or a person's name.

/** llm_calls task (and bands) per question kind. */
export const LIST_WORD_TASK = 'listWord';
export const PRODUCT_EQUIVALENCE_TASK = 'productEquivalence';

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

export const MAX_EQUIVALENCE_PAIRS = 120; // pairs per check; the rest fall back to the rule

/** Is the product found in a shop the same kind of product as the wanted one, in a comparable size? Names and sizes only. */
export function equivalenceQuestion(id: string): YesNoQuestion {
  return {
    kind: 'yesno',
    prompt: `Is \`${id}.found\` the same kind of product as \`${id}.wanted\`, in a comparable size? Names are Dutch or English; sizes are in kg, l or pieces.`,
    yes: { what: 'Yes: the same kind of product in a comparable size. A store brand and an A-brand of the same kind count as the same.', examples: ['"Halfvolle melk" and "AH Halfvolle melk", both 1 l', '"Pindakaas" and "Calvé pindakaas"'] },
    no: { what: 'No: a different kind of product, or a size that is not comparable.', examples: ['1 l and 1.5 l of the same milk', '"Melk" and "Melkchocolade"', '"Pasta" and "Pastasaus"'] },
  };
}
