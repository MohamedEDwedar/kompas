import type { AgendaItem, AgendaTask, AgendaView, PaymentSource, PaymentTarget } from '@/engine/agenda';
import { displayNameFor } from '@/integrations/mail/senders';
import { t, trStored } from '@/i18n';
import { agendaDayTime, agendaTime, taskDue, taskMeta } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { addDays, formatDay, formatWeekdayDay, rawDayMonth } from '@/lib/dates';
import type { AgendaTexts } from '@/services/translate/agendaText';
import type { Marker } from '@/sharing/markers';
import { markerView, type MarkerView } from '@/sharing/markerView';
import type { Lang } from '@/state/session';

/** One line of the Agenda or of Past. `tick`: it is a to-do (has the ring); `done`: the ring is filled. */
export interface AgendaRow {
  key: string; type: AgendaItem['type']; title: string; sub: string; alert: string | null;
  /** The same two lines as separate spans (`sub` / `alert` are these joined): the row draws one span per part. */
  subParts: string[]; alertParts: string[]; amount: string | null; chips: string[];
  tone: 'normal' | 'past'; tick: boolean; done: boolean; taskId?: number; target?: PaymentTarget; marker?: MarkerView;
  /** Sharing: a typed row set Private stays on this phone (`priv`); a row from mail never travels (`mailOnly`, only while to-dos are shared). */
  priv?: boolean; mailOnly?: boolean;
  /** A payment's category key (its tile hue) and whether it is an outstanding instalment (its icon). */
  category?: string; outstanding?: boolean;
}
export interface AgendaSection { key: string; title: string; rows: AgendaRow[] }

/** One line of Today's Coming up. `certainty` is a payment's only; `target` opens it (paymentRoute), `taskId` an appointment or a to-do; `notice`: the day is a notice deadline. */
export interface ComingUpRow { key: string; title: string; dateLabel: string; time: string | null; amountText: string | null; certainty: 'certain' | 'likely' | null; notice?: true; target?: PaymentTarget; taskId?: number }
/** What such a line is made from. */
export type ComingUpItem = Pick<AgendaItem, 'key' | 'title' | 'day' | 'time' | 'amountCents' | 'certain' | 'target' | 'taskId'> & Partial<Pick<AgendaItem, 'sourceKind'>>;

const SOURCE_LABEL: Record<PaymentSource, string> = { fixed_cost: 'fixed-cost', outstanding: 'outstanding', contract_notice: 'notice-deadline', yearly_cost: 'yearly-cost' };
const CHIP_LABEL = { urgent: 'urgent', check: 'is-this-right', changed: 'changed', cancelled: 'cancelled' } as const;

// While to-dos are shared the shared frame names a mail row by its sender alone and leaves a typed row's source to its marker.
function sourceOf(kind: AgendaItem['sourceKind'], sender: string | null, lang: Lang, sharing = false): string[] {
  if (sharing) return kind === 'mail' ? [displayNameFor(sender ?? '')] : kind === 'manual' ? [] : [t(SOURCE_LABEL[kind], lang)];
  if (kind === 'mail') return [t('e-mail-2', lang), displayNameFor(sender ?? '')].filter(Boolean); // two spans in the frame: "E-mail" · "School"
  return [t(kind === 'manual' ? 'added-by-hand' : SOURCE_LABEL[kind], lang)];
}

function chipsOf(i: Pick<AgendaItem, 'urgent' | 'check' | 'change'>, lang: Lang): string[] {
  const keys = [i.urgent && 'urgent', i.check && 'check', i.change].filter((k): k is keyof typeof CHIP_LABEL => !!k);
  return keys.map((k) => t(CHIP_LABEL[k], lang));
}

function alertParts(i: AgendaItem, lang: Lang, overdue: boolean): string[] {
  if (!i.alertAt || i.past || i.done || overdue || i.change === 'cancelled') return []; // a past, overdue or cancelled item has nothing left to alert
  const [day, time] = i.alertAt.split('T');
  return [t(day === i.day ? 'alert' : 'alert-the-day-before', lang), agendaTime(time, lang)];
}

// A mail's title comes as it is shown (shownTask): a finished translation is not looked up again word by word. A typed one, a payment's too, has its place in the word list.
const titleOf = (title: string, source: AgendaItem['sourceKind'] | undefined, lang: Lang) => (source === 'mail' ? title : trStored(title, lang));
/** The task with the title the Agenda shows for it; the received one stays in the row of the database. */
export const shownTask = <T extends AgendaTask>(k: T, texts: AgendaTexts | undefined): T => (texts ? { ...k, title: texts.title.text } : k);

