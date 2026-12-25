import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { chunks } from '@/lib/chunk';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts, categories, liabilities, liabilityPayments, liabilityPurchases, mailSenders, merchantRules, transactions } from '../schema';
import { LIABILITY_PURCHASES, type LiabilityPurchaseRaw } from '../demo/liabilities';
import { getClock } from '@/lib/clock';
import { amsterdamDay, formatDay } from '@/lib/dates';
import { normaliseName, storeKeyForName } from '@/normalise/merchant';
import { recordVariant } from './stores';
import { categoryIdByKey } from './categories';
import { PAYLATER_PROVIDER_LABEL, payLaterLabel } from '@/lib/paylater';
import { payLaterProvider } from './payLater';
import { stampOwnerEdit } from './receipts';
import { endSplitOf } from './split';
import { deleteSetting, getSetting, setSetting } from './settings';
import { atomic } from '../atomic';
import { afterLiabilityChange } from './liabilityLedger';
import { scheduleOf as scheduleFromPlan, spreadOver, yourParts, type LiabilityFacts } from '@/engine/outstanding';
import { parseSharedOrders, SHARED_ORDERS } from './myShare';

export interface LiabilityRow {
  id: number;
  label: string;
  // Nullable override for LiabilityCard's avatar (schema.ts's own comment on this column) — a row
  // without one falls back to the general split-on-"·" initials rule.
  initials: string | null;
  openingBalanceCents: number;
  currentBalanceCents: number;
  instalmentCents: number | null;
  dueDay: number | null;
  // Phase 4: the provider key, whether the owner still has to enter the balance, the last bank instalment.
  provider: string;
  balanceSource: 'derived' | 'owner' | 'unknown';
  lastPayment: { cents: number; date: string } | null;
  // Phase 6c: the earliest open instalment from the purchases' tables (null: fall back to the due day), and
  // where the facts come from — bank instalments seen, and/or purchases read from e-mail.
  nextDue: { date: string; cents: number } | null;
  paths: { bank: boolean; mail: boolean };
}
export interface Instalment { due: string; amountCents: number }
const scheduleOf = (json: string | null): Instalment[] => (json ? (JSON.parse(json) as Instalment[]) : []);

/** The owner deleted this provider: the detector never records it again (until it is added by hand). */
export const dismissedLiabilityKey = (provider: string) => `liability.dismissed.${provider}`;

export async function listLiabilities(db: Db, now: Date = getClock()()): Promise<LiabilityRow[]> {
  const rows = await db.select().from(liabilities).where(eq(liabilities.active, 1));
  const ids = rows.map((l) => l.id);
  const payments = rows.length ? await db.select().from(liabilityPayments).where(inArray(liabilityPayments.liabilityId, ids)).orderBy(desc(liabilityPayments.date), desc(liabilityPayments.id)) : [];
  const bought = rows.length ? await db.select().from(liabilityPurchases).where(inArray(liabilityPurchases.liabilityId, ids)) : [];
  const mailSenders_ = (await db.select().from(mailSenders).where(eq(mailSenders.status, 'active'))).map((m) => ({ pattern: m.addressPattern, name: m.displayName.toLowerCase() }));
  const today = amsterdamDay(now);
  return rows.map((l) => {
    const last = payments.find((p) => p.liabilityId === l.id);
    const mine = bought.filter((b) => b.liabilityId === l.id);
    const open = mine.flatMap((b) => scheduleOf(b.scheduleJson)).filter((i) => i.due >= today).sort((a, b) => a.due.localeCompare(b.due));
    const nextDue = open.length ? { date: open[0].due, cents: open.filter((i) => i.due === open[0].due).reduce((a, i) => a + i.amountCents, 0) } : null;
    const mail = mine.some((b) => b.source === 'mail') || mailSenders_.some((m) => m.pattern.includes(`@${l.provider}.`) || m.name === l.label.toLowerCase());
    return {
      id: l.id, label: l.label, initials: l.initials, openingBalanceCents: l.openingBalanceCents, currentBalanceCents: l.currentBalanceCents, instalmentCents: l.instalmentCents, dueDay: l.dueDay,
      provider: l.provider, balanceSource: l.balanceSource, lastPayment: last ? { cents: last.amountCents, date: last.date } : null,
      nextDue, paths: { bank: !!last, mail },
    };
  });
}

