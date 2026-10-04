import Constants from 'expo-constants';
import { t } from '@/i18n';
import { useSession } from '@/state/session';
import { fixture } from '@/data/demo/fixture';

// ---------------------------------------------------------------------------------------------
// About (prototype/parts/4c-extra-screens.html:212-225, Screen/SettingsAbout) — version/server are
// technical identifiers (like a build number or an IBAN), not sentence-level UI text; no lang needed.
// review fix-round-1: outside demo, the version reads the real app config (task-3-brief.md Step 4)
// instead of the prototype's fixture text. `Constants.nativeBuildVersion` was removed from expo-constants
// some SDKs ago (the docs now point at expo-application's Application.nativeBuildVersion instead, which
// isn't installed here) — it still type-checks (NativeConstants intersects Record<string, any>) and
// reads as `undefined` at runtime rather than throwing, so the build suffix is dropped when it's unset
// instead of ever rendering "(build undefined)".
// ---------------------------------------------------------------------------------------------
// `server` is null outside demo: the phone build talks to no Kompas server (the prototype's Server and
// Telegram rows are the server variant's, demo-only in the hub), so About shows no server line.
export interface AboutModel { version: string; server: string | null }
export function aboutModel(demo: boolean): AboutModel {
  if (demo) return { version: '0.1 (build 42)', server: 'Kompas.Api 0.8' };
  const version = Constants.expoConfig?.version ?? '';
  const build = Constants.nativeBuildVersion as string | number | undefined;
  return { version: build ? `${version} (build ${build})` : version, server: null };
}
export function useAbout(): AboutModel { return aboutModel(useSession((s) => s.demo)); }
