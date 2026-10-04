import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { currentCycle } from '@/data/repos/engineInputs';
import type { Db } from '@/data/db';
import { applyBudgetLimits, setMonthlySavings } from '@/data/repos/planWrite';
import { getDb } from '@/data/db';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { planTotals } from '@/data/repos/plan';
import { DEMO_FIXED_VIEW } from '@/data/demo/shared';
import { fixedDueAndPaid, getWhatIfToggleCents } from '@/data/repos/commitments';
import { listIncomeSources } from '@/data/repos/income';
import { simulate, type WhatIfInput } from '@/engine/whatIf';
import { t } from '@/i18n';
import { perMonth } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { invalidate, qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export interface WhatIfSlider { key: (typeof CATEGORY_KEY)['eatingOut'] | (typeof CATEGORY_KEY)['clothing'] | (typeof CATEGORY_KEY)['delivery'] | 'save'; label: string; valueCents: number; min: number; max: number; step: number }
export interface WhatIfToggle { key: 'gym' | 'netflix'; label: string; sub: string; cents: number; off: boolean }

export interface WhatIfModel {
  result: { periodCents: number; dayCents: number; saveCents: number };
  sliders: WhatIfSlider[];
  toggles: WhatIfToggle[];
}

export interface WhatIfBase {
  incomeCents: number;
  fixedCents: number;
  provisionsCents: number;
  fixedBudgetsCents: number;
  days: number;
  gymCents: number;
  netflixCents: number;
  // Outside demo the sliders start at the owner's own limits and savings (useWhatIf); the demo keeps
  // the prototype's reference figures (DEFAULTS).
  defaults?: typeof DEFAULTS;
}

export interface WhatIfOverrides {
  uitetenCents?: number;
  kledingCents?: number;
  bezorgdCents?: number;
  saveCents?: number;
  gymOff?: boolean;
  netflixOff?: boolean;
}

export interface WhatIfInputModel {
  now: Date;
  lang: Lang;
  base: WhatIfBase;
  overrides?: WhatIfOverrides;
}

// prototype/parts/3-scan-plan.html Screen/PlanWhatIf's slider defaults (task-4-brief.md's reference
// figures: € 35 / € 1 / € 250 with both toggles off). The toggles' own cents are per-commitment data
// (i.base.gymCents/netflixCents — task-5-fix1.md ruling R5), not a UI default.
const DEFAULTS = { uitetenCents: 9000, kledingCents: 15000, bezorgdCents: 6000, saveCents: 25000 };

export function buildWhatIf(i: WhatIfInputModel): WhatIfModel {
  const o = i.overrides ?? {};
  const d = i.base.defaults ?? DEFAULTS;
  const uitetenCents = o.uitetenCents ?? d.uitetenCents;
  const kledingCents = o.kledingCents ?? d.kledingCents;
  const bezorgdCents = o.bezorgdCents ?? d.bezorgdCents;
  const saveCents = o.saveCents ?? d.saveCents;
  const gymOff = o.gymOff ?? false;
  const netflixOff = o.netflixOff ?? false;

  const input: WhatIfInput = {
    incomeCents: i.base.incomeCents,
    fixedCents: i.base.fixedCents,
    provisionsCents: i.base.provisionsCents,
    fixedBudgetsCents: i.base.fixedBudgetsCents,
    sliders: [{ key: CATEGORY_KEY.eatingOut, cents: uitetenCents }, { key: CATEGORY_KEY.clothing, cents: kledingCents }, { key: CATEGORY_KEY.delivery, cents: bezorgdCents }],
    toggles: [{ key: 'gym', cents: i.base.gymCents, off: gymOff }, { key: 'netflix', cents: i.base.netflixCents, off: netflixOff }],
    saveCents,
    days: i.base.days,
  };
  const result = simulate(input);

  return {
    result,
    sliders: [
      { key: CATEGORY_KEY.eatingOut, label: t('eating-out', i.lang), valueCents: uitetenCents, min: 0, max: Math.max(15000, d.uitetenCents), step: 100 },
      { key: CATEGORY_KEY.clothing, label: t('clothing', i.lang), valueCents: kledingCents, min: 0, max: Math.max(25000, d.kledingCents), step: 100 },
      { key: CATEGORY_KEY.delivery, label: t('delivery', i.lang), valueCents: bezorgdCents, min: 0, max: Math.max(12000, d.bezorgdCents), step: 100 },
      { key: 'save', label: t('buffer-per-month', i.lang), valueCents: saveCents, min: 0, max: Math.max(50000, d.saveCents), step: 1000 },
    ],
    // A commitment the owner doesn't have (0 cents) gets no "zonder …" toggle.
    toggles: ([
      { key: 'gym', label: t('without-gym', i.lang), sub: perMonth(formatCents(i.base.gymCents, { lang: i.lang, whole: true }), i.lang), cents: i.base.gymCents, off: gymOff },
      { key: 'netflix', label: t('without-netflix', i.lang), sub: perMonth(formatCents(i.base.netflixCents, { lang: i.lang, whole: true }), i.lang), cents: i.base.netflixCents, off: netflixOff },
    ] as WhatIfToggle[]).filter((tg) => tg.cents > 0),
  };
}

export function useWhatIf(overrides?: WhatIfOverrides) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.whatIf, demo, state, lang, overrides], meta: FORMATTED,
    queryFn: async (): Promise<WhatIfModel> => {
      const db = getDb();
      const { cycle } = await currentCycle(db, now, { demo });
      const [totals, fixed, budgets, incomeSources, toggleCents] = await Promise.all([
        planTotals(db),
        demo ? Promise.resolve(DEMO_FIXED_VIEW) : fixedDueAndPaid(db, cycle),
        listBudgetsWithSpend(db, cycle.start, cycle.end),
        listIncomeSources(db),
        getWhatIfToggleCents(db, demo),
      ]);
      const nonSliderBudgetsCents = budgets.filter((b) => !([CATEGORY_KEY.eatingOut, CATEGORY_KEY.clothing, CATEGORY_KEY.delivery] as string[]).includes(b.key)).reduce((a, b) => a + b.limitCents, 0);
      const incomeCents = incomeSources.find((s) => s.isPrimary)?.amountCents ?? 0;
      const limitOf = (key: string) => budgets.find((b) => b.key === key)?.limitCents ?? 0;
      return buildWhatIf({
        now,
        lang,
        base: {
          incomeCents,
          fixedCents: fixed.dueCents + fixed.paidCents,
          provisionsCents: totals.provisionsMonthlyCents,
          fixedBudgetsCents: nonSliderBudgetsCents,
          days: cycle.days,
          gymCents: toggleCents.gymCents,
          netflixCents: toggleCents.netflixCents,
          ...(demo ? {} : { defaults: { uitetenCents: limitOf(CATEGORY_KEY.eatingOut), kledingCents: limitOf(CATEGORY_KEY.clothing), bezorgdCents: limitOf(CATEGORY_KEY.delivery), saveCents: totals.savingsMonthlyCents } }),
        },
        overrides,
      });
    },
  });
}

/**
 * Phase 8 Task 10: "Maak dit mijn plan" — the three slider limits and the monthly savings become the plan. A fixed
 * cost switched off stays: it keeps being charged until the owner cancels it, so the plan cannot drop it.
 */
export async function saveWhatIf(db: Db, v: { uitetenCents: number; kledingCents: number; bezorgdCents: number; saveCents: number }): Promise<void> {
  await applyBudgetLimits(db, [{ key: CATEGORY_KEY.eatingOut, limitCents: v.uitetenCents }, { key: CATEGORY_KEY.clothing, limitCents: v.kledingCents }, { key: CATEGORY_KEY.delivery, limitCents: v.bezorgdCents }]);
  await setMonthlySavings(db, v.saveCents);
}

export function useSaveWhatIf() {
  const client = useQueryClient();
  return useMutation({ mutationFn: (v: Parameters<typeof saveWhatIf>[1]) => saveWhatIf(getDb(), v), onSuccess: () => invalidate(client, 'whatIfSave') });
}
