import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { linkReceipt, listReceiptsToMatch, uncancelOrder, type ReceiptToMatch } from '@/data/repos/receipts';
import { transactions } from '@/data/schema';
import { listDebitsAround } from '@/data/repos/transactions';
import { isIntermediary } from '@/normalise/intermediary';
import { matchReceipt, oneReceiptPerDebit, MATCH_WINDOW_DAYS, type MatchCandidate, type MatchResult } from '@/match/receipt';
import { sourceById } from '@/integrations/receipts/registry';
import { storeKeyForName } from '@/normalise/merchant';
import { addDays, daysBetween } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';
import { linkAlias } from '@/services/stores/identity';

/**
 * The debit of one receipt. An order that a refund lowered before its debit came is looked for by what the shop charged; else by
 * what is left of it (a shop that charges only what it ships), but then by the shop's name only: that amount alone is a stranger's.
 */
function debitOf(r: ReceiptToMatch, around: MatchCandidate[], now: Date, opts: { nameless?: boolean }): { m: MatchResult; named: boolean; totalCents?: number } {
  const look = (totalCents: number) => matchReceipt({ merchant: r.merchant, purchasedAt: r.purchasedAt.slice(0, 10), totalCents, aliases: sourceById(r.source)?.merchantAliases }, around, now, opts); // an imported receipt may carry a time
  const byName = (m: MatchResult) => m.confidence === 1 || m.alternatives.length > 0;
  const full = look(r.chargedCents);
  if (r.chargedCents === r.totalCents) return { m: full, named: byName(full) };
  if (full.transactionId != null) return { m: full, named: byName(full), totalCents: r.chargedCents };
  const left = look(r.totalCents);
  return byName(left) ? { m: left, named: true } : { m: full, named: false };
}

// After new rows land: every receipt without a transaction gets another try against the debits around its
// date (a photo is often scanned before the bank row arrives).
// Cash receipts never link, so by default only those of the last HORIZON_DAYS are retried: the 90 days a first connect reads (mail and
// stores) and the days a debit may be off. `full` (after an import, or older bank rows) tries them all.
export const HORIZON_DAYS = 90 + MATCH_WINDOW_DAYS;
// `nameless`: before this run's refunds, an order may also take a new row by its amount alone, so that the refund strikes that row.
export async function rematchReceipts(db: Db, now: Date, opts: { full?: boolean; nameless?: boolean } = {}): Promise<{ linked: number }> {
  let linked = 0;
  const from = opts.full ? undefined : addDays(amsterdamDay(now), -HORIZON_DAYS);
  const all = await listReceiptsToMatch(db, from);
  // An order that was cancelled comes after the others: the same ordered again has the first claim on a debit. It takes one that names its
  // shop only; the amount alone says too little about an order that was off.
  const ownRow = (r: ReceiptToMatch, tx: MatchCandidate, named: boolean) => !r.cancelled || named || storeKeyForName(tx.counterpartyName ?? '') === storeKeyForName(r.merchant);
  for (const cancelled of [false, true]) {
    let open = all.filter((r) => r.cancelled === cancelled);
    // Every receipt says which debit it would take, then each debit goes to one of them; the others look again among what is left.
    while (open.length) {
      const tries = [];
      for (const r of open) {
        const around = await listDebitsAround(db, r.purchasedAt.slice(0, 10), MATCH_WINDOW_DAYS);
        const d = debitOf(r, around, now, opts);
        const tx = around.find((c) => c.id === d.m.transactionId);
        if (tx && ownRow(r, tx, d.named)) tries.push({ r, tx, ...d, claim: { receiptId: r.id, transactionId: tx.id, named: d.named, gap: Math.abs(daysBetween(r.purchasedAt.slice(0, 10), tx.bookingDate)), placedAt: r.placedAt } });
      }
      const won = new Set(oneReceiptPerDebit(tries.map((t) => t.claim)));
      for (const t of tries) if (won.has(t.claim)) await link(db, t.r, t.tx, t.m.confidence, t.totalCents, now);
      linked += won.size;
      open = won.size ? tries.filter((t) => !won.has(t.claim)).map((t) => t.r) : [];
    }
  }
  return { linked };
}

async function link(db: Db, r: ReceiptToMatch, tx: MatchCandidate, confidence: number, totalCents: number | undefined, now: Date): Promise<void> {
  if (r.cancelled) await uncancelOrder(db, r.id); // charged after all: first, so that a stop here leaves an order that waits for its debit
  await linkReceipt(db, r.id, tx.id, confidence, totalCents);
  const paidThrough = r.source === 'mail' && isIntermediary(tx.counterpartyName ?? tx.displayName ?? '', tx.descriptionRaw ?? '');
  // A mail receipt linked to a payment service's row (Mollie, Adyen...) renames that row to the shop; its category follows the shop's key at the next categorise pass.
  if (paidThrough) await db.update(transactions).set({ displayName: r.merchant, merchantKey: storeKeyForName(r.merchant) }).where(eq(transactions.id, tx.id));
  // Winkels: a receipt whose name agrees with its bank row makes the two keys one store (an amount-only
  // match may be the wrong row, so it joins nothing).
  else if (confidence === 1 && r.merchant.trim()) await linkAlias(db, storeKeyForName(r.merchant), tx.merchantKey, now);
}
