import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { chunks } from '@/lib/chunk';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts, alerts, categories, liabilities, liabilityPayments, liabilityPurchases, mailSenders, merchantRules, purchases as purchasesTable, settings, transactions } from '../schema';
import { LIABILITY_PURCHASES, type LiabilityPurchaseRaw } from '../demo/liabilities';
import { getClock } from '@/lib/clock';
import { amsterdamDay, formatDay } from '@/lib/dates';
import { normaliseName, storeKeyForName } from '@/normalise/merchant';
import { recordVariant } from './stores';
import { categoryIdByKey } from './categories';
import { PAYLATER_PROVIDER_LABEL, payLaterLabel } from '@/lib/paylater';
import { payLaterProvider } from './payLater';
import { setSetting } from './settings';
import { band } from '@/engine/bands';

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
  needsBalance: boolean;
  lastPayment: { cents: number; date: string } | null;
  // Phase 6c: the earliest open instalment from the purchases' tables (null: fall back to the due day), and
  // where the facts come from — bank instalments seen, and/or purchases read from e-mail.
  nextDue: { date: string; cents: number } | null;
  paths: { bank: boolean; mail: boolean };
}
export interface Instalment { due: string; amountCents: number }
const scheduleOf = (json: string | null): Instalment[] => (json ? (JSON.parse(json) as Instalment[]) : []);

const needsBalanceKey = (id: number) => `liability.${id}.needsBalance`;
// Below the categorise act band (config/classifier.json) an `llm` rule for Openstaand is only a suggestion.
const confident = (c: number | null) => band('categorise', c ?? 0) === 'act';

export async function listLiabilities(db: Db, now: Date = getClock()()): Promise<LiabilityRow[]> {
  const rows = await db.select().from(liabilities).where(eq(liabilities.active, 1));
  const flags = new Set((await db.select({ key: settings.key, value: settings.value }).from(settings)).filter((r) => r.value === '1').map((r) => r.key));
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
      provider: l.provider, needsBalance: flags.has(needsBalanceKey(l.id)), lastPayment: last ? { cents: last.amountCents, date: last.date } : null,
      nextDue, paths: { bank: !!last, mail },
    };
  });
}

// The liability of one pay-later provider, created on first sight with an unknown balance.
async function liabilityFor(db: Db, provider: string, label: string, merchantRuleId: number | null): Promise<{ id: number; created: boolean }> {
  const [have] = await db.select({ id: liabilities.id }).from(liabilities).where(and(eq(liabilities.provider, provider), eq(liabilities.active, 1)));
  if (have) return { id: have.id, created: false };
  const [row] = await db.insert(liabilities).values({ label, provider, openingBalanceCents: 0, currentBalanceCents: 0, merchantRuleId, updatedAt: getClock()().toISOString() }).returning({ id: liabilities.id });
  return { id: row.id, created: true };
}

/** The provider's liability, made on first sight (Phase 6c: from a BNPL e-mail, whose amount is known). */
export async function liabilityForProvider(db: Db, provider: string, label: string, now: Date): Promise<number | null> {
  const [have] = await db.select({ id: liabilities.id }).from(liabilities).where(and(eq(liabilities.provider, provider), eq(liabilities.active, 1)));
  if (have) return have.id;
  const [row] = await db.insert(liabilities).values({ label, provider, openingBalanceCents: 0, currentBalanceCents: 0, updatedAt: now.toISOString() }).returning({ id: liabilities.id });
  return row.id;
}

// Winkels (stores spec §2.1): the shop's spelling on a pay-later purchase, keyed like a bank row.
async function recordBnplVariant(db: Db, merchant: string, day: string): Promise<void> {
  if (merchant.trim()) await recordVariant(db, storeKeyForName(merchant), merchant, 'bnpl', day.slice(0, 10));
}

/** A purchase on the provider's account: its amount joins the balance; the schedule gives the next instalments. */
export async function addLiabilityPurchase(db: Db, i: { liabilityId: number; merchant: string; amountCents: number; plan: 'pay_later_30' | 'in_3' | 'financing'; schedule: Instalment[]; source: 'manual' | 'mail'; categoryId: number | null; transactionId: number | null; purchasedAt?: string; receiptId?: number | null }, now: Date): Promise<number> {
  const [p] = await db.insert(liabilityPurchases).values({
    liabilityId: i.liabilityId, merchant: i.merchant, amountCents: i.amountCents, plan: i.plan, firstDue: i.schedule[0]?.due ?? null, instalments: Math.max(1, i.schedule.length),
    remainingCents: i.amountCents, source: i.source, transactionId: i.transactionId, categoryId: i.categoryId, scheduleJson: i.schedule.length ? JSON.stringify(i.schedule) : null, createdAt: now.toISOString(), receiptId: i.receiptId ?? null,
  }).returning({ id: liabilityPurchases.id });
  await recordBnplVariant(db, i.merchant, i.purchasedAt ?? amsterdamDay(now));
  const [cur] = await db.select().from(liabilities).where(eq(liabilities.id, i.liabilityId));
  await db.update(liabilities).set({ currentBalanceCents: cur.currentBalanceCents + i.amountCents, openingBalanceCents: cur.openingBalanceCents + i.amountCents, updatedAt: now.toISOString() }).where(eq(liabilities.id, i.liabilityId));
  return p.id;
}

