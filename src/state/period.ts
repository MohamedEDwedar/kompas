import { create } from 'zustand';
import { THIS_PERIOD, type PeriodSel } from '@/engine/period';
import { getClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import type { Scope } from '@/sharing/scope';

// The one period every Money section reads (spec section 5): the picker writes it, each hook reads it.
export interface PeriodState { sel: PeriodSel; scope: Scope; set(sel: PeriodSel): void; setScope(s: Scope): void; reset(): void }

/** A custom range as it is stored: from before to, and never starting after today. */
function inOrder(sel: PeriodSel): PeriodSel {
  if (sel.kind !== 'range') return sel;
  const [a, b] = sel.from <= sel.to ? [sel.from, sel.to] : [sel.to, sel.from];
  const today = amsterdamDay(getClock()());
  return { kind: 'range', from: a > today ? today : a, to: b };
}

export const usePeriod = create<PeriodState>((set) => ({
  sel: THIS_PERIOD, scope: 'all',
  set: (sel) => set({ sel: inOrder(sel) }),
  setScope: (scope) => set({ scope }),
  reset: () => set({ sel: THIS_PERIOD, scope: 'all' }),
}));
