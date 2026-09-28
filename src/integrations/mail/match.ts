import { and, asc, desc, eq, gte, inArray, lt, lte, ne } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, commitments, liabilities, purchaseItems, purchases, transactions } from '@/data/schema';
import { raiseAlert } from '@/data/repos/alerts';
import { removePlaceholder } from '@/data/repos/purchases';
import { closeQuestion, raiseQuestion, saidNoUnder, type OpenQuestion } from '@/data/repos/questions';
import { getSetting } from '@/data/repos/settings';
import { engineFor } from '@/integrations/ai/route';
import { NAME_WITHHELD } from '@/integrations/ai/classifyQuestions';
import { withheldName } from '@/integrations/ai/samples';
import { band, classify, type Band, type ChoiceAnswer } from '@/integrations/classifier';
import { INVOICE_MATCH_TASK, INVOICE_MATCH_VERSION, invoiceQuestion, MAX_COMMITMENT_OPTIONS, NO_COMMITMENT, type CommitmentOption } from './invoiceQuestions';
import { MAX_REFUND_OPTIONS, NO_PURCHASE, REFUND_MATCH_VERSION, REFUND_WINDOW_DAYS, refundQuestion, type PurchaseOption } from './extractQuestions';
import { addDays, daysBetween } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';
import { normaliseName } from '@/normalise/merchant';
import { INTERMEDIARIES, isIntermediary } from '@/normalise/intermediary';
import { linkAlias } from '@/services/stores/identity';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import type { Extraction } from './extract';

// Phase 6c Task 6 (phone spec §25.4 step 5): an announced purchase meets its bank row. The pending purchase is a
// manual placeholder transaction (Task 1); on a match the bank row stays, the placeholder goes, and a payment
// intermediary on the bank side (Mollie, Adyen…) is renamed to the shop the e-mail named.
export { INTERMEDIARIES, isIntermediary };
export const MATCH_DAYS = 5;
const MIN_SCORE = 0.6;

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

export interface PurchaseForMatch { merchant: string; merchantKey: string; totalCents: number; purchasedAt: string }
export interface TxCandidate { displayName: string | null; merchantKey: string; amountCents: number; bookingDate: string; descriptionRaw: string; counterpartyName: string | null }

/** 0..1: the amount (±1 cent) and the date (±5 days) are required; then the merchant, or an intermediary. */
export function scoreMatch(p: PurchaseForMatch, t: TxCandidate): number {
  if (t.amountCents >= 0 || Math.abs(-t.amountCents - p.totalCents) > 1) return 0;
  if (Math.abs(daysBetween(p.purchasedAt.slice(0, 10), t.bookingDate)) > MATCH_DAYS) return 0;
  const m = merchantSimilarity(p.merchant, [t.displayName, t.counterpartyName, t.merchantKey]);
  if (m > 0) return m;
  if (!isIntermediary(t.counterpartyName ?? t.displayName ?? '', t.descriptionRaw)) return 0;
  return merchantSimilarity(p.merchant, [t.descriptionRaw]) > 0 ? 0.8 : 0.7;
}

type TxRow = typeof transactions.$inferSelect;
type PurchaseDbRow = typeof purchases.$inferSelect;
/** The manual row insertPurchase put on the timeline for this purchase. */
const isPlaceholder = (p: PurchaseDbRow, t: TxRow | undefined) => !!t && t.source === 'manual' && t.dedupeHash === `purchase:${p.id}`;
const txById = async (db: Db, id: number | null) => (id == null ? undefined : (await db.select().from(transactions).where(eq(transactions.id, id)))[0]);

/**
 * Every purchase still waiting for its bank row (pending, in review, or refunded before the debit arrived) tries
 * the debits around its date; `txIds` limits the candidates to newly arrived rows. One bank row serves one
 * purchase. Returns how many merged and how many bank rows were renamed from an intermediary.
 */
