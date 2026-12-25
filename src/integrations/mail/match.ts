import { and, asc, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { alerts, categories, commitments, liabilityPurchases, receiptItems, receipts, transactions } from '@/data/schema';
import { openAlertPayload, closeAlerts, closeOpenInvoiceQuestions, closeOpenPriceRises, dropAlertByKey, raiseAlert } from '@/data/repos/alerts';
import { priceRiseKey } from '@/services/alerts/priceRise';
import { newestMailAt } from '@/data/repos/mail';
import { cancelWaitingOrder, forgetCancelled, lowerOrder, mailArrival, mailReceiptsByOrder, orderNumber, removeReceiptSpend, struckByCancellation } from '@/data/repos/receipts';
import { refundSplit, syncCommitmentSplit } from '@/data/repos/split';
import { atomic } from '@/data/atomic';
import { closeQuestion, raiseQuestion, saidNo, saidNoUnder, type OpenQuestion } from '@/data/repos/questions';
import { getSetting, invoiceNewestKey, setSetting } from '@/data/repos/settings';
import { engineFor } from '@/integrations/ai/route';
import { NAME_WITHHELD } from '@/integrations/ai/classifyQuestions';
import { withheldName } from '@/integrations/ai/samples';
import { refundPayLater } from '@/integrations/liabilities/bnplCommon';
import { band, classify, type Band, type ChoiceAnswer } from '@/integrations/classifier';
import { INVOICE_MATCH_TASK, INVOICE_MATCH_VERSION, invoiceQuestion, MAX_COMMITMENT_OPTIONS, NO_COMMITMENT, type CommitmentOption } from './invoiceQuestions';
import { MAX_REFUND_OPTIONS, NO_PURCHASE, REFUND_MATCH_VERSION, REFUND_WINDOW_DAYS, refundQuestion, type PurchaseOption } from './extractQuestions';
import { getClock } from '@/lib/clock';
import { addDays, daysBetween } from '@/lib/dateMath';
import { debtMethods } from '@/lib/paylater';
import { amsterdamDay } from '@/lib/dates';
import { normaliseName, storeKeyForName } from '@/normalise/merchant';
import { INTERMEDIARIES, isIntermediary } from '@/normalise/intermediary';
import { log } from '@/lib/log';
import type { Extraction } from './extract';

// An order e-mail is a receipt (C1, decision 4): it meets its bank row in the receipt matcher (src/match/receipt.ts, rematchReceipts),
// which also renames a payment intermediary's row (Mollie, Adyen...) to the shop. This file holds what the mail step does besides:
// refunds (on receipts) and invoices (on fixed costs).
export { INTERMEDIARIES, isIntermediary };

// Words that say nothing about which shop it is ("bol.com B.V." and "Bol.com" are the same merchant).
const GENERIC = new Set(['com', 'nl', 'de', 'be', 'eu', 'www', 'bv', 'nv', 'the', 'shop', 'store', 'webshop', 'online', 'payments', 'payment', 'betaling']);
export const nameTokens = (s: string) => s.toLowerCase().replace(/^(name|iban):/, '').replace(/\b[bn]\.v\./g, ' ').split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !GENERIC.has(t));

/** 1 for the same name, 0.8 when half the words agree, else 0. */
export function merchantSimilarity(merchant: string, names: (string | null | undefined)[]): number {
  const a = nameTokens(merchant);
  if (!a.length) return 0;
  let best = 0;
  for (const n of names) {
    const b = nameTokens(n ?? '');
    if (!b.length) continue;
    if (a.join(' ') === b.join(' ')) return 1;
    if (a.filter((t) => b.includes(t)).length / Math.min(a.length, b.length) >= 0.5) best = 0.8;
  }
  return best;
}

const eur = (cents: number) => Math.round(cents) / 100;
export const REFUND_TASK = 'refundMatch';

type ReceiptRow = typeof receipts.$inferSelect;
/** An order receipt a refund can still be about: from a mail, not yet refunded. One that only a cancellation struck is: nothing came back for it yet. */
const refundable = and(eq(receipts.source, 'mail'), or(isNull(receipts.refundedAt), struckByCancellation));
const cancelledAmong = async (db: Db, ids: number[]): Promise<Set<number>> => new Set((await db.select({ id: receipts.id }).from(receipts).where(and(inArray(receipts.id, ids), struckByCancellation))).map((r) => r.id));
/** The "not this one" pairs of one refund (shop, amount, day) and a receipt: `refund:<shop>:<cents>:<day>:<receipt id>`. */
const refundPairPrefix = (e: Extraction, day: string) => `refund:${normaliseName(e.merchant)}:${e.total_cents}:${day}:`;

