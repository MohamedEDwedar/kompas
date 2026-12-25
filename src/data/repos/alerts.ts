import { and, count, desc, eq, gt, gte, inArray, isNotNull, isNull, like, lt, lte, ne, notInArray, or, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { alerts } from '../schema';

export interface AlertRow {
  id: number;
  kind: string;
  dedupeKey: string;
  payloadJson: string;
  createdAt: string;
  readAt: string | null;
  scheduledFor: string | null; // Phase 6a: a notification's local time; the inbox shows the row from then on (INBOX_AT_ONCE: at once)
  tone: 'default' | 'warn' | 'critical';
}

const SEVERITY_TONE: Record<string, AlertRow['tone']> = { info: 'default', warn: 'warn', critical: 'critical' };

/** Raw rows only — no i18n here; `useInbox` (src/hooks/useInbox.ts) resolves the translated title/body. */
export async function listAlerts(db: Db): Promise<AlertRow[]> {
  const rows = await db.select().from(alerts).orderBy(desc(alerts.createdAt));
  return rows.map((a) => ({
    id: a.id,
    kind: a.kind,
    dedupeKey: a.dedupeKey,
    payloadJson: a.payloadJson,
    createdAt: a.createdAt,
    readAt: a.acknowledgedAt,
    scheduledFor: a.scheduledFor,
    tone: SEVERITY_TONE[a.severity] ?? 'default',
  }));
}

// ---- Performance A: the Inbox, a page at a time -------------------------------------------------------------------

/** Read rows per page; the unread ones (at most INBOX_UNREAD_CAP) all come with the first page. */
const INBOX_PAGE = 50;
const INBOX_UNREAD_CAP = 100;
/** A read alert older than this leaves the Inbox listing (the row stays in the table: dedupe, history). */
const INBOX_READ_DAYS = 90;
export interface AlertCursor { at: string; id: number }
export interface InboxPage { unread: AlertRow[]; read: AlertRow[]; next: AlertCursor | null }

const toAlertRow = (a: typeof alerts.$inferSelect): AlertRow => ({
  id: a.id, kind: a.kind, dedupeKey: a.dedupeKey, payloadJson: a.payloadJson, createdAt: a.createdAt, readAt: a.acknowledgedAt, scheduledFor: a.scheduledFor,
  tone: SEVERITY_TONE[a.severity] ?? 'default',
});

/** An Inbox filter as a kind set (SQL `kind IN` / `NOT IN`): the filter acts on the whole inbox, not on the pages loaded so far. */
export type InboxKinds = { in: readonly string[] } | { notIn: readonly string[] };

/**
 * One Inbox page, newest first: the first page carries every unread row (in the inbox at `now`, see inInbox) and the
 * first INBOX_PAGE read ones of the last INBOX_READ_DAYS; the pages after it the next read ones. The demo shows its
 * fixture as it is (no schedule, no age limit).
 */
export async function listInboxPage(db: Db, now: Date, cursor: AlertCursor | null, demo = false, kinds?: InboxKinds): Promise<InboxPage> {
  const kindIs = !kinds ? undefined : 'in' in kinds ? inArray(alerts.kind, [...kinds.in]) : notInArray(alerts.kind, [...kinds.notIn]);
  const shown0 = or(isNull(alerts.scheduledFor), lte(alerts.scheduledFor, localStamp(now)), inArray(alerts.kind, [...INBOX_AT_ONCE]));
  const shown = demo ? kindIs : and(shown0, kindIs);
  const order = [desc(alerts.createdAt), desc(alerts.id)] as const;
  const unread = cursor ? [] : await db.select().from(alerts).where(and(isNull(alerts.acknowledgedAt), shown)).orderBy(...order).limit(INBOX_UNREAD_CAP);
  const since = demo ? undefined : gte(alerts.createdAt, new Date(now.getTime() - INBOX_READ_DAYS * 86_400_000).toISOString());
  const after = cursor ? sql`(${alerts.createdAt}, ${alerts.id}) < (${cursor.at}, ${cursor.id})` : undefined;
  const read = await db.select().from(alerts).where(and(isNotNull(alerts.acknowledgedAt), since, after, shown)).orderBy(...order).limit(INBOX_PAGE);
  const last = read[read.length - 1];
  return { unread: unread.map(toAlertRow), read: read.map(toAlertRow), next: read.length === INBOX_PAGE ? { at: last.createdAt, id: last.id } : null };
}

/** Alerts of these kinds, open or not (a screen that shows one kind's rows: a contract's reminders). */
export async function listAlertsOfKinds(db: Db, kinds: string[]): Promise<AlertRow[]> {
  if (!kinds.length) return [];
  return (await db.select().from(alerts).where(inArray(alerts.kind, kinds)).orderBy(desc(alerts.createdAt))).map(toAlertRow);
}

/**
 * Kinds whose inbox row shows as soon as it is raised, while scheduled_for only times the notification (and so keeps
 * quiet hours): task_urgent is scheduled a minute ahead because the scheduler takes future times only.
 */
export const INBOX_AT_ONCE: readonly string[] = ['task_urgent'];

/** True when the row belongs in the inbox at `now`: unscheduled, due, or a kind shown at once. */
export function inInbox(a: { kind: string; scheduledFor: string | null }, now: Date): boolean {
  return a.scheduledFor == null || a.scheduledFor <= localStamp(now) || INBOX_AT_ONCE.includes(a.kind);
}

/** Today's bell-icon badge count: unread rows that are in the inbox (a scheduled one counts from its time on). */
export async function countUnreadAlerts(db: Db, now: Date = new Date()): Promise<number> {
  const [row] = await db.select({ n: count() }).from(alerts).where(and(isNull(alerts.acknowledgedAt), or(isNull(alerts.scheduledFor), lte(alerts.scheduledFor, localStamp(now)), inArray(alerts.kind, [...INBOX_AT_ONCE]))));
  return row?.n ?? 0;
}
const pad2 = (n: number) => String(n).padStart(2, '0');
/** scheduled_for's own format: device-local 'yyyy-MM-ddTHH:mm:00'. */
export const localStamp = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:00`;

// ---- Phase 6a: evaluation, acknowledgement and scheduling ------------------------------------------------------
// Local copies of the alert types keep repos free of service imports (repos import nothing above data/).
type Severity = 'info' | 'warn' | 'critical';
type Payload = Record<string, string | number | boolean | null>;
export interface AlertInsert { kind: string; dedupeKey: string; severity: Severity; payload: Payload; scheduleAt: string | null; route: string | null }

/** Which of `keys` are stored already, open or acknowledged (one lookup by the dedupe-key index). */
export async function seenAmong(db: Db, keys: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < keys.length; i += 500) {
    for (const r of await db.select({ k: alerts.dedupeKey }).from(alerts).where(inArray(alerts.dedupeKey, keys.slice(i, i + 500)))) out.add(r.k);
  }
  return out;
}
/** payload_json holds the payload plus the route; scheduled_for the local wall-clock time, if any. */
export async function insertAlerts(db: Db, drafts: AlertInsert[], now: Date): Promise<number[]> {
  const ids: number[] = [];
  for (const d of drafts) {
    const [row] = await db.insert(alerts).values({ kind: d.kind, dedupeKey: d.dedupeKey, severity: d.severity, payloadJson: JSON.stringify({ ...d.payload, route: d.route }), scheduledFor: d.scheduleAt, createdAt: now.toISOString() }).onConflictDoNothing().returning({ id: alerts.id });
    if (row) ids.push(row.id); // none: the key is stored already (a concurrent evaluation won)
  }
  return ids;
}
/** An event (a refund, a new invoice) raises its alert here, once per dedupe key; true when it was new. */
export async function raiseAlert(db: Db, d: AlertInsert, now: Date): Promise<boolean> {
  return (await insertAlerts(db, [d], now)).length > 0; // the unique dedupe-key index decides
}
export async function acknowledge(db: Db, id: number, now: Date): Promise<void> {
  await db.update(alerts).set({ acknowledgedAt: now.toISOString() }).where(and(eq(alerts.id, id), isNull(alerts.acknowledgedAt)));
}
/** Marks the open rows with these dedupe keys read: what they said or asked is settled. No "No" is kept. One write. */
export async function closeAlerts(db: Db, keys: string[], now: Date): Promise<void> {
  if (keys.length) await db.update(alerts).set({ acknowledgedAt: now.toISOString() }).where(and(inArray(alerts.dedupeKey, keys), isNull(alerts.acknowledgedAt)));
}
/** closeAlerts, and their keys are free again: the same thing may be said anew. The row keeps its key with its own id behind it. */
export async function closeAndFreeAlerts(db: Db, keys: string[], now: Date): Promise<void> {
  if (keys.length) await db.update(alerts).set({ acknowledgedAt: now.toISOString(), dedupeKey: sql`${alerts.dedupeKey} || ':closed:' || ${alerts.id}` }).where(and(inArray(alerts.dedupeKey, keys), isNull(alerts.acknowledgedAt)));
}
/**
 * Keeps the open rows of one kind to what is asked now: a new one is raised, an open one says what holds now, and one that is over is closed with its key free again. How many
 * rows that changed. One read, and a write for each change.
 */
export async function keepOpenAlerts(db: Db, kind: string, drafts: AlertInsert[], now: Date): Promise<number> {
  const open = await db.select({ key: alerts.dedupeKey, payload: alerts.payloadJson }).from(alerts).where(and(eq(alerts.kind, kind), isNull(alerts.acknowledgedAt)));
  const over = open.filter((o) => !drafts.some((d) => d.dedupeKey === o.key)).map((o) => o.key);
  await closeAndFreeAlerts(db, over, now);
  let changed = over.length;
  for (const d of drafts) {
    const was = open.find((o) => o.key === d.dedupeKey), payload = JSON.stringify({ ...d.payload, route: d.route });
    if (!was) changed += (await raiseAlert(db, d, now)) ? 1 : 0;
    else if (was.payload !== payload) { await db.update(alerts).set({ payloadJson: payload }).where(eq(alerts.dedupeKey, d.dedupeKey)); changed++; }
  }
  return changed;
}
/** What this row said is taken back: it goes. */
export const dropAlert = (db: Db, key: string): Promise<unknown> => db.delete(alerts).where(eq(alerts.dedupeKey, key));
/** Marks a fixed cost's open rows read, but `keep`; how many. `starts`: what comes before the fixed cost's id in their keys, `<start><id>:…`. */
async function closeOpenOfCost(db: Db, starts: string[], commitmentId: number, now: Date, keep = ''): Promise<number> {
  const mine = or(...starts.map((s) => and(gte(alerts.dedupeKey, `${s}${commitmentId}:`), lt(alerts.dedupeKey, `${s}${commitmentId};`))));
  return (await db.update(alerts).set({ acknowledgedAt: now.toISOString() }).where(and(mine, isNull(alerts.acknowledgedAt), ne(alerts.dedupeKey, keep))).returning({ id: alerts.id })).length;
}
/** A fixed cost that ended or was deleted: its reminders that were not shown yet go, and what is still said or asked about it is settled. */
export async function endCommitmentAlerts(db: Db, commitmentId: number, now: Date): Promise<void> {
  await dropPendingAlerts(db, `commitment_due:${commitmentId}:`, now);
  await dropPendingAlerts(db, `contract_expiring:${commitmentId}:`, now);
  await closeOpenOfCost(db, ['commitment_missing:', 'commitment_price_rise:', 'invoice_match_question:', 'calendar_upcoming:c', 'share_again_question:', 'share_end_question:', 'share_twice_question:'], commitmentId, now);
}
/** "Sara shares Rent already" is answered, by the buttons or by the cost's own switch. */
export const closeOpenTwinQuestions = (db: Db, commitmentId: number, now: Date): Promise<number> => closeOpenOfCost(db, ['share_twice_question:'], commitmentId, now);
/**
 * A fixed cost's day moved, or it ends on `after`: its 30-day notices and "did not come through" about a later day are settled, and its reminders of such a day that were not
 * shown yet go. The next evaluation writes what holds for the new day.
 */
export async function closeOldNotices(db: Db, commitmentId: number, now: Date, after = ''): Promise<void> {
  const later = (start: string) => and(gt(alerts.dedupeKey, `${start}${commitmentId}:${after}`), lt(alerts.dedupeKey, `${start}${commitmentId};`), isNull(alerts.acknowledgedAt));
  await db.update(alerts).set({ acknowledgedAt: now.toISOString() }).where(or(later('calendar_upcoming:c'), later('commitment_missing:')));
  await db.delete(alerts).where(and(later('commitment_due:'), gte(alerts.scheduledFor, localStamp(now))));
}
/** A fixed cost's open price rises are out of date (a newer one, or its amount changed): all read, but `keep`; how many. */
export async function closeOpenPriceRises(db: Db, commitmentId: number, now: Date, keep = ''): Promise<number> {
  return closeOpenOfCost(db, ['commitment_price_rise:'], commitmentId, now, keep);
}
/** A fixed cost's open "does this invoice belong to …?" are out of date (a newer invoice, or its amount changed): all read, but `keep`. No "No" is kept. */
export async function closeOpenInvoiceQuestions(db: Db, commitmentId: number, now: Date, keep = ''): Promise<number> {
  return closeOpenOfCost(db, ['invoice_match_question:'], commitmentId, now, keep);
}
/** The payload of the open row under this dedupe key; undefined when there is none or it was read. */
export async function openAlertPayload(db: Db, key: string): Promise<Payload | undefined> {
  const [r] = await db.select({ json: alerts.payloadJson }).from(alerts).where(and(eq(alerts.dedupeKey, key), isNull(alerts.acknowledgedAt))).limit(1);
  return r ? (JSON.parse(r.json) as Payload) : undefined;
}
export async function alertExists(db: Db, id: number): Promise<boolean> {
  return (await db.select({ id: alerts.id }).from(alerts).where(eq(alerts.id, id)).limit(1)).length > 0;
}
/** Daily-allowance rows are notifications for their morning: once the day has passed they leave the inbox. */
export async function acknowledgePastAllowances(db: Db, today: string, now: Date): Promise<void> {
  await db.update(alerts).set({ acknowledgedAt: now.toISOString() }).where(and(eq(alerts.kind, 'daily_allowance'), isNull(alerts.acknowledgedAt), like(alerts.dedupeKey, 'daily_allowance:%'), lt(alerts.dedupeKey, `daily_allowance:${today}`)));
}
export interface ScheduledCandidate { id: number; kind: string; severity: Severity; scheduleAt: string; route: string | null; payload: Payload }
/** Open alerts with a schedule at or after `now` (device-local wall clock, like scheduled_for). */
export async function scheduledCandidates(db: Db, now: Date): Promise<ScheduledCandidate[]> {
  const rows = await db.select().from(alerts).where(and(isNull(alerts.acknowledgedAt), isNotNull(alerts.scheduledFor), gte(alerts.scheduledFor, localStamp(now))));
  return rows.map((r) => {
    const { route, ...payload } = JSON.parse(r.payloadJson) as Payload & { route?: string | null };
    return { id: r.id, kind: r.kind, severity: (r.severity as Severity) ?? 'info', scheduleAt: r.scheduledFor!, route: route ?? null, payload };
  });
}
/** Unshown scheduled alerts whose dedupe key starts with `keyPrefix` (e.g. a contract's reminders after an edit). */
export async function dropPendingAlerts(db: Db, keyPrefix: string, now: Date): Promise<void> {
  await db.delete(alerts).where(and(like(alerts.dedupeKey, `${keyPrefix}%`), isNull(alerts.acknowledgedAt), gte(alerts.scheduledFor, localStamp(now))));
}
/** Every open row about a bank connection's consent, shown or still to come (the connection is gone). */
export async function dropOpenConsentAlerts(db: Db, connectionId: number): Promise<void> {
  await db.delete(alerts).where(and(gte(alerts.dedupeKey, `bank_session_expiring:${connectionId}:`), lt(alerts.dedupeKey, `bank_session_expiring:${connectionId};`), isNull(alerts.acknowledgedAt)));
}
export async function setNotificationIds(db: Db, pairs: { id: number; notificationId: string | null }[]): Promise<void> {
  for (const p of pairs) await db.update(alerts).set({ notificationId: p.notificationId }).where(eq(alerts.id, p.id));
}
export async function clearNotificationIds(db: Db): Promise<void> {
  await db.update(alerts).set({ notificationId: null }).where(isNotNull(alerts.notificationId));
}
/** Removes the alert with exactly this dedupe key, read or not (its subject is gone). */
export async function dropAlertByKey(db: Db, key: string): Promise<void> {
  await db.delete(alerts).where(eq(alerts.dedupeKey, key));
}