/**
 * §24.3 from the bank side: debits in the "openstaand" category (the pay-later providers, ICS…) are instalments.
 * The first one of a provider creates its liability — balance unknown, so the owner is asked (a settings
 * flag and a `liability_needs_balance` alert). Each debit is recorded once and lowers the balance (never
 * below 0); the instalment is the latest amount, the due day the day two payments share.
 */
export async function updateLiabilitiesFromInstalments(db: Db, newTransactionIds: number[], now: Date): Promise<{ created: number; payments: number }> {
  const out = { created: 0, payments: 0 };
  if (!newTransactionIds.length) return out;
  const select = (part: number[]) => db
    .select({ id: transactions.id, date: transactions.bookingDate, amountCents: transactions.amountCents, merchantKey: transactions.merchantKey, displayName: transactions.displayName, categorySource: transactions.categorySource, ruleId: merchantRules.id, ruleName: merchantRules.displayName, ruleSource: merchantRules.source, ruleConfidence: merchantRules.confidence })
    .from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId))
    .leftJoin(merchantRules, eq(merchantRules.merchantKey, transactions.merchantKey))
    .where(and(inArray(transactions.id, part), eq(categories.key, CATEGORY_KEY.outstanding)));
  const rows = (await Promise.all(chunks(newTransactionIds).map(select))).flat();
  // Task 4b: an AI guess below the act band (Jev's pay-later check band) waits for the owner's confirmation
  // (changeCategory to Openstaand) before a liability and its balance question exist.
  const confirmed = (r: (typeof rows)[number]) => r.categorySource === 'manual' || r.ruleSource !== 'llm' || confident(r.ruleConfidence);
  for (const t of rows.filter((r) => r.amountCents < 0 && confirmed(r)).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)) {
    // Named after the provider on every path (Task 8b review): Jev's provider answer, else the name normalised.
    const label = payLaterLabel(t.ruleName ?? t.displayName ?? t.merchantKey, await payLaterProvider(db, t.merchantKey));
    const provider = normaliseName(label).toLowerCase() || t.merchantKey;
    const l = await liabilityFor(db, provider, label, t.ruleId);
    if (l.created) {
      out.created++;
      await setSetting(db, needsBalanceKey(l.id), 1);
      await db.insert(alerts).values({ kind: 'liability_needs_balance', dedupeKey: `liability_needs_balance:${l.id}`, payloadJson: JSON.stringify({ liabilityId: l.id, label }), severity: 'info', createdAt: now.toISOString() }).onConflictDoNothing();
    }
    const paid = -t.amountCents;
    const [p] = await db.insert(liabilityPayments).values({ liabilityId: l.id, transactionId: t.id, amountCents: paid, date: t.date }).onConflictDoNothing().returning({ id: liabilityPayments.id });
    if (!p) continue;
    out.payments++;
    const [cur] = await db.select().from(liabilities).where(eq(liabilities.id, l.id));
    const days = (await db.select({ date: liabilityPayments.date }).from(liabilityPayments).where(eq(liabilityPayments.liabilityId, l.id))).map((r) => Number(r.date.slice(8, 10)));
    const shared = days.find((d, i) => days.indexOf(d) !== i);
    await db.update(liabilities).set({
      currentBalanceCents: Math.max(0, cur.currentBalanceCents - paid), instalmentCents: paid, dueDay: shared ?? cur.dueDay, updatedAt: now.toISOString(),
    }).where(eq(liabilities.id, l.id));
  }
  return out;
}

