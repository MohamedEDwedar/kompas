import { eq, inArray, like } from 'drizzle-orm';
import type { Db } from '../db';
import { settings } from '../schema';
import { log } from '@/lib/log';

export async function getSetting<T>(db: Db, key: string): Promise<T | null> {
  const rows = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).limit(1);
  return rows[0] ? parsed<T>(key, rows[0].value) : null;
}

/** Several settings in one statement; a key that is not set, or malformed, is not in the map. */
export async function getSettings<T>(db: Db, keys: string[]): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  if (!keys.length) return out;
  for (const r of await db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, keys))) {
    const v = parsed<T>(r.key, r.value);
    if (v !== null) out.set(r.key, v);
  }
  return out;
}

function parsed<T>(key: string, value: string): T | null {
  // A malformed row (hand-edited db, a failed partial write) reads as "not set" and is logged, rather
  // than throwing out of every query that reads settings (Today, Language & theme, Notifications).
  try {
    return JSON.parse(value) as T;
  } catch (e) {
    // An invoice key and its value carry the invoice number, and a parse error can quote the value: neither is logged.
    log.error('getSetting: malformed JSON, treating as unset', key.startsWith('invoice.') ? { key: 'invoice.…' } : { key, error: String(e) });
    return null;
  }
}

/** What the last price check of a list came to (ListCheck, repos/shopping.ts), and the days of its chosen plan's prices. They go when the list is finished or deleted. */
export const listCheckKey = (listId: number): string => `list.check.${listId}`;
export const plannedDaysKey = (listId: number): string => `list.planned.${listId}`;
export const forgetList = async (db: Db, listId: number): Promise<void> => { await db.delete(settings).where(inArray(settings.key, [listCheckKey(listId), plannedDaysKey(listId)])); };
/** The outcomes rest on receipts: on their prices, and on the size that is usually bought. They go when receipts come or go; the next check makes new ones. */
export const forgetListChecks = async (db: Db): Promise<void> => { await db.delete(settings).where(like(settings.key, 'list.check.%')); };

/** When the newest mail invoice used for a fixed cost was received (integrations/mail/match.ts). */
export const invoiceNewestKey = (commitmentId: number): string => `invoice.newest:${commitmentId}`;

// Upsert (the row may or may not exist yet). D3 task-3 (Language & theme: `lang`/`themeMode`) and
// task-7 (quiet hours, mute, notification kinds) both write through this one copy.
export async function setSetting<T>(db: Db, key: string, value: T): Promise<void> {
  const row = { key, value: JSON.stringify(value), updatedAt: new Date().toISOString() };
  await db.insert(settings).values(row).onConflictDoUpdate({ target: settings.key, set: { value: row.value, updatedAt: row.updatedAt } });
}

export async function deleteSetting(db: Db, key: string): Promise<void> {
  await db.delete(settings).where(eq(settings.key, key));
}

// Meldingen → "Demp 24 uur" (Phase 6a Task 5's muteFor24h): stores and returns the instant non-critical
// notifications resume; the screen toasts it through compose.ts's mutedUntil().
export async function muteFor24h(db: Db, now: Date): Promise<string> {
  const until = new Date(now.getTime() + 24 * 3_600_000).toISOString();
  await setSetting(db, 'notifications.mutedUntil', until);
  return until;
}
