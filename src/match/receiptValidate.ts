import { descriptorOf } from '@/integrations/receipts/descriptors';
import type { ParsedReceipt } from '@/integrations/receipts/schema';

// The §27.3 validation ladder (pure): (a) the lines sum to the total within 5 cents → parsed; (b) off by
// exactly one line's amount → that line needs review; (c) otherwise retry once with a hint; (d) then needs
// review. A price is never adjusted to force the sum.
export type Validation =
  | { status: 'parsed' }
  | { status: 'needs_review'; reason: 'sum_mismatch' | 'one_line_off' | 'date_invalid' | 'no_items'; lineIndex?: number; diffCents: number }
  | { status: 'retry'; hint: string };

// Σ line totals; discount and returned-deposit lines are negative and count as they are.
export function itemSum(items: ParsedReceipt['items']): number {
  return items.reduce((a, i) => a + i.line_total_cents, 0);
}

const euros = (c: number) => `${Math.floor(Math.abs(c) / 100)},${String(Math.abs(c) % 100).padStart(2, '0')}`;

export function validateReceipt(r: ParsedReceipt, now: Date, attempt: 1 | 2): Validation {
  if (!r.items.length) return { status: 'needs_review', reason: 'no_items', diffCents: r.total_cents };
  if (r.purchased_at) {
    const age = (now.getTime() - new Date(`${r.purchased_at}T12:00:00`).getTime()) / 86_400_000;
    if (Number.isNaN(age) || age > 400 || age < -1) return { status: 'needs_review', reason: 'date_invalid', diffCents: 0 };
  }
  const diff = itemSum(r.items) - r.total_cents;
  if (Math.abs(diff) <= 5) return { status: 'parsed' };
  const idx = r.items.findIndex((i) => Math.abs(i.line_total_cents - diff) <= 5);
  if (idx >= 0) return { status: 'needs_review', reason: 'one_line_off', lineIndex: idx, diffCents: Math.abs(diff) };
  if (attempt === 1) return { status: 'retry', hint: `The items you returned sum to ${euros(itemSum(r.items))} but the total is ${euros(r.total_cents)}; re-read the receipt and fix` };
  return { status: 'needs_review', reason: 'sum_mismatch', diffCents: Math.abs(diff) };
}

// Auto-record: a validation problem is never a status. It is kept on the receipt as a quiet note, stored as JSON.
export type CheckNote = { reason: 'sum_mismatch' | 'one_line_off' | 'date_invalid' | 'no_items'; diffCents: number };

export const noteOf = (v: Validation): CheckNote | null => (v.status === 'needs_review' ? { reason: v.reason, diffCents: v.diffCents } : null);

export const parseCheckNote = (s: string | null): CheckNote | null => {
  try { const n = s ? JSON.parse(s) : null; return n && typeof n.diffCents === 'number' ? n : null; } catch { return null; }
};

type Lines = { total_cents: number; items: { line_total_cents: number; discount_cents: number }[] };
/**
 * The one rule that decides a receipt's sum note, from its total and lines. A store receipt counts a line minus its
 * discount, tolerance 5 cents or 1 % (shops repair: a bigger gap was misread); a photo follows the scan ladder's itemSum
 * (discounts are negative lines, 5 cents). Used at insert and again when the owner edits a line.
 */
export function sumNote(kind: 'store' | 'photo', r: Lines): { reason: 'sum_mismatch'; diffCents: number } | null {
  const sum = r.items.reduce((s, i) => s + i.line_total_cents - (kind === 'store' ? i.discount_cents : 0), 0);
  const diff = Math.abs(sum - r.total_cents);
  const tolerance = kind === 'store' ? Math.max(5, Math.round(Math.abs(r.total_cents) * 0.01)) : 5;
  return diff <= tolerance ? null : { reason: 'sum_mismatch', diffCents: diff };
}

export type ReceiptKind = 'store' | 'photo';
/** Which of the two checks a receipt's source follows: a shop's own receipt, or a photo, mail or hand-typed one. */
export const checkKindOf = (source: string): ReceiptKind => (descriptorOf(source)?.kind === 'store' ? 'store' : 'photo');

/**
 * What one receipt line cost, following the sum check. On a photo, mail or hand-typed receipt the line total as it is
 * (its discounts are lines of their own). On a shop's receipt the total minus the line's discount; a discount line that
 * repeats its own amount is not taken off twice. `paidSql` (data/repos/paid) is the same rule for queries.
 */
export function paidCents(kind: ReceiptKind, lineTotalCents: number, discountCents: number): number {
  return kind === 'store' && discountCents !== -lineTotalCents ? lineTotalCents - discountCents : lineTotalCents;
}
