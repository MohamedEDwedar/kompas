import type { Db } from '@/data/db';
import { listGoals } from '@/data/repos/goals';
import { planOfThing } from '@/engine/wishlist';
import { engineFor } from '@/integrations/ai/route';
import { redact } from '@/integrations/mail/redact';
import { band, classify, type Answers } from '@/integrations/classifier';
import { mentionsMore, mentionsSharing, mentionsWhen } from '@/engine/affordText';
import { log } from '@/lib/log';
import { amountsIn } from './validateNumbers';
import { CHANGE_QUESTION, CHAT_ROUTING_VERSION, INTENT_QUESTION, INTENT_TOOLS } from './chatQuestions';

// M9 (Jev everywhere, spec §3): which read tools to run before the first model call. Empty without a key, when the
// classifier fails, below the act band, or when the question wants a change (the model plans its own calls then; a
// write always asks the owner).

export const CHAT_ROUTING_TASK = 'chatRouting';

/** "€ 249", "249 euro", "€ 1.249,50", "€12.50" → cents; null when the question names no amount or more than one. */
export function amountCents(question: string): number | null {
  const found = amountsIn(question);
  return found.length === 1 && found[0] > 0 ? found[0] : null;
}

export interface Prefetch { name: string; arguments: string }

const QUESTIONS = { intent: INTENT_QUESTION, wants_change: CHANGE_QUESTION };

export async function routeChat(db: Db, question: string, opts: { classifierFetch?: typeof fetch } = {}): Promise<Prefetch[]> {
  if ((await engineFor(db, CHAT_ROUTING_TASK)) !== 'classifier') return [];
  let a: Answers<typeof QUESTIONS>;
  try {
    a = await classify(db, { task: CHAT_ROUTING_TASK, promptVersion: CHAT_ROUTING_VERSION, state: { question: redact(question) }, questions: QUESTIONS }, { fetch: opts.classifierFetch });
  } catch (e) {
    log.warn('chatRouting: jev failed', String(e).slice(0, 120));
    return [];
  }
  const intent = a.intent;
  if (band(CHAT_ROUTING_TASK, intent.confidence) !== 'act' || band(CHAT_ROUTING_TASK, a.wants_change.yes) === 'act') return [];
  const tools = INTENT_TOOLS[intent.choice] ?? [];
  if (!tools.includes('check_purchase')) return tools.map((name) => ({ name, arguments: '{}' }));
  // Only for today and one whole amount: with another day, somebody to share with or more than one payment, the first answer would be about something else.
  const cents = mentionsWhen(question) || mentionsSharing(question) || mentionsMore(question) ? null : amountCents(question);
  // The question names a thing the owner is saving for: then the tool must know that too, as the sheet does (C-72).
  const label = cents && planOfThing((await listGoals(db)).filter((g) => g.plan), question, cents)?.label;
  return tools.flatMap((name) => (name !== 'check_purchase' ? [{ name, arguments: '{}' }] : cents ? [{ name, arguments: JSON.stringify({ amount_cents: cents, ...(label && { label }) }) }] : []));
}
