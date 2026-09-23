import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { settings } from '../schema';

export async function getSetting<T>(db: Db, key: string): Promise<T | null> {
  const rows = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).limit(1);
  const row = rows[0];
  if (!row) return null;
  return JSON.parse(row.value) as T;
}

// D3 task-3: Settings/Language & theme persists `lang`/`themeMode` here (upsert — the row may or may
// not exist yet, unlike the read-only settings getSetting's other callers rely on).
export async function setSetting<T>(db: Db, key: string, value: T): Promise<void> {
  const row = { key, value: JSON.stringify(value), updatedAt: new Date().toISOString() };
  await db.insert(settings).values(row).onConflictDoUpdate({ target: settings.key, set: { value: row.value, updatedAt: row.updatedAt } });
}
