import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { settings } from '../schema';

export async function getSetting<T>(db: Db, key: string): Promise<T | null> {
  const rows = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).limit(1);
  const row = rows[0];
  if (!row) return null;
  return JSON.parse(row.value) as T;
}
