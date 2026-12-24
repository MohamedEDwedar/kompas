// The data behind every "how is this calculated" sheet (Left to spend, Spent, In, Out, Kept; later Due, Outstanding, Health).
// A builder fills it; ExplainSheet only draws it. Labels arrive translated; amounts stay cents.
export type ExplainLink = { route: string } | { sheet: string; props?: Record<string, unknown> }; // a SheetId (the engine does not import the overlay store)
export interface ExplainPart { label: string; cents: number; link?: ExplainLink }
export interface ExplainLine {
  id: string;
  label: string;
  cents: number;
  /** '' when the line is not summed here (its label may carry its own "− ", as Today's do). Only the minus is drawn. */
  sign: '+' | '−' | '';
  link?: ExplainLink;
  /** What the line is made of; they sum to `cents`. The first four are drawn. */
  parts?: ExplainPart[];
  /** Quiet lines under the line, all drawn (Today's instalments). */
  details?: string[];
}
export interface ExplainModel {
  title: string;
  period?: string;
  lines: ExplainLine[];
  total: { label: string; cents: number };
  /** A quiet row after the total, not part of the sum. */
  foot?: { label: string; cents: number };
  /** A sentence under the list. */
  note?: string;
  /** Today's sheet sets its rows on the text baseline with a lighter total; the others centre them. */
  baseline?: boolean;
}

export const EXPLAIN_PARTS_SHOWN = 4;
export function visibleParts(line: ExplainLine): { shown: ExplainPart[]; more: number } {
  const all = line.parts ?? [];
  return { shown: all.slice(0, EXPLAIN_PARTS_SHOWN), more: Math.max(0, all.length - EXPLAIN_PARTS_SHOWN) };
}
export const sumOfLines = (lines: ExplainLine[]): number => lines.reduce((a, l) => a + (l.sign === '+' ? l.cents : l.sign === '−' ? -l.cents : 0), 0);
