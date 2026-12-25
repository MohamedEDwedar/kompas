import type { Db } from '@/data/db';
import { and, eq, gt, isNull, min } from 'drizzle-orm';
import { mailAccounts, mailMessages } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { classifyPending } from '@/integrations/receipts/classify';
import { checkListsFromReceipts } from '@/services/shopping/checkOff';
import { translateProducts } from '@/integrations/receipts/productNames';
import { log } from '@/lib/log';
import { rekeyCardRows } from './rekeyCardRows';
import { repairListNames } from './repairListNames';
import { repairListStores } from './repairListStores';
import { repairStoreReceipts } from './repairStoreReceipts';
import { repairNameNorm } from './repairNameNorm';
import { repairFixedTypes } from './repairFixedTypes';
import { recalcOutstanding, repairOutstanding } from './repairOutstanding';
import { repairConsentKeys } from './repairConsentKeys';
import { repairPayLater } from './repairPayLater';
import { repairCancelled } from './repairCancelled';
import { repairTypicalDay } from './repairTypicalDay';

export const MAIL_RETRY_MARKER = 'mail.retryErrors.v1';

/** Mail marked 'error' by an outage (no purchase came out of it) is read again once; a truly broken mail is marked 'error' again. */
export async function retryMailErrors(db: Db): Promise<void> {
  if ((await getSetting<string>(db, MAIL_RETRY_MARKER)) === 'done') return;
  const stuck = and(eq(mailMessages.classification, 'error'), isNull(mailMessages.purchaseId));
  // A sync lists from last_sync on, so each mailbox goes back to its oldest stuck mail (the listing skips what is already read).
  const oldest = await db.select({ id: mailMessages.mailAccountId, at: min(mailMessages.receivedAt) }).from(mailMessages).where(stuck).groupBy(mailMessages.mailAccountId);
  for (const o of oldest) if (o.at) await db.update(mailAccounts).set({ lastSync: o.at }).where(and(eq(mailAccounts.id, o.id), gt(mailAccounts.lastSync, o.at)));
  await db.update(mailMessages).set({ classification: null, processedAt: null }).where(stuck);
  await setSetting(db, MAIL_RETRY_MARKER, 'done');
}

/**
 * Shops repair: the one-time repairs, in order — the card rows' old keys (bounded per call), then the stored store
 * receipts; each no-ops once its marker is set. A failing re-key does not hold up the receipt repair; its error is
 * thrown afterwards so the step shows as failed in Diagnose. Replaced lines are classified again, then their new
 * products named in the app's languages.
 */
export async function runRepairs(db: Db, now: Date): Promise<{ receipts: number; rekeyed: number; plan?: true; cycles?: 1 }> {
  let failed: unknown;
  await repairListStores(db, now).catch((e) => log.warn('lists.stores repair failed', String(e).slice(0, 120))); // cheap, once; never holds the others up
  await repairNameNorm(db).catch((e) => log.warn('nameNorm repair failed', String(e).slice(0, 120))); // cheap, once
  await repairFixedTypes(db).catch((e) => log.warn('fixed types repair failed', String(e).slice(0, 120))); // cheap, once
  await repairOutstanding(db, now).catch((e) => log.warn('outstanding repair failed', String(e).slice(0, 120))); // once: open pay-later questions applied, liabilities derived
  await repairConsentKeys(db, now).catch((e) => log.warn('consent keys repair failed', String(e).slice(0, 120))); // cheap, once
  // Before the mail step: an order read again after a reset then finds its debt as recordOrderDebt expects it.
  const paidLater = await repairPayLater(db, now).catch((e) => { log.warn('pay later repair failed', String(e).slice(0, 120)); return { transactions: 0, plan: false }; }); // once
  const cancelled = await repairCancelled(db, now).catch((e) => { log.warn('cancelled orders repair failed', String(e).slice(0, 120)); return { orders: 0, plan: false }; }); // once
  // After them: what is owed on the debts as they are now.
  const owed = await recalcOutstanding(db, now).catch((e) => { log.warn('outstanding recalculation failed', String(e).slice(0, 120)); return false; }); // once
  const days = await repairTypicalDay(db, now).catch((e) => { log.warn('typical day repair failed', String(e).slice(0, 120)); return { plan: false, payday: false }; }); // once
  await retryMailErrors(db).catch((e) => log.warn('mail retry repair failed', String(e).slice(0, 120)));
  await repairListNames(db, now).catch((e) => log.warn('lists.names repair failed', String(e).slice(0, 120))); // cheap, once
  const k = await rekeyCardRows(db).catch((e) => { failed = e; return { rows: 0 }; });
  const r = await repairStoreReceipts(db, { now });
  if (r.repaired) {
    const classified = await classifyPending(db).catch((e) => { log.warn('receipts.classify failed', String(e).slice(0, 120)); return { receiptIds: [] as number[] }; });
    await checkListsFromReceipts(db, classified.receiptIds, now).catch((e) => log.warn('receipts.listcheck failed', String(e).slice(0, 120)));
    await translateProducts(db).catch((e) => log.warn('receipts.translate failed', String(e).slice(0, 120)));
  }
  const counts = { receipts: r.repaired, rekeyed: k.rows + paidLater.transactions + cancelled.orders, ...((paidLater.plan || cancelled.plan || owed || days.plan) && { plan: true as const }), ...(days.payday && { cycles: 1 as const }) };
  // The error carries what the step did, so the sync still refreshes the screens it changed.
  if (failed) throw Object.assign(failed instanceof Error ? failed : new Error(String(failed)), { counts });
  return counts;
}
