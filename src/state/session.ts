import { create } from 'zustand';

export type Lang = 'en' | 'nl' | 'ar';
export type ThemeName = 'light' | 'dark';
export interface Session {
  lang: Lang; theme: ThemeName; demo: boolean; state: string | null;
  set(patch: Partial<Omit<Session, 'set'>>): void;
}
const LANGS: Lang[] = ['en', 'nl', 'ar'];

export const useSession = create<Session>((set) => ({
  lang: 'en', theme: 'light', demo: false, state: null,
  set: (patch) => set(patch),
}));

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function sessionFromParams(p: Record<string, string | string[] | undefined>): Partial<Omit<Session, 'set'>> {
  const out: Partial<Omit<Session, 'set'>> = {};
  const lang = one(p.lang);
  if (lang && (LANGS as string[]).includes(lang)) out.lang = lang as Lang;
  if (one(p.demo) === '1') out.demo = true;
  const state = one(p.state);
  if (state) out.state = state;
  const theme = one(p.theme);
  if (theme === 'dark' || theme === 'light') out.theme = theme;
  return out;
}

// `/scan` (app/(tabs)/scan/index.tsx) renders three different screens off this one field: the plain
// camera, or — while `state` is 'processing'/'failed' — ScanProcessing. Shell (AppProviders.tsx, task-12f)
// needs the same "is this the plain camera state" check to know when to go full-bleed dark, so it lives
// here once rather than as two copies of the same switch.
export function isScanCameraState(state: string | null): boolean {
  return state !== 'processing' && state !== 'failed';
}
