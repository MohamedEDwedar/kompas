import { like } from 'drizzle-orm';
import type { Db } from '../db';
import { calendarEvents, commitments, settings } from '../schema';
import CALENDAR from '../seed/calendar.nl.json';
import { categoryIdByKey } from './categories';
import { setSetting } from './settings';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { plainName } from '@/lib/slug';
import { getClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dateMath';

// F22: the Dutch financial year (phone spec §15.8). Labels are the Dutch source strings the screens pass
// through tr(); amounts are typical defaults the owner edits.
interface SeedEvent { label: string; month: number; kind: 'cost' | 'income' | 'admin'; typicalAmountCents: number | null; provision?: boolean; categoryKey?: string }
const EVENTS = CALENDAR as SeedEvent[];

// Incomes and reminders only: the yearly costs are fixed costs (yearlyCostsFromCalendar). Idempotent: an event whose label
// already exists (the owner's own, or the demo's) is left alone.
export async function seedCalendar(db: Db): Promise<number> {
  const have = new Set((await db.select({ label: calendarEvents.label }).from(calendarEvents)).map((r) => r.label));
  const missing = EVENTS.filter((e) => e.kind !== 'cost' && !have.has(e.label));
  if (missing.length) await db.insert(calendarEvents).values(missing.map((e) => ({ label: e.label, month: e.month, kind: e.kind, typicalAmountCents: e.typicalAmountCents, seeded: 1 })));
  return missing.length;
}

// The key migration 0045 gives the same cost ("APK & onderhoud" → calendar:apk-onderhoud).
const seedKey = (label: string) => `calendar:${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
const DELETED = 'recurring.dismissed.commitment:';

/** The amount of a seeded yearly cost is still the calendar's: nobody's figure, so the bank's replaces it once it is known (ruling T5-e). */
export const isSeedAmount = (key: string | null, cents: number): boolean => EVENTS.some((e) => e.kind === 'cost' && seedKey(e.label) === key && e.typicalAmountCents === cents);

/**
 * Clarity C6: each seeded Dutch yearly cost becomes a yearly fixed cost, set aside for a twelfth at a time. Not one whose key is on any fixed cost
 * (renamed, no longer active) or remembered as deleted. One the owner has under that name is remembered too: this runs at every save of the main
 * income, and by then that cost may have another name or be gone. Returns the number recorded.
 */
export async function yearlyCostsFromCalendar(db: Db): Promise<number> {
  const rows = await db.select({ label: commitments.label, key: commitments.merchantKey, active: commitments.active }).from(commitments);
  const names = new Set(rows.filter((r) => r.active).map((r) => plainName(r.label)));
  const deleted = await db.select({ key: settings.key }).from(settings).where(like(settings.key, `${DELETED}calendar:%`));
  const known = new Set([...rows.map((r) => r.key), ...deleted.map((r) => r.key.slice(DELETED.length))]);
  const other = await categoryIdByKey(db, CATEGORY_KEY.other);
  let made = 0;
  for (const e of EVENTS) {
    const key = seedKey(e.label);
    if (e.kind !== 'cost' || !e.provision || !e.typicalAmountCents || known.has(key)) continue;
    if (names.has(plainName(e.label))) { await setSetting(db, DELETED + key, true); continue; }
    const categoryId = (e.categoryKey ? await categoryIdByKey(db, e.categoryKey) : null) ?? other;
    if (categoryId == null) continue;
    await db.insert(commitments).values({ label: e.label, amountCents: e.typicalAmountCents, cadence: 'yearly', dueDay: 1, dueMonth: e.month, categoryId, confirmed: 1, active: 1, detectedJson: '{"origin":"calendar"}', merchantKey: key, reserveSince: amsterdamDay(getClock()()) });
    made++;
  }
  return made;
}