/** The order number a refund mail names, when it can identify an order (a redacted or placeholder one is none). */
const refundOrder = (e: Extraction): string | null => orderNumber(e.refund_of_order_id) ?? orderNumber(e.order_id);

// "Zalando SE" for Zalando, "IKEA Nederland" for IKEA, "Media Markt" for MediaMarkt.
const similarShop = (merchant: string, names: string[]) =>
  merchantSimilarity(merchant, names) > 0 || names.some((n) => nameTokens(n).join('') !== '' && nameTokens(n).join('') === nameTokens(merchant).join(''));
// An order number this long is far more likely one order under a differently written name than two shops' orders.
const OWN_NUMBER_LENGTH = 6;

/**
 * The receipt a refund names. With an order number, the number does the work and the shop settles doubt: the order at the same
 * or a similar shop; else the only live order with that number when the number is long enough. A doubt matches nothing.
 * Without a number, the same shop and amount in the 60 days up to the refund's; of several, likeliestRefunded.
 */
async function findRefunded(db: Db, e: Extraction, day: string): Promise<ReceiptRow | undefined> {
  const orderId = refundOrder(e);
  const key = storeKeyForName(e.merchant);
  if (orderId) {
    const all = await mailReceiptsByOrder(db, orderId, orderId);
    const live = all.filter((r) => r.refundedAt == null);
    const same = live.find((r) => r.shops.includes(key));
    if (same) return same;
    const like = live.filter((r) => similarShop(e.merchant, r.names));
    if (like.length) return like.length === 1 ? like[0] : undefined;
    // This shop's order with the number was struck already: another shop's is not meant. By a cancellation: this is its refund.
    const gone = all.filter((r) => r.shops.includes(key) || similarShop(e.merchant, r.names));
    if (gone.length) {
      const off = await cancelledAmong(db, gone.map((r) => r.id));
      return off.size === 1 ? gone.find((r) => off.has(r.id)) : undefined;
    }
    return live.length === 1 && orderId.length >= OWN_NUMBER_LENGTH ? live[0] : undefined;
  }
  const fits = (await db.select().from(receipts).where(and(refundable, eq(receipts.totalCents, e.total_cents), gte(receipts.purchasedAt, addDays(day, -60)), lt(receipts.purchasedAt, addDays(day, 1)))))
    .filter((r) => storeKeyForName(r.merchant) === key);
  return fits.length > 1 ? likeliestRefunded(db, e, fits) : fits[0];
}

/**
 * Of orders at one shop for one amount, the one a refund without a number is most likely about: paid as the refund says; else with the most
 * of its items; else one that was cancelled (often the same is ordered again); else charged (a debit, or paid later) before one that still
 * waits; else the latest. For orders that were paid the same way every total is the same whichever it is.
 */
async function likeliestRefunded(db: Db, e: Extraction, fits: ReceiptRow[]): Promise<ReceiptRow> {
  const ids = fits.map((r) => r.id);
  const plain = (name: string) => name.trim().toLowerCase();
  const back = new Set(e.items.map((i) => plain(i.name)));
  const lines = (await db.select({ id: receiptItems.receiptId, name: receiptItems.name }).from(receiptItems).where(inArray(receiptItems.receiptId, ids))).filter((i) => back.has(plain(i.name)));
  const off = await cancelledAmong(db, ids);
  const debts = new Set((await db.select({ id: liabilityPurchases.receiptId }).from(liabilityPurchases).where(inArray(liabilityPurchases.receiptId, ids))).map((d) => d.id));
  const rank = (r: ReceiptRow) => [
    Number(e.payment_method !== 'unknown' && r.paymentMethod === e.payment_method), lines.filter((i) => i.id === r.id).length, Number(off.has(r.id)), Number(r.transactionId != null || debts.has(r.id)),
  ];
  const ranked = fits.map((r) => ({ r, rank: rank(r), placed: `${r.purchasedAt.slice(0, 10)} ${mailArrival(r.rawJson)}` }));
  ranked.sort((a, b) => b.rank[0] - a.rank[0] || b.rank[1] - a.rank[1] || b.rank[2] - a.rank[2] || b.rank[3] - a.rank[3] || b.placed.localeCompare(a.placed) || b.r.id - a.r.id);
  return ranked[0].r;
}

