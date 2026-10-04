import { CATEGORY_KEY } from '@/lib/categoryKeys';
import type { ChoiceQuestion, OptionSpec, YesNoQuestion } from '@/integrations/classifier';

// Winkels (stores spec §2.5): every classifier question about stores, in one file so the wording can be reviewed and
// tuned in one place (docs/classifier.md; Jev's notes in docs/typesafe.md). Code owns the flow (storeAi.ts); the
// classifier answers narrow questions. Prompts and options are English (the classifier's best language); the state
// carries store names, categories, dates, amounts and item kinds only — never an IBAN, a description, a receipt line
// or a private person's name. Question ids are ours (`match_3`, `type_0`) and never reach the model; each question
// points at its own part of the state by path in backticks. The answers are judged by band(<task>, …)
// (config/classifier.json): act ≥ 0.80; ask the owner (a suggestion) 0.50–0.80; ignore below.

/** llm_calls task (and bands) per store question kind. */
export const STORE_MATCH_TASK = 'storeMatch';
export { PAYEE_TYPE_TASK } from '@/engine/classifierTasks';
export const STORE_NAME_TASK = 'storeName';
export const STORE_LABEL_TASK = 'storeLabel';

/** At most this many name-match pairs per sync (spec §2.5.1); the rest wait for the next sync. */
export const MAX_MATCH_PAIRS = 60;
/** Two names this similar (Jaro-Winkler on the normalised names) are a match candidate. */
export const MATCH_SIMILARITY = 0.85;
/** At most this many payee-type questions per sync (every `iban:` key is asked once, oldest first). */
export const MAX_PAYEE_TYPES_PER_SYNC = 60;
/** At most this many stores per sync are asked which other store they are (each store once; spec §2.5.1). */
export const MAX_FIND_PER_SYNC = 200;
/** A request is split only past this many questions. */
export const MAX_QUESTIONS_PER_REQUEST = 200;
/** How many recent payments a payee-type state shows: enough to see a pattern, not a statement. */
export const PAYEE_PAYMENTS_SHOWN = 6;
/** How many of a store's most frequent item kinds the label question sees. */
export const LABEL_ITEM_KINDS = 5;

/** Logged in llm_calls.prompt_version (and on a rule set from the answer); bump when the wording changes. */
export const STORE_MATCH_VERSION = 'storeMatch@v1';
export const STORE_FIND_VERSION = 'storeFind@v1';
export const PAYEE_TYPE_VERSION = 'payeeType@v1';
export const STORE_NAME_VERSION = 'storeName@v1';
export const STORE_LABEL_VERSION = 'storeLabel@v1';

// ─── Find the same store (Choice over the owner's other stores, one per store not asked before) ───
// The classifier, not a name rule, finds a shop's other spellings: each store once against every other store whose name
// may be sent. State: the store's side (as for a match pair). Options: the other stores' names, and none.
export const FIND_NONE = 'none';
export function findQuestion(id: string, others: string[]): ChoiceQuestion {
  return {
    kind: 'choice',
    prompt: `\`${id}\` is a payee from one person's Dutch bank statement, store-app receipts and order e-mails: its name as written there, where it was seen, its spending category and one recent purchase (date, amount in euros). The options are the other shops and services this person pays. Which option is the same business as \`${id}\`, written differently: an abbreviation ("AH" for Albert Heijn), a branch number or town, a legal form, a web-shop domain, a franchise owner's name next to the brand or the store app's spelling?`,
    options: {
      ...Object.fromEntries(others.map((n, i) => [`s${i}`, n])),
      [FIND_NONE]: { what: 'None: no option is the same business. A similar name, a shared word or the same category is not enough.', examples: ['"Bakkerij Van Dijk" and "Bakkerij Jansen"', '"Jumbo" and "Jumbo Foodmarkt Café"', '"Shell" and "Shell Recharge"'] },
    },
  };
}

// ─── Name matching (yes/no, one per candidate pair) ───
// State per pair: { a: { name, sources, category, sample: { date, amount } }, b: { … } }.

