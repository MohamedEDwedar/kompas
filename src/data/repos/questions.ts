import { and, eq, gte, isNull, like, lt, or } from 'drizzle-orm';
import type { Db } from '../db';
import { alerts, settings } from '../schema';
import { raiseAlert } from './alerts';
import { setSetting } from './settings';

// Jev everywhere: an answer in the ask band (0.50–0.80) asks the owner once, in the Inbox, with two buttons — the
// pattern of the pay-later question (payLater.ts). A question is raised once per dedupe key (raiseAlert dedupes on
// every key ever stored), Inbox only (no schedule, so no notification). A No is kept per pair (`question.no:<pair>`)
// so the pair is never asked again, nor acted on by a later answer; answering marks the row read (it moves to
// "Eerder" without its buttons). src/services/alerts/answers.ts carries out each kind's Yes and No.

const NO_PREFIX = 'question.no:';

/** Asks unless the owner already said No to this pair; true when a new row was raised. */
export async function raiseQuestion(db: Db, q: { kind: string; dedupeKey: string; pair: string; payload: Record<string, string | number | boolean | null> }, now: Date): Promise<boolean> {
  if (await saidNo(db, q.pair)) return false;
  return raiseAlert(db, { kind: q.kind, dedupeKey: q.dedupeKey, severity: 'info', payload: { ...q.payload, pair: q.pair }, scheduleAt: null, route: null }, now);
}

export async function rememberNo(db: Db, pair: string): Promise<void> {
  await setSetting(db, NO_PREFIX + pair, true);
}

export async function saidNo(db: Db, pair: string): Promise<boolean> {
  return (await db.select({ key: settings.key }).from(settings).where(eq(settings.key, NO_PREFIX + pair)).limit(1)).length > 0;
}

/** The pairs under a prefix the owner said No to (one query), without the prefix: `invoice:VATTENFALL:` → its fixed costs' ids. */
export async function saidNoUnder(db: Db, prefix: string): Promise<Set<string>> {
  const rows = await db.select({ key: settings.key }).from(settings).where(like(settings.key, `${NO_PREFIX}${prefix}%`));
  return new Set(rows.map((r) => r.key.slice(NO_PREFIX.length + prefix.length)));
}

export interface OpenQuestion { id: number; kind: string; payload: Record<string, unknown> }

/** The still-open question row of one of these kinds, with its payload; undefined when answered, gone or another kind. */
export async function openQuestion(db: Db, alertId: number, kinds: readonly string[]): Promise<OpenQuestion | undefined> {
  const [q] = await db.select().from(alerts).where(and(eq(alerts.id, alertId), isNull(alerts.acknowledgedAt)));
  if (!q || !kinds.includes(q.kind)) return undefined;
  try {
    return { id: q.id, kind: q.kind, payload: JSON.parse(q.payloadJson) as Record<string, unknown> };
  } catch {
    return undefined;
  }
}

/** Keeps a No (by the row's pair) and marks the row read. */
export async function closeQuestion(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void> {
  if (!yes && typeof q.payload.pair === 'string') await rememberNo(db, q.payload.pair);
  await db.update(alerts).set({ acknowledgedAt: now.toISOString() }).where(eq(alerts.id, q.id));
}

// Whether a payment was the purchase of a wish (wish_match_question): one row per pair, `wish_match_question:<wish>:<payment>`.
const WISH_MATCH = 'wish_match_question';
export const wishMatchKey = (wishId: number, transactionId: number): string => `${WISH_MATCH}:${wishId}:${transactionId}`;
/** Every pair that was ever asked about; `open`: it still waits for its answer. */
export async function wishMatchPairs(db: Db): Promise<{ wishId: number; transactionId: number; open: boolean }[]> {
  const rows = await db.select({ key: alerts.dedupeKey, done: alerts.acknowledgedAt }).from(alerts).where(and(gte(alerts.dedupeKey, `${WISH_MATCH}:`), lt(alerts.dedupeKey, `${WISH_MATCH};`))); // by the start of the key: that has an index, the kind has none
  return rows.map(({ key, done }) => { const [, wishId, transactionId] = key.split(':'); return { wishId: Number(wishId), transactionId: Number(transactionId), open: done == null }; });
}
/** The wish is closed, or its payment is known: what is still asked about either is settled. No "No" is kept. */
export async function settleWishQuestions(db: Db, wishId: number, transactionId: number | undefined, now: Date): Promise<void> {
  const about = or(like(alerts.dedupeKey, `${WISH_MATCH}:${wishId}:%`), transactionId == null ? undefined : like(alerts.dedupeKey, `${WISH_MATCH}:%:${transactionId}`));
  await db.update(alerts).set({ acknowledgedAt: now.toISOString() }).where(and(eq(alerts.kind, WISH_MATCH), isNull(alerts.acknowledgedAt), about));
}
/** The thing was not bought after all: what is asked about it goes, and can be asked again. */
export async function dropWishQuestions(db: Db, wishId: number): Promise<void> {
  await db.delete(alerts).where(and(eq(alerts.kind, WISH_MATCH), isNull(alerts.acknowledgedAt), like(alerts.dedupeKey, `${WISH_MATCH}:${wishId}:%`)));
}
