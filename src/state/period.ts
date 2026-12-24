import { create } from 'zustand';
import { customRange, THIS_PERIOD, type PeriodSel } from '@/engine/period';
import { getClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import type { Scope } from '@/sharing/scope';

// The one period every Money section reads (spec section 5): the picker writes it, each hook reads it.
export interface PeriodState { sel: PeriodSel; scope: Scope; set(sel: PeriodSel): void; setScope(s: Scope): void; reset(): void }

export const usePeriod = create<PeriodState>((set) => ({
  sel: THIS_PERIOD, scope: 'all',
  // A custom range is stored in order and never starting after today, whoever sets it.
  set: (sel) => set({ sel: sel.kind === 'range' ? customRange(sel.from, sel.to, amsterdamDay(getClock()())) : sel }),
  setScope: (scope) => set({ scope }),
  reset: () => set({ sel: THIS_PERIOD, scope: 'all' }),
}));
