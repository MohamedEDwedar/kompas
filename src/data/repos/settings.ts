import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { settings } from '../schema';
import { log } from '@/lib/log';

export async function getSetting<T>(db: Db, key: string): Promise<T | null> {
  const rows = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).limit(1);
  const row = rows[0];
  if (!row) return null;
  // A malformed row (hand-edited db, a failed partial write) reads as "not set" and is logged, rather
  // than throwing out of every query that reads settings (Today, Language & theme, Notifications).
  try {
    return JSON.parse(row.value) as T;
  } catch (e) {
    log.error('getSetting: malformed JSON, treating as unset', { key, error: String(e) });
    return null;
  }
}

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
