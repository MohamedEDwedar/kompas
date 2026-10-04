import { getRandomValues } from 'expo-crypto';

// Hermes has no Web Crypto. @noble's randomBytes (bank key storage, backups, sharing) reads globalThis.crypto.getRandomValues at call
// time and throws without it, so the app installs expo-crypto's native generator once at startup (web and Node already have one).
export function installCrypto(g: { crypto?: { getRandomValues?: unknown } } = globalThis as never): void {
  if (typeof g.crypto?.getRandomValues === 'function') return;
  g.crypto = Object.assign(g.crypto ?? {}, { getRandomValues });
}

installCrypto();