// The liability of one pay-later provider, created on first sight with an unknown balance; null when the owner deleted this provider.
async function liabilityFor(db: Db, provider: string, label: string, merchantRuleId: number | null): Promise<{ id: number; created: boolean } | null> {
  const [have] = await db.select({ id: liabilities.id }).from(liabilities).where(and(eq(liabilities.provider, provider), eq(liabilities.active, 1)));
  if (have) return { id: have.id, created: false };
  if (await getSetting<boolean>(db, dismissedLiabilityKey(provider))) return null;
  const [row] = await db.insert(liabilities).values({ label, provider, openingBalanceCents: 0, currentBalanceCents: 0, balanceSource: 'unknown', merchantRuleId, updatedAt: getClock()().toISOString() }).returning({ id: liabilities.id });
  return { id: row.id, created: true };
}

/** The provider's liability, made on first sight (Phase 6c: from a BNPL e-mail, whose amount is known); null: the owner deleted it. */
export async function liabilityForProvider(db: Db, provider: string, label: string, _now: Date): Promise<number | null> {
  return (await liabilityFor(db, provider, label, null))?.id ?? null;
}

// Winkels (stores spec §2.1): the shop's spelling on a pay-later purchase, keyed like a bank row.
async function recordBnplVariant(db: Db, merchant: string, day: string): Promise<void> {
  if (merchant.trim()) await recordVariant(db, storeKeyForName(merchant), merchant, 'bnpl', day.slice(0, 10));
}

/** A debt made at `createdAt` can be that of an order placed on `day` (Amsterdam). */
export const madeOnOrAfter = (createdAt: string, day: string): boolean => !Number.isNaN(Date.parse(createdAt)) && amsterdamDay(new Date(createdAt)) >= day.slice(0, 10);

interface NewLiabilityPurchase { liabilityId: number; merchant: string; amountCents: number; plan: 'pay_later_30' | 'in_3' | 'financing'; schedule: Instalment[]; source: 'manual' | 'mail'; categoryId: number | null; transactionId: number | null; purchasedAt?: string; receiptId?: number | null }
/** `dayStated`: the mail named the order's day; else `purchasedAt` is the day it arrived, which can be long after the order. */
type OrderDebt = NewLiabilityPurchase & { receiptId: number; purchasedAt: string; dayStated?: boolean };

/**
 * "Reset mail" and "Reset receipts" keep what is owed, without its order: the debt of an order read again, else null. The same shop and
 * first due day (without one, the same amount), and made on or after the order's day, because orders of other days can share a due day: a
 * debt is made when its mail is read, never before the order. The same amount first, else the highest lower one: a refund may have lowered it.
 * A mail that names no day says less: only a debt of the same due day and amount is its own.
 */
async function debtWithoutOrder(db: Db, i: OrderDebt): Promise<typeof liabilityPurchases.$inferSelect | null> {
  const due = i.schedule[0]?.due ?? null;
  const stated = i.dayStated !== false;
  const shop = storeKeyForName(i.merchant);
  const same = (await db.select().from(liabilityPurchases).where(and(eq(liabilityPurchases.liabilityId, i.liabilityId), eq(liabilityPurchases.source, 'mail'), isNull(liabilityPurchases.receiptId))).orderBy(asc(liabilityPurchases.id)))
    .filter((p) => storeKeyForName(p.merchant) === shop && p.firstDue === due && (stated ? madeOnOrAfter(p.createdAt, i.purchasedAt) : due != null));
  const lower = due == null || !stated ? [] : same.filter((p) => p.amountCents < i.amountCents).sort((a, b) => b.amountCents - a.amountCents || a.id - b.id);
  return same.find((p) => p.amountCents === i.amountCents) ?? lower[0] ?? null;
}

/**
 * The debt of a mail order: a new one, or its own from before a reset, as the order says it now. It takes the full amount again, because
 * its refunds are read again too. Not an amount or a plan the owner typed (typedDebtKey), nor its instalments. Such an order stays the
 * owner's (stampOwnerEdit).
 */