export async function rematchPurchases(db: Db, txIds?: number[]): Promise<{ matched: number; upgraded: number }> {
  const out = { matched: 0, upgraded: 0 };
  if (txIds && !txIds.length) return out;
  const open = await db.select().from(purchases).where(inArray(purchases.status, ['pending', 'needs_review', 'refunded'])).orderBy(asc(purchases.purchasedAt), asc(purchases.id));
  const used = new Set((await db.select({ id: purchases.transactionId }).from(purchases)).map((r) => r.id).filter((id): id is number => id != null));
  for (const p of open) {
    if (p.liabilityId != null) continue; // paid through Klarna & co: no bank row carries it
    const linked = await txById(db, p.transactionId);
    if (linked && !isPlaceholder(p, linked)) continue; // already on its bank row
    const day = p.purchasedAt.slice(0, 10);
    const around = await db.select().from(transactions).where(and(
      ne(transactions.source, 'manual'), lt(transactions.amountCents, 0),
      gte(transactions.bookingDate, addDays(day, -MATCH_DAYS)), lte(transactions.bookingDate, addDays(day, MATCH_DAYS)),
      txIds ? inArray(transactions.id, txIds) : undefined,
    ));
    let best: { t: TxRow; score: number } | null = null;
    for (const t of around) {
      if (used.has(t.id)) continue;
      const score = scoreMatch(p, t);
      const closer = best && score === best.score && Math.abs(daysBetween(day, t.bookingDate)) < Math.abs(daysBetween(day, best.t.bookingDate));
      if (score >= MIN_SCORE && (!best || score > best.score || closer)) best = { t, score };
    }
    if (!best) continue;
    const bank = best.t;
    used.add(bank.id);
    // The owner's own category on the placeholder, else the purchase's, fills a bank row nobody categorised by hand.
    const categoryId = linked?.categorySource === 'manual' ? linked.categoryId : p.categoryId;
    const patch: Partial<TxRow> = {};
    if (isIntermediary(bank.counterpartyName ?? bank.displayName ?? '', bank.descriptionRaw)) {
      Object.assign(patch, { displayName: p.merchant, merchantKey: p.merchantKey });
      out.upgraded++;
    }
    if (categoryId != null && bank.categorySource !== 'manual' && (patch.displayName || bank.categoryId == null)) Object.assign(patch, { categoryId, categorySource: linked?.categorySource === 'manual' ? 'manual' : 'rule' });
    if (p.status === 'refunded' && p.refundedAt) patch.refundedAt = p.refundedAt;
    if (Object.keys(patch).length) await db.update(transactions).set(patch).where(eq(transactions.id, bank.id));
    if (linked) await removePlaceholder(db, linked.id, bank.id);
    await db.update(purchases).set({ status: p.status === 'refunded' ? 'refunded' : 'matched', transactionId: bank.id }).where(eq(purchases.id, p.id));
    // Winkels: the shop's key and a bank key of its own (an iban: debit, another spelling) become one store. An
    // intermediary's row took the shop's key above, so nothing is merged into Mollie.
    await linkAlias(db, p.merchantKey, patch.merchantKey ?? bank.merchantKey, getClock()());
    out.matched++;
  }
  return out;
}

const LIVE = ['pending', 'needs_review', 'matched', 'refunded'] as const;
const eur = (cents: number) => Math.round(cents) / 100;
export const REFUND_TASK = 'refundMatch';

/**
 * M4 (Jev everywhere): which live purchase of the last 60 days a refund without an order number belongs to — one
 * Choice over them (shop, date, total, item names; the newest the provider's option cap allows) plus `none`, the refund
 * (shop, amount, date, items) as the state. The purchase at act (≥ 0.80), else undefined. Only with the mail check on (consent) and a key; a failure
 * gives undefined (today's rule already found nothing).
 */
