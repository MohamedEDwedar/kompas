import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { getApiKey, setApiKey } from '@/integrations/llm/secrets';
import { readSecretOrNull } from '@/integrations/secrets/readOrNull';
import { translateConfig } from './config';

// The owner's Google key: in the OS keystore only (llm/secrets.ts, llm.key.<keyId>), never in settings, a log or a backup.
// Saving it is what switches the translation of incoming texts on: without it nothing is sent, to anyone (gate.ts). A key
// Google refused is remembered (a note in Settings) until another one is saved or a test succeeds.

const KEY_REFUSED = 'translate.keyRefused';

const keyId = () => translateConfig().keyId;
/** The key, refused or not: for gate.ts, which tests it. Everything else asks usableKey. */
export const storedKey = (): Promise<string | null> => readSecretOrNull('translate key', () => getApiKey(keyId()));

export const keyRefused = async (db: Db): Promise<boolean> => !!(await getSetting<boolean>(db, KEY_REFUSED));
export const setKeyRefused = (db: Db, refused: boolean): Promise<void> => setSetting(db, KEY_REFUSED, refused);

/** The stored key, unless Google refused it. */
export async function usableKey(db: Db): Promise<string | null> {
  const key = await storedKey();
  return key && !(await keyRefused(db)) ? key : null;
}

/** Stores a pasted key; false (and nothing stored) when the text cannot be one: empty, a space in it, or not plain ASCII. */
export async function saveKey(db: Db, raw: string): Promise<boolean> {
  const key = raw.trim();
  if (!/^[\x21-\x7e]+$/.test(key)) return false;
  await setApiKey(keyId(), key);
  await setKeyRefused(db, false);
  return true;
}

export async function forgetKey(db: Db): Promise<void> {
  await setApiKey(keyId(), null);
  await setKeyRefused(db, false);
}

/** "•••• 1a2b": enough to recognise the key; of a text too short to be one, nothing. Null without a key. */
export async function maskedKey(): Promise<string | null> {
  const key = await storedKey();
  return key && (key.length >= 12 ? `•••• ${key.slice(-4)}` : '••••');
}
