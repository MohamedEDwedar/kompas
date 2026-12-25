import type { Plan, PlanKind } from '@/engine/plans';
import { MIN_COVERAGE } from '@/engine/estimate';
import type { PriceKind } from '@/engine/priceTypes';
import { addDays } from '@/lib/dateMath';
import type { ItemView } from './detail';
import { priceKindOf } from './priceText';
import { planStops, type PriceModel } from './prices';

// Sheet/Plan: three plans, but over a short list or two stores they often come out the same. Two plans that stop at the same
// stores for the same total are one plan.
const sameAs = (a: PlanKind, b: PlanKind, m: PriceModel): boolean =>
  m.plans[a].totalCents === m.plans[b].totalCents && planStops(m.plans[a], m).map((s) => s.store).sort().join() === planStops(m.plans[b], m).map((s) => s.store).sort().join();

/**
 * The day the prices of a chosen plan are from, when that is an earlier one: the owner should check again before going to the shop. It is the day the
 * shops' apps were asked; of a plan without any, the day of the price file, which is made once a day. A receipt is always of an earlier day, and says
 * so itself. Null once something was paid: the shopping has begun. `askedOn`: the day of the last check. On that day the price file has nothing newer than
 * what the check found, however old that is, so asking for another one would not help.
 */
export function oldPlanDay(items: Pick<ItemView, 'plannedStore' | 'plannedSource' | 'plannedDay' | 'paidCents'>[], today: string, askedOn?: string | null): string | null {
  if (items.some((i) => i.paidCents != null)) return null;
  const first = (kind: PriceKind) => items.flatMap((i) => (i.plannedStore && i.plannedDay && priceKindOf(i.plannedSource) === kind ? [i.plannedDay] : [])).sort()[0];
  const asked = first('app'), file = first('file');
  if (asked) return asked < today ? asked : null;
  return file && file < addDays(today, -1) && askedOn !== today ? file : null;
}

/** Whether the shops can be held against each other at all: more than one, and a price for most of the list, as for naming the cheapest. */
export const comparable = (m: PriceModel): boolean => m.totals.length > 1 && [...m.items.values()].filter((x) => x.best).length / m.items.size >= MIN_COVERAGE;

/** Some of the plans are the same: the sheet says so. */
export const plansCoincide = (m: PriceModel): boolean => sameAs('two_stores', 'one_store', m) || sameAs('two_stores', 'per_item', m) || sameAs('per_item', 'one_store', m);

/** Two shops are worth it when they save enough, or have a real price for something the single shop has not, or has only on a guess (S-24). */
export function worthSplitting(m: PriceModel): boolean {
  const { one_store: one, two_stores: two } = m.plans;
  const real = (p: Plan) => p.priced - p.notHere.length - p.estimatedItems;
  return m.splitPays || real(two) > real(one);
}

/**
 * The plan the sheet starts on: the chosen one; else the single store when two are the same plan, when one is surely the best and two save nothing
 * worth naming (S-26), or when two are not worth the stop. Else the best two stores.
 */
export function defaultPlan(m: PriceModel, chosen: string | null | undefined): PlanKind {
  if (chosen === 'one_store' || chosen === 'per_item' || chosen === 'two_stores') return chosen;
  if (sameAs('two_stores', 'one_store', m)) return 'one_store';
  if (m.splitPays) return 'two_stores';
  return m.totals.some((t) => t.best) || !worthSplitting(m) ? 'one_store' : 'two_stores';
}
