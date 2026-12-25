import { addDays } from '@/lib/dateMath';

// Agenda (spec 2026-10-05 §4): pure. Plain rows in, the day groups out. Days are Amsterdam days ('YYYY-MM-DD'); times are
// Amsterdam wall-clock ('HH:mm'), like tasks.starts_at and alerts.scheduled_for.
export type AlertMode = 'none' | 'at' | '15m' | '1h' | '1d';
export type AgendaFilter = 'all' | 'appointments' | 'todos' | 'payments';
export type PaymentSource = 'fixed_cost' | 'outstanding' | 'contract_notice' | 'yearly_cost';
export type PaymentTarget = { type: 'commitment' | 'liability' | 'calendar'; id: number };

export const ALL_DAY_ALERT_TIME = '09:00';
export const PAST_VISIBLE_DAYS = 7;
export const HORIZON_DAYS = 90;
const LEGACY_REMINDER = '18:00';

export interface AgendaTask {
  id: number; source: 'mail' | 'manual'; kind: 'appointment' | 'action'; title: string;
  startsAt: string | null; endsAt: string | null; dueAt: string | null; dueTime: string | null; place: string | null; notes: string | null;
  alertMode: AlertMode | null; status: 'open' | 'done' | 'dismissed'; urgency: number; sender: string;
  /** Mail triage: Kompas is unsure of it ("Is this right?"), or a later mail changed or cancelled it. */
  summary?: string | null; needsCheck?: boolean; change?: 'changed' | 'cancelled' | null;
}
export interface AgendaPayment { key: string; source: PaymentSource; label: string; amountCents: number | null; day: string; target: PaymentTarget; certain?: boolean; /** A fixed cost's category key: its row's tile hue. */ category?: string }
export interface AgendaItem {
  key: string; type: 'appointment' | 'todo' | 'payment'; sourceKind: 'mail' | 'manual' | PaymentSource;
  day: string | null; time: string | null; title: string; place: string | null; sender: string | null; amountCents: number | null;
  alertAt: string | null; done: boolean; past: boolean; urgent: boolean; check: boolean; change: 'changed' | 'cancelled' | null; taskId?: number; target?: PaymentTarget; category?: string; certain?: boolean;
}
export interface AgendaView { overdue: AgendaItem[]; days: { day: string; items: AgendaItem[] }[]; noDate: AgendaItem[] }

type When = Pick<AgendaTask, 'startsAt' | 'dueAt' | 'dueTime'>;
const dayOf = (t: When): string | null => t.startsAt?.slice(0, 10) ?? t.dueAt;
const timeOf = (t: When): string | null => t.startsAt?.slice(11, 16) ?? t.dueTime;

/** 'YYYY-MM-DDTHH:mm' minus `n` minutes on the wall clock. ponytail: no DST step (the same approximation as scheduled_for); a UTC-hour table is the upgrade if a 02:30 alert on the DST night ever matters. */
export function minusMinutes(stamp: string, n: number): string {
  const d = new Date(`${stamp}:00Z`);
  d.setUTCMinutes(d.getUTCMinutes() - n);
  return d.toISOString().slice(0, 16);
}

/** The alert mode an item really has: its own, else a typed item's default (1 h before a timed one, on the day for an all-day one); a mail item has none (its day-before reminder). */
export function effectiveAlertMode(t: Pick<AgendaTask, 'source' | 'startsAt' | 'dueTime' | 'alertMode'>): AlertMode | null {
  return t.alertMode ?? (t.source === 'manual' ? (t.startsAt || t.dueTime ? '1h' : 'at') : null);
}

/**
 * The instant an item alerts, or null. Typed items default to 1 h before a timed item and 09:00 on the day of an all-day one;
 * a mail item with no chosen alert keeps 18:00 the evening before an appointment (the mail pipeline's own reminder).
 * 15 min and 1 h need a time: on an all-day item they alert at 09:00 on the day.
 */
