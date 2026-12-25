import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { settings } from '@/data/schema';
import { amsterdamDay } from '@/lib/dates';
import { translateConfig } from './config';

// The cost guard: the characters sent per calendar month (Amsterdam), and the stop below Google's free tier. Every
// character sent counts, spaces and markup too: count the length of the wire texts.
export const monthKey = (now: Date): string => `translate.chars.${amsterdamDay(now).slice(0, 7)}`;

export async function charsThisMonth(db: Db, now: Date): Promise<number> {
  const n = await getSetting<unknown>(db, monthKey(now));
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

/** One statement, so the flow and "Test translation" at the same time both count. */
export async function addChars(db: Db, now: Date, n: number): Promise<void> {
  const updatedAt = new Date().toISOString();
  await db.insert(settings).values({ key: monthKey(now), value: JSON.stringify(n), updatedAt })
    .onConflictDoUpdate({ target: settings.key, set: { value: sql`cast(cast(${settings.value} as integer) + ${n} as text)`, updatedAt } });
}

export const canSpend = async (db: Db, now: Date, n: number): Promise<boolean> => (await charsThisMonth(db, now)) + n <= translateConfig().monthlyStopChars;
