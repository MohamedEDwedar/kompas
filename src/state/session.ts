import { create } from 'zustand';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type Lang = 'en' | 'nl' | 'ar';
export type ThemeName = 'light' | 'dark';
// D3 task-3 (Settings/Language & theme): `theme` stays the resolved light/dark value everything else
// reads (useTheme(), statusColor(), ...); `themeMode` is the user's actual choice — 'system' re-resolves
// to Appearance.getColorScheme() whenever the OS changes (AppProviders' listener) or on the Language
// screen the moment it's picked, since the OS-change listener only fires on FUTURE changes.
export type ThemeMode = 'light' | 'dark' | 'system';
// The digits a number is shown in: Latin (0–9) or Arabic-Indic (٠–٩).
export type Digits = 'latn' | 'arab';
// Settings → Language & theme → Digits, Arabic's own choice (English first, Task 4). 'auto' — never chosen — is the
// language's own (src/lib/format.ts resolveDigits: Arabic-Indic in Arabic, Latin elsewhere); 'latn' / 'arab' once the owner
// picks one. Persisted as the `digits` setting only when the owner picks: the Language screen has always written that
// setting on a pick alone (a tap on the row already chosen writes nothing), so a stored 'latn' or 'arab' is a choice the
// owner made and keeps its meaning, and no stored value means 'auto' — no data migration is needed.
export type DigitsChoice = 'auto' | Digits;
export interface Session {
  lang: Lang; theme: ThemeName; themeMode: ThemeMode; digits: DigitsChoice; demo: boolean; state: string | null;
  // True once the native persisted `demo` flag has been read (or, on web, immediately — nothing is
  // persisted there and ?demo=1 always wins). Fix-round-1 (review of 2b0cd7a): DbGate must not render
  // anything, real or demo, until this is true, or a device relaunch with a persisted demo=true briefly
  // shows the real (possibly empty) database before the async AsyncStorage read resolves and flips it.
  demoKnown: boolean;
  set(patch: Partial<Omit<Session, 'set'>>): void;
}
const LANGS: Lang[] = ['en', 'nl', 'ar'];

export const useSession = create<Session>((set) => ({
  lang: 'en', theme: 'light', themeMode: 'light', digits: 'auto', demo: false, state: null, demoKnown: Platform.OS === 'web',
  set: (patch) => set(patch),
}));

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function sessionFromParams(p: Record<string, string | string[] | undefined>): Partial<Omit<Session, 'set'>> {
  const out: Partial<Omit<Session, 'set'>> = {};
  const lang = one(p.lang);
  if (lang && (LANGS as string[]).includes(lang)) out.lang = lang as Lang;
  if (one(p.demo) === '1') out.demo = true;
  // state is per-route, not sticky: an absent `?state=` clears it exactly like a present-but-empty one
  // (Ruling N) — a back button that pushes a route with no `?state=` param must not leave the previous
  // route's state hanging around (e.g. Chat.tsx/Inbox.tsx back buttons leaving Today on screen-today-empty).
  out.state = one(p.state) || null;
  const theme = one(p.theme);
  if (theme === 'dark' || theme === 'light') out.theme = theme;
  return out;
}

// The `?state=` variants (setup, payday, negative, nopayday, empty, processing, failed) are overlays of
// the demo dataset (src/data/demo/states.ts). Outside demo they would dress real data in demo banners,
// a demo weekly review or a demo scan, so the root layout only applies them in demo (closeout C).
export function sessionPatch(p: Record<string, string | string[] | undefined>, currentDemo: boolean): Partial<Omit<Session, 'set'>> {
  const out = sessionFromParams(p);
  if (!(out.demo ?? currentDemo)) out.state = null;
  return out;
}

// `/scan` (app/(tabs)/scan/index.tsx) renders three different screens off this one field: the plain
// camera, or — while `state` is 'processing'/'failed' — ScanProcessing. Shell (AppProviders.tsx, task-12f)
// needs the same "is this the plain camera state" check to know when to go full-bleed dark, so it lives
// here once rather than as two copies of the same switch.
export function isScanCameraState(state: string | null): boolean {
  return state !== 'processing' && state !== 'failed';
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
    // DbGate (src/components/DbGate.tsx) gates its first real render on this, not on `demo` alone.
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
