import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { settings } from '@/data/schema';
import { amsterdamDay } from '@/lib/dates';
import { translateConfig } from './config';

// The cost guard: the characters sent per calendar month (Amsterdam), and the stop below Google's free tier. Every
// character sent counts, spaces and markup too: count the length of the wire texts.
export const monthKey = (now: Date, _who: 'google' | 'model' = 'google'): string => `translate.chars.${amsterdamDay(now).slice(0, 7)}`;

export async function charsThisMonth(db: Db, now: Date, _who: 'google' | 'model' = 'google'): Promise<number> {
  const n = await getSetting<unknown>(db, monthKey(now));
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

/** One statement, so the flow and "Test translation" at the same time both count. */
export async function addChars(db: Db, now: Date, n: number, _who: 'google' | 'model' = 'google'): Promise<void> {
  const updatedAt = new Date().toISOString();
  await db.insert(settings).values({ key: monthKey(now), value: JSON.stringify(n), updatedAt })
    .onConflictDoUpdate({ target: settings.key, set: { value: sql`cast(cast(${settings.value} as integer) + ${n} as text)`, updatedAt } });
}

/** Fewer characters left than this and nothing more goes: Settings then says "This month's limit is reached", and it is so. */
const LEAST = 100;
const left = (used: number): number => translateConfig().monthlyStopChars - used;
export const monthUsedUp = (used: number): boolean => left(used) < LEAST;
export async function canSpend(db: Db, now: Date, n: number, _who: 'google' | 'model' = 'google'): Promise<boolean> {
  const used = await charsThisMonth(db, now);
  return !monthUsedUp(used) && n <= left(used);
}