export async function recordOrderDebt(db: Db, i: OrderDebt, now: Date): Promise<void> {
  const old = await debtWithoutOrder(db, i);
  if (!old) { await addLiabilityPurchase(db, i, now); return; }
  const scheduleJson = i.schedule.length ? JSON.stringify(i.schedule) : null;
  const typed = (await debtTypedAt(db, old.id)) != null;
  // Before 25 Dec 2026 an edit changed the amount and left the order's table; a refund lowered both. Not a financing debt: a refund before
  // 24 Dec lowered its amount only, and the edit sheet never left one with that plan.
  const typedBefore = !typed && old.plan !== 'financing' && old.amountCents !== i.amountCents && old.scheduleJson === scheduleJson;
  await db.update(liabilityPurchases).set({
    merchant: i.merchant, categoryId: i.categoryId, transactionId: i.transactionId, receiptId: i.receiptId,
    ...(!typed && {
      amountCents: typedBefore ? old.amountCents : i.amountCents, plan: i.plan, firstDue: i.schedule[0]?.due ?? null, instalments: Math.max(1, i.schedule.length),
      scheduleJson: typedBefore && i.schedule.length ? JSON.stringify(spreadOver(i.schedule, old.amountCents)) : scheduleJson,
    }),
  }).where(eq(liabilityPurchases.id, old.id));
  if (typedBefore) await setSetting(db, typedDebtKey(old.id), old.createdAt); // when is not known, but not before the debt was made
  if (typed || typedBefore) await stampOwnerEdit(db, i.receiptId);
  await afterLiabilityChange(db, i.liabilityId, now);
}

/** A purchase on the provider's account: its amount joins the balance; the schedule gives the next instalments. */
export async function addLiabilityPurchase(db: Db, i: NewLiabilityPurchase, now: Date): Promise<number> {
  const [p] = await db.insert(liabilityPurchases).values({
    liabilityId: i.liabilityId, merchant: i.merchant, amountCents: i.amountCents, plan: i.plan, firstDue: i.schedule[0]?.due ?? null, instalments: Math.max(1, i.schedule.length),
    remainingCents: i.amountCents, source: i.source, transactionId: i.transactionId, categoryId: i.categoryId, scheduleJson: i.schedule.length ? JSON.stringify(i.schedule) : null, createdAt: now.toISOString(), receiptId: i.receiptId ?? null,
  }).returning({ id: liabilityPurchases.id });
  await recordBnplVariant(db, i.merchant, i.purchasedAt ?? amsterdamDay(now));
  await afterLiabilityChange(db, i.liabilityId, now);
  return p.id;
}

/**
 * §24.3 from the bank side: debits in the "openstaand" category (the pay-later providers, ICS…) are instalments, recorded at once
 * (decision 7.2, no question). The first one of a provider creates its liability with an unknown balance; the owner can type it.
 * Each debit is recorded once; the instalment is the latest amount, the due day the day two payments share. A provider the owner deleted is skipped.
 */
export async function updateLiabilitiesFromInstalments(db: Db, newTransactionIds: number[], now: Date): Promise<{ created: number; payments: number }> {
  const out = { created: 0, payments: 0 };
  if (!newTransactionIds.length) return out;
  const select = (part: number[]) => db
    .select({ id: transactions.id, date: transactions.bookingDate, amountCents: transactions.amountCents, merchantKey: transactions.merchantKey, displayName: transactions.displayName, ruleId: merchantRules.id, ruleName: merchantRules.displayName })
    .from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId))
    .leftJoin(merchantRules, eq(merchantRules.merchantKey, transactions.merchantKey))
    .where(and(inArray(transactions.id, part), eq(categories.key, CATEGORY_KEY.outstanding)));
  const rows = (await Promise.all(chunks(newTransactionIds).map(select))).flat();
  const paidOn = new Set<number>();
  for (const t of rows.filter((r) => r.amountCents < 0).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)) {
    // Named after the provider on every path (Task 8b review): Jev's provider answer, else the name normalised.
    const label = payLaterLabel(t.ruleName ?? t.displayName ?? t.merchantKey, await payLaterProvider(db, t.merchantKey));
    const provider = normaliseName(label).toLowerCase() || t.merchantKey;
    const l = await liabilityFor(db, provider, label, t.ruleId);
    if (!l) continue; // the owner deleted this provider
    if (l.created) out.created++;
    const paid = -t.amountCents;
    const [p] = await db.insert(liabilityPayments).values({ liabilityId: l.id, transactionId: t.id, amountCents: paid, date: t.date }).onConflictDoNothing().returning({ id: liabilityPayments.id });
    if (!p) continue;
    out.payments++;
    const [cur] = await db.select().from(liabilities).where(eq(liabilities.id, l.id));
    const days = (await db.select({ date: liabilityPayments.date }).from(liabilityPayments).where(eq(liabilityPayments.liabilityId, l.id))).map((r) => Number(r.date.slice(8, 10)));
    const shared = days.find((d, i) => days.indexOf(d) !== i);
    await db.update(liabilities).set({
      instalmentCents: paid, dueDay: shared ?? cur.dueDay, updatedAt: now.toISOString(),
      ...(cur.balanceSource === 'owner' && { currentBalanceCents: Math.max(0, cur.currentBalanceCents - paid) }), // a typed balance still falls with each payment
    }).where(eq(liabilities.id, l.id));
    paidOn.add(l.id);
  }
  for (const id of paidOn) await afterLiabilityChange(db, id, now); // once per provider, whatever the number of payments
  return out;
}

