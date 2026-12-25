// The data behind every "how is this calculated" sheet (Left to spend, Spent, In, Out, Kept; later Due, Outstanding, Health).
// A builder fills it; ExplainSheet only draws it. Labels arrive translated; amounts stay cents.
import type { Scope } from '@/sharing/scope';
import type { PeriodSel } from './period';

/** Every kind of explain sheet. A new one is added here; the registry then asks for its builder. */
export type ExplainKind = 'left' | 'in' | 'out' | 'spent' | 'kept' | 'due' | 'outstanding' | 'health';
/** The kinds a builder of the registry makes; 'left' comes from Today's own terms. */
export type BuiltExplainKind = Exclude<ExplainKind, 'left'>;
/** What `openSheet('explain', …)` takes. */
export type ExplainSheetProps = { kind?: ExplainKind; sel?: PeriodSel; scope?: Scope };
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
  /** Absent when the lines are not a sum (Health). */
  total?: { label: string; cents: number };
  /** A quiet row after the total, not part of the sum. */
  foot?: { label: string; cents: number };
  /** A sentence under the list. */
  note?: string;
}

export const EXPLAIN_PARTS_SHOWN = 4;
export function visibleParts(line: ExplainLine): { shown: ExplainPart[]; more: number } {
  const all = line.parts ?? [];
  return { shown: all.slice(0, EXPLAIN_PARTS_SHOWN), more: Math.max(0, all.length - EXPLAIN_PARTS_SHOWN) };
}
