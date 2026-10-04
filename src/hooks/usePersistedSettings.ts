import { useEffect } from 'react';
import { Appearance } from 'react-native';
import { useGlobalSearchParams } from 'expo-router';
import { getDb, useDbReady } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { useSession, type Digits, type Lang, type ThemeMode } from '@/state/session';

const oneParam = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Appearance.getColorScheme() / the change-listener payload can be null or 'unspecified' (an OS with no
// preference set); ThemeName only ever means light or dark, so anything else resolves to light.
export const resolveScheme = (s: ReturnType<typeof Appearance.getColorScheme>): 'light' | 'dark' => (s === 'dark' ? 'dark' : 'light');

// D3 task-3: `lang`/`themeMode` persist across launches (Settings → Language, src/data/repos/settings.ts's
// setSetting). Loaded once the current db (real or demo, whichever `useSession.demo` already points at) is
// migrated, and only into whichever of the two a URL param hasn't already pinned — every visual-gate route
// passes `?lang=`, so this never fights the gate; a bare app launch has neither and reads its last choice.
export function usePersistedSettings() {
  const params = useGlobalSearchParams();
  const { ready } = useDbReady();
  const set = useSession((s) => s.set);
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      const db = getDb();
      const patch: Partial<{ lang: Lang; themeMode: ThemeMode; theme: 'light' | 'dark'; digits: Digits }> = {};
      if (!oneParam(params.lang)) {
        const lang = await getSetting<Lang>(db, 'lang');
        if (lang) patch.lang = lang;
      }
      if (!oneParam(params.theme)) {
        const themeMode = await getSetting<ThemeMode>(db, 'themeMode');
        if (themeMode) {
          patch.themeMode = themeMode;
          patch.theme = themeMode === 'system' ? resolveScheme(Appearance.getColorScheme()) : themeMode;
        }
      }
      // The owner's digits choice (Arabic's own); no stored choice leaves the 'auto' default (src/state/session.ts).
      const digits = await getSetting<Digits>(db, 'digits');
      if (digits === 'arab' || digits === 'latn') patch.digits = digits;
      if (!cancelled && Object.keys(patch).length) set(patch);
    })();
    return () => { cancelled = true; };
  }, [ready, params, set]);
}

