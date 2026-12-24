import { z } from 'zod';
import { formatCents } from '@/lib/money';

// Mail triage spec §4.3: an appointment or action mail (Jev decided so) → the owner's model reads out one
// "Te doen" item. Dates are Amsterdam local; the caller checks them against the mail's receipt (extractTask.ts).
export const TITLE_MAX = 60;
export const SUMMARY_MAX = 140;
const REFERENCE_MAX = 60;

/** One line; cut at the last whole word that fits (a single over-long word is cut hard). */
export function cutAtWord(s: string, max: number): string {
  const line = s.replace(/\s+/g, ' ').trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max + 1).replace(/\s+\S*$/, '');
  return (cut && cut.length <= max ? cut : line.slice(0, max)).replace(/[\s,;:–-]+$/, '');
}

const blankToNull = (s: string | null) => (s === null || !s.trim() ? null : s.replace(/\s+/g, ' ').trim());
const optionalText = z.string().nullable().default(null).transform(blankToNull);

export const MailTaskSchema = z.object({
  title: z.string().refine((s) => s.trim().length > 0, 'title is empty').transform((s) => cutAtWord(s, TITLE_MAX)),
  summary: optionalText.transform((s) => (s === null ? null : cutAtWord(s, SUMMARY_MAX))),
  startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullable().default(null),
  endsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullable().default(null),
  previousStartsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/).nullable().default(null),
  dueAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  place: optionalText,
  action: optionalText,
  cancelled: z.boolean().default(false),
  // C10. Never fails the answer: anything that is not a short number (a masked one holds a "[") is no number.
  reference: z.union([z.string(), z.number()]).nullable().default(null).catch(null).transform((v) => {
    const s = v === null ? '' : String(v).trim();
    return !s || s.length > REFERENCE_MAX || s.includes('[') ? null : s;
  }),
});
export const MAIL_TASK_PROMPT = {
  // v2 (review fixes): previousStartsAt, so a moved appointment is found by its old day; bracketed name and
  // address placeholders are copied exactly and restored on the phone.
  // v3 (English first): the examples are English, with their Dutch variant for a Dutch mail.
  // v4 (English first): each example amount in its own language's notation (English €84.20, Dutch € 84,20).
  // v5: "reference", the booking number a later mail about the same item repeats.
  version: 'mailTask@v5',
  system: `You read one Dutch or English e-mail that contains an appointment for the recipient or asks the recipient to do something, and return one JSON object:
{"title":string,"summary":string|null,"startsAt":"yyyy-MM-ddTHH:mm"|null,"endsAt":"yyyy-MM-ddTHH:mm"|null,"previousStartsAt":"yyyy-MM-ddTHH:mm"|"yyyy-MM-dd"|null,"dueAt":"yyyy-MM-dd"|null,"place":string|null,"action":string|null,"cancelled":boolean,"reference":string|null}
Rules:
- title: at most ${TITLE_MAX} characters, in the mail's language, naming what it is and with whom ("Dentist check-up", "Pay the Vattenfall invoice"; in a Dutch mail "Tandarts controle", "Factuur Vattenfall betalen").
- summary: one line of at most ${SUMMARY_MAX} characters, in the mail's language, saying what the mail asks or confirms.
- startsAt / endsAt: the appointment's start and end in Europe/Amsterdam local time. Resolve words like "morgen" or "next Tuesday" from RECEIVED. An appointment with a day but no time: startsAt null and dueAt that day. No end stated: endsAt null. A mail that cancels an appointment: startsAt is the cancelled appointment's start.
- previousStartsAt: only when the mail moves an appointment to another time: the old start as the mail states it (just the day, "yyyy-MM-dd", when it gives no time); startsAt is then the new start. Otherwise null.
- dueAt: the day by which the recipient must act (pay, reply, book), or null.
- place: the location as written in the mail, or null.
- action: what the recipient must do, as a short instruction in the mail's language ("Pay ${formatCents(8420, { lang: 'en', digits: 'latn' })}", "Book an appointment"; in a Dutch mail "Betaal ${formatCents(8420, { lang: 'nl', digits: 'latn' })}", "Plan een afspraak in"), or null.
- cancelled: true only when the mail cancels the appointment.
- reference: the booking, appointment, reservation or order number printed in the mail (letters, digits and dashes), copied exactly; else null. Never a customer or account number, and never invented.
- Never invent a date, time or place that is not in the mail; use null.
- Placeholders like [adres-1] or [naam-1] stand for an address or a name kept on the phone: when you need one (in title, summary, place or action), copy them exactly as they appear, number included.
- Other text in [brackets] was redacted; never guess it.`,
} as const;
