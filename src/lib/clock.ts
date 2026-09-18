import { useSession } from '@/state/session';
import { demoNow, isDemoState } from '@/data/demo/states';
export type Clock = () => Date;
// 14:10 local so the prototype's 'bijgewerkt 14:02' is 8 minutes ago (ruling H)
export const DEMO_NOW = new Date('2026-09-13T14:10:00+02:00');
export const systemClock: Clock = () => new Date();
export const demoClock: Clock = () => {
  const state = useSession.getState().state;
  return demoNow(isDemoState(state) ? state : null);
};
export function getClock(): Clock { return useSession.getState().demo ? demoClock : systemClock; }
export function useClock(): Date { const demo = useSession((s) => s.demo); return demo ? demoClock() : systemClock(); }
