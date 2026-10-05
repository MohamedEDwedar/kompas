import { sql } from 'drizzle-orm';
import { monthsAgo } from '@/lib/dateMath';
import type { Db } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { deleteReceiptPhotos } from '@/integrations/images/registry';

// Settings → Backup → Keep history (Oct 2026, UI spec §5.27): transactions, receipts and purchases older than the
// chosen window leave the phone. Fixed costs, income, rules, shops and contracts stay; a backup keeps the rest.
export type KeepHistory = '1y' | '2y' | 'all';
export const KEEP_HISTORY = 'history.keep';

/** The first day kept (ISO date), or null when everything is kept. */
export function historyCutoff(keep: KeepHistory, now: Date): string | null {
  if (keep === 'all') return null;
  return monthsAgo(now, keep === '1y' ? 12 : 24);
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
  await db.run(sql`update liability_purchases set receipt_id = null where receipt_id in ${oldReceipts}`);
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

/** Sync runs and LLM calls are diagnostics only: rows older than this go. */
export const DIAGNOSTICS_DAYS = 90;
export async function pruneDiagnostics(db: Db, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - DIAGNOSTICS_DAYS * 86_400_000).toISOString();
  await db.run(sql`delete from sync_runs where started_at < ${cutoff}`);
  await db.run(sql`delete from llm_calls where created_at < ${cutoff}`);
}

/** After an import or a sync, and when the owner shortens the window: applies the stored choice. */
export async function applyKeepHistory(db: Db, now: Date): Promise<number> {
  await pruneDiagnostics(db, now); // whatever the window: diagnostics are not history the owner keeps
  const cutoff = historyCutoff((await getSetting<KeepHistory>(db, KEEP_HISTORY)) ?? 'all', now);
  if (!cutoff) return 0;
  const r = await pruneHistory(db, cutoff);
  await deleteReceiptPhotos(...r.imagePaths); // failures (already gone, or web) are logged there
  return r.transactions + r.receipts + r.purchases;
}
