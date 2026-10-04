// Shops repair Part 1: a parsed receipt whose item lines (minus discounts) are far from its total was misread; it is
// stored for review instead of as fact. Tolerance: 5 cents or 1 % of the total, whichever is larger (rounding,
// a deposit line printed without an article span).
import { sumNote } from '@/match/receiptValidate';

type Lines = { total_cents: number; items: { line_total_cents: number; discount_cents: number }[] };
export const linesMatchTotal = (r: Lines): boolean => sumNote('store', r) === null;
/** The note for a store receipt whose lines are far from its total. */
export const storeNote = (r: Lines) => sumNote('store', r);
