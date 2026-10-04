import type { Db } from '@/data/db';
import { addLiabilityPurchase, liabilityForProvider, type Instalment } from '@/data/repos/liabilities';
import { getPurchase, settlePurchaseOffBank, setPurchaseStatus } from '@/data/repos/purchases';
import { addDays } from '@/lib/dateMath';
import type { Extraction } from '@/integrations/mail/extract';

// Phase 6c Task 7 (phone spec §24.3): what every buy-now-pay-later provider shares.
export type BnplPlan = 'pay_later_30' | 'pay_in_3' | 'financing';

/** pay_in_3: today, +30 and +60 days, the cents split so the parts add up exactly; pay_later_30: one part at +30. */
export function instalmentSchedule(totalCents: number, plan: 'pay_later_30' | 'pay_in_3', purchasedAt: string): Instalment[] {
  if (plan === 'pay_later_30') return [{ due: addDays(purchasedAt, 30), amountCents: totalCents }];
  const part = Math.floor(totalCents / 3);
  const rest = totalCents - part * 3;
  return [0, 30, 60].map((d, i) => ({ due: addDays(purchasedAt, d), amountCents: part + (i < rest ? 1 : 0) }));
}

const PLAN_OF: Record<BnplPlan, 'pay_later_30' | 'in_3' | 'financing'> = { pay_later_30: 'pay_later_30', pay_in_3: 'in_3', financing: 'financing' };

/**
 * A purchase the e-mail says was paid with this provider: the spend counts now (the placeholder becomes an
 * ordinary expense in its category, no bank row will carry the full amount) and the provider's balance carries
 * what is still owed, with the instalment table from the mail (else the plan's). Idempotent per purchase.
 */
export async function applyMailPurchase(db: Db, provider: { id: string; displayName: string }, purchaseId: number, e: Extraction, now: Date): Promise<void> {
  const p = await getPurchase(db, purchaseId);
  if (!p || p.liabilityId != null) return;
  const plan: BnplPlan = e.bnpl?.plan ?? 'pay_later_30';
  const schedule = e.bnpl?.instalments.length
    ? e.bnpl.instalments.map((i) => ({ due: i.due, amountCents: i.amount_cents }))
    : plan === 'financing' ? [] : instalmentSchedule(p.totalCents, plan, p.purchasedAt);
  const liabilityId = await liabilityForProvider(db, provider.id, provider.displayName, now);
  if (liabilityId == null) return;
  await addLiabilityPurchase(db, { liabilityId, merchant: p.merchant, amountCents: p.totalCents, plan: PLAN_OF[plan], schedule, source: 'mail', categoryId: p.categoryId, transactionId: p.transactionId, purchasedAt: p.purchasedAt }, now);
  await settlePurchaseOffBank(db, p.id);
  await setPurchaseStatus(db, p.id, 'matched', { liabilityId });
}
