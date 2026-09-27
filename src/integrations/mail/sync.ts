import type { Db } from '@/data/db';
import { syncRuns } from '@/data/schema';
import { hasMessage, insertMessage, listMailAccounts, listSenders, markProcessed, updateMailAccount, type MailAccountRow } from '@/data/repos/mail';
import { insertPurchase } from '@/data/repos/purchases';
import { getRules } from '@/data/repos/rules';
import { getSetting, setSetting } from '@/data/repos/settings';
import { raiseAlert } from '@/data/repos/alerts';
import { addDays } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';
import { log } from '@/lib/log';
import { normaliseName } from '@/normalise/merchant';
import { classify, classifyByRules, EXTRACTABLE } from './classify';
import { extract, type Extraction } from './extract';
import { applyInvoice, applyRefund, flagStalePurchases, rematchPurchases } from './match';
import { providers } from './index';
import { tokenFor as defaultTokenFor } from './oauth';
import { discoverSenders, matchesSender } from './senders';
import { MailAuthError, type MailProvider } from './types';
import { liabilitySources } from '@/integrations/liabilities/registry';

// Phase 6c Task 6 (phone spec §25.4, §7 step 3b): read the allow-listed senders' new mail, turn purchases into
// pending purchases, refunds and invoices into their effects, then let the bank rows catch up.
export const MAIL_THROTTLE_MS = 2 * 3600_000;
const FIRST_READ_DAYS = 90;
const DISCOVERY_EVERY_MS = 24 * 3600_000;

export interface MailSyncDeps {
  provider?: MailProvider;
  tokenFor?: (db: Db, accountId: number) => Promise<string>;
  fetchImpl?: typeof fetch; // the LLM's
  /** Task 7: a BNPL purchase feeds its liability. */
  onBnpl?: (db: Db, purchaseId: number, e: Extraction) => Promise<void>;
}

const merchantKeyOf = (merchant: string) => `name:${normaliseName(merchant)}`;

/** One extracted purchase → a pending purchase (and its placeholder row); idempotent per order. */
export async function storePurchase(db: Db, e: Extraction, ref: { messageRef: string; receivedAt: string }, now: Date): Promise<number> {
  const key = merchantKeyOf(e.merchant);
  const purchasedAt = e.purchased_at ?? ref.receivedAt.slice(0, 10);
  const rule = (await getRules(db, [key])).get(key);
  return insertPurchase(db, {
    source: 'mail', merchant: e.merchant, merchantKey: key, orderId: e.order_id, purchasedAt, totalCents: e.total_cents, paymentMethod: e.payment_method,
    categoryId: rule?.categoryId ?? null, messageRef: ref.messageRef, rawJson: JSON.stringify(e), dedupeHash: `mail:${key}|${e.order_id ?? ''}|${e.total_cents}|${purchasedAt}`,
    items: e.items.map((i) => ({ name: i.name, qty: i.qty, lineTotalCents: i.line_total_cents })),
  }, now);
}

async function expire(db: Db, account: MailAccountRow, err: unknown, now: Date) {
  await updateMailAccount(db, account.id, { status: 'expired', lastError: String(err) });
  await raiseAlert(db, { kind: 'mail_account_expired', dedupeKey: `mail_account_expired:${account.id}:${amsterdamDay(now)}`, severity: 'warn', payload: { address: account.display }, scheduleAt: null, route: '/settings/mail' }, now);
}

