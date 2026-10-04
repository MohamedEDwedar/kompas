// Shops repair Part 1: a parsed receipt whose item lines (minus discounts) are far from its total was misread; it is
// stored for review instead of as fact. Tolerance: 5 cents or 1 % of the total, whichever is larger (rounding,
// a deposit line printed without an article span).
type Lines = { total_cents: number; items: { line_total_cents: number; discount_cents: number }[] };
const linesDiff = (r: Lines) => Math.abs(r.items.reduce((s, i) => s + i.line_total_cents - i.discount_cents, 0) - r.total_cents);
export function linesMatchTotal(r: Lines): boolean {
  return linesDiff(r) <= Math.max(5, Math.round(Math.abs(r.total_cents) * 0.01));
}
/** The quiet note for a store receipt whose lines are far from its total (auto-record: recorded all the same), else null. */
export const storeNote = (r: Lines) => (linesMatchTotal(r) ? null : { reason: 'sum_mismatch' as const, diffCents: linesDiff(r) });
