import Constants from 'expo-constants';
import { useSession } from '@/state/session';

// ---------------------------------------------------------------------------------------------
// About (Screen/SettingsAbout): the version is a technical identifier, not UI text. Outside demo it reads the real app config.
// `Constants.nativeBuildVersion` was removed from expo-constants some SDKs ago (the docs now point at expo-application, which
// isn't installed here): it still type-checks and reads as `undefined`, so the build suffix is dropped when it's unset instead
// of ever rendering "(build undefined)".
// ---------------------------------------------------------------------------------------------
export interface AboutModel { version: string }
export function aboutModel(demo: boolean): AboutModel {
  if (demo) return { version: '0.1 (build 42)' };
  const version = Constants.expoConfig?.version ?? '';
  const build = Constants.nativeBuildVersion as string | number | undefined;
  return { version: build ? `${version} (build ${build})` : version };
}
export function useAbout(): AboutModel { return aboutModel(useSession((s) => s.demo)); }
