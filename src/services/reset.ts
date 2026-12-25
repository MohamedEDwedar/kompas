import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { listBankConnections } from '@/data/repos/banks';
import { listMailAccounts } from '@/data/repos/mail';
import { afterLiabilityChange } from '@/data/repos/liabilityLedger';
import { endCommitmentSplits } from '@/data/repos/split';
import { getClock } from '@/lib/clock';
import { disconnect } from '@/integrations/bank/connect';
import { clearCredentials } from '@/integrations/bank/credentials';
import { defaultAggregator } from '@/integrations/bank/registry';
import { receiptSources } from '@/integrations/receipts/registry';
import { descriptorOf } from '@/integrations/receipts/descriptors';
import { secretStore } from '@/integrations/secrets/registry';
import { secretKey } from '@/integrations/secrets/keys';
import { clearLogFiles } from '@/lib/logStore';
import { log } from '@/lib/log';
import { pendingConnectKey } from '@/integrations/bank/keys';
import { disconnectMailbox } from '@/integrations/mail/oauth';
import { deleteReceiptPhotos } from '@/integrations/images/registry';
import { clearHousehold } from '@/sharing/repo';

// Settings → Reset data (Oct 2026, owner request): start over per area or all at once. Each step leaves a consistent
// database on its own (no db.transaction: src/data/demo/seed.ts explains the driver trap), so an interrupted reset
// finishes when it is run again. Foreign keys are cleared before the rows they point at go.
export type ResetArea = 'transactions' | 'banks' | 'shops' | 'plan' | 'receipts' | 'mail';
export const RESET_AREAS: ResetArea[] = ['transactions', 'banks', 'shops', 'plan', 'receipts', 'mail'];

const run = (db: Db, statements: ReturnType<typeof sql>[]) => statements.reduce<Promise<unknown>>((p, s) => p.then(() => db.run(s)), Promise.resolve());
const dropSettings = (db: Db, ...patterns: string[]) => run(db, patterns.map((p) => sql`delete from settings where key like ${p}`));

/** Every bank and imported row, and what was worked out from them (closed periods, scores, alerts). */
async function resetTransactions(db: Db) {
  await run(db, [
    sql`update receipts set transaction_id = null`,
    sql`update purchases set transaction_id = null`, // a shared one finds its row again after an import (relinkSharedPurchases)
    sql`update share_settlements set transaction_id = null`, // the settle-up itself stays; matchSettlements looks for its credit again
    sql`update wishlist set transaction_id = null`,
    sql`update liability_purchases set transaction_id = null`,
    sql`delete from liability_payments`,
    sql`delete from transactions`,
    sql`delete from sync_runs`,
    sql`delete from health_scores`,
    sql`delete from cycles`,
    sql`delete from alerts`,
  ]);
  await dropSettings(db, 'lastSyncAt', 'firstImportAt');
  // Each liability's balance is worked out again from what is left (a payment that went with its bank row is no longer counted).
  for (const [id] of (await db.values<[number]>(sql`select id from liabilities`)) as [number][]) await afterLiabilityChange(db, id, getClock()());
}

/** The bank links (the session is forgotten here; the bank lets it lapse), the accounts and their rows. */
async function resetBanks(db: Db) {
  // ponytail: no aggregator here, so the session is not revoked remotely; it expires on its own.
  for (const c of await listBankConnections(db)) await disconnect(db, null, c.id);
  await resetTransactions(db);
  await run(db, [sql`update goals set savings_account_id = null`, sql`delete from accounts`]);
  await dropSettings(db, 'bank.calls.%', pendingConnectKey());
}

/** Shop names, merges and what Kompas learned; every row the owner did not file opens again for the classifier. */
async function resetShops(db: Db) {
  await run(db, [
    sql`update commitments set merchant_rule_id = null`,
    sql`update income_sources set merchant_rule_id = null`,
    sql`update liabilities set merchant_rule_id = null`,
    sql`delete from merchant_rules`,
    sql`delete from merchant_aliases`,
    sql`delete from store_variants`,
    sql`delete from store_pair_decisions`,
    sql`delete from corrections`,
    sql`update transactions set merchant_key = '', display_name = null, category_id = null, subcategory_id = null, category_source = null, prompt_version = null, needs_review = 0
      where category_source is null or category_source <> 'manual'`,
  ]);
  await dropSettings(db, 'store.%', 'storeInsight:%');
}

/** Fixed costs, income, budgets, set-asides, goals, debts, wishes, cash notes and shopping lists (with their word links and price quotes); the payday too. */
async function resetPlan(db: Db) {
  await endCommitmentSplits(db, getClock()()); // first: a split that outlives its cost keeps the partner paying a share of it for ever
  await run(db, [
    sql`update transactions set commitment_id = null, income_source_id = null`,
    sql`delete from liability_payments`,
    sql`delete from liability_purchases`,
    sql`delete from liabilities`,
    sql`delete from commitments`,
    sql`delete from income_sources`,
    sql`delete from budgets`,
    sql`update calendar_events set provision_id = null`,
    sql`delete from provisions`,
    sql`delete from calendar_events where seeded = 0`,
    sql`delete from goals`,
    sql`delete from wishlist`,
    sql`delete from shopping_items`,
    sql`delete from shopping_lists`,
    sql`delete from shopping_word_links`,
    sql`delete from price_quotes`,
    sql`delete from price_verdicts`,
    sql`delete from cash_log`,
    sql`delete from alerts`,
  ]);
  await dropSettings(db, 'payday', 'paydayBannerDismissed', 'householdType', 'nibud.%', 'recurring.%', 'liability.%', 'paylater.%', 'list.skipped.%', 'invoice.%');
}

