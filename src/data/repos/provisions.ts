import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { calendarEvents, provisions } from '../schema';

export interface ProvisionRow {
  id: number;
  label: string;
  annualAmountCents: number;
  monthlySetAsideCents: number;
  nextDue: string | null;
  covered: boolean;
  kind: 'kosten' | 'inkomen' | 'admin'; // not a category key
}

export async function listProvisions(db: Db): Promise<ProvisionRow[]> {
  const rows = await db.select().from(provisions).where(eq(provisions.active, 1));
  return rows.map((p) => ({ id: p.id, label: p.label, annualAmountCents: p.annualAmountCents, monthlySetAsideCents: p.monthlySetAsideCents, nextDue: p.nextDue, covered: !!p.covered, kind: p.kind }));
}

export interface CalendarEventRow {
  id: number;
  label: string;
  month: number;
  day: number | null;
  typicalAmountCents: number | null;
  kind: 'cost' | 'income' | 'admin';
  showInProvisions: boolean;
}

// PlanProvisions' MonthStrip dots and "Gebeurtenissen" list (income rows like Vakantiegeld sit here,
// not in `provisions` — fixture.ts's calendarEvents table).
export async function listCalendarEvents(db: Db): Promise<CalendarEventRow[]> {
  const rows = await db.select().from(calendarEvents);
  return rows.map((e) => ({ id: e.id, label: e.label, month: e.month, day: e.day, typicalAmountCents: e.typicalAmountCents, kind: e.kind, showInProvisions: !!e.showInProvisions }));
}