async function refundedPurchaseByJev(db: Db, e: Extraction, day: string, f?: typeof fetch): Promise<PurchaseDbRow | undefined> {
  if (!(await getSetting<boolean>(db, 'mailTriage')) || (await engineFor(db, REFUND_TASK)) !== 'classifier') return undefined;
  const open = await db.select().from(purchases)
    .where(and(inArray(purchases.status, [...LIVE]), gte(purchases.purchasedAt, addDays(day, -REFUND_WINDOW_DAYS)), lte(purchases.purchasedAt, day)))
    .orderBy(desc(purchases.purchasedAt), desc(purchases.id)).limit(MAX_REFUND_OPTIONS);
  if (!open.length) return undefined;
  const items = await db.select({ purchaseId: purchaseItems.purchaseId, name: purchaseItems.name }).from(purchaseItems).where(inArray(purchaseItems.purchaseId, open.map((p) => p.id)));
  const options: Record<string, PurchaseOption> = Object.fromEntries(open.map((p) => [`p${p.id}`, { merchant: p.merchant, date: p.purchasedAt.slice(0, 10), total: eur(p.totalCents), items: items.filter((i) => i.purchaseId === p.id).map((i) => i.name) }]));
  let a: ChoiceAnswer;
  try {
    const r = await classify(db, { task: REFUND_TASK, promptVersion: REFUND_MATCH_VERSION, state: { refund: { merchant: e.merchant, total: eur(e.total_cents), date: day, items: e.items.map((i) => i.name) } }, questions: { refund: refundQuestion(options) } }, { fetch: f });
    a = r.refund;
  } catch (err) {
    log.warn('refundMatch: jev failed', String(err).slice(0, 120));
    return undefined;
  }
  if (a.choice === NO_PURCHASE || band(REFUND_TASK, a.confidence) !== 'act') return undefined;
  return open.find((p) => `p${p.id}` === a.choice);
}

/**
 * A refund e-mail: the purchase (by order number, else same shop and amount within 60 days, else — M4 — Jev's
 * Choice among the live purchases) is refunded. On its bank row the refund date strikes it through; a placeholder
 * simply goes. A partial refund of a purchase not yet on the bank lowers what it counts. Raises refund_received
 * once per refund.
 */
export async function applyRefund(db: Db, e: Extraction, now: Date, opts: { classifierFetch?: typeof fetch } = {}): Promise<void> {
  const day = e.purchased_at ?? amsterdamDay(now);
  const orderId = e.refund_of_order_id ?? e.order_id;
  const live = inArray(purchases.status, [...LIVE]);
  let [p] = orderId
    ? await db.select().from(purchases).where(and(live, eq(purchases.orderId, orderId)))
    : await db.select().from(purchases).where(and(live, eq(purchases.merchantKey, `name:${normaliseName(e.merchant)}`), eq(purchases.totalCents, e.total_cents), gte(purchases.purchasedAt, addDays(day, -60))));
  if (!p && !orderId) p = await refundedPurchaseByJev(db, e, day, opts.classifierFetch) as typeof p;
  if (!p) {
    log.info('mail.refund without purchase', { merchant: e.merchant });
    return;
  }
  const linked = await txById(db, p.transactionId);
  if (e.total_cents >= p.totalCents) {
    if (isPlaceholder(p, linked)) {
      await removePlaceholder(db, linked!.id, null);
      await db.update(purchases).set({ status: 'refunded', refundedAt: day, transactionId: null }).where(eq(purchases.id, p.id));
    } else {
      await db.update(purchases).set({ status: 'refunded', refundedAt: day }).where(eq(purchases.id, p.id));
      if (linked) await db.update(transactions).set({ refundedAt: day }).where(eq(transactions.id, linked.id));
    }
  } else if (p.status === 'pending' || p.status === 'needs_review') {
    const left = p.totalCents - e.total_cents;
    await db.update(purchases).set({ totalCents: left }).where(eq(purchases.id, p.id));
    if (isPlaceholder(p, linked)) await db.update(transactions).set({ amountCents: -left }).where(eq(transactions.id, linked!.id));
  }
  // Paid through Klarna & co: the refund also lowers what is owed there.
  if (p.liabilityId != null) {
    const [l] = await db.select().from(liabilities).where(eq(liabilities.id, p.liabilityId));
    if (l) await db.update(liabilities).set({ currentBalanceCents: Math.max(0, l.currentBalanceCents - Math.min(e.total_cents, p.totalCents)), updatedAt: now.toISOString() }).where(eq(liabilities.id, l.id));
  }
  await raiseAlert(db, { kind: 'refund_received', dedupeKey: `refund_received:${p.id}:${e.total_cents}:${day}`, severity: 'info', payload: { merchant: p.merchant, cents: e.total_cents, purchasedAt: p.purchasedAt }, scheduleAt: null, route: null }, now);
}