/**
 * M4 (Jev everywhere): which order receipt of the last 60 days a refund without an order number belongs to — one
 * Choice over them (shop, date, total, item names; the newest the provider's option cap allows) plus `none`, the refund
 * (shop, amount, date, items) as the state. The receipt with its band (act or ask), else undefined. A receipt the
 * owner said No to for this refund is not offered. Only with the mail check on (consent) and a key; a failure gives
 * undefined (today's rule already found nothing).
 */
async function refundedReceiptByJev(db: Db, e: Extraction, day: string, f?: typeof fetch): Promise<{ r: ReceiptRow; band: Band } | undefined> {
  if (!(await getSetting<boolean>(db, 'mailTriage')) || (await engineFor(db, REFUND_TASK)) !== 'classifier') return undefined;
  const refused = await saidNoUnder(db, refundPairPrefix(e, day));
  const open = (await db.select().from(receipts)
    .where(and(refundable, gte(receipts.purchasedAt, addDays(day, -REFUND_WINDOW_DAYS)), lt(receipts.purchasedAt, addDays(day, 1))))
    .orderBy(desc(receipts.purchasedAt), desc(receipts.id)).limit(MAX_REFUND_OPTIONS + refused.size)).filter((r) => !refused.has(String(r.id))).slice(0, MAX_REFUND_OPTIONS);
  if (!open.length) return undefined;
  const items = await db.select({ receiptId: receiptItems.receiptId, name: receiptItems.name }).from(receiptItems).where(inArray(receiptItems.receiptId, open.map((r) => r.id)));
  const options: Record<string, PurchaseOption> = Object.fromEntries(open.map((r) => [`p${r.id}`, { merchant: r.merchant, date: r.purchasedAt.slice(0, 10), total: eur(r.totalCents), items: items.filter((i) => i.receiptId === r.id).map((i) => i.name) }]));
  let a: ChoiceAnswer;
  try {
    const res = await classify(db, { task: REFUND_TASK, promptVersion: REFUND_MATCH_VERSION, state: { refund: { merchant: e.merchant, total: eur(e.total_cents), date: day, items: e.items.map((i) => i.name) } }, questions: { refund: refundQuestion(options) } }, { fetch: f });
    a = res.refund;
  } catch (err) {
    log.warn('refundMatch: jev failed', String(err).slice(0, 120));
    return undefined;
  }
  const b = band(REFUND_TASK, a.confidence);
  const r = open.find((x) => `p${x.id}` === a.choice);
  return a.choice === NO_PURCHASE || b === 'ignore' || !r ? undefined : { r, band: b };
}

/** A total within a third to three times the stored amount is a price change; anything else is asked, never applied. */
const plausibleInvoice = (c: CommitmentRow, cents: number) => cents * 3 >= c.amountCents && cents <= c.amountCents * 3;

const invoiceQuestionKey = (e: Extraction, commitmentId: number) => `invoice_match_question:${commitmentId}:${e.total_cents}:${e.order_id ?? e.subscription?.period_start ?? e.purchased_at ?? ''}`;

/**
 * The Inbox asks whether this invoice changes this fixed cost (once per invoice and fixed cost); the question's key when
 * raised. `again`: a correction back to a total asked before asks it anew.
 */
async function askInvoice(db: Db, e: Extraction, c: CommitmentRow, senderDisplay: string, now: Date, again = false): Promise<string | undefined> {
  const dedupeKey = invoiceQuestionKey(e, c.id);
  const pair = `${invoicePairPrefix(e)}${c.id}`;
  if (again && !(await saidNo(db, pair))) await dropAlertByKey(db, dedupeKey);
  const asked = await raiseQuestion(db, {
    kind: 'invoice_match_question', dedupeKey, pair,
    payload: { commitmentId: c.id, label: c.label, fromCents: c.amountCents, toCents: e.total_cents, sender: senderDisplay },
  }, now);
  // The invoice names the cost, a debit only suggests it (C10): the question replaces a price rise for the same amount.
  if (!asked) return undefined;
  await closeAlerts(db, [priceRiseKey(c.id, e.total_cents)], now);
  return dedupeKey;
}

