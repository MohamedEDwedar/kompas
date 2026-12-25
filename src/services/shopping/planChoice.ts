import type { PlanKind } from '@/engine/plans';
import { planStops, type PriceModel } from './prices';

// Sheet/Plan: three plans, but over a short list or two stores they often come out the same. Two plans that stop at the same
// stores for the same total are one plan.
const sameAs = (a: PlanKind, b: PlanKind, m: PriceModel): boolean =>
  m.plans[a].totalCents === m.plans[b].totalCents && planStops(m.plans[a], m).map((s) => s.store).sort().join() === planStops(m.plans[b], m).map((s) => s.store).sort().join();

/** Some of the plans are the same: the sheet says so. */
export const plansCoincide = (m: PriceModel): boolean => sameAs('two_stores', 'one_store', m) || sameAs('two_stores', 'per_item', m) || sameAs('per_item', 'one_store', m);

export const worthSplitting = (_m: PriceModel): boolean => true;
export const thirdStopSaves = (m: PriceModel): number => m.plans.two_stores.totalCents - m.plans.per_item.totalCents;

/** The plan the sheet starts on: the chosen one, else the best two stores, or the single store when that is the same plan with fewer stops. */
export const defaultPlan = (m: PriceModel, chosen: string | null | undefined): PlanKind =>
  chosen === 'one_store' || chosen === 'per_item' || chosen === 'two_stores' ? chosen : sameAs('two_stores', 'one_store', m) ? 'one_store' : 'two_stores';
