import { addDays, monthlyOn } from '@/lib/dateMath';
import { inContract, type CommitmentRow } from './budget';


// The first occurrence of a fixed cost on or after `from` (dir 1) or on or before it (dir -1), inside its contract. It searches
// 14 months, counted from `from` or, when that lies further in the direction searched, from the contract's start (backwards: its end).
export function occurrenceFrom(c: CommitmentRow, from: string, dir: 1 | -1): string | null {
  const at = dir === 1
    ? (c.startDate && c.startDate > from ? c.startDate : from)
    : (c.endDate && c.endDate < from ? c.endDate : from);
  let [y, m] = at.split('-').map(Number);
  for (let n = 0; n < 14; n++) {
    const monthOk = c.cadence === 'monthly' || (c.cadence === 'yearly' && c.dueMonth === m) || (c.cadence === 'quarterly' && c.dueMonth != null && (((m - c.dueMonth) % 3) + 3) % 3 === 0);
    if (monthOk) {
      const d = monthlyOn(y, m, c.dueDay ?? 1);
      if (dir === 1 ? d >= at : d <= at) {
        if (inContract(c, d)) return d;
        // past the end going forward, or before the start going back: there is no later (earlier) one
        if (dir === 1 ? !!c.endDate && d > c.endDate : !!c.startDate && d < c.startDate) return null;
      }
    }
    m += dir;
    if (m === 13) { m = 1; y++; }
    if (m === 0) { m = 12; y--; }
  }
  return null;
}

/** Every due day of a fixed cost from `from` to `to` (inclusive), in order. */
export function occurrencesBetween(c: CommitmentRow, from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = occurrenceFrom(c, from, 1); d !== null && d <= to; d = occurrenceFrom(c, addDays(d, 1), 1)) out.push(d);
  return out;
}
