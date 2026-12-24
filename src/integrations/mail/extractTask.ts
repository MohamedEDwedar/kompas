import type { Db } from '@/data/db';
import { generate, ModelError, system, user as userMessage } from '@/integrations/model';
import { cutAtWord, MAIL_TASK_PROMPT, MailTaskSchema, SUMMARY_MAX, TITLE_MAX } from '@/integrations/llm/prompts/mailTask';
import { addDays } from '@/lib/dateMath';
import { log } from '@/lib/log';
import { redactReversible } from './redact';

// Mail triage spec §4.3: one call to the owner's model reads the "Te doen" item out of an appointment or action
// mail. Nothing of the mail is stored; only these fields (and the one-line summary) end up in `tasks`.

export interface ExtractedTask {
  title: string;
  summary: string | null; // one line, ≤ 140 characters, the mail's language
  startsAt: string | null; // 'YYYY-MM-DDTHH:mm', Amsterdam local
  endsAt: string | null;
  /** A moved appointment's old start ('YYYY-MM-DDTHH:mm' or just 'YYYY-MM-DD'), to find the task it moves. */
  previousStartsAt: string | null;
  dueAt: string | null; // 'YYYY-MM-DD'
  place: string | null;
  action: string | null;
  cancelled: boolean;
  reference: string | null; // the booking or order number the mail prints, ≤ 60 characters; never a masked one
}

// An appointment mail needs its first screens, not the footer; bounds the cost of one call.
const MAX_TEXT = 4000;
// A date the model resolved outside [receipt − 1 day, receipt + 400 days] is a misread, not an appointment.
const DAYS_BEFORE = 1;
const DAYS_AFTER = 400;

/** The sender's domain only (§25.6): the model needs the organisation, not the address. */
const senderDomain = (from: string) => (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase().split('@').pop() ?? '';

const AMS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'long', hourCycle: 'h23' });
/** The receipt instant as Amsterdam local "YYYY-MM-DD HH:mm (Weekday)", so the model can resolve "morgen". */
function amsterdamLocal(iso: string): { day: string; label: string } {
  const p = Object.fromEntries(AMS.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`;
  return { day, label: `${day} ${p.hour}:${p.minute} (${p.weekday})` };
}

/** 'YYYY-MM-DD' (optionally 'THH:mm') that is a real calendar day and clock time. */
function isRealDate(s: string): boolean {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return false;
  if (s.length === 10) return true;
  const [hh, mm] = s.slice(11).split(':').map(Number);
  return hh < 24 && mm < 60;
}

/** null when no model is configured, the reply stays invalid after the adapter's one retry, or the call fails. */
export async function extractTask(db: Db, h: { from: string; subject: string; receivedAt: string }, text: string, opts: { fetchImpl?: typeof fetch } = {}): Promise<ExtractedTask | null> {
  const received = amsterdamLocal(h.receivedAt);
  // Subject and text are masked together, so a name or address in both gets one placeholder; `restore` puts the
  // placeholders back into what the model returns (the wire never carries them, the saved task does).
  const masked = redactReversible(`${h.subject.replace(/\s+/g, ' ')}\n${text}`);
  const cut = masked.text.indexOf('\n');
  const user = [`FROM: ${senderDomain(h.from)}`, `SUBJECT: ${masked.text.slice(0, cut)}`, `RECEIVED: ${received.label}`, '', masked.text.slice(cut + 1).slice(0, MAX_TEXT)].join('\n');
  let t: ExtractedTask;
  try {
    const r = await generate(db, {
      task: 'mailTask', promptVersion: MAIL_TASK_PROMPT.version, messages: [system(MAIL_TASK_PROMPT.system), userMessage(user)], output: { json: MailTaskSchema }, maxTokens: 400,
    }, { fetchImpl: opts.fetchImpl });
    const back = (v: string | null) => (v === null ? null : masked.restore(v) || null);
    t = { ...r.data, title: cutAtWord(masked.restore(r.data.title), TITLE_MAX), summary: r.data.summary === null ? null : cutAtWord(masked.restore(r.data.summary), SUMMARY_MAX), place: back(r.data.place), action: back(r.data.action) };
  } catch (e) {
    if (e instanceof ModelError && e.code === 'not-configured') return null;
    log.warn('mail task extraction failed', { code: e instanceof ModelError ? e.code : 'error', error: String(e).slice(0, 120) });
    return null;
  }

  const lo = addDays(received.day, -DAYS_BEFORE);
  const hi = addDays(received.day, DAYS_AFTER);
  const inWindow = (s: string | null) => (s !== null && isRealDate(s) && s.slice(0, 10) >= lo && s.slice(0, 10) <= hi ? s : null);
  const startsAt = inWindow(t.startsAt);
  const endsAt = startsAt === null ? null : inWindow(t.endsAt);
  const previousStartsAt = t.previousStartsAt !== null && isRealDate(t.previousStartsAt) ? t.previousStartsAt : null;
  return { ...t, startsAt, endsAt: endsAt !== null && endsAt > startsAt! ? endsAt : null, previousStartsAt, dueAt: inWindow(t.dueAt) };
}