/** Reads one mailbox. `onlySenderId` (a sender just confirmed) reads that sender's last 90 days. */
export async function syncMail(db: Db, account: MailAccountRow, now: Date, opts: { onlySenderId?: number; since?: string } & MailSyncDeps = {}): Promise<{ fetched: number; stored: number }> {
  const provider = opts.provider ?? providers[account.provider];
  let token: string;
  try {
    token = await (opts.tokenFor ?? defaultTokenFor)(db, account.id);
  } catch (e) {
    if (e instanceof MailAuthError) await expire(db, account, e, now);
    throw e;
  }
  const today = amsterdamDay(now);
  const since = opts.since ?? (opts.onlySenderId != null ? addDays(today, -FIRST_READ_DAYS) : account.lastSync?.slice(0, 10) ?? addDays(today, -FIRST_READ_DAYS));
  const active = (await listSenders(db, 'active')).filter((s) => opts.onlySenderId == null || s.id === opts.onlySenderId);
  if (!active.length) return { fetched: 0, stored: 0 };
  let headers;
  try {
    headers = await provider.listHeaders(token, { since, from: active.map((s) => s.addressPattern) });
  } catch (e) {
    if (e instanceof MailAuthError) await expire(db, account, e, now);
    throw e;
  }
  let stored = 0;
  for (const h of headers) {
    const sender = active.find((s) => matchesSender(s.addressPattern, h.from));
    if (!sender) continue; // belt and braces: never read a sender the owner did not allow
    if (await hasMessage(db, account.id, h.id)) continue;
    const msgId = await insertMessage(db, { mailAccountId: account.id, messageId: h.id, sender: h.from, subject: h.subject, receivedAt: h.receivedAt });
    try {
      const byRules = classifyByRules({ ...h, kindHint: sender.kindHint });
      let message = byRules ? null : await provider.getMessage(token, h.id);
      const cls = byRules ?? await classify(db, { ...h, kindHint: sender.kindHint }, message!.html ?? message!.text, opts);
      if (!EXTRACTABLE.includes(cls)) {
        await markProcessed(db, msgId, cls, null, now.toISOString());
        continue;
      }
      message ??= await provider.getMessage(token, h.id);
      let purchaseId: number | null = null;
      for (const e of await extract(db, message, cls, opts)) {
        if (e.kind === 'refund') await applyRefund(db, e, now);
        else if (e.kind === 'invoice') await applyInvoice(db, e, sender.displayName, now);
        else {
          purchaseId = await storePurchase(db, e, { messageRef: `${account.provider}:${account.id}:${h.id}`, receivedAt: h.receivedAt }, now);
          // A purchase paid with Klarna, Riverty or in3 lands on that provider's liability (Task 7).
          const bnpl = liabilitySources.forPaymentMethod(e.payment_method);
          if (opts.onBnpl) await opts.onBnpl(db, purchaseId, e);
          else if (bnpl) await bnpl.onMailPurchase(db, purchaseId, e, now);
          stored++;
        }
      }
      await markProcessed(db, msgId, cls, purchaseId, now.toISOString());
    } catch (e) {
      // One unreadable mail never stops the rest; the body is gone, only the reference and the error class stay.
      log.warn('mail message failed', { id: h.id, err: String(e).slice(0, 120) });
      await markProcessed(db, msgId, 'error', null, now.toISOString());
    }
  }
  if (opts.onlySenderId == null) {
    const key = `mail.discoveredAt.${account.id}`;
    const last = await getSetting<string>(db, key);
    if (!last || now.getTime() - Date.parse(last) >= DISCOVERY_EVERY_MS) {
      await discoverSenders(db, provider, token, account.id, addDays(today, -FIRST_READ_DAYS)).catch((e) => log.warn('mail discovery failed', String(e)));
      await setSetting(db, key, now.toISOString());
    }
    await updateMailAccount(db, account.id, { lastSync: now.toISOString(), lastError: null, status: 'connected' });
  }
  return { fetched: headers.length, stored };
}

/**
 * The orchestrator's mail step: every connected mailbox at most every 2 h (a pull-to-refresh forces it), then
 * the purchases meet the bank rows already there and the old unmatched ones go to review — also without a
 * mailbox, for purchases added by hand.
 */
export async function runMailStep(db: Db, now: Date, opts: { force?: boolean } & MailSyncDeps = {}): Promise<{ stored: number; matched: number; stale: number }> {
  let stored = 0;
  for (const a of await listMailAccounts(db)) {
    if (a.status !== 'connected') continue;
    if (!opts.force && a.lastSync && now.getTime() - Date.parse(a.lastSync) < MAIL_THROTTLE_MS) continue;
    const startedAt = now.toISOString();
    try {
      const r = await syncMail(db, a, now, opts);
      stored += r.stored;
      await db.insert(syncRuns).values({ job: `mail:${a.id}`, startedAt, finishedAt: new Date().toISOString(), status: 'ok', inserted: r.stored, skipped: r.fetched - r.stored, error: null });
    } catch (e) {
      log.error('mail sync failed', { account: a.id, err: String(e).slice(0, 120) });
      if (!(e instanceof MailAuthError)) await updateMailAccount(db, a.id, { lastError: String(e).slice(0, 200) });
      await db.insert(syncRuns).values({ job: `mail:${a.id}`, startedAt, finishedAt: new Date().toISOString(), status: 'error', inserted: 0, skipped: 0, error: String(e).slice(0, 200) });
    }
  }
  const { matched } = await rematchPurchases(db);
  const stale = await flagStalePurchases(db, now);
  return { stored, matched, stale };
}

/** "Toevoegen" on a proposed sender: read that sender's recent orders in every connected mailbox now. */
export async function readSender(db: Db, senderId: number, now: Date, deps: MailSyncDeps = {}): Promise<number> {
  let stored = 0;
  for (const a of await listMailAccounts(db)) {
    if (a.status !== 'connected') continue;
    try {
      stored += (await syncMail(db, a, now, { ...deps, onlySenderId: senderId })).stored;
    } catch (e) {
      log.warn('mail read sender failed', String(e).slice(0, 120));
    }
  }
  if (stored) await rematchPurchases(db);
  return stored;
}
