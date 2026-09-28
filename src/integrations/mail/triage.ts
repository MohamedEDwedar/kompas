import type { Db } from '@/data/db';
import { systemOne, type Answer, type SystemOneRequest } from '@/integrations/typesafe/client';
import { amsterdamDay } from '@/lib/dates';
import { redact } from './redact';
import { ACTION_LEVELS, ACTION_TASK_MIN_LEVEL, BAND_ACT, BAND_CHECK, CHANGE_PROMPT_VERSION, CHANGE_QUESTION, TRIAGE_PROMPT_VERSION, TRIAGE_QUESTIONS } from './triageQuestions';

// Mail triage decisions (spec §4.2–4.3, T5 rulings): one Jev request per mail, then plain code turns the answers
// into act / check / ignore. The questions and thresholds live in triageQuestions.ts.

export { TRIAGE_QUESTIONS };
export type Band = 'act' | 'check' | 'ignore';
export type PaymentClass = 'none' | 'purchase' | 'receipt' | 'bnpl' | 'invoice' | 'refund' | 'shipping';
export type AppointmentKind = 'none' | 'new' | 'changed_or_cancelled' | 'reminder' | 'needs_booking';
export type ActionLevel = (typeof ACTION_LEVELS)[number];

/** act ≥ 0.80, check ≥ 0.50, ignore below (config/typesafe.json). Also applied to a Noul's yes-probability. */
export function bandOf(confidence: number): Band {
  return confidence >= BAND_ACT ? 'act' : confidence >= BAND_CHECK ? 'check' : 'ignore';
}

export interface Triage {
  payment: { cls: PaymentClass; band: Band; confidence: number };
  appointment: { kind: AppointmentKind; band: Band; confidence: number };
  /** `needed` is the needs_action Noul (0–1) and sets the band; `level` is the urgency score rounded. */
  action: { needed: number; band: Band; level: ActionLevel };
  /** The is_bulk Noul (newsletter / marketing): at act (≥ 0.80) the mail makes no task (T6 ruling). */
  bulk: number;
}

export type TriageState = { mail: { from: string; subject: string; received: string; text: string }; today: string };

/** "Name <jan@shop.nl>" → "Name (shop.nl)"; "jan@shop.nl" → "shop.nl": Jev never sees the local part. */
function senderLabel(from: string): string {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
  const address = (m ? m[2] : from).trim().toLowerCase();
  const domain = address.includes('@') ? address.split('@').pop()! : address;
  const name = m ? redact(m[1].trim()) : '';
  return name ? `${name} (${domain})` : domain;
}

/**
 * The structured state Jev reads: sender without the address's local part, redacted subject, the Amsterdam day
 * the mail arrived, the first 600 redacted characters, and today's Amsterdam day (urgency is judged against it).
 */
export function triageState(h: { from: string; subject: string; receivedAt: string }, text: string, now: Date): TriageState {
  return { mail: { from: senderLabel(h.from), subject: redact(h.subject), received: amsterdamDay(new Date(h.receivedAt)), text: redact(text).slice(0, 600) }, today: amsterdamDay(now) };
}

type ChoiceAnswer = Extract<Answer, { type: 'choice' }>;
type ScoreAnswer = Extract<Answer, { type: 'score' }>;
type NoulAnswer = Extract<Answer, { type: 'noul' }>;

/** One Jev call (the client validates every answer against its question); errors propagate to the mail step. */
export async function triageMail(db: Db, key: string, h: { from: string; subject: string; receivedAt: string }, text: string, now: Date, f?: typeof fetch): Promise<Triage> {
  const req: SystemOneRequest = { state: triageState(h, text, now), questions: TRIAGE_QUESTIONS };
  const a = await systemOne(db, key, req, f, { promptVersion: TRIAGE_PROMPT_VERSION });
  const payment = a.payment as ChoiceAnswer;
  const appointment = a.appointment as ChoiceAnswer;
  const needed = (a.needs_action as NoulAnswer).noul;
  const urgency = a.urgency as ScoreAnswer;
  return {
    payment: { cls: payment.choice as PaymentClass, band: bandOf(payment.confidence), confidence: payment.confidence },
    appointment: { kind: appointment.choice as AppointmentKind, band: bandOf(appointment.confidence), confidence: appointment.confidence },
    action: { needed, band: bandOf(needed), level: ACTION_LEVELS[urgency.level] },
    bulk: (a.is_bulk as NoulAnswer).noul,
  };
}

export type ChangeKind = keyof typeof CHANGE_QUESTION.criteria;

/**
 * For a `changed_or_cancelled` mail no model can read (review B4): one more Jev call with CHANGE_QUESTION alone, over
 * the same state. Below the check band the answer is `other`. Errors propagate, like triageMail's.
 */
export async function changeKind(db: Db, key: string, h: { from: string; subject: string; receivedAt: string }, text: string, now: Date, f?: typeof fetch): Promise<ChangeKind> {
  const a = await systemOne(db, key, { state: triageState(h, text, now), questions: { change: CHANGE_QUESTION } }, f, { promptVersion: CHANGE_PROMPT_VERSION });
  const c = a.change as ChoiceAnswer;
  return c.confidence >= BAND_CHECK ? (c.choice as ChangeKind) : 'other';
}

const wanted = (b: Band) => b !== 'ignore';

/**
 * Whether the mail becomes a "Te doen" item (spec §4.3): an appointment (not `none`) at check or act, else an
 * action the mail asks for (needs_action at check or act) that is due this week or today. `needsCheck` when the
 * deciding band is `check` ("Klopt dit?"); `urgency` is the urgency level 0–3 either way; `confidence` is the
 * deciding answer's (tasks.confidence).
 */
export function taskWanted(t: Triage): null | { kind: 'appointment' | 'action'; needsCheck: boolean; urgency: 0 | 1 | 2 | 3; change: boolean; confidence: number } {
  const urgency = ACTION_LEVELS.indexOf(t.action.level) as 0 | 1 | 2 | 3;
  if (t.appointment.kind !== 'none' && wanted(t.appointment.band)) {
    return { kind: 'appointment', needsCheck: t.appointment.band === 'check', urgency, change: t.appointment.kind === 'changed_or_cancelled', confidence: t.appointment.confidence };
  }
  if (wanted(t.action.band) && urgency >= ACTION_TASK_MIN_LEVEL) {
    return { kind: 'action', needsCheck: t.action.band === 'check', urgency, change: false, confidence: t.action.needed };
  }
  return null;
}
