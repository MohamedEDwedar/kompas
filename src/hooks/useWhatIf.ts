import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { getSetting } from '@/data/repos/settings';
import { planTotals } from '@/data/repos/plan';
import { fixedDueAndPaid, getWhatIfToggleCents } from '@/data/repos/commitments';
import { listIncomeSources } from '@/data/repos/income';
import { simulate, type WhatIfInput } from '@/engine/whatIf';
import { t } from '@/i18n';
import { perMonth } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { cycleFor } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

export interface WhatIfSlider { key: 'uiteten' | 'kleding' | 'bezorgd' | 'save'; label: string; valueCents: number; min: number; max: number; step: number }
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
  const uitetenCents = o.uitetenCents ?? DEFAULTS.uitetenCents;
  const kledingCents = o.kledingCents ?? DEFAULTS.kledingCents;
  const bezorgdCents = o.bezorgdCents ?? DEFAULTS.bezorgdCents;
  const saveCents = o.saveCents ?? DEFAULTS.saveCents;
  const gymOff = o.gymOff ?? false;
  const netflixOff = o.netflixOff ?? false;

  const input: WhatIfInput = {
    incomeCents: i.base.incomeCents,
    fixedCents: i.base.fixedCents,
    provisionsCents: i.base.provisionsCents,
    fixedBudgetsCents: i.base.fixedBudgetsCents,
    sliders: [{ key: 'uiteten', cents: uitetenCents }, { key: 'kleding', cents: kledingCents }, { key: 'bezorgd', cents: bezorgdCents }],
    toggles: [{ key: 'gym', cents: i.base.gymCents, off: gymOff }, { key: 'netflix', cents: i.base.netflixCents, off: netflixOff }],
    saveCents,
    days: i.base.days,
  };
  const result = simulate(input);

  return {
    result,
    sliders: [
      { key: 'uiteten', label: t('uit-eten', i.lang), valueCents: uitetenCents, min: 0, max: 15000, step: 100 },
      { key: 'kleding', label: t('kleding', i.lang), valueCents: kledingCents, min: 0, max: 25000, step: 100 },
      { key: 'bezorgd', label: t('bezorgd', i.lang), valueCents: bezorgdCents, min: 0, max: 12000, step: 100 },
      { key: 'save', label: t('buffer-per-maand', i.lang), valueCents: saveCents, min: 0, max: 50000, step: 1000 },
    ],
    toggles: [
      { key: 'gym', label: t('zonder-sportschool', i.lang), sub: perMonth(formatCents(i.base.gymCents, { whole: true }), i.lang), cents: i.base.gymCents, off: gymOff },
      { key: 'netflix', label: t('zonder-netflix', i.lang), sub: perMonth(formatCents(i.base.netflixCents, { whole: true }), i.lang), cents: i.base.netflixCents, off: netflixOff },
    ],
  };
}

export function useWhatIf(overrides?: WhatIfOverrides) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['whatIf', demo, state, lang, overrides],
    queryFn: async (): Promise<WhatIfModel> => {
      const db = getDb();
      const payday = (await getSetting<number>(db, 'payday')) ?? 1;
      const cycle = cycleFor(payday, now);
      const [totals, fixed, budgets, incomeSources, toggleCents] = await Promise.all([
        planTotals(db),
        fixedDueAndPaid(db, cycle.start, cycle.end),
        listBudgetsWithSpend(db, cycle.start, cycle.end),
        listIncomeSources(db),
        getWhatIfToggleCents(db, demo),
      ]);
      const nonSliderBudgetsCents = budgets.filter((b) => !['uiteten', 'kleding', 'bezorgd'].includes(b.key)).reduce((a, b) => a + b.limitCents, 0);
      const incomeCents = incomeSources.find((s) => s.isPrimary)?.amountCents ?? 0;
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
        },
        overrides,
      });
    },
  });
}
