import type { Plan, PlanKind } from '@/engine/plans';
import type { ItemView } from './detail';
import { planStops, type PriceModel } from './prices';

// Sheet/Plan: three plans, but over a short list or two stores they often come out the same. Two plans that stop at the same
// stores for the same total are one plan.
const sameAs = (a: PlanKind, b: PlanKind, m: PriceModel): boolean =>
  m.plans[a].totalCents === m.plans[b].totalCents && planStops(m.plans[a], m).map((s) => s.store).sort().join() === planStops(m.plans[b], m).map((s) => s.store).sort().join();

/** The day the prices of a chosen plan are from, when that is an earlier one. */
export function oldPlanDay(_items: Pick<ItemView, 'plannedStore' | 'plannedSource' | 'plannedDay' | 'paidCents'>[], _today: string): string | null {
  return null;
}

/** Some of the plans are the same: the sheet says so. */
export const plansCoincide = (m: PriceModel): boolean => sameAs('two_stores', 'one_store', m) || sameAs('two_stores', 'per_item', m) || sameAs('per_item', 'one_store', m);

/** Two shops are worth it when they save enough, or have a real price for something the single shop has not, or has only on a guess (S-24). */
export function worthSplitting(m: PriceModel): boolean {
  const { one_store: one, two_stores: two } = m.plans;
  const real = (p: Plan) => p.priced - p.notHere.length - p.estimatedItems;
  return m.splitPays || real(two) > real(one);
}

/**
 * The plan the sheet starts on: the chosen one; else the single store when two are the same plan. With the totals per shop also when one is
 * surely the best and two save nothing worth naming (S-26), or when two are not worth the stop. Else the best two stores.
 */
export function defaultPlan(m: PriceModel, chosen: string | null | undefined): PlanKind {
  if (chosen === 'one_store' || chosen === 'per_item' || chosen === 'two_stores') return chosen;
  if (sameAs('two_stores', 'one_store', m)) return 'one_store';
  if (!m.totals.length || m.splitPays) return 'two_stores';
  return m.totals.some((t) => t.best) || !worthSplitting(m) ? 'one_store' : 'two_stores';
}
