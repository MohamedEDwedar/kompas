import type { Db } from '../db';
import { calendarEvents } from '../schema';

// The table `provisions` itself has no reader or writer here any more: migration 0045 made its rows yearly fixed costs and incomes (Clarity C6).
export interface CalendarEventRow {
  id: number;
  label: string;
  month: number;
  day: number | null;
  typicalAmountCents: number | null;
  kind: 'cost' | 'income' | 'admin';
}

/** The seeded Dutch calendar: what is left of it are the income and admin reminders (get_calendar). */
export async function listCalendarEvents(db: Db): Promise<CalendarEventRow[]> {
  const rows = await db.select().from(calendarEvents);
  return rows.map((e) => ({ id: e.id, label: e.label, month: e.month, day: e.day, typicalAmountCents: e.typicalAmountCents, kind: e.kind }));
}