/** The mail a refund came in: `ref` outlives the mailbox (taskSourceRef), `localRef` is how versions before C10's end marked it. */
export interface RefundMailRef { ref: string; localRef?: string; receivedAt: string }

/**
 * A refund e-mail: the receipt (by order number, else same shop and amount within 60 days, else — M4 — Jev's
 * Choice among the order receipts, at act; in the ask band the Inbox asks first, refund_match_question) is refunded.
 * On its bank row the refund date strikes it through. A partial refund of a receipt not yet on the bank lowers what it
 * counts. A pay-later order also lowers what is owed. Raises refund_received once per refund. `missing`: no receipt to
 * refund; `changed`: money or the Inbox changed; `known`: this refund was applied, or asked, before.
 */
export async function applyRefund(db: Db, e: Extraction, now: Date, opts: { classifierFetch?: typeof fetch; mail?: RefundMailRef } = {}): Promise<'changed' | 'known' | 'missing'> {
  // The mail's own day, so that a mail read again on a later day is the same refund.
  const day = e.purchased_at ?? opts.mail?.receivedAt.slice(0, 10) ?? amsterdamDay(now);
  // Which refund of which mail: read again it must not strike the next order once the first one is refunded in full.
  const marked = (ref: string) => `${ref}|${e.total_cents}|${e.refund_of_order_id ?? e.order_id ?? ''}`;
  const source = opts.mail && marked(opts.mail.ref);
  if (opts.mail && (await refundApplied(db, [opts.mail.ref, ...(opts.mail.localRef ? [opts.mail.localRef] : [])].map(marked)))) return 'known';
  const orderId = refundOrder(e);
  let r = await findRefunded(db, e, day);
  if (!r && !orderId) {
    const hit = await refundedReceiptByJev(db, e, day, opts.classifierFetch);
    if (hit?.band === 'ask') {
      if (await noticedBefore(db, hit.r.id, e.total_cents, day)) return 'known';
      const asked = await raiseQuestion(db, {
        kind: 'refund_match_question', dedupeKey: `refund_match_question:${hit.r.id}:${e.total_cents}:${day}`, pair: `${refundPairPrefix(e, day)}${hit.r.id}`,
        payload: { receiptId: hit.r.id, shop: hit.r.merchant, purchasedAt: hit.r.purchasedAt.slice(0, 10), cents: e.total_cents, day, ...(source && { mail: source }), ...(opts.mail && { at: opts.mail.receivedAt }) },
      }, now);
      return asked ? 'changed' : 'known';
    }
    r = hit?.r;
  }
  if (!r) {
    log.info('mail.refund without receipt', { merchant: e.merchant });
    return 'missing';
  }
  return (await refundReceipt(db, r, e.total_cents, day, now, source, opts.mail?.receivedAt)) ? 'changed' : 'known';
}

/** This refund of this mail, under any of its marks, already changed a receipt (its alert carries the mail). */
async function refundApplied(db: Db, sources: string[]): Promise<boolean> {
  const [hit] = await db.select({ id: alerts.id }).from(alerts)
    .where(and(gte(alerts.dedupeKey, 'refund_received:'), lt(alerts.dedupeKey, 'refund_received;'), inArray(sql`json_extract(${alerts.payloadJson}, '$.mail')`, sources))).limit(1);
  return !!hit;
}

const REPEAT_REFUND_DAYS = 14;
/** The same amount was refunded on this receipt within 14 days: a second notice ("on its way", "paid"), not a second refund. */
async function noticedBefore(db: Db, receiptId: number, cents: number, day: string): Promise<boolean> {
  const prefix = `refund_received:${receiptId}:${cents}:`;
  const rows = await db.select({ key: alerts.dedupeKey }).from(alerts).where(and(gte(alerts.dedupeKey, prefix), lt(alerts.dedupeKey, `${prefix.slice(0, -1)};`)));
  return rows.some((r) => Math.abs(daysBetween(r.key.slice(prefix.length), day)) <= REPEAT_REFUND_DAYS);
}

