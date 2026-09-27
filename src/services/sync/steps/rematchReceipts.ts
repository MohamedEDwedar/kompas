import type { Db } from '@/data/db';
import { linkReceipt, listUnlinkedReceipts } from '@/data/repos/receipts';
import { listDebitsAround } from '@/data/repos/transactions';
import { matchReceipt, MATCH_WINDOW_DAYS } from '@/match/receipt';
import { sourceById } from '@/integrations/receipts/registry';

// After new rows land: every receipt without a transaction gets another try against the debits around its
// date (a photo is often scanned before the bank row arrives).
export async function rematchReceipts(db: Db, now: Date): Promise<{ linked: number }> {
  let linked = 0;
  for (const r of await listUnlinkedReceipts(db)) {
    const day = r.purchasedAt.slice(0, 10); // an imported receipt may carry a time
    const m = matchReceipt({ ...r, purchasedAt: day, aliases: sourceById(r.source)?.merchantAliases }, await listDebitsAround(db, day, MATCH_WINDOW_DAYS), now);
    if (m.transactionId == null) continue;
    await linkReceipt(db, r.id, m.transactionId, m.confidence);
    linked++;
  }
  return { linked };
}
