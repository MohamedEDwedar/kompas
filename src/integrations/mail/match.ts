import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, ne, notLike, or } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, commitments, liabilities, purchaseItems, purchases, settings, transactions } from '@/data/schema';
import { raiseAlert } from '@/data/repos/alerts';
import { ownPurchases, removePlaceholder } from '@/data/repos/purchases';
import { syncCommitmentSplit } from '@/data/repos/split';
import { atomic } from '@/data/atomic';
import { closeQuestion, raiseQuestion, saidNoUnder, type OpenQuestion } from '@/data/repos/questions';
import { getSetting, setSetting } from '@/data/repos/settings';
import { engineFor } from '@/integrations/ai/route';
import { NAME_WITHHELD } from '@/integrations/ai/classifyQuestions';
import { descriptionSamples, withheldName } from '@/integrations/ai/samples';
import { band, classify, classifyBatched, partialAnswers, type Band, type ChoiceAnswer, type YesNoAnswer } from '@/integrations/classifier';
import { ORDER_MATCH_TASK, ORDER_MATCH_VERSION, orderMatchQuestion } from './matchQuestions';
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

/** The amount (±1 cent) and the date (±5 days): what every candidate bank row must pass. */
const passesFilters = (p: PurchaseForMatch, t: TxCandidate) =>
  t.amountCents < 0 && Math.abs(-t.amountCents - p.totalCents) <= 1 && Math.abs(daysBetween(p.purchasedAt.slice(0, 10), t.bookingDate)) <= MATCH_DAYS;