/** The owner's answer to refund_match_question: Yes settles the refund as the act band does; No keeps the pair. */
export async function answerRefundQuestion(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void> {
  const cents = Number(q.payload.cents);
  const day = String(q.payload.day ?? '');
  if (yes && Number.isInteger(cents) && cents > 0 && day) {
    const [r] = await db.select().from(receipts).where(and(refundable, eq(receipts.id, Number(q.payload.receiptId))));
    const source = typeof q.payload.mail === 'string' ? q.payload.mail : undefined;
    const at = typeof q.payload.at === 'string' ? q.payload.at : undefined; // when its mail came in, as for one that was matched at once
    if (r && !(source && (await refundApplied(db, [source])))) await refundReceipt(db, r, cents, day, now, source, at);
  }
  await closeQuestion(db, q, yes, now);
}

async function refundReceipt(db: Db, r: ReceiptRow, cents: number, day: string, now: Date, source?: string, at?: string): Promise<boolean> {
  const fresh = await atomic(db, () => applyRefundMoney(db, r, cents, day, now, source, at));
  // A shared purchase: the others get their part of it, once and on this day (D-1). After the transaction, as it takes the lock of the shared records.
  if (fresh) await refundSplit(db, { receiptId: r.id }, { cents: Math.min(cents, r.totalCents), day }, now);
  return fresh;
}

/** False when this refund was applied before. */
async function applyRefundMoney(db: Db, r: ReceiptRow, cents: number, day: string, now: Date, source?: string, at = day): Promise<boolean> {
  if (await noticedBefore(db, r.id, cents, day)) return false;
  // The alert insert is the idempotency gate: a refund read twice (a retried mail) changes the money once, in one transaction with the changes.
  const fresh = await raiseAlert(db, { kind: 'refund_received', dedupeKey: `refund_received:${r.id}:${cents}:${day}`, severity: 'info', payload: { merchant: r.merchant, cents, purchasedAt: r.purchasedAt, ...(source && { mail: source }) }, scheduleAt: null, route: null }, now);
  if (!fresh) return false;
  if (cents >= r.totalCents) {
    await db.update(receipts).set({ refundedAt: day }).where(eq(receipts.id, r.id));
    if (r.refundedAt) await forgetCancelled(db, r.id);
    if (r.transactionId != null) await db.update(transactions).set({ refundedAt: day }).where(eq(transactions.id, r.transactionId));
    await removeReceiptSpend(db, r.id); // a pay-later order's own spend row goes (a bank row is untouched)
  } else await lowerOrder(db, r.id, cents);
  await refundPayLater(db, r.id, Math.min(cents, r.totalCents), now, at);
  return true;
}

/**
 * A mail whose subject says an order was cancelled (classify.ts isCancelledOrder); the model read which. By its number, the only live order
 * of that number at the shop; without one, the only order of that shop and amount, one that was cancelled before counted too. It is struck
 * when it was paid at once and nothing was charged for it (cancelWaitingOrder). In doubt nothing happens: a mail that states another amount
 * than the order, or lists only some of its lines, is about a part of it; an order with a newer mail went on; and one that this mail itself
 * says is paid later may be a debt.
 */
export async function applyCancellation(db: Db, e: Extraction, mail: RefundMailRef): Promise<'changed' | 'known' | 'missing'> {
  if (debtMethods().includes(e.payment_method)) return 'known';
  const day = amsterdamDay(new Date(mail.receivedAt));
  const number = orderNumber(e.order_id) ?? orderNumber(e.refund_of_order_id);
  const key = storeKeyForName(e.merchant);
  const found = number
    ? (await mailReceiptsByOrder(db, number, number)).filter((r) => r.shops.includes(key) || similarShop(e.merchant, r.names))
    : (await db.select().from(receipts).where(and(refundable, eq(receipts.totalCents, e.total_cents), gte(receipts.purchasedAt, addDays(day, -REFUND_WINDOW_DAYS)), lt(receipts.purchasedAt, addDays(day, 1)))))
      .filter((r) => storeKeyForName(r.merchant) === key);
  if (!found.length) return 'missing';
  const meant = number ? found.filter((r) => r.refundedAt == null) : found;
  if (meant.length !== 1) return 'known';
  const [r] = meant;
  if (e.total_cents > 0 && Math.abs(e.total_cents - r.totalCents) > 1) return 'known';
  if (e.items.length) {
    const said = new Set(e.items.map((i) => i.name.trim().toLowerCase()));
    const lines = await db.select({ name: receiptItems.name }).from(receiptItems).where(eq(receiptItems.receiptId, r.id));
    if (lines.some((l) => !said.has(l.name.trim().toLowerCase()))) return 'known';
  }
  if (Math.max(Date.parse(mailArrival(r.rawJson)) || 0, await newestMailAt(db, r.id)) > Date.parse(mail.receivedAt)) return 'known';
  if (!(await cancelWaitingOrder(db, r.id, day, mail.receivedAt))) return 'known';
  await refundSplit(db, { receiptId: r.id }, { cents: r.totalCents, day }, getClock()()); // nothing was charged: nobody owes a part of it (uncancelOrder gives it back)
  log.info('mail.order cancelled', { receipt: r.id });
  return 'changed';
}

type CommitmentRow = typeof commitments.$inferSelect;
/** More than 2 % off the stored amount (a fixed cost without an amount is never updated from an invoice). */
const changesAmount = (c: CommitmentRow, cents: number) => c.amountCents > 0 && Math.abs(cents - c.amountCents) / c.amountCents > 0.02;

/** Today's update: the new amount, said once (commitment_amount_changed, or the price rise before it). */
async function updateFromInvoice(db: Db, c: CommitmentRow, cents: number, now: Date): Promise<void> {
  await db.update(commitments).set({ amountCents: cents }).where(eq(commitments.id, c.id));
  await syncCommitmentSplit(db, c.id, now); // a shared cost's split follows its amount (COR3)
  // C10: every open price rise of the cost is now out of date. One for exactly this change stands for it: nothing is said a second time.
  const rise = priceRiseKey(c.id, cents);
  const told = (await openAlertPayload(db, rise))?.fromCents === c.amountCents;
  await closeOpenPriceRises(db, c.id, now);
  if (told) return;
  await raiseAlert(db, { kind: 'commitment_amount_changed', dedupeKey: `commitment_amount_changed:${c.id}:${cents}`, severity: 'warn', payload: { label: c.label, fromCents: c.amountCents, toCents: cents }, scheduleAt: null, route: '/plan/fixed' }, now);
}

/** The "not this one" pairs of an invoice's merchant and a fixed cost: `invoice:<merchant>:<fixed cost id>`. */
const invoicePairPrefix = (e: Extraction) => `invoice:${normaliseName(e.merchant)}:`;

/**
 * H2 (Jev everywhere): which active fixed cost an invoice bills — one Choice over them (invoiceQuestions.ts) plus
 * `none`, the invoice (merchant, sender, total, period) as the state — with its band. A fixed cost the owner said No
 * to for this merchant is not offered. null without the mail check (consent) or a key, for `none`, and on a failure.
 */
export async function matchInvoice(db: Db, e: Extraction, senderDisplay: string, opts: { fetch?: typeof fetch } = {}): Promise<{ commitmentId: number; band: Band } | null> {
  if (!(await getSetting<boolean>(db, 'mailTriage')) || (await engineFor(db, INVOICE_MATCH_TASK)) !== 'classifier') return null;
  const refused = await saidNoUnder(db, invoicePairPrefix(e));
  const active = (await db.select({ c: commitments, category: categories.key }).from(commitments).leftJoin(categories, eq(commitments.categoryId, categories.id)).where(eq(commitments.active, 1)).orderBy(desc(commitments.id)))
    .filter((r) => !refused.has(String(r.c.id))).slice(0, MAX_COMMITMENT_OPTIONS).reverse();
  if (!active.length) return null;
  // A fixed cost named after a private person (rent paid to a landlord's own account) never leaves the phone by name.
  const label = (c: CommitmentRow) => (c.merchantKey && withheldName(c.merchantKey, c.label) ? NAME_WITHHELD : c.label);
  const options: Record<string, CommitmentOption> = Object.fromEntries(active.map(({ c, category }) => [`c${c.id}`, { label: label(c), category, amount: eur(c.amountCents), cadence: c.cadence }]));
  const period = e.subscription ? { from: e.subscription.period_start, to: e.subscription.period_end } : null;
  let a: ChoiceAnswer;
  try {
    const r = await classify(db, { task: INVOICE_MATCH_TASK, promptVersion: INVOICE_MATCH_VERSION, state: { invoice: { merchant: e.merchant, sender: senderDisplay, total: eur(e.total_cents), period } }, questions: { invoice: invoiceQuestion(options) } }, { fetch: opts.fetch });
    a = r.invoice;
  } catch (err) {
    log.warn('invoiceMatch: jev failed', String(err).slice(0, 120));
    return null;
  }
  const hit = active.find(({ c }) => `c${c.id}` === a.choice);
  return a.choice === NO_COMMITMENT || !hit ? null : { commitmentId: hit.c.id, band: band(INVOICE_MATCH_TASK, a.confidence) };
}

/** What an invoice did with the fixed cost it was matched to: the cost's amount afterwards, whether the match is certain (exact name, or act), the question it raised. */
interface Matched { commitmentId: number | null; amount: number; sure: boolean; question?: string }
/** The same, remembered under the invoice number with the total it stated and its day. No cost: that total changed none. */
type SeenInvoice = Matched & { cents: number; day: string };
// Further apart than this, the same number is another invoice: some suppliers print a customer number every month.
const SAME_INVOICE_DAYS = 20;
/** A setting: a backup carries it, "reset plan" forgets it with the fixed costs, "reset mail" keeps it (as it keeps tombstones). */
export const invoiceRefKey = (merchant: string, ref: string): string => `invoice.ref:${normaliseName(merchant)}:${ref.toLowerCase()}`;

/** A mailbox lists newest first: an invoice received before the newest one used for this cost says nothing about it (C10). */
async function outdated(db: Db, commitmentId: number, receivedAt?: string): Promise<boolean> {
  if (!receivedAt) return false;
  const newest = await getSetting<string>(db, invoiceNewestKey(commitmentId));
  return !!newest && Date.parse(receivedAt) < Date.parse(newest);
}

/** `changed` is set when the invoice changes an amount or a row in the Inbox. */
interface InvoiceMail { senderDisplay: string; now: Date; receivedAt?: string; changed: boolean }

/**
 * More than 2 % off: applied when the match is certain and the total plausible, else asked. Within 2 %: nothing to do.
 * null: an older invoice than the newest one of this cost, so nothing at all.
 */
async function applyOrAsk(db: Db, e: Extraction, c: CommitmentRow, sure: boolean, mail: InvoiceMail, again = false): Promise<Matched | null> {
  const { senderDisplay, now, receivedAt } = mail;
  if (await outdated(db, c.id, receivedAt)) return null;
  if (receivedAt) await setSetting(db, invoiceNewestKey(c.id), receivedAt);
  const done: Matched = { commitmentId: c.id, amount: c.amountCents, sure };
  const changes = changesAmount(c, e.total_cents);
  const asks = changes && (!sure || !plausibleInvoice(c, e.total_cents));
  const question = asks ? await askInvoice(db, e, c, senderDisplay, now, again) : undefined;
  if (question) mail.changed = true;
  // This is the cost's newest invoice: what is still asked about an earlier one is out of date, and a late Yes would write its amount.
  // Not when it is only perhaps this cost's and asks nothing: then the open question is all the owner has.
  if ((sure || question) && (await closeOpenInvoiceQuestions(db, c.id, now, asks ? invoiceQuestionKey(e, c.id) : ''))) mail.changed = true;
  if (!changes) return done;
  if (asks) return { ...done, question };
  mail.changed = true;
  await updateFromInvoice(db, c, e.total_cents, now);
  return { ...done, amount: e.total_cents };
}

/**
 * An invoice from a fixed cost's sender: more than 2 % off the stored amount updates it and says so once. The exact
 * name (merchant, else sender) is the fast path; else (H2) the classifier's pick: at act as today, at ask the Inbox
 * asks first (invoice_match_question, once per invoice and fixed cost), below nothing. null: matched to no cost.
 */
async function matchAndApply(db: Db, e: Extraction, active: CommitmentRow[], mail: InvoiceMail, f?: typeof fetch): Promise<Matched | null> {
  const { senderDisplay } = mail;
  const exact = active.find((k) => merchantSimilarity(e.merchant, [k.label, k.merchantKey]) === 1) ?? active.find((k) => merchantSimilarity(senderDisplay, [k.label, k.merchantKey]) === 1);
  if (exact) return applyOrAsk(db, e, exact, true, mail);
  // Nothing an answer could change: no call.
  if (!active.some((k) => changesAmount(k, e.total_cents))) return active.length ? { commitmentId: null, amount: 0, sure: false } : null;
  const m = await matchInvoice(db, e, senderDisplay, { fetch: f });
  const c = m && m.band !== 'ignore' ? active.find((k) => k.id === m.commitmentId) : undefined;
  return m && c ? applyOrAsk(db, e, c, m.band === 'act', mail) : null;
}

/**
 * C10: the same invoice number with another total (a corrected invoice). Only the cost the number was applied to, and only
 * while it still has the amount the earlier invoice left or stated: an amount the owner set since stays, nothing is asked.
 */
async function correctInvoice(db: Db, e: Extraction, seen: SeenInvoice, c: CommitmentRow, mail: InvoiceMail): Promise<Matched | null> {
  if (await outdated(db, c.id, mail.receivedAt)) return null; // before anything of the newer one is closed
  if (seen.question) {
    if (await saidNo(db, `${invoicePairPrefix(e)}${c.id}`)) return seen;
    mail.changed = true;
    await closeAlerts(db, [seen.question], mail.now); // it is about the earlier total (nothing to close once answered)
  }
  if (c.amountCents !== seen.amount && c.amountCents !== seen.cents) return { ...seen, question: undefined };
  // A Yes to the question confirmed an unsure match.
  const sure = seen.sure || (!!seen.question && c.amountCents === seen.cents);
  return applyOrAsk(db, e, c, sure, mail, true);
}

/**
 * An invoice e-mail updates its fixed cost. A usable invoice number is remembered, so that a repeat does nothing, and so is
 * when the newest invoice of a cost was received (`receivedAt`), so that an older one read later changes nothing (C10).
 * True when an amount or a row in the Inbox changed.
 */
export async function applyInvoice(db: Db, e: Extraction, senderDisplay: string, now: Date, opts: { classifierFetch?: typeof fetch; receivedAt?: string } = {}): Promise<boolean> {
  const number = orderNumber(e.order_id); // a redacted or placeholder number is none
  const key = number ? invoiceRefKey(e.merchant, number) : null;
  const day = e.subscription?.period_start ?? e.purchased_at ?? opts.receivedAt?.slice(0, 10) ?? amsterdamDay(now);
  let seen = key ? await getSetting<SeenInvoice>(db, key) : null;
  if (seen && Math.abs(daysBetween(seen.day, day)) >= SAME_INVOICE_DAYS) seen = null;
  if (seen?.cents === e.total_cents) return false; // the same invoice again
  const active = await db.select().from(commitments).where(eq(commitments.active, 1)).orderBy(asc(commitments.id));
  const mail: InvoiceMail = { senderDisplay, now, receivedAt: opts.receivedAt, changed: false };
  let done: Matched | null;
  if (seen?.commitmentId != null) {
    const c = active.find((k) => k.id === seen.commitmentId);
    if (!c) return false; // ended or deleted: never another cost instead
    done = await correctInvoice(db, e, seen, c, mail);
  } else done = await matchAndApply(db, e, active, mail, opts.classifierFetch);
  if (key && done) await setSetting(db, key, { ...done, cents: e.total_cents, day } satisfies SeenInvoice);
  return mail.changed;
}

/**
 * The owner's answer to invoice_match_question: Yes updates the fixed cost as the act band does, while it still has the amount the
 * question was raised on; No keeps the pair.
 */
export async function answerInvoiceQuestion(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void> {
  if (yes) {
    const [c] = await db.select().from(commitments).where(and(eq(commitments.id, Number(q.payload.commitmentId)), eq(commitments.active, 1)));
    const cents = Number(q.payload.toCents);
    if (c && c.amountCents === Number(q.payload.fromCents) && Number.isInteger(cents) && changesAmount(c, cents)) await updateFromInvoice(db, c, cents, now);
  }
  await closeQuestion(db, q, yes, now);
}
