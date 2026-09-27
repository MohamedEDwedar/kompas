import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts, alerts, categories, liabilities, liabilityPayments, liabilityPurchases, merchantRules, settings, transactions } from '../schema';
import { LIABILITY_PURCHASES, type LiabilityPurchaseRaw } from '../demo/liabilities';
import { getClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { normaliseName } from '@/normalise/merchant';
import { setSetting } from './settings';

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
}

const needsBalanceKey = (id: number) => `liability.${id}.needsBalance`;

export async function listLiabilities(db: Db): Promise<LiabilityRow[]> {
  const rows = await db.select().from(liabilities).where(eq(liabilities.active, 1));
  const flags = new Set((await db.select({ key: settings.key, value: settings.value }).from(settings)).filter((r) => r.value === '1').map((r) => r.key));
  const payments = rows.length ? await db.select().from(liabilityPayments).where(inArray(liabilityPayments.liabilityId, rows.map((l) => l.id))).orderBy(desc(liabilityPayments.date), desc(liabilityPayments.id)) : [];
  return rows.map((l) => {
    const last = payments.find((p) => p.liabilityId === l.id);
    return {
      id: l.id, label: l.label, initials: l.initials, openingBalanceCents: l.openingBalanceCents, currentBalanceCents: l.currentBalanceCents, instalmentCents: l.instalmentCents, dueDay: l.dueDay,
      provider: l.provider, needsBalance: flags.has(needsBalanceKey(l.id)), lastPayment: last ? { cents: last.amountCents, date: last.date } : null,
    };
  });
}

// The liability of one provider ("klarna"), created on first sight with an unknown balance.
async function liabilityFor(db: Db, provider: string, label: string, merchantRuleId: number | null): Promise<{ id: number; created: boolean }> {
  const [have] = await db.select({ id: liabilities.id }).from(liabilities).where(and(eq(liabilities.provider, provider), eq(liabilities.active, 1)));
  if (have) return { id: have.id, created: false };
  const [row] = await db.insert(liabilities).values({ label, provider, openingBalanceCents: 0, currentBalanceCents: 0, merchantRuleId, updatedAt: getClock()().toISOString() }).returning({ id: liabilities.id });
  return { id: row.id, created: true };
}

/**
 * §24.3 from the bank side: debits in the "openstaand" category (Klarna, Riverty, in3, ICS…) are instalments.
 * The first one of a provider creates its liability — balance unknown, so the owner is asked (a settings
 * flag and a `liability_needs_balance` alert). Each debit is recorded once and lowers the balance (never
 * below 0); the instalment is the latest amount, the due day the day two payments share.
 */
