import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import { calendarEvents, categories, provisions } from '../schema';
import CALENDAR from '../seed/calendar.nl.json';
import { categoryIdByKey } from './categories';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { nextFirstOfMonth } from '@/lib/dateMath';

// F22: the Dutch financial year (phone spec §15.8). Labels are the Dutch source strings the screens pass
// through tr(); amounts are typical defaults the owner edits in the Provision sheet.
interface SeedEvent { label: string; month: number; kind: 'cost' | 'income' | 'admin'; typicalAmountCents: number | null; provision?: boolean }
const EVENTS = CALENDAR as SeedEvent[];

// Idempotent: an event whose label already exists (the owner's own, or the demo's) is left alone.
export async function seedCalendar(db: Db): Promise<number> {
  const have = new Set((await db.select({ label: calendarEvents.label }).from(calendarEvents)).map((r) => r.label));
  const missing = EVENTS.filter((e) => !have.has(e.label));
  if (missing.length) await db.insert(calendarEvents).values(missing.map((e) => ({ label: e.label, month: e.month, kind: e.kind, typicalAmountCents: e.typicalAmountCents, seeded: 1 })));
  return missing.length;
}

// The first day of `month` on or after today.
export function nextOccurrence(month: number, now: Date): string {
  return nextFirstOfMonth(month, now, true);
}

/** STUB */
export async function yearlyCostsFromCalendar(_db: Db): Promise<number> {
  return 0;
}

// Every seeded cost event marked as a provision gets its own potje (set aside monthly, ÷ 12) and is linked
// to it; events already linked are skipped. Returns the number created.
export async function provisionsFromCalendar(db: Db, now: Date): Promise<number> {
  const wanted = new Set(EVENTS.filter((e) => e.provision).map((e) => e.label));
  const open = (await db.select().from(calendarEvents).where(and(eq(calendarEvents.seeded, 1), eq(calendarEvents.kind, 'cost'), isNull(calendarEvents.provisionId)))).filter((e) => wanted.has(e.label) && e.typicalAmountCents);
  if (!open.length) return 0;
  const fallback = (await categoryIdByKey(db, CATEGORY_KEY.savings)) ?? (await categoryIdByKey(db, CATEGORY_KEY.other));
  if (fallback == null) return 0;
  for (const e of open) {
    const annual = e.typicalAmountCents!;
    const [p] = await db.insert(provisions).values({ label: e.label, annualAmountCents: annual, monthlySetAsideCents: Math.round(annual / 12), nextDue: nextOccurrence(e.month, now), categoryId: fallback, active: 1 }).returning({ id: provisions.id });
    await db.update(calendarEvents).set({ provisionId: p.id }).where(eq(calendarEvents.id, e.id));
  }
  return open.length;
}
