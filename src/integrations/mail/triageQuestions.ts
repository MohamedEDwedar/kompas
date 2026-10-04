import type { ChoiceQuestion, Question } from '@/integrations/classifier';
import { nameList, payLaterProviders } from '@/integrations/liabilities/paylater';

// The providers that send mail, named in the bnpl option; the last one in the wording the question has always used.
const mailProviders = nameList(payLaterProviders().filter((p) => p.senderDomains.length)).replace(/(\w)(\w*)$/, (_, a: string, b: string) => a + b.toLowerCase());

// Mail triage (spec §4.2, T5 rulings): every question sent to the classifier, in one file so the wording can be
// reviewed and tuned in one place (docs/classifier.md). The answers are judged by band('mailTriage', …)
// (config/classifier.json): act ≥ 0.80, check (ask) ≥ 0.50, ignore below.
//
// One request per mail, five atomic questions asked in parallel ("speculative fan-out") over the structured
// state { mail: { from, subject, received, text }, today }. Question ids are ours and never reach the model: each question is
// written out in English in `prompt` (the classifier's best language; the mail itself stays as received) and points
// at the state by path in backticks. Combining the answers is code's job (triage.ts), not the model's.

/** The urgency score's levels, low → high; index = the level the answer's `score` rounds to (tasks.urgency 0–3). */
export const ACTION_LEVELS = ['none', 'can_wait', 'this_week', 'today'] as const;
/** An action becomes a task from this level up (spec §4.3: `this_week` or `today`). */
export const ACTION_TASK_MIN_LEVEL = 2;

/** Logged in llm_calls.prompt_version; bump when a question's wording or options change. */
// v2 (T6 ruling): the state carries `mail.received` and `today`, and urgency is judged against them.
export const TRIAGE_PROMPT_VERSION = 'triage@v2';

/** Mail received longer ago than this is never classified (switching on, a first read, a confirmed sender's 90 days). */
export const TRIAGE_BACKLOG_DAYS = 14;

