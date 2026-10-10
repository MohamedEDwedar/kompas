import { addDays, monthlyOn } from '@/lib/dateMath';
import type { CommitmentRow } from './budget';


// The first occurrence of a fixed cost on or after `from` (dir 1) or on or before it (dir -1), within 13 months.
export function occurrenceFrom(c: CommitmentRow, from: string, dir: 1 | -1): string | null {
  let [y, m] = from.split('-').map(Number);
  for (let n = 0; n < 14; n++) {
    const monthOk = c.cadence === 'monthly' || (c.cadence === 'yearly' && c.dueMonth === m) || (c.cadence === 'quarterly' && c.dueMonth != null && (((m - c.dueMonth) % 3) + 3) % 3 === 0);
    if (monthOk) {
      const d = monthlyOn(y, m, c.dueDay ?? 1);
      if (dir === 1 ? d >= from : d <= from) return d;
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
