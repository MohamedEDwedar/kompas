import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getDb, type Db } from '@/data/db';
import { DEMO_HOUSEHOLD, demoPeriodEnv } from '@/data/demo/money';
import { currentCycle } from '@/data/repos/engineInputs';
import { firstBooking } from '@/data/repos/money';
import { periodFromLink, resolvePeriod, shiftPeriod, type PeriodEnv, type PeriodSel, type PeriodWindow } from '@/engine/period';
import { cycleRange } from '@/i18n/compose';
import { useClock } from '@/lib/clock';
import { amsterdamDay, rawDayMonth } from '@/lib/dates';
import { householdOn } from '@/sharing/scope';
import { usePeriod } from '@/state/period';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';

/** What decides a period's days: the payday, the salary's real dates and today. Enough for a reader that shows no arrows. */
export async function cycleEnv(db: Db, now: Date): Promise<PeriodEnv> {
  const { payday, salaryDates } = await currentCycle(db, now);
  return { payday, today: amsterdamDay(now), salaryDates, firstBooking: null };
}

/** `cycleEnv` and the first booking, which is how far back the period picker may step. */
export async function periodEnv(db: Db, now: Date): Promise<PeriodEnv> {
  return { ...(await cycleEnv(db, now)), firstBooking: await firstBooking(db) };
}

/** A period as the picker names it: "24 Aug – 23 Sep". A custom range that crosses a year names both years. */
export function periodLabel(w: PeriodWindow, lang: Lang, sel?: PeriodSel): string {
  const years = sel?.kind === 'range' && w.start.slice(0, 4) !== w.end.slice(0, 4);
  const day = (iso: string) => (years ? `${rawDayMonth(iso)} ${iso.slice(0, 4)}` : rawDayMonth(iso));
  return cycleRange(day(w.start), day(w.end), lang);
}

/** This period, last period and ten earlier ones: what Sheet/Period lists (the frame draws as many). */
const LISTED = 12;
/** The listed periods that exist: this one, and each earlier one that reaches the first booking. */
function listed(env: PeriodEnv): { offset: number; window: PeriodWindow }[] {
  const out: { offset: number; window: PeriodWindow }[] = [];
  let p = resolvePeriod({ kind: 'cycle', offset: 0 }, env);
  for (let offset = 0; offset > -LISTED; offset--) {
    out.push({ offset, window: p.window });
    if (!p.canPrev) break;
    p = resolvePeriod({ kind: 'cycle', offset: offset - 1 }, env);
  }
  return out;
}

/**
 * The period picker: the chosen period, its name, the arrows and the sheet's list. The rules live here and in the
 * period store: no period before the first booking, no next one on the current period, a custom range in order.
 */
export function useResolvedPeriod() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const sel = usePeriod((s) => s.sel);
  const set = usePeriod((s) => s.set);
  // What a period is resolved from is read once; the period itself is worked out here, so a choice shows at once and
  // the next tap on an arrow starts from it.
  const q = useQuery({
    queryKey: [qk.period, demo],
    queryFn: async () => ({
      env: demo ? demoPeriodEnv(now) : await periodEnv(getDb(), now),
      household: demo ? DEMO_HOUSEHOLD : await householdOn(getDb()),
    }),
  });
  const today = amsterdamDay(now);
  const env = useMemo(() => (q.data ? { ...q.data.env, today } : undefined), [q.data, today]);
  const data = useMemo(() => (env ? resolvePeriod(sel, env) : undefined), [sel, env]);
  const choices = useMemo(() => (env ? listed(env) : []), [env]);
  const step = (dir: -1 | 1) => {
    if (!env) return;
    const at = usePeriod.getState().sel; // the store, not this render: two taps can come before the next one
    const p = resolvePeriod(at, env);
    if (dir < 0 ? p.canPrev : p.canNext) set(shiftPeriod(at, dir));
  };
  // The period a link names (`?period=`), for a screen that has `data`; one that names none leaves the choice as it is.
  const openLink = (value: string) => {
    const found = env && periodFromLink(value, env);
    if (found) set(found);
  };
  return {
    data,
    label: data ? periodLabel(data.window, lang, data.sel) : '',
    household: q.data?.household ?? false,
    periods: choices.map((p) => ({ sel: { kind: 'cycle', offset: p.offset } as PeriodSel, label: periodLabel(p.window, lang) })),
    sel,
    set,
    openLink,
    prev: () => step(-1),
    next: () => step(1),
  };
}
