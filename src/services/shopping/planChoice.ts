import type { Plan, PlanKind } from '@/engine/plans';
import { planStops, type PriceModel } from './prices';

// Sheet/Plan: three plans, but over a short list or two stores they often come out the same. Two plans that stop at the same
// stores for the same total are one plan.
const sameAs = (a: PlanKind, b: PlanKind, m: PriceModel): boolean =>
  m.plans[a].totalCents === m.plans[b].totalCents && planStops(m.plans[a], m).map((s) => s.store).sort().join() === planStops(m.plans[b], m).map((s) => s.store).sort().join();

/** Some of the plans are the same: the sheet says so. */
export const plansCoincide = (m: PriceModel): boolean => sameAs('two_stores', 'one_store', m) || sameAs('two_stores', 'per_item', m) || sameAs('per_item', 'one_store', m);

/** Two shops are worth it when they save enough, or have a product, at a real price, that no single shop has. */
export function worthSplitting(m: PriceModel): boolean {
  const { one_store: one, two_stores: two } = m.plans;
  const real = (p: Plan) => p.priced - p.notHere.length - p.estimatedItems;
  return m.splitSavingCents != null || (two.notHere.length < one.notHere.length && real(two) > real(one));
}

/** What the cheapest shop per product saves on the best two shops, without the products those two have only a guess for. */
export function thirdStopSaves(m: PriceModel): number {
  const bought = (p: Plan) => Object.entries(p.byStore).flatMap(([store, ids]) => ids.map((id) => ({ id, line: m.items.get(id)?.lines.find((l) => l.store === store) })));
  const two = bought(m.plans.two_stores);
  const guessed = new Set(two.filter((x) => x.line?.estimated).map((x) => x.id));
  const cents = (xs: typeof two) => xs.reduce((a, x) => a + (guessed.has(x.id) ? 0 : x.line?.cents ?? 0), 0);
  return cents(two) - cents(bought(m.plans.per_item));
}

/** The plan the sheet starts on: the chosen one, else the single store when two are the same plan or not worth the stop (known only with the totals per shop), else the best two stores. */
export const defaultPlan = (m: PriceModel, chosen: string | null | undefined): PlanKind =>
  chosen === 'one_store' || chosen === 'per_item' || chosen === 'two_stores' ? chosen
    : sameAs('two_stores', 'one_store', m) || (m.totals.length > 0 && !worthSplitting(m)) ? 'one_store' : 'two_stores';