/** Every store sign-in (its tokens go with the logout) and the source rows; a store that cannot log out is logged and skipped. */
async function forgetReceiptSources(db: Db) {
  for (const s of receiptSources()) {
    if (descriptorOf(s.id)?.kind !== 'store') continue;
    await s.logout().catch((e) => log.warn('reset: store logout failed', { source: s.id, error: String(e) }));
  }
  await db.run(sql`delete from receipt_sources`);
}

// A price check keeps the receipt lines it found for up to 30 days (price_quotes): they go with the receipts. The next check finds what is left.
const FORGET_PAID_PRICES = sql`delete from price_quotes where kind = 'receipt'`;

// Which refunds were applied or asked is remembered in their rows. Kept without the receipts they were about, a refund mail read again
// beside its order would count as known, and the order in full.
const FORGET_REFUNDS = sql`delete from alerts where kind in ('refund_received', 'refund_match_question')`;

/** Receipts with their lines and photo files; the store sign-ins and the logs go too (a sync would refill them). */
async function resetReceipts(db: Db) {
  await forgetReceiptSources(db);
  const photos = ((await db.values<[string]>(sql`select image_path from receipts where image_path is not null`)) as [string][]).map((r) => r[0]);
  await run(db, [
    sql`update shopping_items set receipt_item_id = null, paid_cents = null`,
    sql`update transactions set receipt_id = null`,
    sql`update purchases set receipt_id = null`,
    // A pay-later order's spend row (receipt:<id>) goes with its receipt; the debt lets go of both first.
    sql`update liability_purchases set transaction_id = null where transaction_id in (select id from transactions where dedupe_hash like 'receipt:%')`,
    sql`update liability_purchases set receipt_id = null`,
    sql`update receipts set transaction_id = null where transaction_id in (select id from transactions where dedupe_hash like 'receipt:%')`,
    sql`delete from transactions where dedupe_hash like 'receipt:%'`,
    sql`delete from receipt_items`,
    sql`delete from receipts`,
    FORGET_PAID_PRICES,
    FORGET_REFUNDS,
  ]);
  await dropSettings(db, 'receipt.dismissed.%', 'receipt.cancelled.%');
  await deleteReceiptPhotos(...photos); // failures (already gone, or web) are logged there
  clearLogFiles();
}

/** The mailboxes (their tokens and seen messages), the senders, and the orders and to-dos read from mail. */
async function resetMail(db: Db) {
  for (const a of await listMailAccounts(db)) await disconnectMailbox(db, a.id);
  await run(db, [
    sql`delete from tasks`,
    // The to-dos' reminders go with them, shown or not: a tap on one would open nothing.
    sql`delete from alerts where kind in ('task_urgent', 'appointment_soon', 'agenda_alert')`,
    sql`delete from mail_messages`,
    sql`delete from mail_senders where seeded = 0`,
    sql`update mail_senders set status = 'proposed', message_count = 0, mail_account_id = null`,
    // An order e-mail is a receipt (C1): the mail receipts go with their mailbox, with a pay-later order's spend row; the owner's tombstones stay.
    sql`update liability_purchases set transaction_id = null, receipt_id = null where receipt_id in (select id from receipts where source = 'mail')`,
    sql`update receipts set transaction_id = null where source = 'mail'`,
    sql`delete from transactions where dedupe_hash in (select 'receipt:' || id from receipts where source = 'mail')`,
    sql`update transactions set receipt_id = null where receipt_id in (select id from receipts where source = 'mail')`,
    sql`delete from receipt_items where receipt_id in (select id from receipts where source = 'mail')`,
    sql`delete from receipts where source = 'mail'`,
    FORGET_PAID_PRICES,
    FORGET_REFUNDS,
  ]);
  await dropSettings(db, 'mailTriage%', 'receipt.cancelled.%');
}

const STEPS: Record<ResetArea, (db: Db) => Promise<void>> = { transactions: resetTransactions, banks: resetBanks, shops: resetShops, plan: resetPlan, receipts: resetReceipts, mail: resetMail };

export async function resetArea(db: Db, area: ResetArea): Promise<void> {
  await STEPS[area](db);
}

/**
 * Everything back to a first run: every area, the chat and the AI log, the bank application and the backup passphrase. The AI keys
 * and settings, language and theme stay; so do the settings of the translation, because its key stays: the names that never leave
 * the phone, "As received" and the count of the month (privateNames.ts).
 */
export async function resetEverything(db: Db): Promise<void> {
  for (const area of ['mail', 'receipts', 'plan', 'shops', 'banks'] as const) await resetArea(db, area);
  await clearCredentials(defaultAggregator({}));
  await secretStore().delete(secretKey.backupPassphrase);
  await clearHousehold(db); // before the settings delete: it reads the household row to know which keys to drop
  await run(db, [
    sql`delete from purchase_items`,
    sql`delete from purchases`,
    sql`delete from chat_messages`,
    sql`delete from llm_calls`,
    sql`delete from item_kind_cache`,
    sql`delete from settings where key not like 'ai.%' and key not like 'translate.%' and key not in ('lang', 'themeMode', 'digits')`,
  ]);
}
