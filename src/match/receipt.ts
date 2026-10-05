// Receipt → bank debit matching (phone spec §9.1). Pure — the rematch step in the sync feeds it rows.
import { normaliseName } from '@/normalise/merchant';
import { levenshtein } from '@/normalise/item';
import { amsterdamDay } from '@/lib/dates';
import { daysBetween } from '@/lib/dateMath';
import { isIntermediary } from '@/normalise/intermediary';

export interface MatchCandidate { id: number; bookingDate: string; amountCents: number; merchantKey: string; displayName: string | null; receiptId: number | null; counterpartyName?: string | null; descriptionRaw?: string }
export interface MatchResult { transactionId: number | null; confidence: 0 | 0.6 | 1; alternatives: number[] }

export const MATCH_WINDOW_DAYS = 3;
const NONE: MatchResult = { transactionId: null, confidence: 0, alternatives: [] };

function sameName(a: string, b: string): boolean {
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a) || levenshtein(a, b) <= 2;
}
// The bank side's name: the `name:` key, else (an IBAN key) the display name.
function merchantMatches(receiptName: string, c: MatchCandidate): boolean {
  const key = c.merchantKey.startsWith('name:') ? c.merchantKey.slice(5) : '';
  return sameName(receiptName, key) || (c.displayName != null && sameName(receiptName, normaliseName(c.displayName)));
}

// Phase 7: a store's aliases (its receipt source's merchantAliases) name its bank rows too — as whole words, so
// "AH" matches "AH 1633" but not a name that merely contains the letters.
function aliasMatches(aliases: string[], c: MatchCandidate): boolean {
  const names = [c.merchantKey.startsWith('name:') ? c.merchantKey.slice(5) : '', c.displayName ? normaliseName(c.displayName) : ''].filter(Boolean).map((n) => ` ${n} `);
  return aliases.some((a) => { const w = ` ${normaliseName(a)} `; return w.trim() !== '' && names.some((n) => n.includes(w)); });
}

// An intermediary's row (Mollie, Adyen, PayPal...) names the shop in its description, not in its name.
function intermediaryNames(receiptName: string, c: MatchCandidate): boolean {
  return receiptName !== '' && c.descriptionRaw != null && isIntermediary(c.counterpartyName ?? c.displayName ?? '', c.descriptionRaw) && normaliseName(c.descriptionRaw).includes(receiptName);
}

export function matchReceipt(r: { merchant: string; purchasedAt: string | null; totalCents: number; aliases?: string[] }, candidates: MatchCandidate[], now: Date): MatchResult {
  const day = r.purchasedAt?.slice(0, 10) ?? amsterdamDay(now);
  const gap = (c: MatchCandidate) => Math.abs(daysBetween(day, c.bookingDate));
  const pool = candidates.filter((c) => c.receiptId == null && c.amountCents < 0 && Math.abs(-c.amountCents - r.totalCents) <= 1 && gap(c) <= MATCH_WINDOW_DAYS);
  const name = normaliseName(r.merchant);
  const named = pool.filter((c) => merchantMatches(name, c) || aliasMatches(r.aliases ?? [], c) || intermediaryNames(name, c));
  if (named.length === 1) return { transactionId: named[0].id, confidence: 1, alternatives: [] };
  if (named.length > 1) {
    // Nearest date first; on a tie the later booking.
    const [best, ...rest] = [...named].sort((a, b) => gap(a) - gap(b) || b.bookingDate.localeCompare(a.bookingDate) || b.id - a.id);
    return { transactionId: best.id, confidence: 0.6, alternatives: rest.map((c) => c.id) };
  }
  if (pool.length === 1) return { transactionId: pool[0].id, confidence: 0.6, alternatives: [] };
  return NONE;
}
