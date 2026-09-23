import { create } from 'zustand';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type Lang = 'en' | 'nl' | 'ar';
export type ThemeName = 'light' | 'dark';
export interface Session {
  lang: Lang; theme: ThemeName; demo: boolean; state: string | null;
  // True once the native persisted `demo` flag has been read (or, on web, immediately — nothing is
  // persisted there and ?demo=1 always wins). Fix-round-1 (review of 2b0cd7a): DemoGate must not render
  // anything, real or demo, until this is true, or a device relaunch with a persisted demo=true briefly
  // shows the real (possibly empty) database before the async AsyncStorage read resolves and flips it.
  demoKnown: boolean;
  set(patch: Partial<Omit<Session, 'set'>>): void;
}
const LANGS: Lang[] = ['en', 'nl', 'ar'];

export const useSession = create<Session>((set) => ({
  lang: 'en', theme: 'light', demo: false, state: null, demoKnown: Platform.OS === 'web',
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

// Diagnostics' Switch (Task 8, native only — web has ?demo=1 for the visual gate instead, and that
// param always wins there since app/_layout.tsx applies sessionFromParams after this runs). Read once
// at startup so a device relaunch keeps whatever the owner last toggled; the long-press dev toggle
// (BrandBar.tsx) stays unpersisted on purpose (device first-run testing wants the real, empty db).
const DEMO_KEY = 'kompas.demo';

export async function loadPersistedDemo(): Promise<void> {
  if (Platform.OS === 'web') return; // demoKnown already starts true there
  try {
    const raw = await AsyncStorage.getItem(DEMO_KEY);
    if (raw != null) useSession.getState().set({ demo: raw === '1' });
  } catch {
    // best-effort: falls back to the in-memory default (false)
  } finally {
    // Set in `finally`, after `demo` above — success or failure, the flag is now known either way, and
    // DemoGate (app/_layout.tsx) gates its first real render on this, not on `demo` alone.
    useSession.getState().set({ demoKnown: true });
  }
}

export async function persistDemo(demo: boolean): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await AsyncStorage.setItem(DEMO_KEY, demo ? '1' : '0');
  } catch {
    // best-effort: the session still updates in memory even if the write fails
  }
}