function rowOf(i: AgendaItem, lang: Lang, o: { marks?: Map<number, Marker>; now: Date; sharing?: boolean }, overdue: boolean): AgendaRow {
  // Under its day heading a row names its time (or "All day" for a dated one); an overdue to-do names the day it was due by; an undated one names neither.
  const when = overdue && i.day ? taskDue(rawDayMonth(i.day), lang) : i.time ? agendaTime(i.time, lang) : i.day ? t('all-day', lang) : null;
  const mark = i.taskId != null ? o.marks?.get(i.taskId) : undefined;
  const marker = markerView(mark, o.now, lang);
  const subParts = [when, i.place && trStored(i.place, lang), ...sourceOf(i.sourceKind, i.sender, lang, o.sharing)].filter((p): p is string => !!p);
  const alert = alertParts(i, lang, overdue);
  return {
    key: i.key, type: i.type, title: titleOf(i.title, i.sourceKind, lang),
    sub: taskMeta(subParts), subParts, alert: alert.length ? alert.join(' ') : null, alertParts: alert, amount: i.amountCents != null ? formatCents(i.amountCents, { lang }) : null, chips: chipsOf(i, lang),
    tone: i.past ? 'past' : 'normal', tick: i.type === 'todo', done: i.done,
    ...(i.taskId != null ? { taskId: i.taskId } : {}), ...(i.target ? { target: i.target } : {}), ...(marker ? { marker } : {}),
    ...(i.category ? { category: i.category } : {}), ...(i.sourceKind === 'outstanding' ? { outstanding: true } : {}), ...(mark?.private ? { priv: true } : {}), ...(o.sharing && i.sourceKind === 'mail' ? { mailOnly: true } : {}),
  };
}

const dayTitle = (day: string, today: string, lang: Lang) =>
  day === today ? t('today', lang) : day === addDays(today, 1) ? t('tomorrow-2', lang) : formatWeekdayDay(day, lang);

export function buildAgendaSections(view: AgendaView, o: { lang: Lang; today: string; markers?: Map<number, Marker>; now: Date; sharing?: boolean }): AgendaSection[] {
  const rows = (items: AgendaItem[], overdue = false) => items.map((i) => rowOf(i, o.lang, { marks: o.markers, now: o.now, sharing: o.sharing }, overdue));
  const out: AgendaSection[] = [];
  if (view.overdue.length) out.push({ key: 'overdue', title: t('overdue', o.lang), rows: rows(view.overdue, true) });
  for (const d of view.days) out.push({ key: d.day, title: dayTitle(d.day, o.today, o.lang), rows: rows(d.items) });
  if (view.noDate.length) out.push({ key: 'nodate', title: t('no-date', o.lang), rows: rows(view.noDate) });
  return out;
}

export const comingUpRowOf = (i: ComingUpItem, lang: Lang): ComingUpRow => ({
  key: i.key, title: titleOf(i.title, i.sourceKind, lang), dateLabel: i.day ? formatDay(i.day, lang) : '', time: i.time ? agendaTime(i.time, lang) : null,
  amountText: i.amountCents == null ? null : formatCents(i.amountCents, { lang }), certainty: i.certain == null ? null : i.certain ? 'certain' : 'likely',
  ...(i.sourceKind === 'contract_notice' ? { notice: true as const } : {}), ...(i.target ? { target: i.target } : {}), ...(i.taskId != null ? { taskId: i.taskId } : {}),
});

/**
 * A Past line (done to-dos and past appointments): greyed, an appointment names its own day and time, a to-do's ring is filled.
 * It takes the task directly, not buildAgenda: Past is not grouped by day and has no payments.
 */
export function pastRowOf(k: AgendaTask, lang: Lang): AgendaRow {
  const day = k.startsAt?.slice(0, 10) ?? k.dueAt;
  const time = k.startsAt?.slice(11, 16) ?? k.dueTime;
  const appointment = k.kind === 'appointment';
  const subParts = [appointment && day ? agendaDayTime(formatDay(day, lang), time, lang) : null, k.place && trStored(k.place, lang), ...sourceOf(k.source, k.source === 'mail' ? k.sender : null, lang)].filter((p): p is string => !!p);
  return {
    key: `task:${k.id}`, type: appointment ? 'appointment' : 'todo', title: titleOf(k.title, k.source, lang),
    sub: taskMeta(subParts), subParts, alert: null, alertParts: [], amount: null, chips: chipsOf({ urgent: false, check: !!k.needsCheck, change: k.change ?? null }, lang),
    tone: 'past', tick: !appointment, done: !appointment, taskId: k.id,
  };
}