export async function updateLiabilitiesFromInstalments(db: Db, newTransactionIds: number[], now: Date): Promise<{ created: number; payments: number }> {
  const out = { created: 0, payments: 0 };
  if (!newTransactionIds.length) return out;
  const rows = await db
    .select({ id: transactions.id, date: transactions.bookingDate, amountCents: transactions.amountCents, merchantKey: transactions.merchantKey, displayName: transactions.displayName, ruleId: merchantRules.id, ruleName: merchantRules.displayName })
    .from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId))
    .leftJoin(merchantRules, eq(merchantRules.merchantKey, transactions.merchantKey))
    .where(and(inArray(transactions.id, newTransactionIds), eq(categories.key, 'openstaand')));
  for (const t of rows.filter((r) => r.amountCents < 0).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)) {
    const label = t.ruleName ?? t.displayName ?? t.merchantKey;
    const provider = normaliseName(label).toLowerCase() || t.merchantKey;
    const l = await liabilityFor(db, provider, label, t.ruleId);
    if (l.created) {
      out.created++;
      await setSetting(db, needsBalanceKey(l.id), 1);
      await db.insert(alerts).values({ kind: 'liability_needs_balance', dedupeKey: `liability_needs_balance:${l.id}`, payloadJson: JSON.stringify({ liabilityId: l.id, label }), severity: 'info', createdAt: now.toISOString() });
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

const PROVIDER_LABEL: Record<string, string> = { klarna: 'Klarna' };
const PARTS = { pay_later_30: 1, in_3: 3, financing: 12 } as const;

/**
 * Aankoop toevoegen (§24.3): the purchase counts as spend on the day it is bought — a manual transaction in
 * its own category — and raises the provider's balance; the later instalments only lower that balance.
 * Without any account yet (no bank import) only the purchase is kept.
 */
export async function addPurchase(db: Db, input: { provider: string; merchant: string; amountCents: number; plan: 'pay_later_30' | 'in_3' | 'financing'; categoryId: number | null; firstDue: string | null; date?: string }): Promise<number> {
  const now = getClock()();
  const l = await liabilityFor(db, input.provider, PROVIDER_LABEL[input.provider] ?? input.provider, null);
  const [account] = await db.select({ id: accounts.id }).from(accounts).limit(1);
  const [p] = await db.insert(liabilityPurchases).values({
    liabilityId: l.id, merchant: input.merchant, amountCents: input.amountCents, plan: input.plan, firstDue: input.firstDue, instalments: PARTS[input.plan],
    remainingCents: input.amountCents, source: 'manual', categoryId: input.categoryId, createdAt: now.toISOString(),
  }).returning({ id: liabilityPurchases.id });
  if (account) {
    const day = input.date ?? amsterdamDay(now);
    const [tx] = await db.insert(transactions).values({
      accountId: account.id, bookingDate: day, valueDate: day, amountCents: -input.amountCents, currency: 'EUR', descriptionRaw: `${PROVIDER_LABEL[input.provider] ?? input.provider} · ${input.merchant}`,
      merchantKey: `name:${normaliseName(input.merchant)}`, displayName: input.merchant, categoryId: input.categoryId, categorySource: 'manual', source: 'manual',
      dedupeHash: `manual:purchase:${p.id}`, needsReview: 0, createdAt: now.toISOString(),
    }).returning({ id: transactions.id });
    await db.update(liabilityPurchases).set({ transactionId: tx.id }).where(eq(liabilityPurchases.id, p.id));
  }
  const [cur] = await db.select({ c: liabilities.currentBalanceCents }).from(liabilities).where(eq(liabilities.id, l.id));
  await db.update(liabilities).set({ currentBalanceCents: cur.c + input.amountCents, updatedAt: now.toISOString() }).where(eq(liabilities.id, l.id));
  return p.id;
}

export type LiabilityPurchaseRow = LiabilityPurchaseRaw;

/**
 * PlanLiabilities' "Aankopen" list. Demo mode returns the literal rows (src/data/demo/liabilities.ts). Real
 * (Phase 4): the purchases the owner added, each with its instalment plan; and for a liability whose bank
 * instalments have no purchase behind them, one "<provider> (aankoop onbekend)" row with the `?` chip —
 * the e-mail that names the purchase arrives in Phase 6c.
 */
export async function listLiabilityPurchases(db: Db, demo: boolean): Promise<LiabilityPurchaseRow[]> {
  if (demo) return LIABILITY_PURCHASES;
  const purchases = await db
    .select({ p: liabilityPurchases, categoryKey: categories.key })
    .from(liabilityPurchases)
    .innerJoin(liabilities, eq(liabilities.id, liabilityPurchases.liabilityId))
    .leftJoin(categories, eq(categories.id, liabilityPurchases.categoryId))
    .where(eq(liabilities.active, 1))
    .orderBy(desc(liabilityPurchases.createdAt), desc(liabilityPurchases.id));
  const rows: LiabilityPurchaseRow[] = purchases.map(({ p, categoryKey }) => ({
    name: p.merchant, initials: null, categoryKey: categoryKey ?? 'openstaand', amountCents: p.amountCents, noteNl: '',
    plan: p.instalments > 1 && p.firstDue ? { parts: p.instalments, dueDay: Number(p.firstDue.slice(8, 10)) } : null, chip: null, route: null,
  }));
  for (const l of await listLiabilities(db)) {
    if (!l.lastPayment || purchases.some(({ p }) => p.liabilityId === l.id)) continue;
    rows.push({ name: `${l.label} (aankoop onbekend)`, initials: null, categoryKey: 'openstaand', amountCents: l.lastPayment.cents, noteNl: '', plan: null, chip: 'unknown', route: null });
  }
  return rows;
}

