import cfg from '../../../config/typesafe.json';
import type { Question } from '@/integrations/typesafe/client';

// M9 (Jev everywhere, spec §3): the TypeSafe Jev questions that route a chat question, the read tools each intent
// prefetches, and the thresholds. The state is the owner's question, redacted (mail/redact.ts: addresses, phone
// numbers, IBANs). Code decides the prefetch; the model still answers and may call any tool; a write always asks.

/** An intent at ≥ BAND_ACT prefetches its read tools; a "wants a change" at ≥ BAND_ACT prefetches nothing. */
export const BAND_ACT: number = cfg.bands.act;

export const CHAT_ROUTING_VERSION = 'chatRouting.jev@v1';

export const INTENTS = ['cycle_summary', 'fits_purchase', 'upcoming', 'debts', 'receipts_items', 'goals', 'what_if', 'stores', 'shopping_list', 'app_help', 'out_of_scope'] as const;
export type Intent = (typeof INTENTS)[number];

/** Read tools only (tools/read.ts), with their default arguments; `check_purchase` takes the amount from the question. */
export const INTENT_TOOLS: Partial<Record<Intent, string[]>> = {
  cycle_summary: ['get_cycle_summary'],
  fits_purchase: ['check_purchase'],
  upcoming: ['get_upcoming'],
  debts: ['get_liabilities'],
  receipts_items: ['get_grocery_breakdown'],
  goals: ['get_goals'],
  what_if: ['get_plan_proposal'],
  stores: ['get_ranked'],
};

export const INTENT_QUESTION: Question = {
  type: 'choice',
  instructions: '`question` is what the owner asked the assistant of their personal budgeting app. What do they want to know?',
  criteria: {
    cycle_summary: { what: 'How this pay period is going: spent, left, budgets.', examples: ['Hoe sta ik ervoor?', 'Hoeveel heb ik nog?'] },
    fits_purchase: { what: 'Whether a purchase of a given amount fits.', examples: ['Past een aankoop van € 249?', 'Kan ik een fiets van 600 euro kopen?'] },
    upcoming: { what: 'Payments and income coming up soon.', examples: ['Wat komt er deze week aan?'] },
    debts: { what: 'Pay-later debts, loans and what is owed.', examples: ['Hoeveel moet ik Klarna nog?'] },
    receipts_items: { what: 'Groceries and receipt items: what was bought, how much on snacks or drinks.', examples: ['Hoeveel gaf ik uit aan snacks?'] },
    goals: { what: 'Savings goals and the buffer.', examples: ['Hoe gaat mijn spaardoel?'] },
    what_if: { what: 'What would happen with a change to the plan or budgets.', examples: ['Wat als ik minder uit eten ga?'] },
    stores: { what: 'Which shops or categories take the most money.', examples: ['Waar geef ik het meest uit?'] },
    shopping_list: { what: 'The shopping list.', examples: ['Wat staat er op mijn boodschappenlijst?'] },
    app_help: { what: 'How to use the app itself.', examples: ['Hoe koppel ik mijn bank?'] },
    out_of_scope: 'Anything else.',
  },
};

export const CHANGE_QUESTION: Question = {
  type: 'noul',
  instructions: 'Does `question` ask the assistant to change something (add, log, set, dismiss) rather than only to look something up?',
  criteria: { true: 'Add to the wish list, log cash, acknowledge an alert, change a budget.', false: 'Only a question about the numbers.' },
};
