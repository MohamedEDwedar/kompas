import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { linkReceipt, listReceiptsToMatch, type ReceiptToMatch } from '@/data/repos/receipts';
import { transactions } from '@/data/schema';
import { listDebitsAround } from '@/data/repos/transactions';
import { isIntermediary } from '@/normalise/intermediary';
import { matchReceipt, MATCH_WINDOW_DAYS, type MatchCandidate, type MatchResult } from '@/match/receipt';
import { sourceById } from '@/integrations/receipts/registry';
import { storeKeyForName } from '@/normalise/merchant';
import { addDays } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';
import { linkAlias } from '@/services/stores/identity';

/**
 * The debit of one receipt. An order that a refund lowered before its debit came is looked for by what the shop charged; else by
 * what is left of it (a shop that charges only what it ships), but then by the shop's name only: that amount alone is a stranger's.
 */
function debitOf(r: ReceiptToMatch, around: MatchCandidate[], now: Date, opts: { nameless?: boolean }): { m: MatchResult; totalCents?: number } {
  const look = (totalCents: number) => matchReceipt({ merchant: r.merchant, purchasedAt: r.purchasedAt.slice(0, 10), totalCents, aliases: sourceById(r.source)?.merchantAliases }, around, now, opts); // an imported receipt may carry a time
  const full = look(r.chargedCents);
  if (r.chargedCents === r.totalCents) return { m: full };
  if (full.transactionId != null) return { m: full, totalCents: r.chargedCents };
  const left = look(r.totalCents);
  const byName = left.confidence === 1 || left.alternatives.length > 0;
  return { m: byName ? left : full };
}

// After new rows land: every receipt without a transaction gets another try against the debits around its
// date (a photo is often scanned before the bank row arrives).
// Cash receipts never link, so by default only those of the last HORIZON_DAYS are retried; `full` (after an import) tries them all.
export const HORIZON_DAYS = 60;
// `nameless`: before this run's refunds, an order may also take a new row by its amount alone, so that the refund strikes that row.
export async function rematchReceipts(db: Db, now: Date, opts: { full?: boolean; nameless?: boolean } = {}): Promise<{ linked: number }> {
  let linked = 0;
  const from = opts.full ? undefined : addDays(amsterdamDay(now), -HORIZON_DAYS);
  for (const r of await listReceiptsToMatch(db, from)) {
    const around = await listDebitsAround(db, r.purchasedAt.slice(0, 10), MATCH_WINDOW_DAYS);
    const { m, totalCents } = debitOf(r, around, now, opts);
    if (m.transactionId == null) continue;
    await linkReceipt(db, r.id, m.transactionId, m.confidence, totalCents);
    const tx = around.find((c) => c.id === m.transactionId);
    // A mail receipt linked to a payment service's row (Mollie, Adyen...) renames that row to the shop; its category follows the shop's key at the next categorise pass.
    if (r.source === 'mail' && tx && isIntermediary(tx.counterpartyName ?? tx.displayName ?? '', tx.descriptionRaw ?? '')) {
      await db.update(transactions).set({ displayName: r.merchant, merchantKey: storeKeyForName(r.merchant) }).where(eq(transactions.id, tx.id));
    }
    // Winkels: a receipt whose name agrees with its bank row makes the two keys one store (an amount-only
    // match may be the wrong row, so it joins nothing).
    if (m.confidence === 1 && tx && r.merchant.trim() && !(r.source === 'mail' && isIntermediary(tx.counterpartyName ?? tx.displayName ?? '', tx.descriptionRaw ?? ''))) await linkAlias(db, storeKeyForName(r.merchant), tx.merchantKey, now);
    linked++;
  }
  return { linked };
}
