import type { Db } from '@/data/db';
import { and, eq, isNull } from 'drizzle-orm';
import { mailMessages } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { classifyPending } from '@/integrations/receipts/classify';
import { checkListsFromReceipts } from '@/services/shopping/checkOff';
import { translateProducts } from '@/integrations/receipts/productNames';
import { log } from '@/lib/log';
import { rekeyCardRows } from './rekeyCardRows';
import { repairListStores } from './repairListStores';
import { repairStoreReceipts } from './repairStoreReceipts';

export const MAIL_RETRY_MARKER = 'mail.retryErrors.v1';

/** Mail marked 'error' by an outage (no purchase came out of it) is read again once; a truly broken mail is marked 'error' again. */
export async function retryMailErrors(db: Db): Promise<void> {
  if ((await getSetting<string>(db, MAIL_RETRY_MARKER)) === 'done') return;
  await db.update(mailMessages).set({ classification: null, processedAt: null }).where(and(eq(mailMessages.classification, 'error'), isNull(mailMessages.purchaseId)));
  await setSetting(db, MAIL_RETRY_MARKER, 'done');
}

/**
 * Shops repair: the one-time repairs, in order — the card rows' old keys (bounded per call), then the stored store
 * receipts; each no-ops once its marker is set. A failing re-key does not hold up the receipt repair; its error is
 * thrown afterwards so the step shows as failed in Diagnose. Replaced lines are classified again, then their new
 * products named in the app's languages.
 */
export async function runRepairs(db: Db, now: Date): Promise<{ receipts: number; rekeyed: number }> {
  let failed: unknown;
  await repairListStores(db, now).catch((e) => log.warn('lists.stores repair failed', String(e).slice(0, 120))); // cheap, once; never holds the others up
  await retryMailErrors(db).catch((e) => log.warn('mail retry repair failed', String(e).slice(0, 120)));
  const k = await rekeyCardRows(db).catch((e) => { failed = e; return { rows: 0 }; });
  const r = await repairStoreReceipts(db, { now });
  if (r.repaired) {
    const classified = await classifyPending(db).catch((e) => { log.warn('receipts.classify failed', String(e).slice(0, 120)); return { receiptIds: [] as number[] }; });
    await checkListsFromReceipts(db, classified.receiptIds, now).catch((e) => log.warn('receipts.listcheck failed', String(e).slice(0, 120)));
    await translateProducts(db).catch((e) => log.warn('receipts.translate failed', String(e).slice(0, 120)));
  }
  const counts = { receipts: r.repaired, rekeyed: k.rows };
  // The error carries what the step did, so the sync still refreshes the screens it changed.
  if (failed) throw Object.assign(failed instanceof Error ? failed : new Error(String(failed)), { counts });
  return counts;
}