/** A debit the owner moved out of Openstaand is no instalment any more: its payments go; a provider left with nothing known goes; the others recompute. */
export async function removeNonOutstandingPayments(db: Db, now: Date): Promise<number> {
  const stale = await db.select({ id: liabilityPayments.id, liabilityId: liabilityPayments.liabilityId }).from(liabilityPayments)
    .leftJoin(transactions, eq(transactions.id, liabilityPayments.transactionId)).leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(sql`${categories.key} is null or ${categories.key} <> ${CATEGORY_KEY.outstanding}`);
  if (!stale.length) return 0;
  await db.delete(liabilityPayments).where(inArray(liabilityPayments.id, stale.map((s) => s.id)));
  for (const liabilityId of new Set(stale.map((s) => s.liabilityId))) {
    const [l] = await db.select().from(liabilities).where(eq(liabilities.id, liabilityId));
    const [{ n }] = await db.select({ n: sql<number>`(select count(*) from liability_payments where liability_id = ${liabilityId}) + (select count(*) from liability_purchases where liability_id = ${liabilityId})`.mapWith(Number) }).from(liabilities).where(eq(liabilities.id, liabilityId));
    if (l && l.balanceSource === 'unknown' && n === 0) await db.delete(liabilities).where(eq(liabilities.id, liabilityId));
    else await afterLiabilityChange(db, liabilityId, now);
  }
  return stale.length;
}

/** Edit balance: what is still owed (null: keep it as it is), the instalment and its day. A typed balance wins until "Use the calculated balance". */
export async function setBalance(db: Db, liabilityId: number, cents: number | null, instalmentCents: number | null, dueDay: number | null): Promise<void> {
  const [l] = await db.select().from(liabilities).where(eq(liabilities.id, liabilityId));
  if (!l) return;
  await db.update(liabilities).set({
    ...(cents != null && { currentBalanceCents: cents, openingBalanceCents: l.openingBalanceCents || cents, balanceSource: 'owner' as const }),
    instalmentCents: instalmentCents ?? l.instalmentCents, dueDay: dueDay ?? l.dueDay, updatedAt: getClock()().toISOString(),
  }).where(eq(liabilities.id, liabilityId));
  if (cents != null) await setSetting(db, typedBalanceKey(liabilityId), { at: getClock()().toISOString(), refunds: [] } satisfies TypedBalance);
}

/** When the owner typed the balance, and which refunds were taken off it since. Goes with "Reset plan" (`liability.%`), not with "Reset mail". */
interface TypedBalance { at: string; refunds: string[] }
const typedBalanceKey = (liabilityId: number) => `liability.${liabilityId}.typed`;

/**
 * A typed balance falls with a refund as it does with a payment, by what was still open of the order (`openCents`). Only when the order was
 * in it and the refund was not: placed up to the day it was typed, refunded after that. An order placed later never raised it. A refund is
 * taken off once, also when "Reset mail" has it read again.
 */
