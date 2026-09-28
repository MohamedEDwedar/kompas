import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import { alerts } from '../schema';
import { raiseAlert } from './alerts';
import { getSetting, setSetting } from './settings';

// Task 8b: the pay-later question. A pay-later guess in the check band (0.50–0.80, the classifier's yes/no or the model's
// Buy-now-pay-later answer) no longer files the merchant under Openstaand; it asks the owner once, in the Inbox:
// "Is <payee> a pay-later provider?" (alert `paylater_question`, one per merchant key). The answer is kept per key
// (`paylater.answer:<merchantKey>`, 'yes' | 'no') so the key is never asked again and a later AI guess never
// overrides it. answerPayLater (rules.ts) carries out Yes / No; picking Openstaand by hand answers Yes too.

export type PayLaterAnswer = 'yes' | 'no';
const answerKey = (merchantKey: string) => `paylater.answer:${merchantKey}`;
// Jev's provider answer for a pay-later guess (klarna, riverty, …), kept so the liability is named after the provider
// however the owner confirms it (normalise/payLater.ts payLaterLabel).
const providerKey = (merchantKey: string) => `paylater.provider:${merchantKey}`;

export async function rememberPayLaterProvider(db: Db, merchantKey: string, provider: string): Promise<void> {
  await setSetting(db, providerKey(merchantKey), provider);
}
export async function payLaterProvider(db: Db, merchantKey: string): Promise<string | null> {
  return getSetting<string>(db, providerKey(merchantKey));
}
export const payLaterQuestionKey = (merchantKey: string) => `paylater_question:${merchantKey}`;

/** The owner's answer for this merchant key, if any. */
export async function payLaterAnswer(db: Db, merchantKey: string): Promise<PayLaterAnswer | null> {
  const v = await getSetting<string>(db, answerKey(merchantKey));
  return v === 'yes' || v === 'no' ? v : null;
}

/**
 * Asks once per merchant key (raiseAlert dedupes on every key ever stored), and never after an answer. `payee` is
 * the name the bank gave (shown verbatim); `label` names the rule and the liability on a Yes (the provider's name).
 * Inbox only: no schedule, so no notification.
 */
export async function raisePayLaterQuestion(db: Db, q: { merchantKey: string; payee: string; label: string }, now: Date): Promise<boolean> {
  if (await payLaterAnswer(db, q.merchantKey)) return false;
  return raiseAlert(db, { kind: 'paylater_question', dedupeKey: payLaterQuestionKey(q.merchantKey), severity: 'info', payload: { merchantKey: q.merchantKey, payee: q.payee, label: q.label }, scheduleAt: null, route: null }, now);
}

/** Keeps the answer and marks the key's open question read (it moves to "Eerder" without its buttons). */
export async function closePayLaterQuestion(db: Db, merchantKey: string, answer: PayLaterAnswer, now: Date): Promise<void> {
  await setSetting(db, answerKey(merchantKey), answer);
  await db.update(alerts).set({ acknowledgedAt: now.toISOString() }).where(and(eq(alerts.dedupeKey, payLaterQuestionKey(merchantKey)), isNull(alerts.acknowledgedAt)));
}