export const TRIAGE_QUESTIONS = {
  payment: {
    kind: 'choice',
    prompt: 'Which kind of money or shopping e-mail is `mail`? Judge by `mail.from`, `mail.subject` and `mail.text`.',
    options: {
      none: 'Not about a purchase, payment, bill, refund or delivery.',
      purchase: {
        what: 'An order confirmation: the recipient bought goods or a service from a shop.',
        notFor: 'a payment confirmation without an order (receipt); a delivery update (shipping); a subscription bill (invoice)',
        examples: ['Je bestelling is bevestigd', 'Order confirmation #1027443188'],
      },
      receipt: {
        what: 'Confirms that a payment was made, without an order.',
        notFor: 'an order confirmation (purchase); a request to pay (invoice)',
        examples: ['Je Tikkie is betaald', 'iDEAL-betaling geslaagd', 'Payment received'],
      },
      bnpl: {
        what: `A buy-now-pay-later plan, instalment or reminder from ${mailProviders}.`,
        notFor: 'advertising from those providers',
        examples: ['Betaal in 3 delen: je betaalplan', 'Je Klarna-betaling vervalt over 3 dagen'],
      },
      invoice: {
        what: 'A bill or statement the recipient has to pay or is charged, often for a subscription, utility or service.',
        notFor: 'an order confirmation from a shop (purchase); a buy-now-pay-later plan (bnpl)',
        examples: ['Je factuur van oktober', 'Uw jaarafrekening', 'Your monthly statement'],
      },
      refund: {
        what: 'Money is returned to the recipient.',
        examples: ['Je geld is teruggestort', 'Refund issued for order 88213'],
      },
      shipping: {
        what: 'A parcel or delivery update for an order.',
        notFor: 'the order confirmation itself (purchase)',
        examples: ['Je pakket is onderweg', 'Your order has shipped'],
      },
    },
  },
  appointment: {
    kind: 'choice',
    prompt: 'Is `mail` about an appointment, meeting, reservation or visit of the recipient at a set time, and if so, which kind?',
    options: {
      none: 'Not about an appointment, meeting, reservation or visit at a set time.',
      new: {
        what: 'Confirms or invites the recipient to an appointment, meeting, reservation or visit at a date and time.',
        notFor: 'moving or cancelling an appointment the recipient already had (changed_or_cancelled); a reminder of one already booked (reminder)',
        examples: ['Bevestiging: uw afspraak op 14 oktober om 10:30', 'Invitation: team meeting Thu 1 Oct 15:00', 'Je reservering bij Restaurant De Haven'],
      },
      changed_or_cancelled: {
        what: 'An appointment the recipient already had is moved to another time or place, or cancelled.',
        examples: ['Uw afspraak is verplaatst naar dinsdag 13 oktober', 'Your reservation has been cancelled'],
      },
      reminder: {
        what: 'Reminds the recipient of an appointment that was already made.',
        notFor: 'the first confirmation of a new appointment (new)',
        examples: ['Herinnering: uw afspraak morgen om 9:00', 'Reminder: your appointment tomorrow'],
      },
      needs_booking: {
        what: 'Asks the recipient to make or schedule an appointment themselves.',
        notFor: 'advertising that merely suggests booking something',
        examples: ['Plan uw APK-keuring in', 'Maak een afspraak voor uw jaarlijkse controle', 'Please book a time for your check-up'],
      },
    },
  },
  needs_action: {
    kind: 'yesno',
    prompt: 'Does `mail` ask the recipient personally to do something themselves, such as pay, reply, sign, send a document, confirm, book or collect something?',
    yes: 'The mail asks the recipient to take a concrete step.',
    no: 'The mail only informs, confirms something already done, or advertises.',
  },
  urgency: {
    kind: 'score',
    prompt: 'By when does the recipient have to act on `mail`, as seen from `today`? `mail.received` is the day the mail arrived and `today` is the current day (both YYYY-MM-DD); relative words in the mail ("tomorrow", "within 5 days") count from `mail.received`.',
    levels: [
      'Nothing is asked of the recipient: information, a confirmation of something already done, or advertising.',
      'Something is asked, but without a deadline or with a deadline more than a week away.',
      'Something has to be done within about a week: a payment due soon, a reply or appointment this week.',
      'Something has to be done today or tomorrow, is overdue, or is a final reminder or warning.',
    ],
  },
  is_bulk: {
    kind: 'yesno',
    prompt: 'Is `mail` a newsletter, advertisement or other bulk mail sent to many people, rather than a message about the recipient\'s own order, account, appointment or request?',
  },
} satisfies Record<string, Question>;

/**
 * Asked alone, in a second request over the same state, only for a mail classified `changed_or_cancelled` when no
 * model can read it (review B4): the mail step then marks the appointment's task cancelled or changed. An answer
 * under the check band counts as `other` (changed).
 */
export const CHANGE_QUESTION = {
  kind: 'choice',
  prompt: '`mail` is about an appointment, meeting, reservation or visit the recipient already had. What happens to it?',
  options: {
    cancelled: {
      what: 'The appointment is cancelled and does not take place.',
      notFor: 'an appointment moved to another day or time (moved)',
      examples: ['Uw afspraak is geannuleerd', 'Your reservation has been cancelled', 'Helaas gaat uw afspraak niet door'],
    },
    moved: {
      what: 'The appointment is moved to another day or time.',
      examples: ['Uw afspraak is verplaatst naar dinsdag 13 oktober', 'Your appointment has been rescheduled'],
    },
    other: 'Something else about the appointment changes, such as the place or the person, or it is not clear what changes.',
  },
} satisfies ChoiceQuestion;

/** Logged in llm_calls.prompt_version for CHANGE_QUESTION; bump when its wording or options change. */
export const CHANGE_PROMPT_VERSION = 'triage-change@v1';