export function alertAtFor(t: Pick<AgendaTask, 'source' | 'kind' | 'startsAt' | 'dueAt' | 'dueTime' | 'alertMode'>): string | null {
  const day = dayOf(t);
  if (!day) return null;
  const time = timeOf(t);
  const mode = effectiveAlertMode(t);
  if (mode === null) return t.kind === 'appointment' ? `${addDays(day, -1)}T${LEGACY_REMINDER}` : null;
  if (mode === 'none') return null;
  const at = `${day}T${time ?? ALL_DAY_ALERT_TIME}`;
  if (mode === 'at') return at;
  if (mode === '1d') return `${addDays(day, -1)}T${time ?? ALL_DAY_ALERT_TIME}`;
  return time ? minusMinutes(at, mode === '15m' ? 15 : 60) : at;
}

const TYPE_ORDER = { appointment: 0, todo: 1, payment: 2 } as const;
const byTime = (a: AgendaItem, b: AgendaItem) =>
  Number(!!b.time) - Number(!!a.time) || (a.time ?? '').localeCompare(b.time ?? '') || TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || a.title.localeCompare(b.title);

function taskItem(t: AgendaTask, today: string): AgendaItem | null {
  if (t.status === 'dismissed') return null;
  const type = t.kind === 'appointment' ? 'appointment' : 'todo';
  const day = dayOf(t);
  if (type === 'todo' && t.status === 'done') return null; // lives under Past
  if (type === 'appointment' && day && day < addDays(today, -PAST_VISIBLE_DAYS)) return null;
  return {
    key: `task:${t.id}`, type, sourceKind: t.source, day, time: timeOf(t), title: t.title, place: t.place, sender: t.source === 'mail' ? t.sender : null,
    amountCents: null, alertAt: alertAtFor(t), done: t.status === 'done', past: type === 'appointment' && day != null && day < today, urgent: t.urgency >= 3, check: !!t.needsCheck, change: t.change ?? null, taskId: t.id,
  };
}

const paymentItem = (p: AgendaPayment): AgendaItem => ({
  key: p.key, type: 'payment', sourceKind: p.source, day: p.day, time: null, title: p.label, place: null, sender: null,
  amountCents: p.amountCents, alertAt: null, done: false, past: false, urgent: false, check: false, change: null, target: p.target, ...(p.category ? { category: p.category } : {}), ...(p.certain === undefined ? {} : { certain: p.certain }),
});

export function buildAgenda(i: { today: string; tasks: AgendaTask[]; payments: AgendaPayment[]; filter: AgendaFilter }): AgendaView {
  const wanted = { all: null, appointments: 'appointment', todos: 'todo', payments: 'payment' }[i.filter];
  const items = [
    ...i.tasks.map((t) => taskItem(t, i.today)),
    ...i.payments.filter((p) => p.day >= i.today).map(paymentItem),
  ].filter((x): x is AgendaItem => x !== null && (wanted === null || x.type === wanted));

  const overdue = items.filter((x) => x.type === 'todo' && x.day != null && x.day < i.today).sort((a, b) => a.day!.localeCompare(b.day!) || byTime(a, b));
  const noDate = items.filter((x) => x.day == null).sort((a, b) => a.title.localeCompare(b.title));
  const dated = items.filter((x) => x.day != null && !overdue.includes(x));
  const byDay = new Map<string, AgendaItem[]>();
  for (const x of dated) byDay.set(x.day!, [...(byDay.get(x.day!) ?? []), x]);
  const days = [...byDay].sort((a, b) => a[0].localeCompare(b[0])).map(([day, list]) => ({ day, items: list.sort(byTime) }));
  return { overdue, days, noDate };
}

/**
 * The next `n` things to come (Today's Coming up): the Agenda's days in its own order, without what is overdue, undated, done,
 * past or cancelled, and without a timed item of today whose time (`time`, 'HH:mm') has passed.
 */
export function nextItems(i: { today: string; time: string; tasks: AgendaTask[]; payments: AgendaPayment[] }, n = 3): AgendaItem[] {
  return buildAgenda({ today: i.today, tasks: i.tasks, payments: i.payments, filter: 'all' }).days
    .flatMap((d) => d.items)
    .filter((x) => !x.done && !x.past && x.change !== 'cancelled' && !(x.day === i.today && x.time != null && x.time < i.time))
    .slice(0, n);
}