export function matchQuestion(id: string): YesNoQuestion {
  return {
    kind: 'yesno',
    prompt: `\`${id}.a\` and \`${id}.b\` are two payees from one person's Dutch bank statement, store-app receipts and order e-mails: each with its name as written there, where it was seen, its spending category and one recent purchase (date, amount in euros). Is \`${id}.a\` the same shop or service as \`${id}.b\`?`,
    yes: { what: 'The same business, written differently: an abbreviation, a branch number or town, a legal form, a web-shop domain or the store app\'s spelling.', examples: ['"AH TO GO 4412" and "Albert Heijn"', '"BOL.COM B.V." and "bol.com"', '"KRUIDVAT 7412 VEGHEL" and "Kruidvat"'] },
    no: { what: 'Two different businesses, even with a similar name, a shared first word or the same category.', examples: ['"Bakkerij Van Dijk" and "Bakkerij Jansen"', '"Jumbo" and "Jumbo Foodmarkt Café"', '"Shell" and "Shell Recharge"'] },
  };
}

// ─── Payee type (Choice, for ambiguous keys only) ───
// A transfer payee with no card payment, receipt or purchase, or one filed under Overig. State: its name (or
// NAME_WITHHELD), how it was paid, its category and its latest payments (date, amount in euros).

export const PAYEE_TYPES: Record<string, OptionSpec> = {
  shop: { what: 'A shop or web shop where goods are bought.', notFor: 'a service or subscription (service)' },
  service: { what: 'A service, subscription, club, restaurant or other business paid for what it provides.', notFor: 'a utility, insurer, landlord or tax office (bill)' },
  person: { what: 'A private person: money sent to a friend, relative or someone selling second-hand.', notFor: 'a one-person business with a trade name (service)' },
  bill: { what: 'A bill payee: rent or mortgage, energy, water, insurance, taxes, a fine, a loan or a credit card.' },
  own_or_savings: { what: 'The account holder\'s own other account, a savings or investment account, or a pension.' },
};
/** A payee-type answer that takes the key out of Winkels, only at act (a store is never hidden on a guess). */
export const NOT_A_STORE: ReadonlySet<string> = new Set(['person', 'bill', 'own_or_savings']);
/** The payee's name when it is a private person's (an `iban:` key without a legal form): never sent. */
export const NAME_WITHHELD = '(name withheld)';

export function payeeTypeQuestion(id: string): ChoiceQuestion {
  return {
    kind: 'choice',
    prompt: `\`${id}\` is a payee on a Dutch bank statement: \`${id}.name\` (withheld when it may be a private person's), how it was paid (\`${id}.paid_by\`), the spending category it is filed under and its latest payments (date, amount in euros, negative is paid). What kind of payee is it?`,
    options: PAYEE_TYPES,
  };
}

// ─── Best name (Choice over the store's own spellings) ───
// Options are the store's own spellings (store_variants, plus the owner's model's clean name); never a preset. The
// state lists each with where it was seen and how often.

export const NAME_NONE = 'none';
export function nameQuestion(id: string, candidates: string[]): ChoiceQuestion {
  return {
    kind: 'choice',
    prompt: `\`${id}.candidates\` are the ways one shop or service is written on a person's bank statement, store-app receipts, order e-mails and pay-later purchases, with where each was seen and how often. Which of these is the name customers know this shop or service by?`,
    options: {
      ...Object.fromEntries(candidates.map((c, i) => [`c${i}`, c])),
      [NAME_NONE]: 'None of these is a usable name: each is only a code, a branch number or a payment reference.',
    },
  };
}

// ─── Best label (Choice over the category list) ───
// Options are the taxonomy's spending categories that a shop or service can have (variable and fixed, without the
// bills that are never a store), with their Dutch labels. State: the store's spellings and its top item kinds.

/** Categories a store never has: bills and debts (they would take the store out of Winkels) and cash withdrawals. */
export const LABEL_EXCLUDED: ReadonlySet<string> = new Set([CATEGORY_KEY.housing, CATEGORY_KEY.taxes, CATEGORY_KEY.loan, CATEGORY_KEY.outstanding, CATEGORY_KEY.cash]);
export const LABEL_NONE = 'unknown';
export function labelQuestion(id: string, options: { key: string; label: string }[]): ChoiceQuestion {
  return {
    kind: 'choice',
    prompt: `\`${id}.names\` are the ways one shop or service is written on a person's Dutch bank statement, receipts and order e-mails; \`${id}.item_kinds\` (when present) are the kinds of things most bought there. Which spending category does this shop or service belong to? Each option is a Dutch category name.`,
    options: {
      ...Object.fromEntries(options.map((o) => [o.key, o.label])),
      [LABEL_NONE]: 'The names and item kinds do not say what this is.',
    },
  };
}