/** Saldo aanpassen: what is still owed, the instalment and its day; the "vul het saldo in" question is answered. */
export async function setBalance(db: Db, liabilityId: number, cents: number, instalmentCents: number | null, dueDay: number | null): Promise<void> {
  const [l] = await db.select().from(liabilities).where(eq(liabilities.id, liabilityId));
  if (!l) return;
  await db.update(liabilities).set({
    currentBalanceCents: cents, openingBalanceCents: l.openingBalanceCents || cents, instalmentCents: instalmentCents ?? l.instalmentCents, dueDay: dueDay ?? l.dueDay, updatedAt: getClock()().toISOString(),
  }).where(eq(liabilities.id, liabilityId));
  await db.delete(settings).where(eq(settings.key, needsBalanceKey(liabilityId)));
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
  const l = await liabilityFor(db, input.provider, PROVIDER_LABEL[input.provider] ?? input.provider, null);
  const id = await recordPurchase(db, l.id, { ...input, day: input.date ?? amsterdamDay(now), label: PROVIDER_LABEL[input.provider] ?? input.provider }, now);
  const [cur] = await db.select({ c: liabilities.currentBalanceCents }).from(liabilities).where(eq(liabilities.id, l.id));
  await db.update(liabilities).set({ currentBalanceCents: cur.c + input.amountCents, updatedAt: now.toISOString() }).where(eq(liabilities.id, l.id));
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
 * counts as spend on the day of the first payment. While the owner never entered the balance, it becomes the
 * purchase minus the payments already seen; a balance the owner entered stays.
 */
export async function assignUnknownPurchase(db: Db, i: { liabilityId: number; merchant: string; amountCents: number; plan: 'pay_later_30' | 'in_3'; categoryKey: string | null; date: string }): Promise<number> {
  const now = getClock()();
  const [l] = await db.select().from(liabilities).where(eq(liabilities.id, i.liabilityId));
  if (!l) throw new Error(`no liability ${i.liabilityId}`);
  const categoryId = i.categoryKey ? await categoryIdByKey(db, i.categoryKey) : null;
  const id = await recordPurchase(db, l.id, { merchant: i.merchant, amountCents: i.amountCents, plan: i.plan, categoryId, firstDue: i.date, day: i.date, label: l.label }, now);
  const [flag] = await db.select().from(settings).where(eq(settings.key, needsBalanceKey(l.id)));
  if (flag?.value === '1') {
    const paid = (await db.select({ c: liabilityPayments.amountCents }).from(liabilityPayments).where(eq(liabilityPayments.liabilityId, l.id))).reduce((a, r) => a + r.c, 0);
    await db.update(liabilities).set({ currentBalanceCents: Math.max(0, i.amountCents - paid), openingBalanceCents: i.amountCents, updatedAt: now.toISOString() }).where(eq(liabilities.id, l.id));
    await db.delete(settings).where(eq(settings.key, needsBalanceKey(l.id)));
  }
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
        where l.active = 1 and exists (select 1 from liability_payments p where p.liability_id = l.id)
          and not exists (select 1 from liability_purchases lp where lp.liability_id = l.id))
    order by grp, at desc, case when grp = 0 then -id else id end`);
  return (rows as unknown as [string, number][]).map(([name, cents]) => ({ name, cents: Math.abs(Number(cents)) }));
}

export async function listLiabilityPurchases(db: Db, demo: boolean): Promise<LiabilityPurchaseRow[]> {
  if (demo) return LIABILITY_PURCHASES;
  const purchases = await db
    .select({ p: liabilityPurchases, categoryKey: categories.key, purchaseId: purchasesTable.id })
    .from(liabilityPurchases)
    .innerJoin(liabilities, eq(liabilities.id, liabilityPurchases.liabilityId))
    .leftJoin(categories, eq(categories.id, liabilityPurchases.categoryId))
    // A mail purchase has its own `purchases` row (applyMailPurchase): the one that can be shared. A member's never matches.
    .leftJoin(purchasesTable, and(eq(purchasesTable.liabilityId, liabilityPurchases.liabilityId), eq(purchasesTable.transactionId, liabilityPurchases.transactionId), eq(purchasesTable.origin, 'own')))
    .where(eq(liabilities.active, 1))
    .orderBy(desc(liabilityPurchases.createdAt), desc(liabilityPurchases.id));
  const today = amsterdamDay(getClock()());
  const rows: LiabilityPurchaseRow[] = purchases.map(({ p, categoryKey, purchaseId }) => {
    // The next open instalment's day (Phase 6c schedules), else the first due day.
    const due = scheduleOf(p.scheduleJson).find((i) => i.due >= today)?.due ?? p.firstDue;
    return {
      name: p.merchant, initials: null, categoryKey: categoryKey ?? CATEGORY_KEY.outstanding, amountCents: p.amountCents, note: '',
      plan: p.instalments > 1 && due ? { parts: p.instalments, dueDay: Number(due.slice(8, 10)) } : null, chip: p.source === 'mail' ? 'e-mail' : null,
      route: p.source === 'mail' && p.transactionId != null ? `/purchases/${p.transactionId}` : null, purchaseId,
    };
  });
  for (const l of await listLiabilities(db)) {
    if (!l.lastPayment || purchases.some(({ p }) => p.liabilityId === l.id)) continue;
    // The first payment the bank showed: what Sheet/PurchaseAssign starts from.
    const [first] = await db.select().from(liabilityPayments).where(eq(liabilityPayments.liabilityId, l.id)).orderBy(asc(liabilityPayments.date), asc(liabilityPayments.id)).limit(1);
    rows.push({
      name: `${l.label} (purchase unknown)`, initials: null, categoryKey: CATEGORY_KEY.outstanding, amountCents: first.amountCents, note: `seen on bank ${formatDay(first.date, 'en')} · assign a shop`,
      plan: null, chip: 'unknown', route: null, assign: { liabilityId: l.id, label: l.label, amountCents: first.amountCents, date: first.date },
    });
  }
  return rows;
}