type CommitmentRow = typeof commitments.$inferSelect;
/** More than 2 % off the stored amount (a fixed cost without an amount is never updated from an invoice). */
const changesAmount = (c: CommitmentRow, cents: number) => c.amountCents > 0 && Math.abs(cents - c.amountCents) / c.amountCents > 0.02;

/** Today's update: the new amount, said once (commitment_amount_changed). */
async function updateFromInvoice(db: Db, c: CommitmentRow, cents: number, now: Date): Promise<void> {
  await db.update(commitments).set({ amountCents: cents }).where(eq(commitments.id, c.id));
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

/**
 * An invoice from a fixed cost's sender: more than 2 % off the stored amount updates it and says so once. The exact
 * name (merchant, else sender) is the fast path; else (H2) the classifier's pick: at act as today, at ask the Inbox
 * asks first (invoice_match_question, once per invoice and fixed cost), below nothing.
 */
export async function applyInvoice(db: Db, e: Extraction, senderDisplay: string, now: Date, opts: { classifierFetch?: typeof fetch } = {}): Promise<void> {
  const active = await db.select().from(commitments).where(eq(commitments.active, 1)).orderBy(asc(commitments.id));
  const exact = active.find((k) => merchantSimilarity(e.merchant, [k.label, k.merchantKey]) === 1) ?? active.find((k) => merchantSimilarity(senderDisplay, [k.label, k.merchantKey]) === 1);
  if (exact) {
    if (changesAmount(exact, e.total_cents)) await updateFromInvoice(db, exact, e.total_cents, now);
    return;
  }
  if (!active.some((k) => changesAmount(k, e.total_cents))) return; // nothing an answer could change: no call
  const m = await matchInvoice(db, e, senderDisplay, { fetch: opts.classifierFetch });
  const c = m ? active.find((k) => k.id === m.commitmentId) : undefined;
  if (!m || !c || !changesAmount(c, e.total_cents)) return;
  if (m.band === 'act') await updateFromInvoice(db, c, e.total_cents, now);
  else if (m.band === 'ask') {
    const invoiceRef = e.order_id ?? e.subscription?.period_start ?? e.purchased_at ?? '';
    await raiseQuestion(db, {
      kind: 'invoice_match_question', dedupeKey: `invoice_match_question:${c.id}:${e.total_cents}:${invoiceRef}`, pair: `${invoicePairPrefix(e)}${c.id}`,
      payload: { commitmentId: c.id, label: c.label, fromCents: c.amountCents, toCents: e.total_cents, sender: senderDisplay },
    }, now);
  }
}

/** The owner's answer to invoice_match_question: Yes updates the fixed cost as the act band does; No keeps the pair. */
export async function answerInvoiceQuestion(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void> {
  if (yes) {
    const [c] = await db.select().from(commitments).where(and(eq(commitments.id, Number(q.payload.commitmentId)), eq(commitments.active, 1)));
    const cents = Number(q.payload.toCents);
    if (c && Number.isInteger(cents) && changesAmount(c, cents)) await updateFromInvoice(db, c, cents, now);
  }
  await closeQuestion(db, q, yes, now);
}

/** §25.4 step 6: 30 days without a bank row → review ("betaald met cadeaukaart of contant?"), no longer counted. */
export async function flagStalePurchases(db: Db, now: Date): Promise<number> {
  const cutoff = addDays(amsterdamDay(now), -30);
  const stale = await db.select().from(purchases).where(and(eq(purchases.status, 'pending'), lte(purchases.purchasedAt, cutoff)));
  for (const p of stale) {
    await db.update(purchases).set({ status: 'needs_review' }).where(eq(purchases.id, p.id));
    await raiseAlert(db, { kind: 'purchase_pending_stale', dedupeKey: `purchase_pending_stale:${p.id}`, severity: 'info', payload: { merchant: p.merchant, cents: p.totalCents, purchaseId: p.id }, scheduleAt: null, route: p.transactionId != null ? `/purchases/${p.transactionId}` : null }, now);
  }
  return stale.length;
}
