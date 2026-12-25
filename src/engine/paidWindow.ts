import { addDays, daysBetween } from '@/lib/dateMath';
import type { CommitmentRow } from './budget';
import { occurrencesBetween } from './occurrence';

type BillCadence = CommitmentRow['cadence'];

/**
 * How many days from its due day a linked debit still pays a fixed cost: 7 for a monthly one (DECISIONS ruling C: the rent of payday
 * is often debited the day before), 14 for a quarterly or yearly one. The alerts, the Agenda and Due all go by this.
 */
export const paidWindowDays = (cadence: BillCadence): number => (cadence === 'monthly' ? 7 : 14);

export const debitPays = (debitDay: string, due: string, cadence: BillCadence): boolean => Math.abs(daysBetween(debitDay, due)) <= paidWindowDays(cadence);

/** The day on which the days of a bill begin: a debit from then on can be its payment. */
export const billOpens = (due: string, cadence: BillCadence): string => addDays(due, -paidWindowDays(cadence));

export interface Bill { due: string; cents: number; cadence: BillCadence }

/**
 * Which debit of a cost paid which of its bills, one each. The one rule for what is behind us (C8, I-3: a payment that was shared by itself, Money, the end of a shared cost):
 * a debit pays the last bill whose days had begun when it came, so a late one too, until the days of the next bill begin. Of several for one bill it is the one of exactly
 * its amount, else the nearest day, else the nearest amount: something else can have been paid to the same firm. One that is left over pays the last bill before
 * it that nobody paid, when it is exactly that amount (two bills paid in one week).
 */
export function debitsOfBills<B extends Bill, D extends { day: string; cents: number }>(debits: readonly D[], bills: readonly B[]): Map<B, D> {
  const sorted = [...bills].sort((a, b) => a.due.localeCompare(b.due));
  const opens = sorted.map((b) => billOpens(b.due, b.cadence));
  const free = new Set(debits), out = new Map<B, D>();
  const give = (b: B, fits: (d: D) => boolean) => {
    const far = (d: D) => [d.cents === b.cents ? 0 : 1, Math.abs(daysBetween(d.day, b.due)), Math.abs(d.cents - b.cents)];
    const [d] = [...free].filter(fits).sort((x, y) => { const p = far(x), q = far(y); return p[0] - q[0] || p[1] - q[1] || p[2] - q[2]; });
    if (!d) return;
    out.set(b, d);
    free.delete(d);
  };
  sorted.forEach((b, i) => give(b, (d) => d.day >= opens[i] && (i + 1 === sorted.length || d.day < opens[i + 1])));
  for (let i = sorted.length - 1; i >= 0; i--) if (!out.has(sorted[i])) give(sorted[i], (d) => d.day >= opens[i] && d.cents === sorted[i].cents);
  return out;
}

/** The time a cost was shared in, with the terms it had then. */
export interface CostWindow { since: string; until?: string | null; amountCents: number; cadence: string; dueDay: number | null; dueMonth: number | null }

/** The bills of one cost in [from, to]: those of its windows, and with `window` null the ones that nobody shares, around and between them, by the terms of the window before (else of the first). */
export function billsOf<W extends CostWindow>(windows: readonly W[], from: string, to: string): (Bill & { window: W | null })[] {
  const sorted = [...windows].sort((a, b) => a.since.localeCompare(b.since));
  return sorted.flatMap((w, i) => {
    const cadence = w.cadence as BillCadence, next = sorted[i + 1]?.since;
    const start = i > 0 && w.since > from ? w.since : from, end = next && next <= to ? addDays(next, -1) : to;
    return occurrencesBetween({ id: 0, label: '', amountCents: 0, cadence, dueDay: w.dueDay, dueMonth: w.dueMonth, categoryKey: '' }, start, end)
      .map((due) => ({ due, cents: w.amountCents, cadence, window: due >= w.since && (!w.until || due < w.until) ? w : null }));
  });
}