export async function lowerTypedBalance(db: Db, liabilityId: number, r: { orderedOn: string; cents: number; openCents: number; refundedAt: string }): Promise<void> {
  const [l] = await db.select().from(liabilities).where(eq(liabilities.id, liabilityId));
  if (!l || l.balanceSource !== 'owner' || r.openCents <= 0) return;
  // A version before 25 Dec 2026 did not keep the moment: the row was last changed then or later.
  const typed = (await getSetting<TypedBalance>(db, typedBalanceKey(liabilityId))) ?? { at: l.updatedAt, refunds: [] };
  const refund = `${r.refundedAt}|${r.cents}`;
  if (r.orderedOn.slice(0, 10) > amsterdamDay(new Date(typed.at)) || !(Date.parse(r.refundedAt) > Date.parse(typed.at)) || typed.refunds.includes(refund)) return;
  await db.update(liabilities).set({ currentBalanceCents: Math.max(0, l.currentBalanceCents - r.openCents) }).where(eq(liabilities.id, liabilityId));
  await setSetting(db, typedBalanceKey(liabilityId), { at: typed.at, refunds: [...typed.refunds, refund] } satisfies TypedBalance);
}
export async function clearBalance(db: Db, liabilityId: number): Promise<void> {
  await deleteSetting(db, typedBalanceKey(liabilityId));
  await db.update(liabilities).set({ balanceSource: 'derived' }).where(eq(liabilities.id, liabilityId));
  await afterLiabilityChange(db, liabilityId, getClock()());
}
export async function addLiability(db: Db, i: { label: string; balanceCents: number | null; instalmentCents: number | null; dueDay: number | null }): Promise<number> {
  const now = getClock()();
  const label = i.label.trim();
  const provider = normaliseName(label).toLowerCase() || label.toLowerCase();
  await deleteSetting(db, dismissedLiabilityKey(provider)); // adding it by hand again is the owner's own word
  const [have] = await db.select({ id: liabilities.id }).from(liabilities).where(and(eq(liabilities.provider, provider), eq(liabilities.active, 1)));
  const id = have?.id ?? (await db.insert(liabilities).values({ label, provider, openingBalanceCents: 0, currentBalanceCents: 0, balanceSource: 'unknown', updatedAt: now.toISOString() }).returning({ id: liabilities.id }))[0].id;
  await setBalance(db, id, i.balanceCents, i.instalmentCents, i.dueDay);
  return id;
}
export async function renameLiability(db: Db, liabilityId: number, label: string): Promise<void> {
  await db.update(liabilities).set({ label: label.trim(), updatedAt: getClock()().toISOString() }).where(eq(liabilities.id, liabilityId));
}
/** Delete a provider: remembered, so the detector never records it again. */
export async function deleteLiability(db: Db, liabilityId: number): Promise<void> {
  const [l] = await db.select({ provider: liabilities.provider }).from(liabilities).where(eq(liabilities.id, liabilityId));
  if (!l) return;
  await atomic(db, async () => {
    await setSetting(db, dismissedLiabilityKey(l.provider), true);
    await db.delete(liabilityPayments).where(eq(liabilityPayments.liabilityId, liabilityId));
    for (const p of await db.select({ receiptId: liabilityPurchases.receiptId }).from(liabilityPurchases).where(eq(liabilityPurchases.liabilityId, liabilityId))) if (p.receiptId != null) await stampOwnerEdit(db, p.receiptId);
    await db.delete(liabilityPurchases).where(eq(liabilityPurchases.liabilityId, liabilityId));
    await db.delete(liabilities).where(eq(liabilities.id, liabilityId));
    await deleteSetting(db, typedBalanceKey(liabilityId));
  });
}
/** When the owner typed this debt's amount or plan: an order read again after "Reset mail" leaves them as they are, and so does a refund from before. */
const typedDebtKey = (id: number) => `liability.purchase.${id}.typed`;
export const debtTypedAt = (db: Db, id: number): Promise<string | null> => getSetting<string>(db, typedDebtKey(id));

/**
 * Edit a purchase: shop, amount, and (given) its plan and category; its spend row and its instalments follow. A hand-added one has no table
 * of its own (the plan's is used); a mail order's is shared anew over its days, or made by the new plan from the first due day.
 */
