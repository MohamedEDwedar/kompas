// Shops repair Part 1: a parsed receipt whose item lines (minus discounts) are far from its total was misread; it is
// stored for review instead of as fact. Tolerance: 5 cents or 1 % of the total, whichever is larger (rounding,
// a deposit line printed without an article span).
export function linesMatchTotal(r: { total_cents: number; items: { line_total_cents: number; discount_cents: number }[] }): boolean {
  const lines = r.items.reduce((s, i) => s + i.line_total_cents - i.discount_cents, 0);
  return Math.abs(lines - r.total_cents) <= Math.max(5, Math.round(Math.abs(r.total_cents) * 0.01));
}
