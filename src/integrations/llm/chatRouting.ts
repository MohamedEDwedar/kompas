import type { Db } from '@/data/db';
import { engineFor } from '@/integrations/ai/route';
import { redact } from '@/integrations/mail/redact';
import { band, classify, type Answers } from '@/integrations/classifier';
import { log } from '@/lib/log';
import { CHANGE_QUESTION, CHAT_ROUTING_VERSION, INTENT_QUESTION, INTENT_TOOLS } from './chatQuestions';

// M9 (Jev everywhere, spec §3): which read tools to run before the first model call. Empty without a key, when the
// classifier fails, below the act band, or when the question wants a change (the model plans its own calls then; a
// write always asks the owner).

export const CHAT_ROUTING_TASK = 'chatRouting';

/** "€ 249", "249 euro", "€ 1.249,50" → cents; null when the question names no amount. */
export function amountCents(question: string): number | null {
  const m = /€\s*(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?|(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?\s*(?:euro|eur)\b/i.exec(question);
  if (!m) return null;
  const whole = (m[1] ?? m[3]).replace(/\./g, '');
  const frac = (m[2] ?? m[4] ?? '').padEnd(2, '0');
  const cents = Number(whole) * 100 + Number(frac || 0);
  return cents > 0 ? cents : null;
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
  return (INTENT_TOOLS[intent.choice] ?? []).flatMap((name) => {
    if (name !== 'check_purchase') return [{ name, arguments: '{}' }];
    const cents = amountCents(question);
    return cents ? [{ name, arguments: JSON.stringify({ amount_cents: cents }) }] : [];
  });
}
