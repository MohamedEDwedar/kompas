import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { receiptImageFiles } from '@/integrations/receipts/capture';
import { platform } from '@/services/backup/platform';
import { log } from '@/lib/log';

// Settings → Backup → Keep history (Oct 2026, UI spec §5.27): transactions, receipts and purchases older than the
// chosen window leave the phone. Fixed costs, income, rules, shops and contracts stay; a backup keeps the rest.
export type KeepHistory = '1y' | '2y' | 'all';
export const KEEP_HISTORY = 'history.keep';

/** The first day kept (ISO date), or null when everything is kept. */
export function historyCutoff(keep: KeepHistory, now: Date): string | null {
  if (keep === 'all') return null;
  const d = new Date(now);
  d.setFullYear(d.getFullYear() - (keep === '1y' ? 1 : 2));
  return d.toISOString().slice(0, 10);
}

/**
 * Deletes everything dated before `cutoff`. References from rows that stay (a wish, a pay-later purchase, a
 * newer receipt) are cleared, not followed. Returns the photo paths of the deleted receipts.
 */
export async function pruneHistory(db: Db, cutoff: string): Promise<{ transactions: number; receipts: number; purchases: number; imagePaths: string[] }> {
  const imagePaths = ((await db.values<[string]>(sql`select image_path from receipts where purchased_at < ${cutoff} and image_path is not null`)) as [string][]).map((r) => r[0]);
  const oldReceipts = sql`(select id from receipts where purchased_at < ${cutoff})`;
  const oldPurchases = sql`(select id from purchases where purchased_at < ${cutoff})`;
  const oldTx = sql`(select id from transactions where booking_date < ${cutoff})`;
  const [[transactions, receipts, purchases]] = (await db.values<[number, number, number]>(sql`select
    (select count(*) from transactions where booking_date < ${cutoff}), (select count(*) from receipts where purchased_at < ${cutoff}),
    (select count(*) from purchases where purchased_at < ${cutoff})`)) as [number, number, number][];
  const counts = { transactions, receipts, purchases };
  // No db.transaction (src/data/demo/seed.ts explains the driver trap): each step leaves a consistent database,
  // so an interrupted prune finishes on the next run.
  await db.run(sql`update transactions set receipt_id = null where receipt_id in ${oldReceipts}`);
  await db.run(sql`update purchases set receipt_id = null where receipt_id in ${oldReceipts}`);
  await db.run(sql`delete from receipt_items where receipt_id in ${oldReceipts}`);
  await db.run(sql`delete from receipts where purchased_at < ${cutoff}`);
  await db.run(sql`delete from purchase_items where purchase_id in ${oldPurchases}`);
  await db.run(sql`delete from purchases where purchased_at < ${cutoff}`);
  await db.run(sql`update receipts set transaction_id = null where transaction_id in ${oldTx}`);
  await db.run(sql`update purchases set transaction_id = null where transaction_id in ${oldTx}`);
  await db.run(sql`update wishlist set transaction_id = null where transaction_id in ${oldTx}`);
  await db.run(sql`update liability_purchases set transaction_id = null where transaction_id in ${oldTx}`);
  await db.run(sql`delete from liability_payments where transaction_id in ${oldTx}`);
  await db.run(sql`delete from transactions where booking_date < ${cutoff}`);
  return { ...counts, imagePaths };
}

/** After an import or a sync, and when the owner shortens the window: applies the stored choice. */
export async function applyKeepHistory(db: Db, now: Date): Promise<number> {
  const cutoff = historyCutoff((await getSetting<KeepHistory>(db, KEEP_HISTORY)) ?? 'all', now);
  if (!cutoff) return 0;
  const r = await pruneHistory(db, cutoff);
  for (const uri of r.imagePaths.flatMap(receiptImageFiles)) {
    try {
      platform.deleteFile(uri);
    } catch (e) {
      log.warn('history: photo delete failed', String(e)); // already gone, or web (no files)
    }
  }
  return r.transactions + r.receipts + r.purchases;
}