export async function updatePurchase(db: Db, id: number, v: { merchant: string; amountCents: number; plan?: 'pay_later_30' | 'in_3'; categoryKey?: string | null }): Promise<void> {
  const categoryId = v.categoryKey ? await categoryIdByKey(db, v.categoryKey) : null;
  const [old] = await db.select().from(liabilityPurchases).where(eq(liabilityPurchases.id, id));
  if (!old) return;
  // The sheet knows two plans and shows a financing order as one of them: sent back as it was shown, that is no change.
  const shown = old.plan !== 'financing' ? old.plan : old.instalments > 1 && old.firstDue ? 'in_3' : 'pay_later_30';
  const plan = v.plan !== shown ? v.plan : undefined;
  const changed = plan != null || v.amountCents !== old.amountCents;
  const table = old.scheduleJson && changed ? (plan ? scheduleFromPlan({ amountCents: v.amountCents, plan, firstDue: old.firstDue, scheduleJson: null }) : spreadOver(scheduleOf(old.scheduleJson), v.amountCents)) : [];
  if (changed && old.source === 'mail') await setSetting(db, typedDebtKey(id), getClock()().toISOString()); // first: a crash after it only keeps more
  const [p] = await db.update(liabilityPurchases).set({
    merchant: v.merchant.trim(), amountCents: v.amountCents,
    ...(plan && { plan, instalments: PARTS[plan] }), ...(table.length > 0 && { scheduleJson: JSON.stringify(table) }), ...(categoryId != null && { categoryId }),
  }).where(eq(liabilityPurchases.id, id)).returning({ liabilityId: liabilityPurchases.liabilityId, transactionId: liabilityPurchases.transactionId, source: liabilityPurchases.source, receiptId: liabilityPurchases.receiptId });
  if (!p) return;
  if (p.receiptId != null) await stampOwnerEdit(db, p.receiptId);
  if (p.source === 'manual' && p.transactionId != null) await db.update(transactions).set({ amountCents: -v.amountCents, displayName: v.merchant.trim(), ...(categoryId != null && { categoryId }) }).where(eq(transactions.id, p.transactionId));
  await afterLiabilityChange(db, p.liabilityId, getClock()());
}
export async function deletePurchase(db: Db, id: number): Promise<void> {
  const [p] = await db.select().from(liabilityPurchases).where(eq(liabilityPurchases.id, id));
  if (!p) return;
  if (p.source === 'manual' && p.transactionId != null) await endSplitOf(db, { transactionId: p.transactionId }, getClock()()); // the order goes whole: the others owe no part of it
  await atomic(db, async () => {
    await db.delete(liabilityPurchases).where(eq(liabilityPurchases.id, id));
    if (p.receiptId != null) await stampOwnerEdit(db, p.receiptId); // taking an order off pay later is an edit of it
    if (p.source === 'manual' && p.transactionId != null) await db.delete(transactions).where(eq(transactions.id, p.transactionId)); // its own spend row; a mail order's receipt and spend stay
  });
  await afterLiabilityChange(db, p.liabilityId, getClock()());
}
/** What the engine needs per liability to count the instalments due in a cycle: a shared order's at your part of them, and what the bank takes beside it. */
export async function loadInstalmentFacts(db: Db): Promise<LiabilityFacts[]> {
  // One statement (it runs inside every cycle read): the active liabilities with their purchases, and what was shared of those.
  const first = sql`(select min(o.id) from liability_purchases o join liabilities a on a.id = o.liability_id where a.active = 1)`; // that value rides on one row
  const rows = await db.select({ l: liabilities, p: liabilityPurchases, shared: sql<string | null>`case when ${liabilityPurchases.id} = ${first} then ${SHARED_ORDERS} end` }).from(liabilities).leftJoin(liabilityPurchases, eq(liabilityPurchases.liabilityId, liabilities.id)).where(eq(liabilities.active, 1)).orderBy(liabilities.id);
  const shared = new Map(parseSharedOrders(rows.find((r) => r.shared != null)?.shared).map((o) => [o.id, o.changes]));
  const byId = new Map<number, LiabilityFacts>();
  for (const { l, p } of rows) {
    let f = byId.get(l.id);
    if (!f) byId.set(l.id, (f = { id: l.id, label: l.label, balanceKnown: l.balanceSource !== 'unknown', balanceCents: l.currentBalanceCents, instalmentCents: l.instalmentCents, dueDay: l.dueDay, schedule: [] }));
    if (!p) continue;
    const table = scheduleFromPlan({ amountCents: p.amountCents, plan: p.plan, firstDue: p.firstDue, scheduleJson: p.scheduleJson }), changes = shared.get(p.id);
    const parts = (changes && table.length ? yourParts(table, changes) : table).map((x) => ({ merchant: p.merchant, ...x }));
    f.schedule.push(...parts);
    (f.orders ??= []).push({ amountCents: p.amountCents, remainingCents: p.remainingCents, parts });
  }
  return [...byId.values()];
}

