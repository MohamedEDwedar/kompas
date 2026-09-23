import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { settings } from '../schema';

export async function getSetting<T>(db: Db, key: string): Promise<T | null> {
  const rows = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).limit(1);
  const row = rows[0];
  if (!row) return null;
  return JSON.parse(row.value) as T;
}

// Upsert: every screen that writes a setting (D3 Task 7's quiet hours, mute, notification kinds, ...)
// calls this rather than hand-rolling insert-or-update. JSON-encoded like getSetting expects.
export async function setSetting<T>(db: Db, key: string, value: T): Promise<void> {
  const row = { key, value: JSON.stringify(value), updatedAt: new Date().toISOString() };
  await db.insert(settings).values(row).onConflictDoUpdate({ target: settings.key, set: row });
}
