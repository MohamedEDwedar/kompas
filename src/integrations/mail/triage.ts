import type { Db } from '@/data/db';
import { band, classify } from '@/integrations/classifier';
import { amsterdamDay } from '@/lib/dates';
import { isPublicMail } from './publicMail';
import { redact } from './redact';
import { ACTION_LEVELS, ACTION_TASK_MIN_LEVEL, CHANGE_PROMPT_VERSION, CHANGE_QUESTION, TRIAGE_PROMPT_VERSION, TRIAGE_QUESTIONS } from './triageQuestions';

// Mail triage decisions (spec §4.2–4.3, T5 rulings): one classifier request per mail, then plain code turns the
// answers into act / check / ignore. The questions live in triageQuestions.ts, the thresholds in config/classifier.json.

export { TRIAGE_QUESTIONS };
/** The mail check's name for the classifier's bands: `ask` is shown as "Klopt dit?" (`check`). */
export type Band = 'act' | 'check' | 'ignore';
export const TRIAGE_TASK = 'mailTriage';
export type PaymentClass = 'none' | 'purchase' | 'receipt' | 'bnpl' | 'invoice' | 'refund' | 'shipping';
export type AppointmentKind = 'none' | 'new' | 'changed_or_cancelled' | 'reminder' | 'needs_booking';
export type ActionLevel = (typeof ACTION_LEVELS)[number];

/** act ≥ 0.80, check ≥ 0.50, ignore below (band('mailTriage'), config/classifier.json). Also applied to a yes/no answer's `yes`. */
export function bandOf(confidence: number): Band {
  const b = band(TRIAGE_TASK, confidence);
  return b === 'ask' ? 'check' : b;
}

export interface Triage {
  payment: { cls: PaymentClass; band: Band; confidence: number };
  appointment: { kind: AppointmentKind; band: Band; confidence: number };
  /** `needed` is the needs_action yes/no (0–1) and sets the band; `level` is the urgency score rounded. */
  action: { needed: number; band: Band; level: ActionLevel };
  /** The is_bulk yes/no (newsletter / marketing): at act (≥ 0.80) the mail makes no task (T6 ruling). */
  bulk: number;
}

export type TriageState = { mail: { from: string; subject: string; received: string; text: string }; today: string };

/**
 * "Name <jan@shop.nl>" → "Name (shop.nl)"; "jan@shop.nl" → "shop.nl": the classifier never sees the local part. At a public mail service the sender is a person: only the
 * domain (the privacy review, I-6).
 */
function senderLabel(from: string): string {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
  const address = (m ? m[2] : from).trim().toLowerCase();
  const domain = address.includes('@') ? address.split('@').pop()! : address;
  const name = m && !isPublicMail(domain) ? redact(m[1].trim()) : '';
  return name ? `${name} (${domain})` : domain;
}

/**
 * The structured state the classifier reads: sender without the address's local part, redacted subject, the Amsterdam day
 * the mail arrived, the first 600 redacted characters, and today's Amsterdam day (urgency is judged against it).
 */
export function triageState(h: { from: string; subject: string; receivedAt: string }, text: string, now: Date): TriageState {
  return { mail: { from: senderLabel(h.from), subject: redact(h.subject), received: amsterdamDay(new Date(h.receivedAt)), text: redact(text).slice(0, 600) }, today: amsterdamDay(now) };
}

/** One classifier call (the layer checks every answer against its question); errors propagate to the mail step. */
export async function triageMail(db: Db, key: string, h: { from: string; subject: string; receivedAt: string }, text: string, now: Date, f?: typeof fetch): Promise<Triage> {
  const a = await classify(db, { task: TRIAGE_TASK, promptVersion: TRIAGE_PROMPT_VERSION, state: triageState(h, text, now), questions: TRIAGE_QUESTIONS }, { key, fetch: f });
  return {
    payment: { cls: a.payment.choice, band: bandOf(a.payment.confidence), confidence: a.payment.confidence },
    appointment: { kind: a.appointment.choice, band: bandOf(a.appointment.confidence), confidence: a.appointment.confidence },
    action: { needed: a.needs_action.yes, band: bandOf(a.needs_action.yes), level: ACTION_LEVELS[a.urgency.level] },
    bulk: a.is_bulk.yes,
  };
}

export type ChangeKind = keyof typeof CHANGE_QUESTION.options;

/**
 * For a `changed_or_cancelled` mail no model can read (review B4): one more classifier call with CHANGE_QUESTION alone,
 * over the same state. Below the check band the answer is `other`. Errors propagate, like triageMail's.
 */
export async function changeKind(db: Db, key: string, h: { from: string; subject: string; receivedAt: string }, text: string, now: Date, f?: typeof fetch): Promise<ChangeKind> {
  const a = await classify(db, { task: TRIAGE_TASK, promptVersion: CHANGE_PROMPT_VERSION, state: triageState(h, text, now), questions: { change: CHANGE_QUESTION } }, { key, fetch: f });
  return bandOf(a.change.confidence) !== 'ignore' ? a.change.choice : 'other';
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