const PROVIDER_LABEL: Record<string, string> = PAYLATER_PROVIDER_LABEL;
const PARTS = { pay_later_30: 1, in_3: 3, financing: 12 } as const;

/**
 * Aankoop toevoegen (§24.3): the purchase counts as spend on the day it is bought — a manual transaction in
 * its own category — and raises the provider's balance; the later instalments only lower that balance.
 * Without any account yet (no bank import) only the purchase is kept.
 */
export async function addPurchase(db: Db, input: { provider: string; merchant: string; amountCents: number; plan: 'pay_later_30' | 'in_3' | 'financing'; categoryId: number | null; firstDue: string | null; date?: string }): Promise<number> {
  const now = getClock()();
  // Adding a purchase by hand re-adds a provider the owner deleted: the owner's own word clears the memory.
  const lid = await addLiability(db, { label: PROVIDER_LABEL[input.provider] ?? input.provider, balanceCents: null, instalmentCents: null, dueDay: null });
  const id = await recordPurchase(db, lid, { ...input, day: input.date ?? amsterdamDay(now), label: PROVIDER_LABEL[input.provider] ?? input.provider }, now);
  await afterLiabilityChange(db, lid, now);
  return id;
}

// The purchase row and, with an account, its spend on `day`: a manual transaction in its own category.
async function recordPurchase(db: Db, liabilityId: number, i: { merchant: string; amountCents: number; plan: 'pay_later_30' | 'in_3' | 'financing'; categoryId: number | null; firstDue: string | null; day: string; label: string }, now: Date): Promise<number> {
  const [account] = await db.select({ id: accounts.id }).from(accounts).limit(1);
  const [p] = await db.insert(liabilityPurchases).values({
    liabilityId, merchant: i.merchant, amountCents: i.amountCents, plan: i.plan, firstDue: i.firstDue, instalments: PARTS[i.plan],
    remainingCents: i.amountCents, source: 'manual', categoryId: i.categoryId, createdAt: now.toISOString(),
  }).returning({ id: liabilityPurchases.id });
  await recordBnplVariant(db, i.merchant, i.day);
  if (account) {
    const [tx] = await db.insert(transactions).values({
      accountId: account.id, bookingDate: i.day, valueDate: i.day, amountCents: -i.amountCents, currency: 'EUR', descriptionRaw: `${i.label} · ${i.merchant}`,
      merchantKey: `name:${normaliseName(i.merchant)}`, displayName: i.merchant, categoryId: i.categoryId, categorySource: 'manual', source: 'manual',
      dedupeHash: `manual:purchase:${p.id}`, needsReview: 0, createdAt: now.toISOString(),
    }).returning({ id: transactions.id });
    await db.update(liabilityPurchases).set({ transactionId: tx.id }).where(eq(liabilityPurchases.id, p.id));
  }
  return p.id;
}

/**
 * Sheet/PurchaseAssign (UI spec §5.40, §12 item 21): the shop behind a provider's bank-only payments. The purchase
 * counts as spend on the day of the first payment; the balance follows (purchase minus the payments already seen) unless the owner typed it.
 */
export async function assignUnknownPurchase(db: Db, i: { liabilityId: number; merchant: string; amountCents: number; plan: 'pay_later_30' | 'in_3'; categoryKey: string | null; date: string }): Promise<number> {
  const now = getClock()();
  const [l] = await db.select().from(liabilities).where(eq(liabilities.id, i.liabilityId));
  if (!l) throw new Error(`no liability ${i.liabilityId}`);
  const categoryId = i.categoryKey ? await categoryIdByKey(db, i.categoryKey) : null;
  const id = await recordPurchase(db, l.id, { merchant: i.merchant, amountCents: i.amountCents, plan: i.plan, categoryId, firstDue: i.date, day: i.date, label: l.label }, now);
  await afterLiabilityChange(db, l.id, now);
  return id;
}

export type LiabilityPurchaseRow = LiabilityPurchaseRaw;

