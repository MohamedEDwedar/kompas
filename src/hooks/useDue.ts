import type { PaymentSource, PaymentTarget } from '@/engine/agenda';
import type { DueItem } from '@/engine/due';
import type { Lang } from '@/state/session';

export interface DueRowModel { id: string; kind: PaymentSource; title: string; dateLabel: string; amountText: string | null; certainty: 'certain' | 'likely'; certaintyLabel: string; leftAfterText: string | null; short: boolean; target: PaymentTarget }
export interface DueModel { rows: DueRowModel[]; totalCents: number; periodDueCents: number; hasBalance: boolean }

export function buildDue(_i: { items: DueItem[]; cycleEnd: string; lang: Lang; hasBalance: boolean }): DueModel {
  return { rows: [], totalCents: 0, periodDueCents: 0, hasBalance: false };
}

export function useDue(): { data: DueModel | undefined } {
  return { data: undefined };
}
