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

// The amount alone says too little about a row without a key: a new one that post-processing still has to name (the same sync does that,
// and matches again), a cash withdrawal, or a transfer to an own account. A payment service's new row does not wait: the shop's name it
// gets from the order has to be there before it is categorised.
const hasPayee = (c: MatchCandidate) => /^(name|iban):/.test(c.merchantKey) || (c.merchantKey === '' && isIntermediary(c.counterpartyName ?? c.displayName ?? '', c.descriptionRaw ?? ''));

/** `nameless`: the amount alone may also take a new row that has no key yet (rematchReceipts says when). */
export function matchReceipt(r: { merchant: string; purchasedAt: string | null; totalCents: number; aliases?: string[] }, candidates: MatchCandidate[], now: Date, opts: { nameless?: boolean } = {}): MatchResult {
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
  if (pool.length === 1 && (hasPayee(pool[0]) || (opts.nameless && pool[0].merchantKey === ''))) return { transactionId: pool[0].id, confidence: 0.6, alternatives: [] };
  return NONE;
}

/** One receipt's choice of a debit. `named`: the bank row names the shop, else only its amount fits; `gap`: days between the two. */
export interface Claim { receiptId: number; transactionId: number; named: boolean; gap: number; placedAt: string }

/**
 * Of the receipts that would take the same debit, the one it goes to: a name before a lone amount, then the nearest day, then the order
 * placed last (one that was cancelled is older than the one that replaced it). Two that both have the amount only: neither.
 */
export function oneReceiptPerDebit(claims: Claim[]): Claim[] {
  const byDebit = new Map<number, Claim[]>();
  for (const c of claims) byDebit.set(c.transactionId, [...(byDebit.get(c.transactionId) ?? []), c]);
  return [...byDebit.values()].flatMap((rivals) => {
    const [best, second] = [...rivals].sort((a, b) => Number(b.named) - Number(a.named) || a.gap - b.gap || b.placedAt.localeCompare(a.placedAt) || b.receiptId - a.receiptId);
    return !best.named && second ? [] : [best];
  });
}