/**
 * PlanLiabilities' "Aankopen" list. Demo mode returns the literal rows (src/data/demo/liabilities.ts). Real
 * (Phase 4): the purchases the owner added, each with its instalment plan; and for a liability whose bank
 * instalments have no purchase behind them, one "<provider> (aankoop onbekend)" row with the `?` chip —
 * the e-mail that names the purchase arrives in Phase 6c.
 */
/**
 * Today's Openstaand bar: what is still owed per purchase — the purchases of the active liabilities with something left
 * (remaining_cents > 0; the paid-off history stays on the Outstanding screen), newest first, then per liability whose
 * payments the bank showed but whose purchase is unknown, its first payment. One statement.
 */
export async function listOpenPurchaseParts(db: Db): Promise<{ name: string; cents: number }[]> {
  const rows = await db.values<[string, number]>(sql`
    select name, cents from (
      select 0 as grp, lp.merchant as name, lp.remaining_cents as cents, lp.created_at as at, lp.id as id
        from liability_purchases lp join liabilities l on l.id = lp.liability_id
        where l.active = 1 and lp.remaining_cents > 0
      union all
      select 1, l.label || ' (purchase unknown)',
          (select p.amount_cents from liability_payments p where p.liability_id = l.id order by p.date asc, p.id asc limit 1), '', l.id
        from liabilities l
        where l.active = 1 and l.balance_source <> 'derived' and exists (select 1 from liability_payments p where p.liability_id = l.id)
          and not exists (select 1 from liability_purchases lp where lp.liability_id = l.id))
    order by grp, at desc, case when grp = 0 then -id else id end`);
  return (rows as unknown as [string, number][]).map(([name, cents]) => ({ name, cents: Math.abs(Number(cents)) }));
}

export async function listLiabilityPurchases(db: Db, demo: boolean, now: Date = getClock()()): Promise<LiabilityPurchaseRow[]> {
  if (demo) return LIABILITY_PURCHASES;
  const purchases = await db
    .select({ p: liabilityPurchases, categoryKey: categories.key })
    .from(liabilityPurchases)
    .innerJoin(liabilities, eq(liabilities.id, liabilityPurchases.liabilityId))
    .leftJoin(categories, eq(categories.id, liabilityPurchases.categoryId))
    .where(eq(liabilities.active, 1))
    .orderBy(desc(liabilityPurchases.createdAt), desc(liabilityPurchases.id));
  const today = amsterdamDay(now);
  const rows: LiabilityPurchaseRow[] = purchases.map(({ p, categoryKey }) => {
    // The next open instalment's day (Phase 6c schedules), else the first due day.
    const due = scheduleOf(p.scheduleJson).find((i) => i.due >= today)?.due ?? p.firstDue;
    return {
      name: p.merchant, initials: null, categoryKey: categoryKey ?? CATEGORY_KEY.outstanding, amountCents: p.amountCents, note: p.instalments <= 1 && due ? `Pay later · due ${formatDay(due, 'en')}` : '',
      plan: p.instalments > 1 && due ? { parts: p.instalments, dueDay: Number(due.slice(8, 10)) } : null, chip: p.source === 'mail' ? 'e-mail' : null,
      route: p.receiptId != null ? `/money/receipts/${p.receiptId}` : null, liabilityPurchaseId: p.id, ...(p.receiptId != null && { receiptId: p.receiptId }),
    };
  });
  for (const l of await listLiabilities(db, now)) {
    // Derived without a purchase: every payment was for an order that was refunded (liabilityLedger.ts), so none is unknown.
    if (!l.lastPayment || l.balanceSource === 'derived' || purchases.some(({ p }) => p.liabilityId === l.id)) continue;
    // The first payment the bank showed: what Sheet/PurchaseAssign starts from.
    const [first] = await db.select().from(liabilityPayments).where(eq(liabilityPayments.liabilityId, l.id)).orderBy(asc(liabilityPayments.date), asc(liabilityPayments.id)).limit(1);
    rows.push({
      name: `${l.label} (purchase unknown)`, initials: null, categoryKey: CATEGORY_KEY.outstanding, amountCents: first.amountCents, note: `seen on bank ${formatDay(first.date, 'en')} · assign a shop`,
      plan: null, chip: 'unknown', route: null, assign: { liabilityId: l.id, label: l.label, amountCents: first.amountCents, date: first.date },
    });
  }
  return rows;
}

