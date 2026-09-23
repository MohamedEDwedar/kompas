import { desc, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { incomeSources, transactions } from '../schema';

export interface IncomeSourceRow {
  id: number;
  label: string;
  amountCents: number;
  cadence: 'monthly' | 'yearly' | 'once';
  dayOfMonth: number | null;
  month: number | null;
  isPrimary: boolean;
  confirmed: boolean;
}

export async function listIncomeSources(db: Db): Promise<IncomeSourceRow[]> {
  const rows = await db.select().from(incomeSources).where(eq(incomeSources.active, 1));
  return rows.map((s) => ({
    id: s.id,
    label: s.label,
    amountCents: s.amountCents,
    cadence: s.cadence,
    dayOfMonth: s.dayOfMonth,
    month: s.month,
    isPrimary: !!s.isPrimary,
    confirmed: !!s.confirmed,
  }));
}

// The primary income source's own past debits ("Gezien" on PlanIncome), most recent first.
export async function listPrimaryIncomeSeen(db: Db): Promise<{ date: string; cents: number }[]> {
  const [primary] = await db.select({ id: incomeSources.id }).from(incomeSources).where(eq(incomeSources.isPrimary, 1)).limit(1);
  if (!primary) return [];
  const rows = await db
    .select({ date: transactions.bookingDate, cents: transactions.amountCents })
    .from(transactions)
    .where(eq(transactions.incomeSourceId, primary.id))
    .orderBy(desc(transactions.bookingDate));
  return rows;
}