/** 0..1: the amount (±1 cent) and the date (±5 days) are required; then the merchant, or an intermediary. */
export function scoreMatch(p: PurchaseForMatch, t: TxCandidate): number {
  if (!passesFilters(p, t)) return 0;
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

interface Waiting { p: PurchaseDbRow; linked: TxRow | undefined; day: string; candidates: TxRow[]; fast: boolean }
const pairKey = (p: PurchaseDbRow, t: TxRow) => `${p.id}:${t.id}`;
/** M1: the classifier's answer per purchase and bank row, kept so a pair is asked once. */
const ORDER_ANSWER = 'orderMatch.answer.';

/**
 * M1 (Jev everywhere): the classifier's yes per purchase and bank row for the purchases without a same-name row (one
 * fan-out request for all pairs not answered before; answers are kept). null without a key or when the classifier
 * fails: today's scoring decides then.
 */
async function orderAnswers(db: Db, waiting: Waiting[], f?: typeof fetch): Promise<Map<string, number> | null> {
  const asked = waiting.filter((w) => !w.fast);
  if (!asked.length || (await engineFor(db, ORDER_MATCH_TASK)) !== 'classifier') return null;
  const pairs = asked.flatMap((w) => w.candidates.map((t) => ({ w, t })));
  const out = new Map<string, number>();
  const keys = pairs.map(({ w, t }) => ORDER_ANSWER + pairKey(w.p, t));
  for (const s of await db.select().from(settings).where(inArray(settings.key, keys))) {
    const v = Number(s.value);
    if (Number.isFinite(v)) out.set(s.key.slice(ORDER_ANSWER.length), v);
  }
  const todo = pairs.filter(({ w, t }) => !out.has(pairKey(w.p, t)));
  if (!todo.length) return out;
  const items = await db.select({ purchaseId: purchaseItems.purchaseId, name: purchaseItems.name }).from(purchaseItems).where(inArray(purchaseItems.purchaseId, [...new Set(todo.map(({ w }) => w.p.id))]));
  const batch = todo.map(({ w, t }) => {
    // A private person's name never leaves the phone: an `iban:` key's name only with a legal form.
    const name = t.counterpartyName ?? t.displayName;
    const payee = name && !withheldName(t.merchantKey, name) ? name : NAME_WITHHELD;
    return {
      w, t,
      state: {
        order: { shop: w.p.merchant, date: w.day, total: eur(w.p.totalCents), items: items.filter((i) => i.purchaseId === w.p.id).map((i) => i.name) },
        payment: { payee, description: descriptionSamples(t.merchantKey, [{ descriptionRaw: t.descriptionRaw, displayName: name }])[0] ?? '', amount: eur(-t.amountCents), date: t.bookingDate },
      },
      questions: (path: string) => ({ [path]: orderMatchQuestion(path) }),
    };
  });
  const pathOf = (_: unknown, i: number) => `m${i}`;
  const answers: Record<string, YesNoAnswer> = {};
  try {
    Object.assign(answers, await classifyBatched(db, { task: ORDER_MATCH_TASK, promptVersion: ORDER_MATCH_VERSION }, batch, pathOf, { fetch: f }));
  } catch (e) {
    log.warn('orderMatch: jev failed', String(e).slice(0, 120));
    Object.assign(answers, partialAnswers(e));
    if (!Object.keys(answers).length) return null;
  }
  for (const [i, { w, t }] of batch.entries()) {
    const a = answers[pathOf(null, i)];
    if (!a) continue;
    out.set(pairKey(w.p, t), a.yes);
    await setSetting(db, ORDER_ANSWER + pairKey(w.p, t), a.yes);
  }
  return out;
}

/**
 * Every purchase still waiting for its bank row (pending, in review, or refunded before the debit arrived) tries
 * the debits around its date; `txIds` limits the candidates to newly arrived rows. One bank row serves one
 * purchase. A row with the shop's own name is the fast path (today's scoring). M1 (Jev everywhere): with a key, the
 * classifier judges the other candidates — the highest yes at act merges, the best in the ask band sends a pending
 * purchase to review; without a key, or when it fails, today's scoring (the name, else the intermediary list).
 * Returns how many merged and how many bank rows were renamed to the shop (an intermediary's, or a payee the
 * classifier matched that does not name the shop).
 */
export async function rematchPurchases(db: Db, txIds?: number[], opts: { classifierFetch?: typeof fetch } = {}): Promise<{ matched: number; upgraded: number }> {
  const out = { matched: 0, upgraded: 0 };
  if (txIds && !txIds.length) return out;
  const open = await db.select().from(purchases).where(and(ownPurchases, inArray(purchases.status, ['pending', 'needs_review', 'refunded']))).orderBy(asc(purchases.purchasedAt), asc(purchases.id));
  // The purchase made so a card debit could be split (split-tx) holds its bank row without being an order: a mail purchase may still take that debit (both then point at it, the ledger merges them).
  const used = new Set((await db.select({ id: purchases.transactionId }).from(purchases).where(and(ownPurchases, or(isNull(purchases.dedupeHash), notLike(purchases.dedupeHash, 'split-tx:%'))))).map((r) => r.id).filter((id): id is number => id != null));
  const txSet = txIds ? new Set(txIds) : null; // filtered here: a five-year import's id list is no `IN (…)` statement
  const waiting: Waiting[] = [];
  for (const p of open) {
    if (p.liabilityId != null) continue; // paid through Klarna & co: no bank row carries it
    const linked = await txById(db, p.transactionId);
    if (linked && !isPlaceholder(p, linked)) continue; // already on its bank row
    const day = p.purchasedAt.slice(0, 10);
    const around = await db.select().from(transactions).where(and(
      ne(transactions.source, 'manual'), lt(transactions.amountCents, 0),
      gte(transactions.bookingDate, addDays(day, -MATCH_DAYS)), lte(transactions.bookingDate, addDays(day, MATCH_DAYS)),
    ));
    const candidates = around.filter((t) => (!txSet || txSet.has(t.id)) && !used.has(t.id) && passesFilters(p, t));
    if (candidates.length) waiting.push({ p, linked, day, candidates, fast: candidates.some((t) => scoreMatch(p, t) === 1) });
  }
  const jev = await orderAnswers(db, waiting, opts.classifierFetch);
  for (const { p, linked, day, candidates, fast } of waiting) {
    const free = candidates.filter((t) => !used.has(t.id));
    let bank: TxRow | undefined;
    let byJev = false;
    if (jev && !fast) {
      const best = free.map((t) => ({ t, yes: jev.get(pairKey(p, t)) ?? 0 })).sort((a, b) => b.yes - a.yes)[0];
      const b = best ? band(ORDER_MATCH_TASK, best.yes) : 'ignore';
      if (b === 'ask' && p.status === 'pending') await db.update(purchases).set({ status: 'needs_review' }).where(eq(purchases.id, p.id));
      if (b !== 'act') continue;
      bank = best.t;
      byJev = true;
    } else {
      let best: { t: TxRow; score: number } | null = null;
      for (const t of free) {
        const score = scoreMatch(p, t);
        const closer = best && score === best.score && Math.abs(daysBetween(day, t.bookingDate)) < Math.abs(daysBetween(day, best.t.bookingDate));
        if (score >= MIN_SCORE && (!best || score > best.score || closer)) best = { t, score };
      }
      bank = best?.t;
    }
    if (!bank) continue;
    used.add(bank.id);
    // The owner's own category on the placeholder, else the purchase's, fills a bank row nobody categorised by hand.
    const categoryId = linked?.categorySource === 'manual' ? linked.categoryId : p.categoryId;
    const patch: Partial<TxRow> = {};
    const namesShop = merchantSimilarity(p.merchant, [bank.displayName, bank.counterpartyName, bank.merchantKey]) > 0;
    if (isIntermediary(bank.counterpartyName ?? bank.displayName ?? '', bank.descriptionRaw) || (byJev && !namesShop)) {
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
 * (shop, amount, date, items) as the state. The purchase with its band (act or ask), else undefined. A purchase the
 * owner said No to for this refund is not offered. Only with the mail check on (consent) and a key; a failure gives
 * undefined (today's rule already found nothing).
 */
async function refundedPurchaseByJev(db: Db, e: Extraction, day: string, f?: typeof fetch): Promise<{ p: PurchaseDbRow; band: Band } | undefined> {
  if (!(await getSetting<boolean>(db, 'mailTriage')) || (await engineFor(db, REFUND_TASK)) !== 'classifier') return undefined;
  const refused = await saidNoUnder(db, refundPairPrefix(e, day));
  const open = (await db.select().from(purchases)
    .where(and(ownPurchases, inArray(purchases.status, [...LIVE]), gte(purchases.purchasedAt, addDays(day, -REFUND_WINDOW_DAYS)), lte(purchases.purchasedAt, day)))
    .orderBy(desc(purchases.purchasedAt), desc(purchases.id)).limit(MAX_REFUND_OPTIONS + refused.size)).filter((p) => !refused.has(String(p.id))).slice(0, MAX_REFUND_OPTIONS);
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
  const b = band(REFUND_TASK, a.confidence);
  const p = open.find((x) => `p${x.id}` === a.choice);
  return a.choice === NO_PURCHASE || b === 'ignore' || !p ? undefined : { p, band: b };
}

/** A total within a third to three times the stored amount is a price change; anything else is asked, never applied. */
const plausibleInvoice = (c: CommitmentRow, cents: number) => cents * 3 >= c.amountCents && cents <= c.amountCents * 3;

/** The Inbox asks whether this invoice changes this fixed cost (once per invoice and fixed cost). */
async function askInvoice(db: Db, e: Extraction, c: CommitmentRow, senderDisplay: string, now: Date): Promise<void> {
  const invoiceRef = e.order_id ?? e.subscription?.period_start ?? e.purchased_at ?? '';
  await raiseQuestion(db, {
    kind: 'invoice_match_question', dedupeKey: `invoice_match_question:${c.id}:${e.total_cents}:${invoiceRef}`, pair: `${invoicePairPrefix(e)}${c.id}`,
    payload: { commitmentId: c.id, label: c.label, fromCents: c.amountCents, toCents: e.total_cents, sender: senderDisplay },
  }, now);
}

/** The "not this one" pairs of one refund (shop, amount, day) and a purchase: `refund:<shop>:<cents>:<day>:<purchase id>`. */
const refundPairPrefix = (e: Extraction, day: string) => `refund:${normaliseName(e.merchant)}:${e.total_cents}:${day}:`;

/**
 * A refund e-mail: the purchase (by order number, else same shop and amount within 60 days, else — M4 — Jev's
 * Choice among the live purchases, at act; in the ask band the Inbox asks first, refund_match_question) is refunded.
 * On its bank row the refund date strikes it through; a placeholder simply goes. A partial refund of a purchase not
 * yet on the bank lowers what it counts. Raises refund_received once per refund.
 */
export async function applyRefund(db: Db, e: Extraction, now: Date, opts: { classifierFetch?: typeof fetch } = {}): Promise<void> {
  const day = e.purchased_at ?? amsterdamDay(now);
  const orderId = e.refund_of_order_id ?? e.order_id;
  const live = and(ownPurchases, inArray(purchases.status, [...LIVE]));
  let [p] = orderId
    ? await db.select().from(purchases).where(and(live, eq(purchases.orderId, orderId)))
    : await db.select().from(purchases).where(and(live, eq(purchases.merchantKey, `name:${normaliseName(e.merchant)}`), eq(purchases.totalCents, e.total_cents), gte(purchases.purchasedAt, addDays(day, -60))));
  if (!p && !orderId) {
    const hit = await refundedPurchaseByJev(db, e, day, opts.classifierFetch);
    if (hit?.band === 'ask') {
      await raiseQuestion(db, {
        kind: 'refund_match_question', dedupeKey: `refund_match_question:${hit.p.id}:${e.total_cents}:${day}`, pair: `${refundPairPrefix(e, day)}${hit.p.id}`,
        payload: { purchaseId: hit.p.id, shop: hit.p.merchant, purchasedAt: hit.p.purchasedAt.slice(0, 10), cents: e.total_cents, day },
      }, now);
      return;
    }
    p = hit?.p as typeof p;
  }
  if (!p) {
    log.info('mail.refund without purchase', { merchant: e.merchant });
    return;
  }
  await refundPurchase(db, p, e.total_cents, day, now);
}

/** The owner's answer to refund_match_question: Yes settles the refund as the act band does; No keeps the pair. */
export async function answerRefundQuestion(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void> {
  const cents = Number(q.payload.cents);
  const day = String(q.payload.day ?? '');
  if (yes && Number.isInteger(cents) && cents > 0 && day) {
    const [p] = await db.select().from(purchases).where(and(ownPurchases, eq(purchases.id, Number(q.payload.purchaseId)), inArray(purchases.status, [...LIVE])));
    if (p) await refundPurchase(db, p, cents, day, now);
  }
  await closeQuestion(db, q, yes, now);
}

/** The refund arithmetic for one purchase (unchanged): refunded in full, or a pending purchase counts less. */
async function refundPurchase(db: Db, p: PurchaseDbRow, cents: number, day: string, now: Date): Promise<void> {
  await atomic(db, () => applyRefundMoney(db, p, cents, day, now));
}

async function applyRefundMoney(db: Db, p: PurchaseDbRow, cents: number, day: string, now: Date): Promise<void> {
  // The alert insert is the idempotency gate: a refund read twice (a retried mail) changes the money once.
  // It shares one transaction with the money changes: a failure after the alert leaves neither, so the retry applies it once.
  const fresh = await raiseAlert(db, { kind: 'refund_received', dedupeKey: `refund_received:${p.id}:${cents}:${day}`, severity: 'info', payload: { merchant: p.merchant, cents: cents, purchasedAt: p.purchasedAt }, scheduleAt: null, route: null }, now);
  if (!fresh) return;
  const linked = await txById(db, p.transactionId);
  if (cents >= p.totalCents) {
    if (isPlaceholder(p, linked)) {
      await removePlaceholder(db, linked!.id, null);
      await db.update(purchases).set({ status: 'refunded', refundedAt: day, transactionId: null }).where(eq(purchases.id, p.id));
    } else {
      await db.update(purchases).set({ status: 'refunded', refundedAt: day }).where(eq(purchases.id, p.id));
      if (linked) await db.update(transactions).set({ refundedAt: day }).where(eq(transactions.id, linked.id));
    }
  } else if (p.status === 'pending' || p.status === 'needs_review') {
    const left = p.totalCents - cents;
    // ponytail: refunds stay on the phone that received the mail; share the edited total when the split needs it
    await db.update(purchases).set({ totalCents: left }).where(eq(purchases.id, p.id));
    if (isPlaceholder(p, linked)) await db.update(transactions).set({ amountCents: -left }).where(eq(transactions.id, linked!.id));
  }
  // Paid through Klarna & co: the refund also lowers what is owed there.
  if (p.liabilityId != null) {
    const [l] = await db.select().from(liabilities).where(eq(liabilities.id, p.liabilityId));
    if (l) await db.update(liabilities).set({ currentBalanceCents: Math.max(0, l.currentBalanceCents - Math.min(cents, p.totalCents)), updatedAt: now.toISOString() }).where(eq(liabilities.id, l.id));
  }
}

type CommitmentRow = typeof commitments.$inferSelect;
/** More than 2 % off the stored amount (a fixed cost without an amount is never updated from an invoice). */
const changesAmount = (c: CommitmentRow, cents: number) => c.amountCents > 0 && Math.abs(cents - c.amountCents) / c.amountCents > 0.02;

/** Today's update: the new amount, said once (commitment_amount_changed). */
async function updateFromInvoice(db: Db, c: CommitmentRow, cents: number, now: Date): Promise<void> {
  await db.update(commitments).set({ amountCents: cents }).where(eq(commitments.id, c.id));
  await syncCommitmentSplit(db, c.id, now); // a shared cost's split follows its amount (COR3)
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
    if (!changesAmount(exact, e.total_cents)) return;
    if (plausibleInvoice(exact, e.total_cents)) await updateFromInvoice(db, exact, e.total_cents, now);
    else await askInvoice(db, e, exact, senderDisplay, now);
    return;
  }
  if (!active.some((k) => changesAmount(k, e.total_cents))) return; // nothing an answer could change: no call
  const m = await matchInvoice(db, e, senderDisplay, { fetch: opts.classifierFetch });
  const c = m ? active.find((k) => k.id === m.commitmentId) : undefined;
  if (!m || !c || !changesAmount(c, e.total_cents)) return;
  if (m.band === 'act' && plausibleInvoice(c, e.total_cents)) await updateFromInvoice(db, c, e.total_cents, now);
  else if (m.band !== 'ignore') await askInvoice(db, e, c, senderDisplay, now);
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
  const stale = await db.select().from(purchases).where(and(ownPurchases, eq(purchases.status, 'pending'), lte(purchases.purchasedAt, cutoff)));
  for (const p of stale) {
    await db.update(purchases).set({ status: 'needs_review' }).where(eq(purchases.id, p.id));
    await raiseAlert(db, { kind: 'purchase_pending_stale', dedupeKey: `purchase_pending_stale:${p.id}`, severity: 'info', payload: { merchant: p.merchant, cents: p.totalCents, purchaseId: p.id }, scheduleAt: null, route: p.transactionId != null ? `/purchases/${p.transactionId}` : null }, now);
  }
  return stale.length;
}
