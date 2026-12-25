import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { DEMO_DUE_END, DEMO_SHORT_LEFT_CENTS, demoDueItems } from '@/data/demo/due';
import { loadDue } from '@/data/repos/payments';
import type { PaymentSource, PaymentTarget } from '@/engine/agenda';
import type { DueItem } from '@/engine/due';
import { t, trStored } from '@/i18n';
import { useClock } from '@/lib/clock';
import { amsterdamDay, formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { FORMATTED } from '@/lib/queryMeta';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';

/** One row of Plan → Due. `target`: where it opens (paymentRoute). */
export interface DueRowModel { id: string; kind: PaymentSource; title: string; dateLabel: string; amountText: string | null; certainty: 'certain' | 'likely'; certaintyLabel: string; leftAfterText: string | null; short: boolean; target: PaymentTarget }
/** `leftCents`: only the demo's short frame has it (the negative Today's Left to spend); otherwise the screen shows Today's own. */
export interface DueModel { rows: DueRowModel[]; totalCents: number; periodDueCents: number; hasBalance: boolean; leftCents?: number }

export function buildDue(i: { items: DueItem[]; cycleEnd: string; lang: Lang; hasBalance: boolean }): DueModel {
  const rows = i.items.map((d): DueRowModel => {
    const certainty = d.certain ? 'certain' : 'likely';
    return {
      id: d.key, kind: d.source, title: trStored(d.label, i.lang), dateLabel: formatDay(d.day, i.lang),
      amountText: d.amountCents == null ? null : formatCents(d.amountCents, { lang: i.lang }),
      certainty, certaintyLabel: t(certainty, i.lang),
      leftAfterText: d.leftAfterCents == null ? null : formatCents(d.leftAfterCents, { lang: i.lang }),
      short: d.short, target: d.target,
    };
  });
  const sum = (l: DueItem[]) => l.reduce((a, d) => a + (d.amountCents ?? 0), 0);
  return { rows, totalCents: sum(i.items), periodDueCents: sum(i.items.filter((d) => d.day <= i.cycleEnd)), hasBalance: i.hasBalance };
}

const demoDue = (state: string | null, lang: Lang): DueModel => ({
  ...buildDue({ items: demoDueItems(state), cycleEnd: DEMO_DUE_END, lang, hasBalance: true }),
  ...(state === 'short' && { leftCents: DEMO_SHORT_LEFT_CENTS }),
});

export function useDue(): { data: DueModel | undefined } {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.due, demo, state, lang, amsterdamDay(now)], meta: FORMATTED,
    queryFn: async (): Promise<DueModel> => {
      if (demo) return demoDue(state, lang);
      const { items, cycle, balanceNowCents } = await loadDue(getDb(), now);
      return buildDue({ items, cycleEnd: cycle.end, lang, hasBalance: balanceNowCents != null });
    },
  });
}
