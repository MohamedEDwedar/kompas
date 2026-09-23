import { create } from 'zustand';

export type Lang = 'en' | 'nl' | 'ar';
export type ThemeName = 'light' | 'dark';
// D3 task-3 (Settings/Language & theme): `theme` stays the resolved light/dark value everything else
// reads (useTheme(), statusColor(), ...); `themeMode` is the user's actual choice — 'system' re-resolves
// to Appearance.getColorScheme() whenever the OS changes (AppProviders' listener) or on the Language
// screen the moment it's picked, since the OS-change listener only fires on FUTURE changes.
export type ThemeMode = 'light' | 'dark' | 'system';
export interface Session {
  lang: Lang; theme: ThemeName; themeMode: ThemeMode; demo: boolean; state: string | null;
  set(patch: Partial<Omit<Session, 'set'>>): void;
}
const LANGS: Lang[] = ['en', 'nl', 'ar'];

export const useSession = create<Session>((set) => ({
  lang: 'en', theme: 'light', themeMode: 'light', demo: false, state: null,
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
